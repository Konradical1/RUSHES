// Reads the items of a reel out of Photos the way Photos shows them: iCloud originals downloaded when allowed, and
// edits, trims, slow-motion ramps and Cinematic focus rendered in. A video is exported smaller, fit for a 1080x1920
// reel (make.ts passes the presets, src/lib/sending.ts picks them); a photo is fetched in its own format. Each lands in
// the cache for make.ts to upload. A failure rejects with a short code that the phone's report keeps:
//   gone (no longer in Photos), cloud (not on the phone, and no network asked for), slow (nothing moved for stallMs),
//   download:<n> (iCloud failed), photos[:<n>] (Photos failed), preset (no preset fits), export:<n>[:<n>], canceled.
// A long clip the module could not encode itself goes through the presets; `fallback` keeps why (encode:composition,
// encode:long, encode:big, encode:slow, encode:<n>[:<n>], ...).
import AVFoundation
import ExpoModulesCore
import ImageIO
import Photos
import UIKit
import UniformTypeIdentifiers
import Vision

// Camera photos kept outside the system library. IDs survive an app container move.
// Only our own, strictly shaped filenames can reach the file-based readers.
struct KeptPhoto: Record {
  @Field var id = ""
  @Field var uri = ""
  @Field var at: Double = 0
}

private enum CameraRoll {
  static let prefix = "rushes-photo:"
  static let root = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    .appendingPathComponent("Camera", isDirectory: true)

  static func folder(_ owner: String) throws -> URL {
    guard let uuid = UUID(uuidString: owner) else { throw fail("account") }
    return root.appendingPathComponent(uuid.uuidString, isDirectory: true)
  }

  static func picture(_ name: String) -> KeptPhoto? {
    let parts = name.components(separatedBy: "_")
    guard parts.count == 3, let dir = try? folder(parts[0]), let at = Int64(parts[1]),
          parts[2].hasSuffix(".jpg"), UUID(uuidString: String(parts[2].dropLast(4))) != nil else { return nil }
    let photo = KeptPhoto()
    photo.id = prefix + name
    photo.uri = dir.appendingPathComponent(name).absoluteString
    photo.at = Double(at)
    return photo
  }

  static func file(_ id: String) -> URL? {
    guard id.hasPrefix(prefix), let photo = picture(String(id.dropFirst(prefix.count))) else { return nil }
    return URL(string: photo.uri)
  }

  static func keep(_ source: String, _ owner: String, _ at: Double) throws {
    let fm = FileManager.default
    var dir = try folder(owner)
    guard let url = URL(string: source), url.isFileURL, at.isFinite, at > 0, at < 1e15,
          url.resolvingSymlinksInPath().path.hasPrefix(fm.urls(for: .cachesDirectory, in: .userDomainMask)[0].resolvingSymlinksInPath().path + "/")
    else { throw fail("file") }
    try fm.createDirectory(at: dir, withIntermediateDirectories: true)
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    try dir.setResourceValues(values)
    let name = "\(dir.lastPathComponent)_\(Int64(at))_\(UUID().uuidString).jpg"
    try fm.moveItem(at: url, to: dir.appendingPathComponent(name))
  }

  static func list(_ owner: String, _ start: Double) throws -> [KeptPhoto] {
    let fm = FileManager.default
    let mine = try folder(owner)
    guard fm.fileExists(atPath: root.path) else { return [] }
    var result: [KeptPhoto] = []
    for dir in try fm.contentsOfDirectory(at: root, includingPropertiesForKeys: nil) {
      guard UUID(uuidString: dir.lastPathComponent) != nil else { continue }
      for name in try fm.contentsOfDirectory(atPath: dir.path) {
        guard name.hasPrefix(dir.lastPathComponent + "_"), let p = picture(name) else { continue }
        if p.at < start { try? fm.removeItem(at: dir.appendingPathComponent(name)) }
        else if dir.lastPathComponent == mine.lastPathComponent { result.append(p) }
      }
    }
    return result
  }

  static func describe(_ url: URL) -> Described? {
    guard let image = CGImageSourceCreateWithURL(url as CFURL, nil),
          let props = CGImageSourceCopyPropertiesAtIndex(image, 0, nil) as? [CFString: Any] else { return nil }
    let d = Described()
    d.ext = "jpg"
    d.w = props[kCGImagePropertyPixelWidth] as? Int ?? 0
    d.h = props[kCGImagePropertyPixelHeight] as? Int ?? 0
    d.bytes = (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize).map(Double.init)
    return d
  }
}

struct Described: Record {
  @Field var ext: String = ""
  @Field var seconds: Double = 0
  @Field var w: Int = 0
  @Field var h: Int = 0
  @Field var bytes: Double? = nil
  @Field var name: String? = nil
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
  @Field var fallback: String? = nil // why the module's own encode gave way to a preset (`encode`'s code)
}

