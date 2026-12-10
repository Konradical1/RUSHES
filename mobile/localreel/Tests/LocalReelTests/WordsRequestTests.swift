import XCTest
import ReelCore
import ReelVoice
@testable import LocalReel

/// What a 'words' make sends up (the three-ways contract, section 3) and where a make may talk to. The allowed keys are written out here,
/// apart from Words.swift: a key added there fails this test until the contract says it may go.
final class WordsRequestTests: XCTestCase {
    static let top: Set<String> = ["v", "engine", "seed", "owner", "sfx", "items"]
    static let item: Set<String> = ["id", "n", "kind", "origin", "taken", "epoch", "place", "dur", "hasAudio", "lens", "desc"]
    static let desc: Set<String> = [
        "kind", "main_subject", "summary", "details", "people", "people_count", "filming", "setting", "setting_sure", "cannot_tell", "mirrored",
        "visible_text", "said_in_chat", "heard", "sounds", "faces", "moments", "censor", "funny_score", "funny_why", "interest", "filter",
        "best_start", "heard_names", "redact", "sensitive", "sensitive_why",
    ]
    static let span: Set<String> = ["t0", "t1", "text", "bleeped", "label", "conf", "what", "funny"]

    /// An item with everything a phone senses filled in, and extra keys hidden at every level.
    func loaded() -> SensedItem {
        var it = SensedItem(SensedItemFields(id: "c01", name: "IMG_4242.MOV", file: "/Users/someone/Private/IMG_4242.MOV", kind: "video",
                                             hash: "deadbeefcafe0042", epoch: 1_796_093_482_000, origin: "camera", dur: 12.5, hasAudio: true,
                                             frames: [Frame(FrameFields(file: "/Users/someone/work/frames/f-0001.jpg", t: 1, small: "/Users/someone/work/frames/s-0001.jpg", big: true))],
                                             aspect: 0.5625))
        it.taken = "2026-12-01T19:01"
        it.place = "place A"
        it.lens = "front"
        it.gps = GPS(lat: 37.774929, lon: -122.419416)
        it.key = "notes-key-42"
        it.matrix = "bt709"
        it.marks = Marks(MarksFields(cuts: [1], loud: [2], faces: [3]))
        it.curve = Curve(CurveFields(motion: [0.1], loud: [-20]))
        it.faces = [FaceSample(FaceSampleFields(t: 1, boxes: [[0.11, 0.22, 0.33, 0.44]]))]
        it.text = [TextLine(TextLineFields(s: "SIGN", b: [0.5, 0.5, 0.1, 0.1], w: [[.string("SIGN"), .number(0.5), .number(0.5), .number(0.1), .number(0.1)]]))]
        it.words = [[.number(0.2), .number(0.6), .string("secretword"), .number(0)]]
        it.labels = [SceneLabel(t: 1, label: "label_beach", conf: 0.9)]
        it.look = "lookhash9999"
        it.extra["sneaky"] = .string("top-level extra")

        var heard = Heard(HeardFields(t0: 0.2, t1: 1.4, text: "you'll never learn that"))
        heard.extra["words"] = .array([.array([.number(0.2), .number(0.6), .string("secretword")])])
        var face = Moment(MomentFields(t0: 1, t1: 2, what: "the face changes sharply", funny: 1))
        face.extra["box"] = .array([.number(0.11), .number(0.22)])
        var n = Notes(NotesFields())
        n.kind = "video"
        n.main_subject = "one person"
        n.summary = "one person with music heard"
        n.details = ["a drum kit"]
        n.visible_text = "SIGN"
        n.said_in_chat = ["see you at 7"]
        n.heard = [heard]
        n.sounds = [SoundSpan(SoundSpanFields(label: "music", t0: 0, t1: 12, conf: 0.9))]
        n.faces = [face]
        n.moments = [Moment(MomentFields(t0: 0, t1: 3, what: "one person"))]
        n.funny_score = 6
        n.comedy = "the describer's own joke"
        n.incidental = ["a poster far behind"]
        n.funny = FunnyRubric(FunnyRubricFields(face: 1))
        n.extra["frames"] = .array([.string("/Users/someone/work/frames/f-0001.jpg")])
        n.extra["boxes"] = .array([.array([.number(0.11)])])
        it.desc = n
        return it
    }

