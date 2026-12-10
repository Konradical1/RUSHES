import Foundation

// MARK: - Genre

/// The engine's genres (engine/lib/genres/<id>.mjs). On device: recap (music-led, no voice) first, then roast (voiced, Fish).
public enum Genre: String, Codable, CaseIterable, Sendable {
    case recap, roast, fight, mission, nature, oneline, quandale, reality, story, tiktokvoice, timecards, truecrime

    public static let supported: [Genre] = [.recap, .roast]
    public var isSupported: Bool { Genre.supported.contains(self) }
    /// A narrator line per beat (Fish) vs music-led captions.
    public var isVoiced: Bool { self != .recap }
}

// MARK: - Workspace

/// One make's scratch folder plus the caches shared across makes. Everything private (frames, voice lines, pieces) lives under `root`.
public struct Workspace: Sendable {
    /// This make's folder (deleted when the make is done, unless kept).
    public var root: URL
    /// Shared caches: `cache/notes`, `cache/tts`... (kept between makes).
    public var cache: URL

    public init(root: URL, cache: URL) {
        self.root = root
        self.cache = cache
    }

    /// A fresh folder `<base>/<name>-<timestamp>` with its cache at `<base>/cache`.
    public static func make(under base: URL, name: String = "make") throws -> Workspace {
        let stamp = Int(Date().timeIntervalSince1970 * 1000)
        let w = Workspace(root: base.appendingPathComponent("\(name)-\(stamp)", isDirectory: true), cache: base.appendingPathComponent("cache", isDirectory: true))
        try FileManager.default.createDirectory(at: w.root, withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: w.cache, withIntermediateDirectories: true)
        return w
    }

    /// `root/<name>`, created.
    public func dir(_ name: String) throws -> URL {
        let u = root.appendingPathComponent(name, isDirectory: true)
        try FileManager.default.createDirectory(at: u, withIntermediateDirectories: true)
        return u
    }

    /// `cache/<name>`, created.
    public func cacheDir(_ name: String) throws -> URL {
        let u = cache.appendingPathComponent(name, isDirectory: true)
        try FileManager.default.createDirectory(at: u, withIntermediateDirectories: true)
        return u
    }
}

// MARK: - StageClock

public struct StageTiming: Codable, Equatable, Sendable {
    public var stage: String
    public var seconds: Double
    /// The most memory (phys_footprint, MB) the process held while the stage ran, sampled every 50 ms.
    public var peakMB: Double?
    public init(stage: String, seconds: Double, peakMB: Double? = nil) { self.stage = stage; self.seconds = seconds; self.peakMB = peakMB }
}

/// Memory as the system counts it against an app's limit (jetsam): phys_footprint.
public enum Memory {
    static func info() -> task_vm_info_data_t? {
        var info = task_vm_info_data_t()
        var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<integer_t>.size)
        let kr = withUnsafeMutablePointer(to: &info) { $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count) } }
        return kr == KERN_SUCCESS ? info : nil
    }
    /// phys_footprint now, MB.
    public static var footprintMB: Double { Double(info()?.phys_footprint ?? 0) / 1_048_576 }
    /// The highest phys_footprint of this process's life, MB (the kernel's own ledger).
    public static var lifetimePeakMB: Double { Double(info()?.ledger_phys_footprint_peak ?? 0) / 1_048_576 }
}

/// Wall time and peak memory per stage, in the order they ran. `onStage(stage, nil)` when a stage starts, `(stage, timing)` when it ends.
public final class StageClock: @unchecked Sendable {
    private let lock = NSLock()
    private var list: [StageTiming] = []
    private var peak = 0.0
    private let timer: DispatchSourceTimer
    public var onStage: (@Sendable (String, StageTiming?) -> Void)?

    public init(onStage: (@Sendable (String, StageTiming?) -> Void)? = nil) {
        self.onStage = onStage
        timer = DispatchSource.makeTimerSource(queue: DispatchQueue(label: "rushes.memory", qos: .utility))
        timer.schedule(deadline: .now(), repeating: .milliseconds(50))
        timer.setEventHandler { [weak self] in self?.sample() }
        timer.resume()
    }
    deinit { timer.cancel() }

