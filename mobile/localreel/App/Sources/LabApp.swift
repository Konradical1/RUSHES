import BackgroundTasks
import CoreTransferable
import PhotosUI
import SwiftUI
import UIKit
import UniformTypeIdentifiers

// RUSHES Lab: makes a reel entirely on this device with the LocalReel package. Every package call is in Lab.swift (LabStub.swift in
// the RushesLabStub target). This file: the app, the types Lab.swift speaks, where files live, and the make itself.

@main
struct RushesLabApp: App {
    @State private var model = MakeModel()
    var body: some Scene {
        WindowGroup {
            RootView().environment(model).preferredColorScheme(.dark).tint(.cue)
                .task { await model.launch() }
        }
    }
}

// MARK: - What the adapter (Lab.swift) takes and gives

/// The four choices of a make. Stored in UserDefaults under these keys, so launch arguments (`-genre roast`) set them too.
struct MakeSettings: Codable, Equatable {
    var genre = "recap"   // recap | roast
    var notes = "auto"    // auto (the package's default set-up for this device) | labels | apple | llama | gemma
    var writer = "auto"   // auto | bank | apple | llama
    var voice = "auto"    // auto | fish | offline (the stand-in; roast only)

    static func load() -> MakeSettings {
        let d = UserDefaults.standard
        var s = MakeSettings()
        s.genre = d.string(forKey: "genre") ?? s.genre
        s.notes = d.string(forKey: "notes") ?? s.notes
        s.writer = d.string(forKey: "writer") ?? s.writer
        s.voice = d.string(forKey: "voice") ?? s.voice
        return s
    }
    func save() {
        let d = UserDefaults.standard
        d.set(genre, forKey: "genre"); d.set(notes, forKey: "notes"); d.set(writer, forKey: "writer"); d.set(voice, forKey: "voice")
    }
    var voiced: Bool { genre != "recap" }
    /// ReelMaker's stage names, in order (voice runs for every genre: a recap's takes no time).
    var stages: [String] { ["sense", "notes", "finishNotes", "story", "voice", "prepare", "timeline", "renderPlan", "mix", "render"] }
}

struct LabJob {
    var files: [URL]
    var settings: MakeSettings
    /// This make's folder: reel.mp4 goes here, scratch in work/.
    var folder: URL
    var cache: URL
    var engineRoot: URL?
    var model: URL?
    var fishKey: String
}

/// One notes or writer call as the adapter saw it (an error here is a refusal or a failure of that model).
struct WriterCall: Codable, Equatable {
    var kind: String
    var seconds: Double
    var error: String?
}

/// How the adapter talks back while a make runs (any thread).
final class LabEvents: @unchecked Sendable {
    let stage: @Sendable (String) -> Void
    let progress: @Sendable (Double) -> Void
    let call: @Sendable (WriterCall) -> Void
    let log: @Sendable (String) -> Void
    init(stage: @escaping @Sendable (String) -> Void, progress: @escaping @Sendable (Double) -> Void,
         call: @escaping @Sendable (WriterCall) -> Void, log: @escaping @Sendable (String) -> Void) {
        self.stage = stage; self.progress = progress; self.call = call; self.log = log
    }
    /// Runs one model call and records it, error included.
    func timed<T>(_ kind: String, _ body: () async throws -> T) async throws -> T {
        let t0 = Date()
        do {
            let v = try await body()
            call(WriterCall(kind: kind, seconds: Date().timeIntervalSince(t0)))
            return v
        } catch {
            call(WriterCall(kind: kind, seconds: Date().timeIntervalSince(t0), error: "\(error)"))
            throw error
        }
    }
}

struct LabRun {
    var reel: URL?
    /// The package's ReelReport as JSON (nil if the make never got that far).
    var engineReport: Data?
    var error: String?
    var title: String?
    var lines: [String] = []
    var endCard: String?
    static func failed(_ why: String) -> LabRun { LabRun(error: why) }
}

// MARK: - The report written beside every reel

