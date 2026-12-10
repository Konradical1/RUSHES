import Foundation
import ReelCore
import ReelEngineJS
import ReelVoice

// The app's way in (the three-ways contract, section 4): one call makes a reel from the picks, on the phone. 'phone': the line bank writes
// and nothing but the spoken lines' text leaves the phone (through `voice`; never the stand-in voice). 'words': the same, except the
// story: the notes go up as words (Words.swift) through `story` and the plan that comes back is used as it is. The Lab app and the CLI
// use ReelMaker directly.

public typealias VoiceRelay = ReelVoice.VoiceRelay

public struct ReelRequest: Sendable {
    /// The picks, in the app's order (a words request item's `n` is its file's place here, from 1).
    public var files: [URL]
    /// "recap" | "roast".
    public var genre: String
    /// "words" | "phone".
    public var way: String
    public var owner: String
    /// nil: the day number (days since 1970, UTC), as the server's.
    public var seed: UInt64?
    /// The engine root folder (the store-safe set in the app bundle: appEngineRoot).
    public var root: URL
    /// Scratch folder: the reel and its poster are left here; everything else made here is deleted when the make ends. Its name (the make
    /// id) is part of the make's name, which seeds the music and its arrangement.
    public var work: URL
    /// Our server's voice. nil: a voiced genre (roast) fails ("Sign in again"); the stand-in voice is never used here.
    public var voice: VoiceRelay?
    /// words: gets the words request, returns {"plan": ...} or nil (then the bank writes, and the report says so).
    public var story: (@Sendable (Data) async throws -> Data?)?

    public init(files: [URL], genre: String, way: String, owner: String = "", seed: UInt64? = nil, root: URL, work: URL,
                voice: VoiceRelay? = nil, story: (@Sendable (Data) async throws -> Data?)? = nil) {
        self.files = files; self.genre = genre; self.way = way; self.owner = owner; self.seed = seed; self.root = root; self.work = work
        self.voice = voice; self.story = story
    }
}

public struct ReelResult: Sendable {
    public let reel: URL
    public let poster: URL
    /// The make's report as JSON (ReelReport; title, seconds, musicCredit, engine, writer, voice and way always present, null when none).
    public let report: Data
}

/// Makes the reel. `progress`: a stage starting (fraction nil) or moving (mix and render, 0...1), from any thread. Cancel the task to stop.
/// A make that fails throws MakeFailure (its `report` says how far it got); its description is what the app shows (a voice that could not
/// be had: plain words, ReelMaker.relayWords).
public func makeReel(_ r: ReelRequest, progress: @escaping @Sendable (_ stage: String, _ fraction: Double?) -> Void) async throws -> ReelResult {
    if let why = support(root: r.root) { throw ReelError.unavailable(why) }
    guard let genre = Genre(rawValue: r.genre), genre.isSupported else { throw ReelError.failed("\(r.genre) reels are not made on the phone (recap and roast are)") }
    guard ["words", "phone"].contains(r.way) else { throw ReelError.failed("way \(r.way): words or phone") }
    guard !r.files.isEmpty else { throw ReelError.failed("no photos or videos given") }
    // a voiced genre speaks through the relay only: no relay (no session) is no voice, and no stand-in either
    if genre.isVoiced, r.voice == nil { throw ReelError.failed(ReelMaker.signIn) }
    var o = MakeOptions()
    o.genre = genre
    o.way = r.way
    o.notes = "labels"
    o.writer = "bank"
    o.voice = genre.isVoiced ? "relay" : "none"
    o.relay = r.voice
    o.story = r.story
    // the engine's seed is a small JS number (rotations are `(seed + i) % n`); none given: the day number, as the server's (rushes.mjs make)
    o.seed = Int((r.seed ?? UInt64(Date().timeIntervalSince1970 / 86_400)) % (1 << 31))
    // the music, effects and transitions are seeded by the make's name: the make id (the work folder), as the server's job id
    o.name = "localreel-\(genre.rawValue)-\(r.work.lastPathComponent)"
    o.owner = r.owner
    o.root = EngineRoot(r.root)
    let fm = FileManager.default
    let ws = Workspace(root: r.work.appendingPathComponent("make", isDirectory: true), cache: r.work.appendingPathComponent("cache", isDirectory: true))
    try? fm.removeItem(at: ws.root)
    try fm.createDirectory(at: ws.root, withIntermediateDirectories: true)
    try fm.createDirectory(at: ws.cache, withIntermediateDirectories: true)
    defer { try? fm.removeItem(at: ws.root) } // frames, pieces, voice lines: private, gone with the make
    let made = try await ReelMaker(o).make(files: r.files, workspace: ws, output: r.work.appendingPathComponent("reel.mp4")) { e in
        if e.timing == nil { progress(e.stage, e.progress) }
    }
    var report = try JSONValue(encoding: made.report).object ?? [:]
    for k in ["title", "seconds", "musicCredit", "engine", "writer", "voice", "way"] where report[k] == nil { report[k] = .null }
    return ReelResult(reel: made.reel, poster: made.poster, report: try ReelJSON.encoder(pretty: true).encode(JSONValue.object(report)))
}

/// nil: this device can make reels here; else why not, in plain words.
public func reelSupport() -> String? { support(root: appEngineRoot) }

/// The engine root inside the app: a folder named engine-root-store (scripts/pack-engine-root.sh STORE=1) or engine-root among its resources.
public var appEngineRoot: URL? {
    ["engine-root-store", "engine-root"].lazy.compactMap { Bundle.main.url(forResource: $0, withExtension: nil) }.first
}

func support(root: URL?) -> String? {
    // SpeechTranscriber (what is said in a clip) and the rest of the senses as tested: iOS 26 phones only
    guard #available(iOS 26, macOS 26, *) else { return "needs iOS 26" }
    guard EngineJS.bundledScript != nil else { return "this build has no reel engine (engine.bundle.js missing)" }
    guard let root, FileManager.default.fileExists(atPath: EngineRoot(root).beds.path) else { return "this build has no music for reels (no engine root)" }
    return nil
}
