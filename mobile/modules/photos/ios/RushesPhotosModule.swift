// Reads the items of a reel out of Photos the way Photos shows them: iCloud originals downloaded when allowed, and
// edits, trims, slow-motion ramps and Cinematic focus rendered in. A video is exported smaller, fit for a 1080x1920
// reel (make.ts passes the presets, src/lib/sending.ts picks them); a photo is fetched in its own format. Each lands in
// the cache for make.ts to upload. A failure rejects with a short code that the phone's report keeps:
//   gone (no longer in Photos), cloud (not on the phone, and no network asked for), slow (nothing moved for stallMs),
//   download:<n> (iCloud failed), photos[:<n>] (Photos failed), preset (no preset fits), export:<n>[:<n>], canceled.
import AVFoundation
import ExpoModulesCore
import Photos
import UniformTypeIdentifiers

struct Described: Record {
  @Field var ext: String = ""
  @Field var seconds: Double = 0
  @Field var w: Int = 0
  @Field var h: Int = 0
  @Field var bytes: Double? = nil
}

struct Fetched: Record {
  @Field var uri: String = ""
  @Field var ext: String = ""
  @Field var bytes: Double = 0
  @Field var w: Int = 0
  @Field var h: Int = 0
  @Field var seconds: Double = 0
  @Field var ms: Double = 0
  @Field var preset: String? = nil
  @Field var cloud: Bool = false // Photos downloaded it from iCloud first (its download progress was reported)
}

