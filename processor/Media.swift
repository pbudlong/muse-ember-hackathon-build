import AVFoundation
import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

struct MediaError: LocalizedError {
    let message: String
    var errorDescription: String? { message }
}

struct Timing: Encodable {
    let duration_ms: Int
    let video_start_ms: Int
    let video_duration_ms: Int
    let audio_start_ms: Int
    let audio_duration_ms: Int

    init(asset: AVURLAsset) async throws {
        let duration = try await asset.load(.duration)
        guard let video = try await asset.loadTracks(withMediaType: .video).first,
              let audio = try await asset.loadTracks(withMediaType: .audio).first,
              duration.seconds.isFinite, duration.seconds > 0 else {
            throw MediaError(message: "The source must have a finite duration and both video and audio.")
        }
        let videoRange = try await video.load(.timeRange)
        let audioRange = try await audio.load(.timeRange)
        duration_ms = Self.milliseconds(duration)
        video_start_ms = Self.milliseconds(videoRange.start)
        audio_start_ms = Self.milliseconds(audioRange.start)
        video_duration_ms = Self.milliseconds(videoRange.duration)
        audio_duration_ms = Self.milliseconds(audioRange.duration)
    }

    static func milliseconds(_ time: CMTime) -> Int {
        Int((time.seconds * 1_000).rounded())
    }

    func matches(_ other: Timing, tolerance: Int = 45) -> Bool {
        zip(
            [duration_ms, video_start_ms, video_duration_ms, audio_start_ms, audio_duration_ms],
            [other.duration_ms, other.video_start_ms, other.video_duration_ms, other.audio_start_ms, other.audio_duration_ms]
        ).allSatisfy { abs($0 - $1) <= tolerance }
    }
}

struct Frame: Encodable {
    let frame_ms: Int
}

struct Excerpt: Encodable {
    let timing: Timing
    let source_start_ms: Int
    let source_end_ms: Int
}

struct BenchmarkTiming: Encodable {
    let source: Timing
    let input: Timing
}

@main
struct MakeRoomMedia {
    static func main() async throws {
        let args = Array(CommandLine.arguments.dropFirst())
        guard args.count >= 3 else {
            throw MediaError(message: "Usage: makeroom-media package INPUT OUTPUT, benchmark INPUT OUTPUT, excerpt INPUT OUTPUT START_MS [END_MS], or still INPUT OUTPUT TIME_MS")
        }
        let asset = AVURLAsset(url: URL(fileURLWithPath: args[1]))
        let destination = URL(fileURLWithPath: args[2])
        let timing = try await Timing(asset: asset)
        switch args[0] {
        case "package":
            try await package(asset, at: destination)
            guard timing.matches(try await Timing(asset: AVURLAsset(url: destination))) else {
                throw MediaError(message: "The MP4 track timing differs from the source.")
            }
            try output(timing)
        case "benchmark":
            let input = try await benchmark(asset, timing: timing, at: destination)
            try output(BenchmarkTiming(source: timing, input: input))
        case "excerpt":
            let end = args.count == 5 ? Int(args[4]) : timing.duration_ms
            guard (4...5).contains(args.count), let start = Int(args[3]), let end,
                  start > 0, start < end, end <= timing.duration_ms,
                  let exporter = AVAssetExportSession(asset: asset, presetName: AVAssetExportPresetHighestQuality),
                  exporter.supportedFileTypes.contains(.mp4) else {
                throw MediaError(message: "The timed excerpt could not be packaged.")
            }
            exporter.timeRange = CMTimeRange(
                start: CMTime(value: Int64(start), timescale: 1_000),
                end: CMTime(value: Int64(end), timescale: 1_000)
            )
            try await exporter.export(to: destination, as: .mp4)
            let excerpt = try await Timing(asset: AVURLAsset(url: destination))
            let audioEnd = min(end, timing.audio_start_ms + timing.audio_duration_ms)
            guard abs(excerpt.duration_ms - (end - start)) <= 60,
                  abs(excerpt.video_start_ms) <= 60, abs(excerpt.audio_start_ms) <= 60,
                  abs(excerpt.video_duration_ms - excerpt.duration_ms) <= 60,
                  abs(excerpt.audio_duration_ms - (audioEnd - start)) <= 60 else {
                throw MediaError(message: "The excerpt tracks differ from the expected \(end - start) ms range: \(excerpt)")
            }
            try output(Excerpt(timing: excerpt, source_start_ms: start, source_end_ms: end))
        case "still":
            guard args.count == 4, let milliseconds = Int(args[3]),
                  (0..<timing.duration_ms).contains(milliseconds) else {
                throw MediaError(message: "The requested frame lies outside the source timeline.")
            }
            let generator = AVAssetImageGenerator(asset: asset)
            generator.appliesPreferredTrackTransform = true
            generator.maximumSize = CGSize(width: 768, height: 768)
            let tolerance = CMTime(value: 45, timescale: 1_000)
            generator.requestedTimeToleranceBefore = tolerance
            generator.requestedTimeToleranceAfter = tolerance
            let frame = try await generator.image(at: CMTime(value: Int64(milliseconds), timescale: 1_000))
            guard let image = CGImageDestinationCreateWithURL(destination as CFURL, UTType.jpeg.identifier as CFString, 1, nil) else {
                throw MediaError(message: "Could not open the still file.")
            }
            CGImageDestinationAddImage(image, frame.image, nil)
            guard CGImageDestinationFinalize(image) else {
                throw MediaError(message: "Could not write the source still.")
            }
            try output(Frame(frame_ms: Timing.milliseconds(frame.actualTime)))
        default:
            throw MediaError(message: "Unknown media operation.")
        }
    }