/// The app's part of report.json (under "app"); the rest of the file is the package's ReelReport.
struct AppInfo: Codable {
    var ok: Bool
    var error: String?
    var settings: MakeSettings
    var roll: String
    var files: Int
    var bytes: Int64
    var started: String
    var seconds: Double
    var device: String
    var os: String
    var ramGB: Double
    var footprintPeakMB: Double
    var footprintLifetimePeakMB: Double
    var availableMinMB: Double
    var thermalWorst: String
    var thermalStart: String
    var thermalEnd: String
    /// UIDevice.batteryLevel 0...1 (-1 unknown) at start and end; batteryState says whether a cable was charging it.
    var batteryStart: Float
    var batteryEnd: Float
    var batteryState: String
    var keepAlive: String
    var package: String
    var missing: [String]
    var calls: [WriterCall]
    var title: String?
    var lines: [String]
    var endCard: String?
}

/// report.json as the screens read it (ReelReport's keys, all optional, plus "app").
struct LabReport: Codable {
    struct Stage: Codable { var stage: String; var seconds: Double }
    struct Net: Codable {
        var method: String?, host: String?, path: String?, allowed: Bool?, status: Int?, bytesOut: Int?, bytesIn: Int?, seconds: Double?
    }
    var genre: String?, writer: String?, modelVariant: String?, notesMaker: String?, voice: String?, device: String?
    var stages: [Stage]?
    var totalSeconds: Double?
    var memoryPeakMB: Double?
    var network: [Net]?
    var fallbacks: [String]?
    var error: String?
    var extra: Extra?
    var app: AppInfo?
    struct Extra: Codable { var reel: Reel? }
    struct Reel: Codable { var seconds: Double? }

    static func read(_ folder: URL) -> LabReport? {
        guard let d = try? Data(contentsOf: folder.appendingPathComponent("report.json")) else { return nil }
        return try? JSONDecoder().decode(LabReport.self, from: d)
    }
}

// MARK: - Where things live

enum Store {
    static let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
    static let picked = docs.appendingPathComponent("picked", isDirectory: true)
    static let makes = docs.appendingPathComponent("makes", isDirectory: true)
    static let autorun = docs.appendingPathComponent("autorun", isDirectory: true)
    static let models = docs.appendingPathComponent("models", isDirectory: true)
    static let cache = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("localreel", isDirectory: true)

    /// Dev builds only (the "Copy dev assets" phase): the packed engine root and the owner's test roll.
    static var engineRoot: URL? { Bundle.main.url(forResource: "engine-root", withExtension: nil) }
    static var testRoll: [URL] { Bundle.main.url(forResource: "test-roll", withExtension: nil).map(files) ?? [] }
    static var fishKey: String { (Bundle.main.object(forInfoDictionaryKey: "FishAPIKey") as? String) ?? "" }

    /// The bundled open model: Documents/models, then the app bundle. The simulator's sandbox sees a Mac path but cannot open it, so
    /// clone the Mac's file into the container instead (`cp -c`, no extra disk): see build.sh.
    static var model: URL? {
        let ggufs = (files(in: models) + (Bundle.main.urls(forResourcesWithExtension: "gguf", subdirectory: nil) ?? [])).filter { $0.pathExtension == "gguf" }
        return ggufs.first { $0.lastPathComponent.hasPrefix("gemma") } ?? ggufs.first
    }

    /// A launch argument's roll: "test" (bundled), "picked" (Documents/picked), or a folder (absolute, or relative to Documents).
    static func roll(_ name: String) -> [URL] {
        switch name {
        case "test": return testRoll
        case "picked": return files(in: picked)
        default: return files(in: name.hasPrefix("/") ? URL(fileURLWithPath: name) : docs.appendingPathComponent(name))
        }
    }

