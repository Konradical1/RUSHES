// RUSHES' PhotoKit background upload extension, iOS 27+: the spike that asks whether iOS sends today's new photos to R2
// while the app is closed. Only a build prebuilt with RUSHES_BG_SYNC=1 has it (plugins/with-photos-upload.js copies
// this folder into the Xcode project). iOS runs processJobs() when it sees fit (network, power, new photos). Each run:
//   1. failed jobs get one retry (PhotoKit allows one), unless their link runs out within the hour;
//   2. finished jobs go into the ledger, with R2's own time of the upload, and are acknowledged (frees PhotoKit's
//      in-flight limit);
//   3. each of today's new photos and short clips gets a slot (a presigned PUT the app fetched, valid 7 days) and is
//      handed to PhotoKit as an upload job. PhotoKit reads the resource itself (downloading it from iCloud if needed).
// Nothing here talks to Supabase: the app fills the slots and shows the ledger and the log (Profile > dev > Background
// upload). Shared state is JSON in the App Group's UserDefaults, dates in seconds since 1970; each key has one writer
// (app: sync.on, sync.cellular, sync.slots; this extension: sync.used, sync.ledger, sync.log), so the two processes
// never overwrite each other.
import ExtensionFoundation
import Foundation
import Photos

final class Shared: @unchecked Sendable {
  private let d = UserDefaults(suiteName: GROUP)
  private func read<T: Decodable>(_ key: String, _ empty: T) -> T {
    let decoder = JSONDecoder()
    decoder.dateDecodingStrategy = .secondsSince1970
    return d?.data(forKey: key).flatMap { try? decoder.decode(T.self, from: $0) } ?? empty
  }
  private func write<T: Encodable>(_ key: String, _ value: T) {
    let encoder = JSONEncoder()
    encoder.dateEncodingStrategy = .secondsSince1970
    d?.set(try? encoder.encode(value), forKey: key)
  }

  var on: Bool { d?.bool(forKey: "sync.on") ?? false }
  var cellular: Bool { d?.bool(forKey: "sync.cellular") ?? false }
  var slots: [Slot] { read("sync.slots", []) }
  var used: Set<String> { get { read("sync.used", []) } set { write("sync.used", newValue) } }
  var ledger: [String: Sent] { get { read("sync.ledger", [:]) } set { write("sync.ledger", newValue) } }
  /// The last 200 runs and events, for the dev screen: the one way to learn when iOS really runs this.
  func log(_ line: String) {
    let all: [String] = read("sync.log", [])
    write("sync.log", Array((all + ["\(ISO8601DateFormatter().string(from: Date())) \(line)"]).suffix(200)))
  }
}

@main
final class PhotosUpload: PHBackgroundResourceUploadJobExtension {
  private let stop = Stopper()
  required init() {}

  func processJobs() async -> PHBackgroundResourceUploadProcessingResult {
    let shared = Shared()
    guard shared.on else {
      shared.log("run, switched off")
      return .completed
    }
    let library = PHPhotoLibrary.shared()
    var moved = 0
    do {
      // 1. Failed jobs PhotoKit offers a retry for go once more with the same link, while it is still good.
      var retried = Set<String>()
      let slotsByURL = Dictionary(shared.slots.map { ($0.url, $0) }, uniquingKeysWith: { a, _ in a })
      let failed = PHAssetResourceUploadJob.fetchJobs(action: .retry, options: nil)
      for i in 0..<failed.count {
        let job = failed.object(at: i)
        guard let url = job.destination.url, let slot = slotsByURL[url], slot.until > Date().addingTimeInterval(3600) else { continue }
        try await library.performChanges { PHAssetResourceUploadJobChangeRequest(for: job)?.retry(destination: nil) }
        retried.insert(job.localIdentifier)
        moved += 1
      }
      // 2. Finished jobs (not just retried) go into the ledger, then are acknowledged.
      let finished = PHAssetResourceUploadJob.fetchJobs(action: .acknowledge, options: nil)
      var ledger = shared.ledger
      for i in 0..<finished.count {
        let job = finished.object(at: i)
        if retried.contains(job.localIdentifier) { continue }
        if let id = PHAssetResource.assetResource(forUploadJob: job)?.assetLocalIdentifier, var sent = ledger[id] {
          sent.state = job.state == .succeeded ? "ok" : "failed"
          sent.uploaded = serverDate(job.responseHeaderFields)
          sent.done = Date()
          sent.error = job.error.map { "\(($0 as NSError).domain) \(($0 as NSError).code)" }
          ledger[id] = sent
        }
        try await library.performChanges { PHAssetResourceUploadJobChangeRequest(for: job)?.acknowledge() }
        moved += 1
      }
      shared.ledger = ledger
      if stop.now { return .processing }
      // 3. Today's new items, oldest first, each with a free slot.
      moved += try await createJobs(shared, library)
      let open = PHAssetResourceUploadJob.fetchJobs(action: .process, options: nil).count
      shared.log("run moved=\(moved) open=\(open) free=\(shared.slots.filter { !shared.used.contains($0.id) }.count)")
      return moved > 0 || open > 0 ? .processing : .completed
    } catch let error as NSError where error.domain == PHPhotosErrorDomain && error.code == PHPhotosError.limitExceeded.rawValue {
      shared.log("run limit moved=\(moved)")
      return .processing
    } catch {
      shared.log("run error \((error as NSError).domain) \((error as NSError).code)")
      return .failure
    }
  }