    private func sample() { let m = Memory.footprintMB; lock.withLock { peak = max(peak, m) } }

    public var timings: [StageTiming] { lock.withLock { list } }
    /// The highest per-stage peak so far, MB.
    public var peakMB: Double { lock.withLock { list.compactMap(\.peakMB).max() ?? peak } }

    public func record(_ stage: String, seconds: Double, peakMB: Double? = nil) { lock.withLock { list.append(StageTiming(stage: stage, seconds: seconds, peakMB: peakMB)) } }

    @discardableResult
    public func time<T>(_ stage: String, _ body: () async throws -> T) async throws -> T {
        try Task.checkCancellation()
        let t0 = Date(), now = Memory.footprintMB
        lock.withLock { peak = now }
        onStage?(stage, nil)
        defer {
            sample()
            let t = StageTiming(stage: stage, seconds: Date().timeIntervalSince(t0), peakMB: (lock.withLock { peak } * 10).rounded() / 10)
            lock.withLock { list.append(t) }
            onStage?(stage, t)
        }
        return try await body()
    }
}

// MARK: - Network guard

public struct NetLogEntry: Codable, Equatable, Sendable {
    public var at: Date
    public var method: String
    public var host: String
    public var path: String
    public var allowed: Bool
    public var bytesOut: Int
    public var bytesIn: Int?
    public var status: Int?
    public var seconds: Double?
}

/// The only door to the network in a make. Only `allowedHosts` (Fish Audio's text-to-speech, or our server's voice relay: ReelMaker picks
/// one, or none) get through; every request is recorded, refused ones too. No picture, frame, video or audio of the user's media may ever
/// be sent: only a line's text goes to the voice.
public final class NetGuard: @unchecked Sendable {
    public static let defaultHosts: Set<String> = ["api.fish.audio"]
    public let allowedHosts: Set<String>
    private let lock = NSLock()
    private var entries: [NetLogEntry] = []
    private let session: URLSession

    public init(allowedHosts: Set<String> = NetGuard.defaultHosts, session: URLSession = .shared) {
        self.allowedHosts = allowedHosts
        self.session = session
    }

    public var log: [NetLogEntry] { lock.withLock { entries } }

    /// Throws `ReelError.networkRefused` (and records it) unless the host is allowed and the scheme is https.
    public func check(_ request: URLRequest) throws {
        let host = request.url?.host ?? "", ok = request.url?.scheme == "https" && allowedHosts.contains(host)
        if !ok {
            append(NetLogEntry(at: Date(), method: request.httpMethod ?? "GET", host: host, path: request.url?.path ?? "", allowed: false, bytesOut: request.httpBody?.count ?? 0))
            throw ReelError.networkRefused(request.url?.absoluteString ?? "no url")
        }
    }

    /// The guarded request: checked, sent, recorded.
    public func data(for request: URLRequest) async throws -> (Data, URLResponse) {
        try check(request)
        let t0 = Date()
        var e = NetLogEntry(at: t0, method: request.httpMethod ?? "GET", host: request.url?.host ?? "", path: request.url?.path ?? "", allowed: true, bytesOut: request.httpBody?.count ?? 0)
        do {
            let (data, response) = try await session.data(for: request)
            e.bytesIn = data.count
            e.status = (response as? HTTPURLResponse)?.statusCode
            e.seconds = Date().timeIntervalSince(t0)
            append(e)
            return (data, response)
        } catch {
            e.seconds = Date().timeIntervalSince(t0)
            append(e)
            throw error
        }
    }

    private func append(_ e: NetLogEntry) { lock.withLock { entries.append(e) } }
}

// MARK: - Report