public class RushesPhotosModule: Module {
  public func definition() -> ModuleDefinition {
    Name("RushesPhotos")

    // "1.0.0 (12)": the version and build this phone runs, for the phone's report.
    Constant("app") { () -> String in
      let info = Bundle.main.infoDictionary ?? [:]
      return "\(info["CFBundleShortVersionString"] as? String ?? "?") (\(info["CFBundleVersion"] as? String ?? "?"))"
    }

    // iOS mutes haptics while the microphone records unless the audio session allows them: the camera's slide-to-lock
    // ticks mid-clip, so it calls this first. A session flag, kept across the camera's own category changes.
    Function("allowHapticsWhileRecording") {
      try? AVAudioSession.sharedInstance().setAllowHapticsAndSystemSoundsDuringRecording(true)
    }

    // The original as Photos keeps it, without the network: its type, length, pixel size and bytes. Null when gone.
    Function("describe") { (id: String) -> Described? in
      guard let asset = find(id) else { return nil }
      let resources = PHAssetResource.assetResources(for: asset)
      let original = resources.first { $0.type == .video || $0.type == .photo } ?? resources.first
      let d = Described() // a Record's @Field is a reference, so a let can be filled in
      d.ext = original.flatMap { UTType($0.uniformTypeIdentifier)?.preferredFilenameExtension } ?? ""
      d.seconds = asset.duration
      d.w = asset.pixelWidth
      d.h = asset.pixelHeight
      d.bytes = original.flatMap(size)
      return d
    }

    // The clip exported with the first of `presets` it can take, never over `maxBytes`: AVFoundation ends the file
    // there, so a clip too long for its preset comes back shorter rather than not at all.
    AsyncFunction("exportVideo") { (id: String, presets: [String], maxBytes: Double, network: Bool, stallMs: Double) async throws -> Fetched in
      let started = Date()
      guard let asset = find(id) else { throw fail("gone") }
      let stall = Stall(ms: stallMs)
      defer { stall.stop() }
      // Photos hands a session over once the clip is on the phone. Its asset says which presets fit (HEVC needs a
      // source the encoder takes); when the first does not, Photos is asked again, now without a download.
      var session = try await exportSession(asset, preset: presets.first ?? AVAssetExportPresetHighestQuality, network: network, stall: stall)
      var chosen: String?
      for preset in presets {
        if await AVAssetExportSession.compatibility(ofExportPreset: preset, with: session.asset, outputFileType: .mov) {
          chosen = preset
          break
        }
      }
      guard let preset = chosen else { throw fail("preset") }
      if preset != session.presetName {
        session = try await exportSession(asset, preset: preset, network: network, stall: stall)
      }
      let url = try cacheFile("mov")
      let export = session
      export.outputURL = url
      export.outputFileType = .mov
      export.fileLengthLimit = Int64(maxBytes)
      stall.watch(probe: { export.progress }, cancel: { export.cancelExport() })
      await export.export()
      guard export.status == .completed else {
        try? FileManager.default.removeItem(at: url)
        if export.status == .cancelled { throw fail(stall.fired ? "slow" : "canceled") }
        // The AVError and the encoder's own code under it, e.g. export:-11847 when the app was left mid-export.
        let error = export.error as NSError?
        let under = (error?.userInfo[NSUnderlyingErrorKey] as? NSError).map { ":\($0.code)" } ?? ""
        throw fail("export:\(error?.code ?? 0)\(under)")
      }

      let out = AVURLAsset(url: url)
      let result = Fetched()
      result.uri = url.absoluteString
      result.ext = "mov"
      result.bytes = fileBytes(url)
      result.seconds = (try? await out.load(.duration).seconds) ?? 0
      if let track = try? await out.loadTracks(withMediaType: .video).first,
         let loaded = try? await track.load(.naturalSize, .preferredTransform) {
        let shown = CGRect(origin: .zero, size: loaded.0).applying(loaded.1) // portrait clips are stored on their side
        result.w = Int(abs(shown.width).rounded())
        result.h = Int(abs(shown.height).rounded())
      }
      result.ms = Date().timeIntervalSince(started) * 1000
      result.preset = preset
      result.cloud = stall.downloaded
      return result
    }

    // The photo as Photos shows it (edits rendered in), in its own format (HEIC, JPEG, PNG...).
    AsyncFunction("fetchPhoto") { (id: String, network: Bool, stallMs: Double) async throws -> Fetched in
      let started = Date()
      guard let asset = find(id) else { throw fail("gone") }
      let stall = Stall(ms: stallMs)
      defer { stall.stop() }
      let options = PHImageRequestOptions()
      options.version = .current
      options.deliveryMode = .highQualityFormat
      options.isNetworkAccessAllowed = network
      options.progressHandler = { _, _, _, _ in stall.moved() }
      let got: (Data, String) = try await withCheckedThrowingContinuation { done in
        let request = PHImageManager.default().requestImageDataAndOrientation(for: asset, options: options) { data, type, _, info in
          if let data, let type {
            done.resume(returning: (data, type))
          } else {
            done.resume(throwing: failure(info, stall))
          }
        }
        stall.watch { PHImageManager.default().cancelImageRequest(request) }
      }
      let ext = UTType(got.1)?.preferredFilenameExtension ?? "data"
      let url = try cacheFile(ext)
      try got.0.write(to: url)
      let result = Fetched()
      result.uri = url.absoluteString
      result.ext = ext
      result.bytes = Double(got.0.count)
      result.w = asset.pixelWidth
      result.h = asset.pixelHeight
      result.ms = Date().timeIntervalSince(started) * 1000
      result.cloud = stall.downloaded
      return result
    }
  }
}

/// Photos' export session for the clip, its edits rendered in; downloads it from iCloud first when `network` allows.
private func exportSession(_ asset: PHAsset, preset: String, network: Bool, stall: Stall) async throws -> AVAssetExportSession {
  let options = PHVideoRequestOptions()
  options.version = .current
  options.deliveryMode = .highQualityFormat
  options.isNetworkAccessAllowed = network
  options.progressHandler = { _, _, _, _ in stall.moved() }
  return try await withCheckedThrowingContinuation { done in
    // PHImageManager.h promises no answer to a cancelled request (for requestImage it says there may be none), so the
    // stall answers for it: whichever comes first resumes the caller, and only once.
    let once = Once(done)
    let request = PHImageManager.default().requestExportSession(forVideo: asset, options: options, exportPreset: preset) { session, info in
      if let session {
        once.resume(.success(session))
      } else {
        once.resume(.failure(failure(info, stall)))
      }
    }
    stall.watch {
      PHImageManager.default().cancelImageRequest(request)
      once.resume(.failure(fail("slow")))
    }
  }
}

/// A continuation that two callers may race to resume: the first wins, the second is ignored.
private final class Once<T>: @unchecked Sendable {
  private let lock = NSLock()
  private var done: CheckedContinuation<T, Error>?

