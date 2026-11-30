import AVFoundation
import AppKit
import CoreGraphics
import Foundation
import ImageIO
import PDFKit
import Photos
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
        let source = URL(fileURLWithPath: args[1])
        let destination = URL(fileURLWithPath: args[2])
        if args[0] == "pdf-pages" {
            guard let document = PDFDocument(url: source), !document.isLocked, document.pageCount > 0
            else { throw MediaError(message: "Could not inspect the selected PDF.") }
            try output(["source_pdf_pages": document.pageCount])
            return
        }
        if args[0] == "page" {
            guard args.count == 4, let pageNumber = Int(args[3]), pageNumber >= 1,
                  let document = PDFDocument(url: source), !document.isLocked,
                  let page = document.page(at: pageNumber - 1),
                  let data = page.thumbnail(of: CGSize(width: 1500, height: 1700), for: .cropBox).tiffRepresentation,
                  let jpeg = NSBitmapImageRep(data: data)?.representation(using: .jpeg, properties: [.compressionFactor: 0.88])
            else { throw MediaError(message: "Could not render the selected PDF page.") }
            try jpeg.write(to: destination)
            return
        }
        if args[0] == "preview" || args[0] == "photos-preview" {
            guard args.count == 5, ["whole", "sample"].contains(args[4]) else {
                throw MediaError(message: "Provide a frame output path and a whole or sample mode.")
            }
            let asset = args[0] == "preview" ? AVURLAsset(url: source) : try await photosVideo(args[1])
            try await previewVideo(asset, clip: destination, image: URL(fileURLWithPath: args[3]), whole: args[4] == "whole")
            return
        }
        let asset = AVURLAsset(url: source)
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
            try output(Frame(frame_ms: try await still(asset, at: destination, milliseconds: milliseconds)))
        default:
            throw MediaError(message: "Unknown media operation.")
        }
    }

    static func photosVideo(_ uuid: String) async throws -> AVAsset {
        let permission = PHPhotoLibrary.authorizationStatus(for: .readWrite)
        guard UUID(uuidString: uuid) != nil, permission == .authorized || permission == .limited,
              let asset = PHAsset.fetchAssets(withLocalIdentifiers: [uuid + "/L0/001"], options: nil).firstObject,
              asset.mediaType == .video, asset.localIdentifier.split(separator: "/").first == Substring(uuid)
        else { throw MediaError(message: "The exact Photos video is unavailable with existing permissions.") }
        let options = PHVideoRequestOptions()
        options.version = .original
        options.isNetworkAccessAllowed = false
        return try await withCheckedThrowingContinuation { continuation in
            PHImageManager.default().requestAVAsset(forVideo: asset, options: options) { video, _, _ in
                if let video {
                    continuation.resume(returning: video)
                } else {
                    continuation.resume(throwing: MediaError(message: "The original video is unavailable locally."))
                }
            }
        }
    }

    static func previewVideo(_ asset: AVAsset, clip: URL, image: URL, whole: Bool) async throws {
        let duration = try await asset.load(.duration).seconds
        guard duration.isFinite, duration > 0, duration <= 86_400 else {
            throw MediaError(message: "Invalid source video duration.")
        }
        let count = whole ? duration : min(duration, 20)
        let maxBytes: Int64 = 16 * 1024 * 1024
        if let exporter = AVAssetExportSession(asset: asset, presetName: AVAssetExportPreset640x480),
           exporter.supportedFileTypes.contains(.mp4) {
            exporter.metadata = []
            exporter.fileLengthLimit = maxBytes
            exporter.timeRange = CMTimeRange(start: .zero, duration: CMTime(seconds: count, preferredTimescale: 600))
            do {
                let hasAudio = try await !asset.loadTracks(withMediaType: .audio).isEmpty
                try await exporter.export(to: clip, as: .mp4)
                let result = AVURLAsset(url: clip)
                let hasExportedAudio = try await !result.loadTracks(withMediaType: .audio).isEmpty
                let elapsed = try await result.load(.duration).seconds
                let bytes = try clip.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
                if abs(elapsed - count) <= 0.20, hasAudio == hasExportedAudio, bytes > 0, bytes <= maxBytes {
                    if count == duration {
                        try output(["full_video_export": true])
                    } else {
                        try output(["excerpt_start_ms": 0])
                    }
                    return
                }
            } catch {
                // A source frame still provides bounded visual evidence if video export fails.
            }
            try? FileManager.default.removeItem(at: clip)
        }
        if whole { throw MediaError(message: "The whole timeline could not fit within the preview limit.") }
        let frame = try await still(asset, at: image, milliseconds: Int(min(duration / 2, 5) * 1000))
        try output(["video_frame_ms": frame])
    }

    static func still(_ asset: AVAsset, at destination: URL, milliseconds: Int) async throws -> Int {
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
        guard CGImageDestinationFinalize(image) else { throw MediaError(message: "Could not write the source still.") }
        return Timing.milliseconds(frame.actualTime)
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