/// What the phone's judge makes of one item (`score`), for the first reel's pick (src/lib/rules.ts pickBest). Read from
/// a small picture (`preview`), downloaded from iCloud when the phone has none: an item that still has none (offline)
/// has no aesthetic, utility, faces or labels.
struct Score: Record {
  @Field var id: String = ""
  @Field var aesthetic: Double? = nil // -1 (least) to 1 (most): Vision's overallScore, before iOS 18 `estimate`'s stand-in
  @Field var utility: Bool? = nil // Vision: a receipt, a document, a whiteboard... (iOS 18 and later)
  @Field var faces: Int? = nil // faces at least 8% of the picture's height
  @Field var favorite: Bool = false
  @Field var burst: Bool = false
  @Field var screen: Bool = false // a screenshot or a screen recording
  @Field var live: Bool = false
  @Field var slomo: Bool = false
  @Field var seconds: Double = 0
  @Field var labels: [String] = [] // Vision's scene labels at 30% or more, surest first (VNClassifyImageRequest)
  @Field var colors: [String] = [] // the strong colours that fill 6% of the picture or more, most first (`colors`)
}

/// A small JPEG of one item (`previews`), for the server's look at the week (supabase/functions/judge).
struct Preview: Record {
  @Field var id: String = ""
  @Field var jpeg: String = "" // base64
}

/// The background upload spike's shared state: whether PhotoKit calls the extension, the app's two switches, and each
/// other key's JSON as written (extensions/PhotosUpload/PhotosUpload.swift says who writes which).
struct SyncStatus: Record {
  @Field var enabled: Bool = false
  @Field var on: Bool = false
  @Field var cellular: Bool = false
  @Field var slots: String? = nil
  @Field var used: String? = nil
  @Field var ledger: String? = nil
  @Field var log: String? = nil
}

public class RushesPhotosModule: Module {
  public func definition() -> ModuleDefinition {
    Name("RushesPhotos")

    AsyncFunction("keepPicture") { (uri: String, owner: String, taken: Double) in
      try CameraRoll.keep(uri, owner, taken)
    }
    AsyncFunction("keptPictures") { (owner: String, start: Double) -> [KeptPhoto] in
      try CameraRoll.list(owner, start)
    }
    AsyncFunction("clearPictures") { (owner: String) in
      let dir = try CameraRoll.folder(owner)
      if FileManager.default.fileExists(atPath: dir.path) { try FileManager.default.removeItem(at: dir) }
    }

    AsyncFunction("copyCrewCode") { (code: String) in
      UIPasteboard.general.string = code
    }.runOnQueue(.main)

    AsyncFunction("currentIcon") { () -> String? in
      return UIApplication.shared.alternateIconName
    }.runOnQueue(.main)

    AsyncFunction("changeIcon") { (name: String?, promise: Promise) in
      guard UIApplication.shared.supportsAlternateIcons else { return promise.reject("icon", "Alternate icons unavailable") }
      UIApplication.shared.setAlternateIconName(name) { error in
        if let error { promise.reject("icon", error.localizedDescription) } else { promise.resolve(nil) }
      }
    }.runOnQueue(.main)

    // Render only the chosen window, with no audio, location, or other source metadata.
    AsyncFunction("motionShot") { (id: String, second: Double, bounce: Bool) async throws -> String in
      guard let asset = find(id), asset.mediaType == .video else { throw fail("gone") }
      let stall = Stall(ms: 60000)
      defer { stall.stop() }
      let session = try await exportSession(asset, preset: AVAssetExportPresetMediumQuality, network: true, stall: stall)
      let url = try cacheFile("mp4")
      do {
        try await renderMotion(session.asset, center: second, bounce: bounce, url: url)
        return url.absoluteString
      } catch {
        try? FileManager.default.removeItem(at: url)
        throw error
      }
    }


    // "1.0.0 (12)": the version and build this phone runs, for the phone's report.
    Constant("app") { () -> String in
      let info = Bundle.main.infoDictionary ?? [:]
      return "\(info["CFBundleShortVersionString"] as? String ?? "?") (\(info["CFBundleVersion"] as? String ?? "?"))"
    }

    // A TestFlight build: its App Store receipt is a sandbox one. A build in App Review has one too, so the app also
    // asks for a build flag before it shows beta-tester tools (ReelPage TESTER).
    Function("isTestFlight") { () -> Bool in
      Bundle.main.appStoreReceiptURL?.lastPathComponent == "sandboxReceipt"
    }

    // iOS mutes haptics while the microphone records unless the audio session allows them: the camera's slide-to-lock
    // ticks mid-clip, so it calls this first. A session flag, kept across the camera's own category changes.
    Function("allowHapticsWhileRecording") {
      try? AVAudioSession.sharedInstance().setAllowHapticsAndSystemSoundsDuringRecording(true)
    }

    // Where the system tab bar's buttons are on screen, left to right, each [x, y, width, height] in pt: the tutorial
    // lights one up, and a native tab bar can't be measured from JavaScript. Found by class name (UITabBarButton before
    // iOS 26, _UITabButton after), so the app checks it got one per tab and works the places out itself if not.
    AsyncFunction("tabFrames") { () -> [[Double]] in
      // Every window: the key one may be an overlay's (a dev build's warning banner), not the app's.
      let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows)
      var frames: [CGRect] = []
      func walk(_ view: UIView, inBar: Bool) {
        if view.isHidden || view.alpha == 0 { return }
        let name = String(describing: type(of: view))
        if inBar, name.contains("TabButton") || name.contains("TabBarButton") {
          frames.append(view.convert(view.bounds, to: nil))
          return
        }
        for sub in view.subviews { walk(sub, inBar: inBar || view is UITabBar) }
      }
      for window in windows { walk(window, inBar: false) }
      // Liquid Glass draws the buttons twice (once inside the selection's lens): one per place.
      var seen = Set<Int>()
      return frames.sorted { $0.minX < $1.minX }
        .filter { $0.width > 0 && seen.insert(Int($0.midX.rounded())).inserted }
        .map { [Double($0.minX), Double($0.minY), Double($0.width), Double($0.height)] }
    }.runOnQueue(.main)

