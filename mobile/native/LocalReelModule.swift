// The LocalReel module (src/lib/localreel.ts is its JS side): makes a reel on the phone with the LocalReel package
// (../localreel, linked to the app target by plugins/with-local-reel.js; this file is an inline module, app.config.js).
// 'phone': the phone writes the story. 'words': the package's words request (only words about the picks) goes to the app
// as a 'words' event, the app sends it up, and answers with story(). No photo or video leaves the phone here: the only
// network call of a make is each spoken line's text to our voice relay (opts.voiceUrl), and NetGuard lets nothing else out.
import BackgroundTasks
internal import ExpoModulesCore // as the generated ExpoModulesProvider.swift imports it: one access level per app target
import LocalReel
import UIKit

struct ReelPick: Record {
  @Field var uri: String = ""
  @Field var taken: Double = 0 // epoch ms of the photo or video itself
}

struct ReelOpts: Record {
  @Field var owner: String = ""
  @Field var voiceUrl: String = ""
  @Field var token: String = "" // the user's session token: the relay counts each user's voice
  @Field var apikey: String = ""
}

// @unchecked: every make's state below is read and written under `lock`.
class LocalReelModule: Module, @unchecked Sendable {
  private let lock = NSLock()
  private var makes: [String: Task<ReelResult, Error>] = [:]
  // every make from its first line to its last (its picks still copying too): the clean-up below leaves their folders alone
  private var live: Set<String> = []
  private var waiting: [String: CheckedContinuation<String?, Never>] = [:]

  func definition() -> ModuleDefinition {
    Name("LocalReel")
    Events("stage", "words")

    // nil: this phone can make reels (iOS 26, the engine and the store engine root in this build); else why not, in plain words.
    Function("supported") { () -> String? in
      reelSupport()
    }

    AsyncFunction("make") { (id: String, files: [ReelPick], genre: String, way: String, opts: ReelOpts) async throws -> [String: String] in
      try await self.make(id, files, genre, way, opts)
    }

    Function("story") { (id: String, json: String?) in
      self.answer(id, json)
    }

    Function("cancel") { (id: String) in
      self.cancel(id)
    }
  }

  private func make(_ id: String, _ files: [ReelPick], _ genre: String, _ way: String, _ opts: ReelOpts) async throws -> [String: String] {
    if let why = reelSupport() { throw fail(why) }
    let fm = FileManager.default
    let base = fm.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("localreel", isDirectory: true)
    let work = base.appendingPathComponent(id, isDirectory: true)
    // A make that died with the app (killed, crashed) left its copies here: gone before the next one.
    let running = lock.withLock { live.insert(id); return live }
    defer { lock.withLock { _ = live.remove(id) } }
    for old in (try? fm.contentsOfDirectory(at: base, includingPropertiesForKeys: nil)) ?? [] where !running.contains(old.lastPathComponent) {
      try? fm.removeItem(at: old)
    }

    let picks: [URL]
    do {
      picks = try copy(files, into: work.appendingPathComponent("in", isDirectory: true))
    } catch {
      try? fm.removeItem(at: work)
      throw fail("the picks could not be read (\(error.localizedDescription))")
    }
    var voice: VoiceRelay?
    if let url = URL(string: opts.voiceUrl), url.host != nil, !opts.token.isEmpty {
      voice = VoiceRelay(url: url, headers: ["Authorization": "Bearer \(opts.token)", "apikey": opts.apikey])
    }
    let request = ReelRequest(
      files: picks, genre: genre, way: way, owner: opts.owner, root: appEngineRoot!, work: work, voice: voice,
      story: way == "words" ? { @Sendable words in await self.ask(id, words) } : nil)

    let alive = await KeepAlive.begin { self.cancel(id) }
    let task = Task {
      try await makeReel(request) { stage, fraction in
        var body: [String: Any?] = ["id": id, "stage": stage]
        if let fraction { body["fraction"] = fraction }
        self.sendEvent("stage", body)
        Task { @MainActor in alive.update(stage, fraction) }
      }
    }
    lock.withLock { makes[id] = task }
    let result = await task.result
    lock.withLock { makes[id] = nil }
    await alive.end(success: (try? result.get()) != nil)

    switch result {
    case .success(let made):
      // The reel and its poster stay for the app to move; the copies and everything else go.
      let keep = [made.reel.lastPathComponent, made.poster.lastPathComponent]
      for f in (try? fm.contentsOfDirectory(at: work, includingPropertiesForKeys: nil)) ?? [] where !keep.contains(f.lastPathComponent) {
        try? fm.removeItem(at: f)
      }
      return ["reel": made.reel.absoluteString, "poster": made.poster.absoluteString, "report": String(decoding: made.report, as: UTF8.self)]
    case .failure(let error):
      try? fm.removeItem(at: work)
      // a voice that could not be had (no session, the day's cap, a 401, no connection) comes in the words the app shows as they are
      throw fail(task.isCancelled ? "canceled" : "\(error)")
    }
  }