/// One make, for the JSON report. Never holds the user's words or media: numbers, names of things, paths under the workspace.
public struct ReelReport: Codable, Equatable, Sendable {
    public var genre: String
    /// "apple" | "llama" | "bank", and the model variant actually used.
    public var writer: String
    public var modelVariant: String?
    public var notesMaker: String?
    public var voice: String?
    /// e.g. "iPhone16,2 iOS 27.3" / "Mac16,8 macOS 26.6".
    public var device: String
    public var stages: [StageTiming]
    public var totalSeconds: Double
    public var memoryPeakMB: Double?
    public var network: [NetLogEntry]
    /// Every fallback taken, in words ("writer apple unavailable: used bank", "voice fell back to the stand-in").
    public var fallbacks: [String]
    /// The reel's words, one per beat: what is said and shown (the make's own report; the app keeps it on the device).
    public var lines: [ReportLine]?
    public var title: String?
    /// The reel's length in seconds.
    public var seconds: Double?
    /// The bed's credit line (a CC BY track must show it with the reel), nil when the bed needs none or there is no music.
    public var musicCredit: String?
    /// The engine's git sha the JS bundle was built from (scripts/build-bundle.sh).
    public var engine: String?
    /// "words" | "phone" when the app made it (makeReel), nil for the CLI and the Lab.
    public var way: String?
    /// Why a words make's story did not come from the server (the bank wrote it instead).
    public var storyError: String?
    /// The network log summed by host: calls, bytes out, bytes in (only Fish text-to-speech may appear).
    public var networkTotals: [NetTotal]?
    public var output: String?
    public var error: String?
    public var extra: [String: JSONValue]

    public init(genre: String, writer: String, device: String = ReelReport.deviceDescription) {
        self.genre = genre; self.writer = writer; self.device = device
        stages = []; totalSeconds = 0; network = []; fallbacks = []; extra = [:]
    }

    /// Hardware model + OS, from sysctl.
    public static var deviceDescription: String {
        var size = 0
        let key = isMac ? "hw.model" : "hw.machine" // "Mac16,8" / "iPhone16,2" ("arm64" in the simulator)
        sysctlbyname(key, nil, &size, nil, 0)
        var buf = [CChar](repeating: 0, count: max(size, 1))
        sysctlbyname(key, &buf, &size, nil, 0)
        let v = ProcessInfo.processInfo.operatingSystemVersion
        return "\(String(cString: buf)) \(isMac ? "macOS" : "iOS") \(v.majorVersion).\(v.minorVersion).\(v.patchVersion)"
    }
    private static var isMac: Bool {
        #if os(macOS)
        return true
        #else
        return false
        #endif
    }

    /// Peak phys_footprint of this process so far, MB.
    public static var memoryPeakMB: Double { Memory.lifetimePeakMB }
}

public struct ReportLine: Codable, Equatable, Sendable {
    public var beat: Int
    public var item: String?
    public var say: String
    public var text: String
    public init(beat: Int, item: String?, say: String, text: String) { self.beat = beat; self.item = item; self.say = say; self.text = text }
}

public struct NetTotal: Codable, Equatable, Sendable {
    public var host: String
    public var calls: Int
    public var refused: Int
    public var bytesOut: Int
    public var bytesIn: Int
    public static func of(_ log: [NetLogEntry]) -> [NetTotal] {
        Dictionary(grouping: log, by: \.host).keys.sorted().map { h in
            let e = log.filter { $0.host == h }
            return NetTotal(host: h, calls: e.filter(\.allowed).count, refused: e.filter { !$0.allowed }.count,
                            bytesOut: e.filter(\.allowed).map(\.bytesOut).reduce(0, +), bytesIn: e.compactMap(\.bytesIn).reduce(0, +))
        }
    }
}

// MARK: - Log

/// A small logger: stderr on the Mac, and a sink the app can read. Never log keys, captions of real people or file contents.
public enum Log {
    public enum Level: String, Sendable { case debug, info, warn, error }
    nonisolated(unsafe) public static var sink: ((Level, String) -> Void)? = nil
    nonisolated(unsafe) public static var minimum: Level = .info

    public static func debug(_ s: @autoclosure () -> String) { emit(.debug, s()) }
    public static func info(_ s: @autoclosure () -> String) { emit(.info, s()) }
    public static func warn(_ s: @autoclosure () -> String) { emit(.warn, s()) }
    public static func error(_ s: @autoclosure () -> String) { emit(.error, s()) }

    private static let order: [Level] = [.debug, .info, .warn, .error]
    private static func emit(_ level: Level, _ s: String) {
        guard order.firstIndex(of: level)! >= order.firstIndex(of: minimum)! else { return }
        if let sink { sink(level, s); return }
        FileHandle.standardError.write(Data("[\(level.rawValue)] \(s)\n".utf8))
    }
}