    // The original as Photos keeps it, without the network: its type, length, pixel size, bytes and the name of the
    // file it was saved from. Null when gone.
    Function("describe") { (id: String) -> Described? in
      if let url = CameraRoll.file(id) { return CameraRoll.describe(url) }
      guard let asset = find(id) else { return nil }
      let resources = PHAssetResource.assetResources(for: asset)
      let original = resources.first { $0.type == .video || $0.type == .photo } ?? resources.first
      let d = Described() // a Record's @Field is a reference, so a let can be filled in
      d.ext = original.flatMap { UTType($0.uniformTypeIdentifier)?.preferredFilenameExtension } ?? ""
      d.seconds = asset.duration
      d.w = asset.pixelWidth
      d.h = asset.pixelHeight
      d.bytes = original.flatMap(size)
      d.name = original?.originalFilename
      return d
    }

    // The clip exported with the first of `presets` it can take, never over `maxBytes`: AVFoundation ends the file
    // there, so a clip too long for its preset comes back shorter rather than not at all. A first entry such as
    // "RushesHEVC1280x720@2500" (src/lib/rules.ts LONG_CLIP_KBPS) asks for the clip encoded here at that size and bit
    // rate (`encode`); when that cannot be done, the presets after it go as before and `fallback` says why.
    AsyncFunction("exportVideo") { (id: String, presets: [String], maxBytes: Double, network: Bool, stallMs: Double) async throws -> Fetched in
      let started = Date()
      guard let asset = find(id) else { throw fail("gone") }
      let stall = Stall(ms: stallMs)
      defer { stall.stop() }
      let own = presets.first.flatMap(Encoding.init)
      let named = own == nil ? presets : Array(presets.dropFirst())
      // Photos hands a session over once the clip is on the phone. Its asset says which presets fit (HEVC needs a
      // source the encoder takes); when the first does not, Photos is asked again, now without a download.
      var session = try await exportSession(asset, preset: named.first ?? AVAssetExportPresetHighestQuality, network: network, stall: stall)
      var fallback: String?
      if let own {
        let url = try cacheFile("mov")
        do {
          try await encode(session, own, to: url, maxBytes: maxBytes, stall: stall)
          return await fetched(url, preset: presets[0], started: started, cloud: stall.downloaded)
        } catch {
          try? FileManager.default.removeItem(at: url)
          // The clip is on the phone by now, so a stall here is the encode's own: not 'slow' (which the phone files as
          // iCloud, and stops downloading for the rest of the make). The presets get their own stallMs.
          fallback = stall.fired ? "encode:slow" : (error as? Exception)?.code ?? "encode:\(codes(error))"
        }
      }
      var chosen: String?
      for preset in named {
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
        throw fail("export:\(codes(export.error))")
      }
      return await fetched(url, preset: preset, started: started, cloud: stall.downloaded, fallback: fallback)
    }

    // The background upload spike (extensions/PhotosUpload, built in only with RUSHES_BG_SYNC=1): the app's side of the
    // App Group it shares with the extension. Null in a build without the extension.
    Function("syncStatus") { () -> SyncStatus? in
      guard let d = syncDefaults() else { return nil }
      let s = SyncStatus()
      if #available(iOS 27, *) { s.enabled = PHPhotoLibrary.shared().uploadJobExtensionEnabled }
      s.on = d.bool(forKey: "sync.on")
      s.cellular = d.bool(forKey: "sync.cellular")
      let json = { (key: String) in d.data(forKey: key).flatMap { String(data: $0, encoding: .utf8) } }
      s.slots = json("sync.slots")
      s.used = json("sync.used")
      s.ledger = json("sync.ledger")
      s.log = json("sync.log")
      return s
    }

    // Turns the extension on (no cellular unless asked: PhotoKit then waits for Wi-Fi) or off. Null when done, else why
    // not: none (no extension in this build), ios (before iOS 27), access (not Full Access to Photos), photos:<n>.
    Function("syncSet") { (on: Bool, cellular: Bool) -> String? in
      guard let d = syncDefaults() else { return "none" }
      guard #available(iOS 27, *) else { return on ? "ios" : nil }
      let library = PHPhotoLibrary.shared()
      do {
        if on {
          guard PHPhotoLibrary.authorizationStatus(for: .readWrite) == .authorized else { return "access" }
          let options = PHAssetResourceUploadJobOptions()
          options.preventsExpensiveNetworkAccess = !cellular
          if library.uploadJobExtensionEnabled { try library.setUploadJobExtensionOptions(options) }
          else { try library.enableUploadJobExtension(with: options) }
        } else if library.uploadJobExtensionEnabled {
          try library.disableUploadJobExtension()
        }
      } catch {
        return "photos:\(codes(error))"
      }
      d.set(cellular, forKey: "sync.cellular")
      d.set(on, forKey: "sync.on")
      return nil
    }