  /// Copies of the picks in the make's own folder: make.ts empties the shared rushes-send folder before a make on our
  /// computer, and the maker dates a file with no date of its own (a re-encoded video) by its modification time, so each
  /// copy gets the time its photo or video was taken. Copies on APFS are clones: no time, no space.
  private func copy(_ files: [ReelPick], into dir: URL) throws -> [URL] {
    let fm = FileManager.default
    try fm.createDirectory(at: dir, withIntermediateDirectories: true)
    return try files.enumerated().map { i, f in
      guard let src = URL(string: f.uri), src.isFileURL else { throw fail("not a file: \(f.uri)") }
      // Numbered names: a photo and a video with the same name would be read as one Live Photo.
      let dst = dir.appendingPathComponent(String(format: "%02d", i + 1)).appendingPathExtension(src.pathExtension.lowercased())
      try fm.copyItem(at: src, to: dst)
      if f.taken > 0 { try fm.setAttributes([.modificationDate: Date(timeIntervalSince1970: f.taken / 1000)], ofItemAtPath: dst.path) }
      return dst
    }
  }

  /// 'words': hands the words request to the app and waits for its story() answer; nil after 2 minutes of silence or a cancel
  /// (then the phone writes the story).
  private func ask(_ id: String, _ request: Data) async -> Data? {
    let json = await withTaskCancellationHandler {
      await withCheckedContinuation { (c: CheckedContinuation<String?, Never>) in
        lock.withLock { waiting[id] = c }
        if Task.isCancelled { return answer(id, nil) }
        sendEvent("words", ["id": id, "request": String(decoding: request, as: UTF8.self)])
        DispatchQueue.global().asyncAfter(deadline: .now() + 120) { self.answer(id, nil) }
      }
    } onCancel: {
      answer(id, nil)
    }
    return json.map { Data($0.utf8) }
  }

  private func answer(_ id: String, _ json: String?) {
    lock.withLock { waiting.removeValue(forKey: id) }?.resume(returning: json)
  }

  private func cancel(_ id: String) {
    lock.withLock { makes[id] }?.cancel()
  }

  private func fail(_ why: String) -> Exception {
    Exception(name: "LocalReelError", description: why, code: "ERR_LOCAL_REEL")
  }
}

/// While a make runs: the screen kept awake (as it was put back after), a BGContinuedProcessingTask (iOS 26: the make's
/// progress in the system's UI, and it goes on through a short app switch), and a plain background task as the floor when
/// the system refuses that (the simulator, a start with no tap behind it). Ported from RUSHES Lab (LabApp.swift KeepAlive).
@MainActor
final class KeepAlive {
  // The maker's stages in order (ReelMaker.make), for the system's progress bar; render and mix move within theirs.
  private static let stages = ["sense", "notes", "finishNotes", "story", "voice", "prepare", "timeline", "renderPlan", "mix", "render"]
  private static var running = 0
  private static var idleWas = false
  private var bgID = UIBackgroundTaskIdentifier.invalid
  private var task: AnyObject? // BGContinuedProcessingTask, iOS 26
  private var ended = false

  static func begin(onExpire: @escaping @MainActor () -> Void) -> KeepAlive {
    let k = KeepAlive()
    if running == 0 { idleWas = UIApplication.shared.isIdleTimerDisabled }
    running += 1
    UIApplication.shared.isIdleTimerDisabled = true
    k.bgID = UIApplication.shared.beginBackgroundTask(withName: "make") {
      MainActor.assumeIsolated { onExpire(); k.endBackground() }
    }
    guard #available(iOS 26, *) else { return k }
    // Info.plist BGTaskSchedulerPermittedIdentifiers has <bundle id>.make.* (plugins/with-local-reel.js).
    let id = "\(Bundle.main.bundleIdentifier ?? "com.konradfischer.rushes").make.\(Int(Date().timeIntervalSince1970 * 1000))"
    BGTaskScheduler.shared.register(forTaskWithIdentifier: id, using: .main) { t in
      MainActor.assumeIsolated {
        guard let t = t as? BGContinuedProcessingTask else { t.setTaskCompleted(success: false); return }
        if k.ended { return t.setTaskCompleted(success: true) } // the make ended before the system started this
        t.progress.totalUnitCount = 100
        t.expirationHandler = { DispatchQueue.main.async { MainActor.assumeIsolated { onExpire() } } }
        k.task = t
      }
    }
    let request = BGContinuedProcessingTaskRequest(identifier: id, title: "Making your reel", subtitle: "RUSHES")
    request.strategy = .fail
    try? BGTaskScheduler.shared.submit(request) // refused: the background task above is the floor
    return k
  }

  func update(_ stage: String, _ fraction: Double?) {
    guard #available(iOS 26, *), let task = task as? BGContinuedProcessingTask, let i = Self.stages.firstIndex(of: stage) else { return }
    task.progress.completedUnitCount = Int64((Double(i) + (fraction ?? 0)) / Double(Self.stages.count) * 100)
  }

  func end(success: Bool) {
    ended = true
    if #available(iOS 26, *) { (task as? BGContinuedProcessingTask)?.setTaskCompleted(success: success) }
    task = nil
    endBackground()
    Self.running -= 1
    if Self.running == 0 { UIApplication.shared.isIdleTimerDisabled = Self.idleWas }
  }

  private func endBackground() {
    if bgID != .invalid { UIApplication.shared.endBackgroundTask(bgID); bgID = .invalid }
  }
}