    func testOnlyTheAllowedWordsGoUp() throws {
        let it = loaded()
        let data = try WordsRequest.build(items: [it], files: [URL(fileURLWithPath: "/tmp/other.jpg"), URL(fileURLWithPath: it.file)],
                                          engine: "abc123", seed: 7, owner: "Konrad", sfx: ["vine-boom"])
        let raw = String(decoding: data, as: UTF8.self)
        let v = try JSONDecoder().decode(JSONValue.self, from: data)

        // every key at every level is one the contract allows, and nothing is nested deeper than it says
        XCTAssertEqual(Set(v.object?.keys.map { $0 } ?? []), Self.top)
        for item in v["items"]?.array ?? [] {
            let o = try XCTUnwrap(item.object)
            XCTAssertTrue(Set(o.keys).isSubset(of: Self.item), "item keys outside the allowlist: \(Set(o.keys).subtracting(Self.item))")
            for (k, x) in o where k != "desc" { XCTAssertTrue(x.array == nil && x.object == nil, "item \(k) is not a plain value") }
            let d = try XCTUnwrap(o["desc"]?.object)
            XCTAssertTrue(Set(d.keys).isSubset(of: Self.desc), "notes keys outside the allowlist: \(Set(d.keys).subtracting(Self.desc))")
            for (k, x) in d {
                XCTAssertNil(x.object, "notes \(k) is an object")
                for e in x.array ?? [] {
                    if let eo = e.object {
                        XCTAssertTrue(Set(eo.keys).isSubset(of: Self.span), "\(k) keys outside the allowlist: \(Set(eo.keys).subtracting(Self.span))")
                        for (ek, ev) in eo { XCTAssertTrue(ev.array == nil && ev.object == nil, "\(k).\(ek) is nested") }
                    } else { XCTAssertNil(e.array, "\(k) holds an array") }
                }
            }
        }
        // no path, file name, gps, hash, frame, box, word timing, scene label or hidden extra in any form
        for leak in ["/Users", "IMG_4242", "deadbeefcafe0042", "37.774929", "-122.419416", "f-0001", "s-0001", "0.11", "0.22", "secretword",
                     "label_beach", "notes-key-42", "lookhash9999", "top-level extra", "describer's own joke", "poster far behind", "bt709"] {
            XCTAssertFalse(raw.contains(leak), "the words request carries \(leak)")
        }
        func strings(_ x: JSONValue) -> [String] {
            switch x { case .string(let s): return [s]; case .array(let a): return a.flatMap(strings); case .object(let o): return o.values.flatMap(strings); default: return [] }
        }
        XCTAssertFalse(strings(v).contains { $0.hasPrefix("/") || $0.hasPrefix("file:") }, "a path-like value went up")

        // and what should go, goes: the notes' words, the file's place in the picks, the phone's effects
        let item = v["items"]?[0]
        XCTAssertEqual(item?["n"]?.int, 2)
        XCTAssertEqual(item?["place"]?.string, "place A")
        XCTAssertEqual(item?["desc"]?["heard"]?[0]?["text"]?.string, "you'll never learn that")
        XCTAssertEqual(item?["desc"]?["visible_text"]?.string, "SIGN")
        XCTAssertEqual(v["sfx"], ["vine-boom"])
        XCTAssertEqual(v["engine"]?.string, "abc123")
    }

    /// The relay gets the line and the genre with the app's headers, nothing of Fish's; a make talks to the relay's host only, or to none.
    func testRelayAndNetworkGuard() throws {
        var relay = VoiceRelay(url: URL(string: "https://example.supabase.co/functions/v1/voice")!, headers: ["authorization": "Bearer user-jwt", "apikey": "anon"])
        relay.genre = "roast"
        var fish = FishVoice(apiKey: "", guardian: NetGuard())
        fish.relay = relay
        let r = fish.request("off that drum kit", preset: .roast, model: "s2.1-pro")
        XCTAssertEqual(r.url, relay.url)
        XCTAssertEqual(r.httpMethod, "POST")
        XCTAssertEqual(r.value(forHTTPHeaderField: "authorization"), "Bearer user-jwt")
        XCTAssertNil(r.value(forHTTPHeaderField: "model"))
        let body = try JSONDecoder().decode([String: String].self, from: try XCTUnwrap(r.httpBody))
        XCTAssertEqual(body, ["text": "off that drum kit", "genre": "roast"])

        var o = MakeOptions()
        o.relay = relay
        XCTAssertEqual(ReelMaker(o).net.allowedHosts, ["example.supabase.co"])
        XCTAssertEqual(ReelMaker(MakeOptions()).net.allowedHosts, [])
    }

    /// A roast's voice through the relay is never Apple's stand-in: a relay that cannot be reached fails the make in plain words, and a
    /// roast with no relay (no session) fails before anything is made.
    func testRelayVoiceNeverFallsBackToTheStandIn() async throws {
        let tmp = FileManager.default.temporaryDirectory.appendingPathComponent("localreel-voice-\(UUID().uuidString.prefix(8))")
        defer { try? FileManager.default.removeItem(at: tmp) }
        var o = MakeOptions()
        o.genre = .roast
        o.voice = "relay"
        o.relay = VoiceRelay(url: URL(string: "http://relay.test/voice")!) // not https: NetGuard refuses it, as a relay out of reach
        let maker = ReelMaker(o), ws = Workspace(root: tmp.appendingPathComponent("make"), cache: tmp.appendingPathComponent("cache"))
        let plan = Plan(PlanFields(beats: [Beat(BeatFields(role: "hook", say: "Off that drum kit", shots: [BeatShot(BeatShotFields(item: "c01", start: 0))]))]))
        do {
            let vo = try await maker.speak(plan, ws: ws, run: ReelMaker.Run(maker, ws: ws, onStage: nil))
            XCTFail("spoken anyway: \(vo)")
        } catch { XCTAssertEqual("\(error)", "The voice couldn't be reached. Check your connection and try again.") }

        let root = MakeReelTests.store
        guard support(root: root) == nil else { throw XCTSkip("no engine here: \(support(root: root) ?? "")") }
        do {
            _ = try await makeReel(ReelRequest(files: [tmp.appendingPathComponent("none.jpg")], genre: "roast", way: "phone", root: root, work: tmp)) { _, _ in }
            XCTFail("a roast with no relay was made")
        } catch { XCTAssertEqual("\(error)", "Sign in again, then try again.") }
    }