    static func files(in dir: URL) -> [URL] {
        let all = (try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: [.isRegularFileKey], options: .skipsHiddenFiles)) ?? []
        return all.filter { (try? $0.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile) == true }.sorted { $0.lastPathComponent < $1.lastPathComponent }
    }
    static func size(_ url: URL) -> Int64 { Int64((try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0) }
    static func bytes(_ n: Int64) -> String { ByteCountFormatter.string(fromByteCount: n, countStyle: .file) }

    /// Every make folder, newest first.
    static var history: [URL] {
        [makes, autorun].flatMap { (try? FileManager.default.contentsOfDirectory(at: $0, includingPropertiesForKeys: nil, options: .skipsHiddenFiles)) ?? [] }
            .filter { $0.pathExtension.isEmpty } // make folders are stamps; latest.json is not one
            .sorted { $0.lastPathComponent > $1.lastPathComponent }
    }

    /// What this build lacks (the app runs without each; the make says what failed).
    static var missing: [String] {
        var m: [String] = []
        if engineRoot == nil { m.append("engine root (scripts/pack-engine-root.sh, then App/build.sh)") }
        if testRoll.isEmpty { m.append("test roll (~/Desktop/camera at build time)") }
        if fishKey.isEmpty { m.append("Fish key (engine/.env at build time)") }
        if model == nil { m.append("bundled model (Documents/models/*.gguf)") }
        return m
    }
}

/// A picked photo or video, copied as the original (preferredItemEncoding .current) into Documents/picked.
struct PickedMedia: Transferable {
    let url: URL
    static var transferRepresentation: some TransferRepresentation {
        FileRepresentation(importedContentType: .movie) { PickedMedia(url: try adopt($0.file)) }
        FileRepresentation(importedContentType: .image) { PickedMedia(url: try adopt($0.file)) }
    }
    static func adopt(_ file: URL) throws -> URL {
        try FileManager.default.createDirectory(at: Store.picked, withIntermediateDirectories: true)
        let dest = Store.picked.appendingPathComponent("\(UUID().uuidString.prefix(6))-\(file.lastPathComponent)")
        try FileManager.default.copyItem(at: file, to: dest)
        return dest
    }
}

// MARK: - The make

struct LiveStage: Identifiable {
    var name: String
    var start: Date?
    var end: Date?
    var id: String { name }
}

enum LabTab: String, Hashable { case make, result, device, history }

@Observable @MainActor
final class MakeModel {
    var settings = MakeSettings.load() { didSet { settings.save() } }
    var tab = LabTab.make
    /// "picked", "test", or a folder (an autorun's `-roll`).
    var roll = Store.files(in: Store.picked).isEmpty ? "test" : "picked"
    var picked = Store.files(in: Store.picked)
    var importing = false
    var running = false
    var stages: [LiveStage] = []
    var renderFraction = 0.0
    var now = Date()
    var memory = Memory.now()
    var thermal = ProcessInfo.processInfo.thermalState
    var calls: [WriterCall] = []
    var lastFolder = Store.history.first
    var status: String?

    private var log: [String] = []
    private var t0 = Date()
    private var peakMB = 0.0
    private var minAvailableMB = Double.infinity
    private var worstThermal = ProcessInfo.ThermalState.nominal
    private var keepAlive: KeepAlive?
    private var makeTask: Task<Void, Never>?
    private var launched = false

    var files: [URL] { roll == "picked" ? picked : Store.roll(roll) }
    var progress: Double {
        let done = stages.filter { $0.end != nil }.count
        let inRender = stages.last(where: { $0.start != nil && $0.end == nil })?.name == "render" ? renderFraction : 0
        return stages.isEmpty ? 0 : min(1, (Double(done) + inRender) / Double(stages.count))
    }