    // Replaces the extension's slots: JSON [{id, url, until (seconds since 1970)}].
    Function("syncSlots") { (json: String) in
      syncDefaults()?.set(Data(json.utf8), forKey: "sync.slots")
    }

    // Each item judged from a small picture (`preview`): a few at a time off the main thread. The ones no longer in
    // Photos, or with no picture to be had, are left out of `previews`; `score` keeps them with only what PhotoKit says.
    // Cancelled, what has not started yet is skipped.
    AsyncFunction("score") { (ids: [String]) async -> [Score] in
      await each(ids, judge)
    }

    // A JPEG of about `px` on the long side for each item, from the same picture `score` judged.
    AsyncFunction("previews") { (ids: [String], px: Double) async -> [Preview] in
      await each(ids) { id, asset in
        guard let image = preview(asset, CGFloat(px)), let data = UIImage(cgImage: image).jpegData(compressionQuality: 0.6) else { return nil }
        let p = Preview()
        p.id = id
        p.jpeg = data.base64EncodedString()
        return p
      }
    }

    // Faces in a picture file: an entry's photo before it is sent (src/components/home/still.ts), which may have none.
    // Lower than `judge`'s 8% on purpose: a face in the background still counts there. Read the right way up, by the
    // file's own orientation. Vision's face request looks for human faces: hands, backs and shadows have none.
    // ponytail: a pet's face may now and then read as one (the design lets pets in); the judge's own check then never sees it.
    AsyncFunction("faces") { (uri: String, minHeight: Double?) async throws -> Int in
      guard let url = URL(string: uri), url.isFileURL, let source = CGImageSourceCreateWithURL(url as CFURL, nil) else { throw fail("file") }
      let props = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
      let orientation = (props?[kCGImagePropertyOrientation] as? UInt32).flatMap { CGImagePropertyOrientation(rawValue: $0) } ?? .up
      let faces = VNDetectFaceRectanglesRequest()
      try VNImageRequestHandler(url: url, orientation: orientation, options: [:]).perform([faces])
      return faces.results?.filter { $0.boundingBox.height >= (minHeight ?? 0.04) }.count ?? 0
    }

    // The photo as Photos shows it (edits rendered in), in its own format (HEIC, JPEG, PNG...).
    AsyncFunction("fetchPhoto") { (id: String, network: Bool, stallMs: Double) async throws -> Fetched in
      let started = Date()
      if let source = CameraRoll.file(id) {
        guard let d = CameraRoll.describe(source), let bytes = d.bytes else { throw fail("gone") }
        // Entry and reel clients delete the returned copy when finished.
        let url = try cacheFile(d.ext)
        try FileManager.default.copyItem(at: source, to: url)
        let result = Fetched()
        result.uri = url.absoluteString
        result.ext = d.ext
        result.bytes = bytes
        result.w = d.w
        result.h = d.h
        result.ms = Date().timeIntervalSince(started) * 1000
        return result
      }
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

// ---------- the first reel's judge ----------

/// Shared by every `score` call, so a few hundred items never run more than this many at once.
private let judging: OperationQueue = {
  let q = OperationQueue()
  q.name = "rushes.score"
  q.maxConcurrentOperationCount = 3
  q.qualityOfService = .utility
  return q
}()

private enum Picture {
  case library(PHAsset)
  case camera(URL)
}

private func each<T>(_ ids: [String], _ work: @escaping (String, Picture) -> T?) async -> [T] {
  let local = ids.filter { !$0.hasPrefix(CameraRoll.prefix) }.map { $0.hasPrefix("ph://") ? String($0.dropFirst(5)) : $0 }
  var assets: [String: PHAsset] = [:]
  if !local.isEmpty {
    PHAsset.fetchAssets(withLocalIdentifiers: local, options: nil).enumerateObjects { a, _, _ in assets[a.localIdentifier] = a }
  }
  let items = ids.compactMap { id -> (String, Picture)? in
    if let url = CameraRoll.file(id) { return (id, .camera(url)) }
    let key = id.hasPrefix("ph://") ? String(id.dropFirst(5)) : id
    return assets[key].map { (id, .library($0)) }
  }
  let out = Results<T>(items.count)
  let ops = items.enumerated().map { n, item in
    BlockOperation { autoreleasepool { out.set(n, work(item.0, item.1)) } }
  }
  await withTaskCancellationHandler {
    await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
      // Runs once every item is judged or, cancelled, dropped (a cancelled operation counts as finished).
      let end = BlockOperation { done.resume() }
      ops.forEach(end.addDependency)
      judging.addOperations(ops + [end], waitUntilFinished: false)
    }
  } onCancel: {
    ops.forEach { $0.cancel() }
  }
  return out.all
}

private final class Results<T>: @unchecked Sendable {
  private let lock = NSLock()
  private var list: [T?]

  init(_ n: Int) {
    list = Array(repeating: nil, count: n)
  }

  func set(_ n: Int, _ s: T?) {
    lock.withLock { list[n] = s }
  }