    /// A story from the server is used only inside the bounds the phone renders: 40 beats, holds of 0 to 10 s, lines of 300 characters.
    func testServerPlanBounds() {
        func plan(_ n: Int, hold: Double = 2, say: String = "Off that drum kit") -> Plan {
            Plan(PlanFields(beats: (0 ..< n).map { _ in Beat(BeatFields(role: "setup", say: say, hold: hold, shots: [BeatShot(BeatShotFields(item: "c01", start: 0))])) }))
        }
        XCTAssertTrue(ReelMaker.bounded(plan(40, hold: 10)))
        XCTAssertFalse(ReelMaker.bounded(plan(41)))
        XCTAssertFalse(ReelMaker.bounded(plan(3, hold: 1e5)))
        XCTAssertFalse(ReelMaker.bounded(plan(3, hold: -1)))
        XCTAssertFalse(ReelMaker.bounded(plan(3, hold: .nan)))
        XCTAssertFalse(ReelMaker.bounded(plan(3, say: String(repeating: "a", count: 301))))
    }
}

/// The app's entry end to end on a real roll against the store-safe root (STORE=1 scripts/pack-engine-root.sh): LOCALREEL_ROLL=<folder of
/// the owner's own media>. Run with -c release (a debug render takes minutes).
final class MakeReelTests: XCTestCase {
    static let store = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../assets-local/engine-root-store").standardizedFileURL

    func files() throws -> [URL] {
        guard let roll = ProcessInfo.processInfo.environment["LOCALREEL_ROLL"] else { throw XCTSkip("LOCALREEL_ROLL not set") }
        guard FileManager.default.fileExists(atPath: Self.store.appendingPathComponent("assets/music/beds.json").path) else { throw XCTSkip("no engine-root-store (STORE=1 scripts/pack-engine-root.sh)") }
        return try FileManager.default.contentsOfDirectory(at: URL(fileURLWithPath: roll), includingPropertiesForKeys: nil, options: .skipsHiddenFiles).sorted { $0.path < $1.path }
    }

    /// A recap: a roast speaks through the relay only, which a test does not call.
    func make(_ way: String, story: (@Sendable (Data) async throws -> Data?)? = nil) async throws -> (ReelResult, [String: JSONValue], URL) {
        let work = FileManager.default.temporaryDirectory.appendingPathComponent("localreel-entry-\(UUID().uuidString.prefix(8))")
        let r = try await makeReel(ReelRequest(files: try files(), genre: "recap", way: way, owner: "Konrad", root: Self.store, work: work, story: story)) { _, _ in }
        return (r, try JSONDecoder().decode(JSONValue.self, from: r.report).object ?? [:], work)
    }

    func testPhoneAndWordsFallback() async throws {
        let (r, report, work) = try await make("phone")
        defer { try? FileManager.default.removeItem(at: work) }
        XCTAssertTrue(FileManager.default.fileExists(atPath: r.reel.path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: r.poster.path))
        for k in ["title", "seconds", "musicCredit", "engine", "writer", "voice", "way", "stages"] { XCTAssertNotNil(report[k], "report has no \(k)") }
        XCTAssertEqual(report["way"]?.string, "phone")
        XCTAssertEqual(report["writer"]?.string, "bank")
        XCTAssertEqual(report["network"], [], "a phone make with no relay asks for nothing")
        XCTAssertEqual(report["extra"]?["seed"]?.int, Int(Date().timeIntervalSince1970 / 86_400), "no seed given: the day number")
        XCTAssertEqual(report["extra"]?["name"]?.string, "localreel-recap-\(work.lastPathComponent)", "the make's name carries the make id")
        XCTAssertFalse(FileManager.default.fileExists(atPath: work.appendingPathComponent("make").path), "the make's scratch is deleted")

        let asked = Asked()
        let (_, words, work2) = try await make("words") { request in asked.set(request); return nil }
        defer { try? FileManager.default.removeItem(at: work2) }
        XCTAssertNotNil(asked.data, "story was asked")
        XCTAssertEqual(words["writer"]?.string, "bank")
        XCTAssertEqual(words["storyError"]?.string, "no story came back")
    }
}

private final class Asked: @unchecked Sendable {
    private let lock = NSLock()
    private var d: Data?
    func set(_ x: Data) { lock.withLock { d = x } }
    var data: Data? { lock.withLock { d } }
}
