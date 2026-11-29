import Foundation

let volume = URL(fileURLWithPath: "/System/Volumes/Data")
let keys: Set<URLResourceKey> = [
    .volumeTotalCapacityKey, .volumeAvailableCapacityKey, .volumeAvailableCapacityForImportantUsageKey
]
let values = try volume.resourceValues(forKeys: keys)
var counters: [String: Int64] = [:]
if let total = values.volumeTotalCapacity {
    counters["volume_capacity_bytes"] = Int64(total)
}
if let free = values.volumeAvailableCapacity {
    counters["volume_free_bytes"] = Int64(free)
}
if let available = values.volumeAvailableCapacityForImportantUsage {
    counters["available_for_important_usage_bytes"] = available
}
FileHandle.standardOutput.write(try JSONEncoder().encode(counters))