  var all: [T] { lock.withLock { list.compactMap { $0 } } }
}

private func judge(_ id: String, _ picture: Picture) -> Score? {
  let s = Score()
  s.id = id
  if case .library(let asset) = picture {
    s.favorite = asset.isFavorite
    s.burst = asset.burstIdentifier != nil
    s.screen = asset.mediaSubtypes.contains(.photoScreenshot) || asset.mediaSubtypes.contains(.videoScreenRecording)
    s.live = asset.mediaSubtypes.contains(.photoLive)
    s.slomo = asset.mediaSubtypes.contains(.videoHighFrameRate)
    s.seconds = asset.duration
  }
  guard let image = preview(picture, 320) else { return s }
  let faces = VNDetectFaceRectanglesRequest()
  let scene = VNClassifyImageRequest()
  var requests: [VNRequest] = [faces, scene]
  if #available(iOS 18, *) { requests.append(VNCalculateImageAestheticsScoresRequest()) }
  // A request that fails leaves its results empty; the others still have theirs.
  try? VNImageRequestHandler(cgImage: image, options: [:]).perform(requests)
  s.faces = faces.results?.filter { $0.boundingBox.height >= 0.08 }.count
  s.labels = (scene.results ?? []).filter { $0.confidence >= 0.3 }.sorted { $0.confidence > $1.confidence }.prefix(8).map(\.identifier)
  s.colors = colors(image)
  if #available(iOS 18, *), let o = (requests.last as? VNCalculateImageAestheticsScoresRequest)?.results?.first {
    s.aesthetic = Double(o.overallScore)
    s.utility = o.isUtility
  } else {
    s.aesthetic = estimate(image)
  }
  return s
}

/// The picture an item is judged by, about `px` on the long side: a clip's middle frame when the clip is on the phone
/// (its first frame is often the dullest moment), else the thumbnail Photos keeps (a clip's poster frame), downloaded
/// from iCloud when the phone has none. Nil when there is none to be had (offline). Called on `judging`, never the
/// main thread: both requests wait.
private func preview(_ picture: Picture, _ px: CGFloat) -> CGImage? {
  if case .camera(let url) = picture {
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
    return CGImageSourceCreateThumbnailAtIndex(source, 0, [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: Int(px)
    ] as CFDictionary)
  }
  guard case .library(let asset) = picture else { return nil }
  if asset.mediaType == .video, let frame = middle(asset, px) { return frame }
  let options = PHImageRequestOptions()
  options.isSynchronous = true
  options.deliveryMode = .fastFormat
  options.resizeMode = .fast
  options.isNetworkAccessAllowed = true
  options.version = .current
  var got: CGImage?
  PHImageManager.default().requestImage(for: asset, targetSize: CGSize(width: px, height: px), contentMode: .aspectFit, options: options) { image, _ in
    got = image?.cgImage
  }
  return got
}

/// The middle frame of a clip that is on the phone; nil for one only in iCloud (not downloaded for this).
private func middle(_ asset: PHAsset, _ px: CGFloat) -> CGImage? {
  let options = PHVideoRequestOptions()
  options.isNetworkAccessAllowed = false
  options.version = .current
  options.deliveryMode = .fastFormat
  let ready = DispatchSemaphore(value: 0)
  var video: AVAsset?
  PHImageManager.default().requestAVAsset(forVideo: asset, options: options) { got, _, _ in
    video = got
    ready.signal()
  }
  ready.wait()
  guard let video else { return nil }
  let frames = AVAssetImageGenerator(asset: video)
  frames.appliesPreferredTrackTransform = true
  frames.maximumSize = CGSize(width: px, height: px)
  frames.requestedTimeToleranceBefore = CMTime(seconds: 1, preferredTimescale: 600)
  frames.requestedTimeToleranceAfter = CMTime(seconds: 1, preferredTimescale: 600)
  return try? frames.copyCGImage(at: CMTime(seconds: asset.duration / 2, preferredTimescale: 600), actualTime: nil)
}

/// The strong colours in a picture, for the day's shots ("something red"): each named colour that fills COLOR_SHARE of
/// a 32x32 copy or more with pixels saturated and bright enough to be called that colour, most first.
/// ponytail: fixed hue bands and thresholds, set by eye on a few photos; tune COLOR_SHARE if shots check too easily.
private let COLOR_SHARE = 0.06
private func colors(_ image: CGImage) -> [String] {
  let n = 32
  var px = [UInt8](repeating: 0, count: n * n * 4)
  let drawn = px.withUnsafeMutableBytes { buf -> Bool in
    guard let ctx = CGContext(data: buf.baseAddress, width: n, height: n, bitsPerComponent: 8, bytesPerRow: n * 4, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return false }
    ctx.interpolationQuality = .medium
    ctx.draw(image, in: CGRect(x: 0, y: 0, width: n, height: n))
    return true
  }
  guard drawn else { return [] }
  var counts: [String: Int] = [:]
  for i in 0..<(n * n) {
    let r = Double(px[i * 4]) / 255, g = Double(px[i * 4 + 1]) / 255, b = Double(px[i * 4 + 2]) / 255
    let hi = max(r, g, b), lo = min(r, g, b), d = hi - lo
    guard hi >= 0.3, d / hi >= 0.45 else { continue } // too dark or too grey to name
    var h = hi == r ? (g - b) / d : hi == g ? 2 + (b - r) / d : 4 + (r - g) / d
    h = (h * 60 + 360).truncatingRemainder(dividingBy: 360)
    let name = h < 15 || h >= 345 ? "red" : h < 40 ? "orange" : h < 70 ? "yellow" : h < 165 ? "green" : h < 260 ? "blue" : h < 300 ? "purple" : "pink"
    counts[name, default: 0] += 1
  }
  let need = Int(Double(n * n) * COLOR_SHARE)
  return counts.filter { $0.value >= need }.sorted { $0.value > $1.value }.map(\.key)
}

