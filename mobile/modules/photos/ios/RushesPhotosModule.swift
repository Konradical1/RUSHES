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
  @Field var fallback: String? = nil // why the module's own encode gave way to a preset (`encode`'s code)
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