  init(_ done: CheckedContinuation<T, Error>) {
    self.done = done
  }

  func resume(_ result: Result<T, Error>) {
    let first: CheckedContinuation<T, Error>? = lock.withLock {
      defer { done = nil }
      return done
    }
    first?.resume(with: result)
  }
}

/// Why Photos handed nothing over, as a short code.
private func failure(_ info: [AnyHashable: Any]?, _ stall: Stall) -> Exception {
  if stall.fired { return fail("slow") }
  let cloud = info?[PHImageResultIsInCloudKey] as? Bool == true
  if let error = info?[PHImageErrorKey] as? NSError { return fail("\(cloud ? "download" : "photos"):\(error.code)") }
  return fail(cloud ? "cloud" : "photos")
}

private func fail(_ code: String) -> Exception {
  Exception(name: "RushesPhotosError", description: "Photos could not hand this item over (\(code)).", code: code)
}

/// The asset for a roll id ('ph://<local id>', as expo-media-library gives it).
private func find(_ id: String) -> PHAsset? {
  let local = id.hasPrefix("ph://") ? String(id.dropFirst("ph://".count)) : id
  return PHAsset.fetchAssets(withLocalIdentifiers: [local], options: nil).firstObject
}

/// An original's size in bytes. ponytail: "fileSize" is not public API, but the only way to know the size without
/// reading the whole file; it is checked for first, so an iOS without it reports null instead of crashing.
private func size(_ resource: PHAssetResource) -> Double? {
  guard resource.responds(to: NSSelectorFromString("fileSize")) else { return nil }
  return (resource.value(forKey: "fileSize") as? NSNumber)?.doubleValue
}

private func fileBytes(_ url: URL) -> Double {
  ((try? FileManager.default.attributesOfItem(atPath: url.path))?[.size] as? NSNumber)?.doubleValue ?? 0
}

/// A new file in the cache's rushes-send folder. make.ts deletes it after the upload, and empties the folder before a
/// make (a make the app was killed in leaves its files behind).
private func cacheFile(_ ext: String) throws -> URL {
  let dir = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("rushes-send", isDirectory: true)
  try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
  return dir.appendingPathComponent("\(UUID().uuidString).\(ext)")
}

/// Stops a step that has not moved for `ms`: an iCloud download that stalled, an export that hangs. Time the app
/// spent suspended does not count (a long gap between ticks restarts the clock), so leaving the app is not a stall.
final class Stall: @unchecked Sendable {
  private let lock = NSLock()
  private let timer = DispatchSource.makeTimerSource(queue: .global())
  private var last = Date()
  private var tick = Date()
  private var seen: Float = -1
  private var probe: (() -> Float)?
  private var cancel: (() -> Void)?
  private var didFire = false
  private var didMove = false

  init(ms: Double) {
    timer.schedule(deadline: .now() + 1, repeating: 1)
    timer.setEventHandler { [weak self] in self?.check(ms) }
    timer.resume()
  }

  var fired: Bool { lock.withLock { didFire } }
  /// Photos reported download progress: the item came from iCloud (it calls the progress handlers for nothing else).
  var downloaded: Bool { lock.withLock { didMove } }

  func moved() {
    lock.withLock {
      last = Date()
      didMove = true
    }
  }

  /// The step now watched: `cancel` stops it; `probe` (an export's progress) counts as movement when it grows.
  func watch(probe: (() -> Float)? = nil, cancel: @escaping () -> Void) {
    lock.withLock {
      self.probe = probe
      self.cancel = cancel
      seen = -1
      last = Date()
    }
  }

  func stop() {
    timer.cancel()
  }

  private func check(_ ms: Double) {
    let now = Date()
    let stop: (() -> Void)? = lock.withLock {
      if now.timeIntervalSince(tick) > 5 { last = now } // the app was suspended: start counting again
      tick = now
      if let p = probe?(), p > seen {
        seen = p
        last = now
      }
      guard !didFire, now.timeIntervalSince(last) * 1000 > ms else { return nil }
      didFire = true
      return cancel
    }
    stop?()
  }
}