/// Before iOS 18 Vision has no aesthetics score: a stand-in from a 64x64 grey copy, sharp and well exposed near 1,
/// blurred, black or blown out near -1. ponytail: two numbers, untuned against Vision's score; calibrate on old phones
/// if they turn out to matter.
private func estimate(_ image: CGImage) -> Double? {
  let n = 64
  var px = [UInt8](repeating: 0, count: n * n)
  let drawn = px.withUnsafeMutableBytes { buf -> Bool in
    guard let ctx = CGContext(data: buf.baseAddress, width: n, height: n, bitsPerComponent: 8, bytesPerRow: n, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return false }
    ctx.interpolationQuality = .medium
    ctx.draw(image, in: CGRect(x: 0, y: 0, width: n, height: n))
    return true
  }
  guard drawn else { return nil }
  var sum = 0
  var edges = 0
  for y in 0..<n {
    for x in 0..<n {
      let p = Int(px[y * n + x])
      sum += p
      if x + 1 < n { edges += abs(p - Int(px[y * n + x + 1])) }
      if y + 1 < n { edges += abs(p - Int(px[(y + 1) * n + x])) }
    }
  }
  let mean = Double(sum) / Double(n * n * 255)
  let sharp = min(1, Double(edges) / Double(2 * n * (n - 1) * 255) / 0.06)
  let exposed = max(0, 1 - abs(mean - 0.45) / 0.45)
  return (sharp * 0.7 + exposed * 0.3) * 2 - 1
}

/// What make.ts gets for a clip written to `url`.
private func fetched(_ url: URL, preset: String, started: Date, cloud: Bool, fallback: String? = nil) async -> Fetched {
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
  result.cloud = cloud
  result.fallback = fallback
  return result
}

/// "RushesHEVC1280x720@2500": HEVC that fits inside 1280x720 either way round, at 2,500 kbit/s.
struct Encoding {
  let long: Int
  let short: Int
  let kbps: Int

  init?(_ name: String) {
    let p = name.dropFirst("RushesHEVC".count).split(whereSeparator: { $0 == "x" || $0 == "@" }).compactMap { Int($0) }
    guard name.hasPrefix("RushesHEVC"), p.count == 3, p.allSatisfy({ $0 > 0 }) else { return nil }
    long = max(p[0], p[1])
    short = min(p[0], p[1])
    kbps = p[2]
  }
}

private let soundBitRate = 128_000

