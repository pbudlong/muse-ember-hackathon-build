import Foundation

struct FileStatus: Codable {
    let download: String?
    let uploaded: Bool?
    let excluded: Bool?
    let downloading: Bool?
}

let keys: Set<URLResourceKey> = [
    .ubiquitousItemDownloadingStatusKey,
    .ubiquitousItemIsUploadedKey,
    .ubiquitousItemIsExcludedFromSyncKey,
    .ubiquitousItemIsDownloadingKey,
]

let paths = try JSONDecoder().decode([String].self, from: FileHandle.standardInput.readDataToEndOfFile())
func fileStatus(_ path: String) -> FileStatus {
    // Request URL metadata only. Do not open or materialize file contents.
    let file = URL(fileURLWithPath: path)
    let values = try? file.resourceValues(forKeys: keys)
    let download: String?
    switch values?.ubiquitousItemDownloadingStatus {
    case .notDownloaded: download = "not_downloaded"
    case .downloaded: download = "downloaded"
    case .current: download = "current"
    default: download = nil
    }
    return FileStatus(
        download: download,
        uploaded: values?.ubiquitousItemIsUploaded,
        excluded: values?.ubiquitousItemIsExcludedFromSync,
        downloading: values?.ubiquitousItemIsDownloading
    )
}

if let argument = CommandLine.arguments.dropFirst().first, let seconds = Double(argument) {
    let deadline = ProcessInfo.processInfo.systemUptime + seconds
    let queue = DispatchQueue.global(qos: .utility)
    let lock = NSLock()
    var statuses = [FileStatus?](repeating: nil, count: paths.count)
    var nextIndex = 0
    let workers = DispatchGroup()
    for _ in 0..<8 {
        queue.async(group: workers) {
            while ProcessInfo.processInfo.systemUptime < deadline {
                lock.lock()
                let index = nextIndex
                nextIndex += 1
                lock.unlock()
                guard index < paths.count else { return }
                let status = fileStatus(paths[index])
                lock.lock()
                statuses[index] = status
                lock.unlock()
            }
        }
    }
    workers.wait()
    try FileHandle.standardOutput.write(contentsOf: JSONEncoder().encode(statuses))
} else {
    try FileHandle.standardOutput.write(contentsOf: JSONEncoder().encode(paths.map(fileStatus)))
}