  private func createJobs(_ shared: Shared, _ library: PHPhotoLibrary) async throws -> Int {
    let options = PHFetchOptions()
    options.predicate = NSPredicate(format: "creationDate >= %@", Calendar.current.startOfDay(for: Date()) as NSDate)
    options.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: true)]
    let today = PHAsset.fetchAssets(with: options)
    // Only today is looked at, so older entries and slots the app has dropped can go: neither list grows for ever.
    var ledger = shared.ledger.filter { $0.value.taken > Date().addingTimeInterval(-3 * 86_400) }
    var used = shared.used.intersection(shared.slots.map(\.id))
    var free = shared.slots.filter { !used.contains($0.id) && $0.until > Date().addingTimeInterval(6 * 3600) }
    let sentToday = ledger.values.filter { Calendar.current.isDateInToday($0.taken) }.count
    var made = 0
    for i in 0..<today.count {
      if stop.now || free.isEmpty || sentToday + made >= DAY_CAP { break }
      let asset = today.object(at: i)
      guard ledger[asset.localIdentifier] == nil, asset.mediaType == .image || asset.mediaType == .video else { continue }
      let video = asset.mediaType == .video
      // The edited render when there is one (edits, trims), else the original. A Live Photo sends its still only.
      let all = PHAssetResource.assetResources(for: asset)
      guard let resource = all.first(where: { $0.type == (video ? .fullSizeVideo : .fullSizePhoto) })
              ?? all.first(where: { $0.type == (video ? .video : .photo) }) else { continue }
      let bytes = resource.dataSize.map(Int64.init)
      guard eligible(video: video, seconds: asset.duration, bytes: bytes,
                     screenshot: asset.mediaSubtypes.contains(.photoScreenshot),
                     slowMo: asset.mediaSubtypes.contains(.videoHighFrameRate)) else { continue }
      let slot = free.removeFirst()
      var request = URLRequest(url: slot.url)
      request.httpMethod = "PUT"
      request.allowsCellularAccess = shared.cellular
      try await library.performChanges {
        _ = PHAssetResourceUploadJobChangeRequest.creationRequestForJob(destination: request, resource: resource)
      }
      used.insert(slot.id)
      ledger[asset.localIdentifier] = Sent(slot: slot.id, kind: video ? "video" : "photo", uti: resource.uniformTypeIdentifier,
                                           bytes: bytes, taken: asset.creationDate ?? Date(), mod: asset.modificationDate,
                                           sent: Date(), state: "sent")
      // Written after every job, so a run that is stopped midway still knows which slots are spent.
      shared.used = used
      shared.ledger = ledger
      made += 1
    }
    if free.isEmpty { shared.log("out of slots: the app gets more when Background upload is opened") }
    return made
  }

  func willTerminate() async {
    stop.set()
    Shared().log("stopped by iOS")
  }
}

final class Stopper: @unchecked Sendable {
  private let lock = NSLock()
  private var stopped = false
  var now: Bool { lock.withLock { stopped } }
  func set() { lock.withLock { stopped = true } }
}