/// The clip Photos' session would export (slow motion and a trim rendered in), encoded here instead as HEVC inside `e`'s
/// size at its bit rate, 30 frames a second, in SDR (HDR tone-mapped as the H.264 presets do), with 128 kbit/s AAC
/// sound. Every 720p preset writes 7-11 Mbit/s and none takes a bit rate: on a Mac a 116 s 1080p HDR 60 fps clip came
/// out 160 MB from the 1280x720 preset and 38 MB from this at 2,500 kbit/s. Throws, so the presets go instead, when
/// Photos renders the clip through a video composition of its own (Cinematic focus, a filter), when it would not fit
/// `maxBytes` at this rate (a preset ends the file at the limit instead), and when the reading or writing fails or stalls.
private func encode(_ session: AVAssetExportSession, _ e: Encoding, to url: URL, maxBytes: Double, stall: Stall) async throws {
  guard session.videoComposition == nil else { throw fail("encode:composition") }
  let asset = session.asset
  let video = try await enabled(asset, .video)
  let audio = try await enabled(asset, .audio)
  guard let track = video.first else { throw fail("encode:video") }
  let (natural, turn) = try await track.load(.naturalSize, .preferredTransform)
  let duration = try await asset.load(.duration)
  // The part Photos' session would export: its trim when it sets one, else the whole clip.
  let range = session.timeRange.duration.isNumeric ? session.timeRange : CMTimeRange(start: .zero, duration: duration)
  let total = max(0.001, range.duration.seconds)
  // ponytail: the size reckoned from the asked rates, which the encoder kept to within 1% (two clips, three runs each);
  // a file over maxBytes after all is thrown away at the end.
  guard total * Double(e.kbps * 1000 + soundBitRate) / 8 < maxBytes * 0.95 else { throw fail("encode:long") }

  // Upright (a portrait clip is stored on its side, a mirrored one flipped), scaled down to fit (never up), BT.709.
  let shown = CGRect(origin: .zero, size: natural).applying(turn)
  let k = min(1, CGFloat(e.long) / max(shown.width, shown.height), CGFloat(e.short) / min(shown.width, shown.height))
  let size = CGSize(width: (shown.width * k / 2).rounded() * 2, height: (shown.height * k / 2).rounded() * 2)
  let composition = AVMutableVideoComposition()
  composition.renderSize = size
  composition.frameDuration = CMTime(value: 1, timescale: 30)
  composition.colorPrimaries = AVVideoColorPrimaries_ITU_R_709_2
  composition.colorTransferFunction = AVVideoTransferFunction_ITU_R_709_2
  composition.colorYCbCrMatrix = AVVideoYCbCrMatrix_ITU_R_709_2
  let instruction = AVMutableVideoCompositionInstruction()
  instruction.timeRange = CMTimeRange(start: .zero, duration: duration)
  let layer = AVMutableVideoCompositionLayerInstruction(assetTrack: track)
  layer.setTransform(turn.concatenating(CGAffineTransform(translationX: -shown.minX, y: -shown.minY)).concatenating(CGAffineTransform(scaleX: k, y: k)), at: .zero)
  instruction.layerInstructions = [layer]
  composition.instructions = [instruction]

  let reader = try AVAssetReader(asset: asset)
  reader.timeRange = range
  let frames = AVAssetReaderVideoCompositionOutput(videoTracks: video, videoSettings: [
    kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
  ])
  frames.videoComposition = composition
  frames.alwaysCopiesSampleData = false
  let writer = try AVAssetWriter(outputURL: url, fileType: .mov)
  var metadata = session.metadata ?? []
  if metadata.isEmpty { metadata = try await asset.load(.metadata) }
  writer.metadata = metadata // when and where it was taken, which ingest reads
  let picture = AVAssetWriterInput(mediaType: .video, outputSettings: [
    AVVideoCodecKey: AVVideoCodecType.hevc,
    AVVideoWidthKey: Int(size.width),
    AVVideoHeightKey: Int(size.height),
    AVVideoColorPropertiesKey: [
      AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
      AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
      AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2,
    ],
    AVVideoCompressionPropertiesKey: [
      AVVideoAverageBitRateKey: e.kbps * 1000,
      AVVideoExpectedSourceFrameRateKey: 30,
      AVVideoMaxKeyFrameIntervalDurationKey: 2,
    ],
  ])
  picture.metadata = try await track.load(.metadata) // the lens ("... front camera ..."), which the notes use
  var pairs: [(AVAssetWriterInput, AVAssetReaderOutput)] = [(picture, frames)]
  if !audio.isEmpty {
    // All the sound mixed to stereo at 48 kHz, slow motion's ramps as Photos set them.
    let sound = AVAssetReaderAudioMixOutput(audioTracks: audio, audioSettings: [AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 48_000, AVNumberOfChannelsKey: 2])
    sound.audioMix = session.audioMix
    pairs.append((AVAssetWriterInput(mediaType: .audio, outputSettings: [
      AVFormatIDKey: kAudioFormatMPEG4AAC, AVNumberOfChannelsKey: 2, AVSampleRateKey: 48_000, AVEncoderBitRateKey: soundBitRate,
    ]), sound))
  }
  for (input, output) in pairs {
    guard reader.canAdd(output), writer.canAdd(input) else { throw fail("encode:add") }
    reader.add(output)
    writer.add(input)
  }
  guard reader.startReading() else { throw fail("encode:\(codes(reader.error))") }
  guard writer.startWriting() else {
    reader.cancelReading()
    throw fail("encode:\(codes(writer.error))")
  }
  writer.startSession(atSourceTime: range.start)

  // Both inputs are fed on one queue until each has all of its part. A stall cancels the reading, and a writer that
  // failed (iOS stops the encoder when the app is left) asks for nothing more: either ends the wait too.
  let seen = Progress(totalUnitCount: 1000)
  await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
    let feed = Feed(pairs.count, done)
    stall.watch(probe: { Float(seen.fractionCompleted) }, cancel: {
      reader.cancelReading()
      feed.queue.async { feed.stop() }
    })
    for (input, output) in pairs {
      input.requestMediaDataWhenReady(on: feed.queue) {
        while !feed.over, input.isReadyForMoreMediaData {
          guard let sample = output.copyNextSampleBuffer() else {
            input.markAsFinished()
            return feed.finished()
          }
          guard input.append(sample) else { return feed.stop() }
          if output === frames { seen.completedUnitCount = Int64((sample.presentationTimeStamp - range.start).seconds / total * 1000) }
        }
      }
    }
  }
  guard reader.status == .completed, writer.status == .writing else {
    reader.cancelReading()
    if writer.status == .writing { writer.cancelWriting() }
    throw fail("encode:\(codes(writer.error ?? reader.error))")
  }
  await writer.finishWriting()
  guard writer.status == .completed else { throw fail("encode:\(codes(writer.error))") }
  guard fileBytes(url) <= maxBytes else { throw fail("encode:big") }
}

/// The tracks of `type` a player plays and the presets export. A disabled one is an alternate (a Spatial Audio clip
/// keeps a second sound track beside its stereo one), and mixed in it would double the sound.
private func enabled(_ asset: AVAsset, _ type: AVMediaType) async throws -> [AVAssetTrack] {
  var on: [AVAssetTrack] = []
  for t in try await asset.loadTracks(withMediaType: type) where try await t.load(.isEnabled) { on.append(t) }
  return on
}

/// `encode`'s reading and writing, all on `queue` (so unlocked): resumes the wait once every input has had all of its
/// part, or at the first `stop`.
private final class Feed: @unchecked Sendable {
  let queue = DispatchQueue(label: "rushes.encode")
  private var left: Int
  private var done: CheckedContinuation<Void, Never>?