    /// Launch arguments: `-probe 1` writes Documents/probe.json; `-autorun 1 [-roll test|picked|<folder>]` makes a reel unattended;
    /// `-tab make|result|device|history` opens that tab; `-scroll <card title>` scrolls a page to that card (screenshots, no taps).
    func launch() async {
        guard !launched else { return }
        launched = true
        setvbuf(stdout, nil, _IOLBF, 0) // the [lab] lines reach `simctl launch --stdout=<file>` as they happen

        try? FileManager.default.createDirectory(at: Store.models, withIntermediateDirectories: true) // devicectl copies the .gguf here
        let d = UserDefaults.standard
        if let t = d.string(forKey: "tab").flatMap(LabTab.init) { tab = t }
        if d.bool(forKey: "probe") {
            let rows = await Probe.rows()
            let obj = Dictionary(rows, uniquingKeysWith: { a, _ in a })
            if let data = try? JSONSerialization.data(withJSONObject: obj, options: [.prettyPrinted, .sortedKeys]) {
                try? data.write(to: Store.docs.appendingPathComponent("probe.json"))
                print("[lab] probe written: \(Store.docs.appendingPathComponent("probe.json").path)")
            }
        }
        if d.bool(forKey: "autorun") {
            UIApplication.shared.isIdleTimerDisabled = true
            let name = d.string(forKey: "roll") ?? "test"
            // `-repeat N`: N makes back to back in this one process (does memory climb, does a warm phone slow down).
            // `-runs "genre:notes:writer:voice:roll:times:name;..."`: several set-ups in this one process. Between two launches the
            // phone can lock (a killed app lets go of the screen), and a locked phone refuses the next launch.
            let one = [[settings.genre, settings.notes, settings.writer, settings.voice, name, String(max(1, d.integer(forKey: "repeat"))), ""]]
            let runs = d.string(forKey: "runs")?.split(separator: ";").map { $0.split(separator: ":", omittingEmptySubsequences: false).map(String.init) }.filter { $0.count == 7 }
            for run in runs ?? one {
                settings.genre = run[0]; settings.notes = run[1]; settings.writer = run[2]; settings.voice = run[3]
                if !run[6].isEmpty { d.set(run[6], forKey: "name") }
                for _ in 0..<max(1, Int(run[5]) ?? 1) {
                    start(files: Store.roll(run[4]), roll: run[4], base: Store.autorun, autorun: true)
                    await makeTask?.value
                }
            }
            if runs != nil { d.removeObject(forKey: "name") }
        }
    }

    func importPicked(_ items: [PhotosPickerItem]) async {
        guard !items.isEmpty else { return }
        importing = true
        defer { importing = false }
        try? FileManager.default.removeItem(at: Store.picked)
        var failed = 0
        for item in items where (try? await item.loadTransferable(type: PickedMedia.self)) == nil { failed += 1 }
        picked = Store.files(in: Store.picked)
        roll = "picked"
        status = failed > 0 ? "\(failed) of \(items.count) could not be copied" : nil
    }

    func start(files: [URL], roll: String, base: URL, autorun: Bool = false) {
        guard !running else { return }
        running = true // before the task starts: a second tap cannot start another make
        self.roll = roll
        makeTask = Task { await make(files: files, roll: roll, base: base, autorun: autorun) }
    }