    static func package(_ asset: AVURLAsset, at destination: URL) async throws {
        for preset in [AVAssetExportPresetPassthrough, AVAssetExportPresetHighestQuality] {
            guard let exporter = AVAssetExportSession(asset: asset, presetName: preset),
                  exporter.supportedFileTypes.contains(.mp4) else { continue }
            try await exporter.export(to: destination, as: .mp4)
            return
        }
        throw MediaError(message: "AVFoundation could not package both tracks as MP4.")
    }

    static func benchmark(_ asset: AVURLAsset, timing: Timing, at destination: URL) async throws -> Timing {
        let maxBytes = 16 * 1024 * 1024
        guard !FileManager.default.fileExists(atPath: destination.path) else {
            throw MediaError(message: "Choose a new benchmark output path.")
        }
        for preset in [AVAssetExportPreset960x540, AVAssetExportPresetMediumQuality, AVAssetExportPresetLowQuality] {
            guard let exporter = AVAssetExportSession(asset: asset, presetName: preset),
                  exporter.supportedFileTypes.contains(.mp4) else { continue }
            let attempt = destination.deletingLastPathComponent()
                .appendingPathComponent(UUID().uuidString).appendingPathExtension("mp4")
            exporter.metadata = []
            exporter.shouldOptimizeForNetworkUse = true
            defer { try? FileManager.default.removeItem(at: attempt) }
            try await exporter.export(to: attempt, as: .mp4)
            let input = try await Timing(asset: AVURLAsset(url: attempt))
            let attributes = try FileManager.default.attributesOfItem(atPath: attempt.path)
            let bytes = (attributes[.size] as? NSNumber)?.intValue ?? 0
            if bytes > 0, bytes <= maxBytes, timing.matches(input, tolerance: 200) {
                try FileManager.default.moveItem(at: attempt, to: destination)
                return input
            }
            let diagnostic = "Rejected \(preset) benchmark export: \(bytes) bytes, source \(timing), input \(input).\n"
            FileHandle.standardError.write(Data(diagnostic.utf8))
        }
        throw MediaError(message: "The whole video could not fit within the request limit with its track timings intact.")
    }

    static func output<T: Encodable>(_ value: T) throws {
        FileHandle.standardOutput.write(try JSONEncoder().encode(value))
    }
}