  init(_ left: Int, _ done: CheckedContinuation<Void, Never>) {
    self.left = left
    self.done = done
  }

  var over: Bool { done == nil }

  func finished() {
    left -= 1
    if left == 0 { stop() }
  }

  func stop() {
    done?.resume()
    done = nil
  }
}

/// The App Group named in Info.plist (plugins/with-photos-upload.js puts it there), or nil in a build without it.
private func syncDefaults() -> UserDefaults? {
  (Bundle.main.object(forInfoDictionaryKey: "RushesSyncGroup") as? String).flatMap { UserDefaults(suiteName: $0) }
}

/// An AVFoundation error's code and the one under it, e.g. "-11847:-12915"; "0" for none.
private func codes(_ error: Error?) -> String {
  let e = error as NSError?
  let under = (e?.userInfo[NSUnderlyingErrorKey] as? NSError).map { ":\($0.code)" } ?? ""
  return "\(e?.code ?? 0)\(under)"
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

  /// The step now watched: `cancel` stops it; `probe` (an export's progress) counts as movement when it grows. `fired`
  /// is about this step from here on.
  func watch(probe: (() -> Float)? = nil, cancel: @escaping () -> Void) {
    lock.withLock {
      self.probe = probe
      self.cancel = cancel
      seen = -1
      last = Date()
      didFire = false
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

// The sole track is H.264. Decode the return trip backwards so playback also works on players without reverse seek.
private func renderMotion(_ asset: AVAsset, center: Double, bounce: Bool, url: URL) async throws {
  let length = try await asset.load(.duration).seconds
  guard length.isFinite, length > 0, center.isFinite else { throw fail("duration") }
  let span = min(3, length)
  let start = max(0, min(length - span, center - span / 2))
  let frames = max(1, Int(span * 24))
  let generator = AVAssetImageGenerator(asset: asset)
  generator.appliesPreferredTrackTransform = true
  generator.maximumSize = CGSize(width: 640, height: 640)
  generator.requestedTimeToleranceBefore = CMTime(value: 1, timescale: 30)
  generator.requestedTimeToleranceAfter = CMTime(value: 1, timescale: 30)
  // Request the ordered window in one decode pass. Repeated reverse seeks to the last keyframe
  // made a three-second clip take longer to preview than to watch. Keep the return trip compressed.
  let times = (0..<frames).map { CMTime(seconds: start + Double($0) / 24, preferredTimescale: 600) }
  var pictures = [Int: Data]()
  for await result in generator.images(for: times) {
    switch result {
    case .success(let at, let image, _):
      let index = Int(((at.seconds - start) * 24).rounded())
      guard let bytes = autoreleasepool(invoking: { UIImage(cgImage: image).jpegData(compressionQuality: 0.94) }) else { throw fail("frame") }
      pictures[index] = bytes
    case .failure(_, let error): throw error
    }
  }
  func frame(_ index: Int) throws -> CGImage {
    guard let data = pictures[index], let image = UIImage(data: data)?.cgImage else { throw fail("frame") }
    return image
  }
  let first = try frame(0)
  let w = first.width & ~1, h = first.height & ~1
  let writer = try AVAssetWriter(outputURL: url, fileType: .mp4)
  let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
    AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: w, AVVideoHeightKey: h,
    AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: 1_800_000]
  ])
  let adapter = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
    kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
    kCVPixelBufferWidthKey as String: w, kCVPixelBufferHeightKey as String: h
  ])
  guard writer.canAdd(input) else { throw fail("encode") }
  writer.add(input)
  guard writer.startWriting() else { throw fail("encode") }
  writer.startSession(atSourceTime: .zero)
  defer { if writer.status == .writing { writer.cancelWriting() } }
  let count = bounce && frames > 2 ? frames * 2 - 2 : frames
  for n in 0..<count {
    let image = n == 0 ? first : try frame(n < frames ? n : 2 * frames - 2 - n)
    let deadline = Date().addingTimeInterval(8)
    while !input.isReadyForMoreMediaData {
      guard writer.status == .writing, Date() < deadline else { throw fail("encode") }
      try await Task.sleep(nanoseconds: 5_000_000)
    }
    var buffer: CVPixelBuffer?
    guard let pool = adapter.pixelBufferPool,
          CVPixelBufferPoolCreatePixelBuffer(nil, pool, &buffer) == kCVReturnSuccess, let pixel = buffer else { throw fail("buffer") }
    CVPixelBufferLockBaseAddress(pixel, [])
    let context = CGContext(data: CVPixelBufferGetBaseAddress(pixel), width: w, height: h, bitsPerComponent: 8,
      bytesPerRow: CVPixelBufferGetBytesPerRow(pixel), space: CGColorSpaceCreateDeviceRGB(),
      bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)
    context?.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
    CVPixelBufferUnlockBaseAddress(pixel, [])
    guard context != nil, adapter.append(pixel, withPresentationTime: CMTime(value: Int64(n), timescale: 24)) else { throw fail("encode") }
  }
  writer.endSession(atSourceTime: CMTime(value: Int64(count), timescale: 24))
  input.markAsFinished()
  await writer.finishWriting()
  guard writer.status == .completed else { throw fail("encode") }
}