    private func make(files: [URL], roll: String, base: URL, autorun: Bool) async {
        let settings = self.settings // this make's choices, whatever the pickers do meanwhile
        status = nil
        t0 = Date(); now = t0; log = []; calls = []; renderFraction = 0
        stages = settings.stages.map { LiveStage(name: $0) }
        peakMB = 0; minAvailableMB = .infinity; worstThermal = ProcessInfo.processInfo.thermalState
        let thermalStart = Probe.thermal(worstThermal)
        UIDevice.current.isBatteryMonitoringEnabled = true
        let batteryStart = UIDevice.current.batteryLevel
        let fm = FileManager.default
        let stamp = Self.stamp.string(from: t0)
        let folder = base.appendingPathComponent(stamp, isDirectory: true)
        try? fm.createDirectory(at: folder, withIntermediateDirectories: true)
        try? fm.createDirectory(at: Store.cache, withIntermediateDirectories: true)
        let latest = Store.autorun.appendingPathComponent("latest.json")
        if autorun { writeJSON(["folder": "autorun/\(stamp)", "path": folder.path, "done": false], to: latest) }
        let bytes = files.reduce(Int64(0)) { $0 + Store.size($1) }
        note("make \(settings.genre) notes=\(settings.notes) writer=\(settings.writer) voice=\(settings.voice) roll=\(roll): \(files.count) files, \(Store.bytes(bytes))")

        keepAlive = KeepAlive.begin(title: "Making a \(settings.genre) reel") { [weak self] in
            self?.note("background time ran out: make cancelled")
            self?.makeTask?.cancel()
        }
        note(keepAlive?.note ?? "")
        let ticker = Task { [weak self] in
            while !Task.isCancelled {
                self?.sample()
                try? await Task.sleep(for: .milliseconds(500))
            }
        }
        let events = LabEvents(
            stage: { s in DispatchQueue.main.async { MainActor.assumeIsolated { self.enter(s) } } },
            progress: { f in DispatchQueue.main.async { MainActor.assumeIsolated { self.renderFraction = f; self.keepAlive?.update(self.progress, "render") } } },
            call: { c in DispatchQueue.main.async { MainActor.assumeIsolated { self.calls.append(c); self.note("\(c.kind) \(String(format: "%.1f", c.seconds)) s\(c.error.map { ": \($0)" } ?? "")") } } },
            log: { s in DispatchQueue.main.async { MainActor.assumeIsolated { self.note(s) } } })

        let job = LabJob(files: files, settings: settings, folder: folder, cache: Store.cache, engineRoot: Store.engineRoot, model: Store.model, fishKey: Store.fishKey)
        var run = LabRun.failed("no media: pick photos and videos, or use the test roll")
        if !files.isEmpty { run = await Lab.make(job, events: events) }
        await Task.yield() // let the last queued events land
        ticker.cancel()
        sample()
        if let i = stages.firstIndex(where: { $0.start != nil && $0.end == nil }) { stages[i].end = Date() }

        // The reel goes to <folder>/reel.mp4 whatever the renderer named it.
        let reel = folder.appendingPathComponent("reel.mp4")
        if let r = run.reel, r.standardizedFileURL != reel.standardizedFileURL {
            try? fm.removeItem(at: reel)
            do { try fm.moveItem(at: r, to: reel) } catch { run.error = run.error ?? "reel not moved: \(error)" }
        }
        let ok = run.error == nil && fm.fileExists(atPath: reel.path)
        if run.error == nil && !ok { run.error = "the make finished without a reel" }
        note(ok ? "done: \(reel.path)" : "failed: \(run.error ?? "?")")

        let info = AppInfo(ok: ok, error: run.error, settings: settings, roll: roll, files: files.count, bytes: bytes,
                           started: t0.ISO8601Format(), seconds: Date().timeIntervalSince(t0), device: Probe.modelID, os: Probe.os,
                           ramGB: Double(ProcessInfo.processInfo.physicalMemory) / 1_073_741_824,
                           footprintPeakMB: peakMB, footprintLifetimePeakMB: memory.peakMB, availableMinMB: minAvailableMB.isFinite ? minAvailableMB : 0,
                           thermalWorst: Probe.thermal(worstThermal), thermalStart: thermalStart,
                           thermalEnd: Probe.thermal(ProcessInfo.processInfo.thermalState), batteryStart: batteryStart,
                           batteryEnd: UIDevice.current.batteryLevel, batteryState: Self.battery(UIDevice.current.batteryState), keepAlive: keepAlive?.note ?? "", package: Lab.linked,
                           missing: Store.missing, calls: calls, title: run.title, lines: run.lines, endCard: run.endCard)
        var report = run.engineReport.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } ?? [:]
        if let a = try? JSONSerialization.jsonObject(with: JSONEncoder().encode(info)) { report["app"] = a }
        writeJSON(report, to: folder.appendingPathComponent("report.json"))
        try? log.joined(separator: "\n").appending("\n").write(to: folder.appendingPathComponent("log.txt"), atomically: true, encoding: .utf8)
        if ok { try? fm.removeItem(at: folder.appendingPathComponent("work")) } // kept after a failure, to look at
        if autorun {
            var l: [String: Any] = ["folder": "autorun/\(stamp)", "path": folder.path, "done": true, "ok": ok]
            if let e = run.error { l["error"] = e }
            writeJSON(l, to: latest)
            print("[lab] RUSHES_LAB_DONE ok=\(ok) \(folder.path)")
        }

        keepAlive?.end(success: ok)
        keepAlive = nil
        // An unattended session: the screen stays awake between makes too, or the phone locks and the next launch is refused.
        if autorun { UIApplication.shared.isIdleTimerDisabled = true }
        lastFolder = folder
        status = ok ? nil : run.error
        running = false
        tab = .result
    }

    private func enter(_ name: String) {
        let t = Date()
        if let i = stages.firstIndex(where: { $0.start != nil && $0.end == nil }) {
            if stages[i].name == name { return }
            stages[i].end = t
        }
        if let i = stages.firstIndex(where: { $0.name == name }) {
            if stages[i].start == nil { stages[i].start = t } else { stages[i].end = nil } // a stage seen again (another call) runs on
        } else {
            stages.append(LiveStage(name: name, start: t))
        }
        note("stage \(name)")
        keepAlive?.update(progress, name)
    }

    private func sample() {
        now = Date()
        memory = Memory.now()
        thermal = ProcessInfo.processInfo.thermalState
        peakMB = max(peakMB, memory.footprintMB)
        if memory.availableMB > 0 { minAvailableMB = min(minAvailableMB, memory.availableMB) }
        if thermal.rawValue > worstThermal.rawValue { worstThermal = thermal }
    }

    private func note(_ s: String) {
        guard !s.isEmpty else { return }
        let line = String(format: "%7.2f ", Date().timeIntervalSince(t0)) + s
        log.append(line)
        print("[lab] \(line)")
    }

    private func writeJSON(_ obj: [String: Any], to url: URL) {
        try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        if let d = try? JSONSerialization.data(withJSONObject: obj, options: [.prettyPrinted, .sortedKeys]) { try? d.write(to: url, options: .atomic) }
    }

    static func battery(_ s: UIDevice.BatteryState) -> String {
        switch s {
        case .unplugged: return "unplugged"
        case .charging: return "charging"
        case .full: return "full"
        default: return "unknown"
        }
    }

    static let stamp: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyyMMdd-HHmmss"
        return f
    }()
}

// MARK: - Keep going through a short app switch

/// Screen kept awake; a BGContinuedProcessingTask (iOS 26, shows the make's progress in the system UI and survives leaving the app),
/// and a plain background task as the floor when the system refuses that (the simulator, a launch with no user action).
@MainActor
final class KeepAlive {
    private var bgID = UIBackgroundTaskIdentifier.invalid
    private var task: BGContinuedProcessingTask?
    private(set) var note = ""

    static func begin(title: String, onExpire: @escaping @MainActor () -> Void) -> KeepAlive {
        let k = KeepAlive()
        UIApplication.shared.isIdleTimerDisabled = true
        k.bgID = UIApplication.shared.beginBackgroundTask(withName: "make") {
            MainActor.assumeIsolated { onExpire(); k.endBackground() }
        }
        let id = "com.konradfischer.rushes.lab.make.\(Int(Date().timeIntervalSince1970 * 1000))"
        BGTaskScheduler.shared.register(forTaskWithIdentifier: id, using: .main) { t in
            MainActor.assumeIsolated {
                guard let t = t as? BGContinuedProcessingTask else { t.setTaskCompleted(success: false); return }
                t.progress.totalUnitCount = 100
                t.expirationHandler = { DispatchQueue.main.async { MainActor.assumeIsolated { onExpire() } } }
                k.task = t
            }
        }
        let request = BGContinuedProcessingTaskRequest(identifier: id, title: title, subtitle: "RUSHES Lab")
        request.strategy = .fail
        do {
            try BGTaskScheduler.shared.submit(request)
            k.note = "keep-alive: continued processing task submitted"
        } catch {
            k.note = "keep-alive: continued processing refused (\(error.localizedDescription)); short background time only"
        }
        return k
    }

    func update(_ fraction: Double, _ stage: String) {
        guard let task else { return }
        task.progress.completedUnitCount = Int64(fraction * 100)
        task.updateTitle(task.title, subtitle: stage)
    }

    func end(success: Bool) {
        task?.setTaskCompleted(success: success)
        task = nil
        endBackground()
        UIApplication.shared.isIdleTimerDisabled = false
    }

    private func endBackground() {
        if bgID != .invalid { UIApplication.shared.endBackgroundTask(bgID); bgID = .invalid }
    }
}
