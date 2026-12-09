import AVFoundation
import Foundation
import ReelCore
import XCTest
@testable import ReelEngineJS

// The engine bundle in JavaScriptCore against the golden reels (LOCALREEL_GOLDEN = engine/work/golden or one golden folder; skipped
// when unset). Results print as "proof:" lines. Nothing here writes under engine/: pieces and pictures go to a temporary folder.

final class ReelEngineJSTests: XCTestCase {
    /// The engine folder above LOCALREEL_GOLDEN (engine/work/golden[/name]); else the checkout this file sits in.
    static let root: EngineRoot = {
        var u = URL(fileURLWithPath: ProcessInfo.processInfo.environment["LOCALREEL_GOLDEN"] ?? "/").standardizedFileURL
        while u.path != "/" && !FileManager.default.fileExists(atPath: u.appendingPathComponent("lib/render.mjs").path) { u.deleteLastPathComponent() }
        return u.path == "/" ? .checkout() : EngineRoot(u)
    }()
    static let packed = EngineRoot(root.url.appendingPathComponent("../mobile/localreel/assets-local/engine-root").standardizedFileURL)
    static let fonts = root.url("assets/fonts")
    static let scratch = FileManager.default.temporaryDirectory.appendingPathComponent("reelenginejs-tests", isDirectory: true)

    func goldens() throws -> [URL] {
        guard let g = ProcessInfo.processInfo.environment["LOCALREEL_GOLDEN"], !g.isEmpty else { throw XCTSkip("LOCALREEL_GOLDEN is not set") }
        let u = URL(fileURLWithPath: g), fm = FileManager.default
        if fm.fileExists(atPath: u.appendingPathComponent("tl.json").path) { return [u] }
        return try fm.contentsOfDirectory(at: u, includingPropertiesForKeys: nil).filter { fm.fileExists(atPath: $0.appendingPathComponent("renderplan.json").path) }
            .sorted { $0.path < $1.path }
    }
    func json(_ u: URL) throws -> JSONValue { try ReelJSON.read(JSONValue.self, from: u) }
    func text(_ v: some Encodable) throws -> String { String(decoding: try ReelJSON.encoder().encode(v), as: UTF8.self) }
    static func ms(_ t0: UInt64) -> Double { Double(DispatchTime.now().uptimeNanoseconds - t0) / 1e6 }

    /// timeline then renderPlan as dump-renderplan.mjs ran them; the raw JSON of both and the typed timeline output.
    func run(_ e: EngineJS, _ dir: URL, work: String) async throws -> (tl: JSONValue, plan: JSONValue, out: TimelineOutput, ms: (Double, Double)) {
        let inputs = try ReelJSON.read(EngineInputs.self, from: dir.appendingPathComponent("inputs.json"))
        var t0 = DispatchTime.now().uptimeNanoseconds
        let raw = try await e.call("timeline", json: "[" + (try text(["inputs": try JSONValue(encoding: inputs), "work": .string(work)] as [String: JSONValue])) + "]")
        let tms = Self.ms(t0)
        let out = try ReelJSON.decoder().decode(TimelineOutput.self, from: Data(raw.utf8))
        let rawTL = try ReelJSON.decoder().decode(JSONValue.self, from: Data(raw.utf8))["tl"]!
        XCTAssertEqual(try JSONValue(encoding: out.tl), rawTL, "the typed Timeline keeps every value")
        let mix = try json(dir.appendingPathComponent("mix.json"))
        let lift = (mix["sources"]?.array ?? []).filter { $0["kind"]?.string == "voice" }.map { $0["lift"]?.double ?? 1 }
        let req = RenderPlanRequest(genre: Genre(rawValue: inputs.genre)!, tl: out.tl, bed: out.bed, lift: lift, frames: true, owner: inputs.owner, plan: out.plan, graph: true)
        t0 = DispatchTime.now().uptimeNanoseconds
        let plan = try await e.call("renderPlan", json: "[" + (try text(req)) + "]")
        return (rawTL, try ReelJSON.decoder().decode(JSONValue.self, from: Data(plan.utf8)), out, (tms, Self.ms(t0)))
    }

    // (a) recorded host answers (exec and measureText from hostcalls.json): tl.json and renderplan.json exactly.
    func testRecordedGoldens() async throws {
        var total = Diff()
        for dir in try goldens() {
            let calls = try json(dir.appendingPathComponent("hostcalls.json"))
            for (name, measure) in [("recorded", RecordedMeasure(calls) as TextMeasuring), ("coretext", CoreTextMeasure(fonts: Self.fonts))] {
                let host = RecordedHost(calls), e = EngineJS(measure: measure, root: Self.root, host: host)
                let golden = try json(dir.appendingPathComponent("tl.json"))["tl"]!, work = String(golden["pieces"]!.string!.dropLast("/pieces".count))
                let r = try await run(e, dir, work: work)
                var d = Diff(), t = Diff()
                t.walk(r.tl, golden, "tl")
                d.walk(r.plan, try json(dir.appendingPathComponent("renderplan.json")), "renderplan")
                print("proof: (a) \(dir.lastPathComponent) measure=\(name): tl.json \(t.diffs) of \(t.leaves) differ (\(t.noise) last-bit); renderplan.json \(d.diffs) of \(d.leaves) differ\(d.summary), \(d.noise) last-bit (max \(d.maxNoise)); exec replayed \(host.replayed), unrecorded measures \((measure as? RecordedMeasure)?.misses ?? 0)")
                d.leaves += t.leaves; d.diffs += t.diffs; d.first += t.first
                XCTAssertTrue(host.misses.isEmpty, "unrecorded exec: \(host.misses.prefix(3))")
                if name == "recorded" { XCTAssertEqual(d.diffs, 0, d.first.joined(separator: "\n")); total.leaves += d.leaves; total.diffs += d.diffs }
            }
        }
        print("proof: (a) all goldens, recorded answers: \(total.diffs) of \(total.leaves) values differ")
    }

    // (b) live: AVFoundation probes of the real media, pieces as descriptors in a scratch folder, Core Text. Every difference listed.
    func testLiveGoldens() async throws {
        for dir in try goldens() {
            let golden = try json(dir.appendingPathComponent("tl.json"))["tl"]!, goldenWork = String(golden["pieces"]!.string!.dropLast("/pieces".count))
            let work = Self.scratch.appendingPathComponent("live-\(dir.lastPathComponent)")
            try? FileManager.default.removeItem(at: work)
            let e = EngineJS(root: Self.root, work: work)
            let r = try await run(e, dir, work: work.path)
            // the pieces' folder is this run's, not the Mac's
            func moved(_ v: JSONValue) throws -> JSONValue {
                try ReelJSON.decoder().decode(JSONValue.self, from: Data(try text(v).replacingOccurrences(of: work.path, with: goldenWork).utf8))
            }
            var dt = Diff(), dp = Diff()
            dt.walk(try moved(r.tl), golden, "tl")
            dp.walk(try moved(r.plan), try json(dir.appendingPathComponent("renderplan.json")), "renderplan")
            print("proof: (b) \(dir.lastPathComponent) live: tl.json \(dt.diffs) of \(dt.leaves) differ\(dt.summary); renderplan.json \(dp.diffs) of \(dp.leaves) differ\(dp.summary); timeline \(Int(r.ms.0)) ms, renderPlan \(Int(r.ms.1)) ms")
            for f in dt.first.prefix(4) { print("    \(f)") }
            // A real piece's byte count (the upload size, report only) cannot be known without encoding it: the only difference allowed.
            XCTAssertEqual(dt.diffs, dt.byKey["bytes"] ?? 0, dt.first.joined(separator: "\n"))
            XCTAssertEqual(dp.diffs, dp.byKey["bytes"] ?? 0, dp.first.joined(separator: "\n"))
        }
    }

    // The probe against the recorded ffprobe answers of every source the goldens probed: the fields the timeline reads.
    func testProbeMatchesFFprobe() async throws {
        var n = 0, same = 0, off: [String] = []
        for dir in try goldens() {
            for c in try json(dir.appendingPathComponent("hostcalls.json"))["calls"]!.array! where c["kind"]?.string == "probe" {
                let file = c["args"]![1]!.array!.last!.string!
                guard !file.contains("/pieces/"), let out = c["answer"]?["stdout"]?.string else { continue }
                let want = try ReelJSON.decoder().decode(ProbeResult.self, from: Data(out.utf8))
                let got = try await EngineProbe().probe(URL(fileURLWithPath: file))
                func rate(_ p: ProbeResult) -> Double { let f = (p.video?.avg_frame_rate ?? "0/1").split(separator: "/").compactMap { Double($0) }; return f.count == 2 && f[1] != 0 ? f[0] / f[1] : 0 }
                func key(_ p: ProbeResult) -> String { "\(p.video?.width ?? 0)x\(p.video?.height ?? 0) rot \(p.rotation) sar \(p.video?.sample_aspect_ratio ?? "-") rate \(rate(p)) audio \(p.hasAudio)" }
                n += 1
                if key(got) == key(want) { same += 1 } else { off.append("\(URL(fileURLWithPath: file).lastPathComponent): \(key(got)) vs ffprobe \(key(want))") }
            }
        }
        print("proof: probe: \(same) of \(n) source probes equal ffprobe on size, rotation, SAR, avg_frame_rate (exact) and sound")
        XCTAssertEqual(same, n, off.joined(separator: "\n"))
    }

    // prepare() against inputs.json, on the packed engine root (cache/stack-levels.json gives the stems' gain as on the phone).
    func testPrepareMatchesInputs() async throws {
        let packed = Self.packed
        guard FileManager.default.fileExists(atPath: packed.stackLevels.path) else { throw XCTSkip("no packed engine root (scripts/pack-engine-root.sh)") }
        for dir in try goldens() {
            let inputs = try ReelJSON.read(EngineInputs.self, from: dir.appendingPathComponent("inputs.json"))
            let name = inputs.seeds["roll"]!.split(separator: "|").dropLast(2).joined(separator: "|")
            let e = EngineJS(root: packed, fonts: Self.fonts)
            let got = try await e.prepare(PrepareRequest(name: name, owner: inputs.owner, genre: Genre(rawValue: inputs.genre)!, plan: inputs.plan, items: inputs.items,
                                                         vo: inputs.vo, muted: inputs.muted, assets: AssetFolders()))
            var want = try ReelJSON.decoder().decode(JSONValue.self, from: Data(try text(inputs).replacingOccurrences(of: Self.root.url("assets").path + "/", with: packed.url("assets").path + "/").utf8))
            for k in ["env", "arrange", "transitions_knob"] { want[k] = nil } // the make's switches; timeline() decides the other two
            var d = Diff()
            var g = try JSONValue(encoding: got)
            g["env"] = nil
            d.walk(g, want, "inputs")
            print("proof: prepare \(dir.lastPathComponent): \(d.diffs) of \(d.leaves) values of inputs.json differ\(d.summary)")
            XCTAssertEqual(d.diffs, 0, d.first.joined(separator: "\n"))
        }
    }

    // (c) story() with a canned writer (js/check/story.js's stand-in) on a recap's and a roast's notes, the writer's pictures made for real.
    func testStoryCannedWriter() async throws {
        for dir in try goldens() where ["recap-dec1", "roast-dec1"].contains(dir.lastPathComponent) {
            let inputs = try ReelJSON.read(EngineInputs.self, from: dir.appendingPathComponent("inputs.json"))
            let frames = Self.scratch.appendingPathComponent("frames-\(dir.lastPathComponent)")
            let items = try copied(inputs.items, to: frames)
            let genre = Genre(rawValue: inputs.genre)!, writer = CannedWriter(usable: items.filter { $0.desc != nil && $0.desc?.sensitive != true }.map(\.id))
            let e = EngineJS(root: Self.root)
            let t0 = DispatchTime.now().uptimeNanoseconds
            let plan = try await e.story(StoryRequest(items: items, genre: genre, owner: inputs.owner, seed: 20431), writer: writer)
            let ms = Self.ms(t0)
            let lint = try await e.checkPlan(plan, items: items, genre: genre, owner: inputs.owner)
            let small = (try FileManager.default.contentsOfDirectory(atPath: frames.path)).filter { $0.hasSuffix(".s.jpg") }.count
            print("proof: (c) story \(dir.lastPathComponent): path \(plan.path?.used ?? "-") (\(plan.path?.why ?? "no fallback")), calls \((plan.calls ?? []).map(\.kind).joined(separator: ",")), issues \(plan.issues ?? []), checkPlan \(lint), \(plan.beats.count) beats, \(writer.kinds.count) writer requests (\(writer.pictures) pictures labelled), \(small) small JPEGs made, \(Int(ms)) ms")
            XCTAssertEqual(plan.path?.used, "skeleton")
            XCTAssertEqual(plan.issues ?? [], [])
            XCTAssertEqual(lint, [])
            XCTAssertGreaterThan(small, 0)
            // the pipeline's fallbacks through the same context
            let fallback = try await e.planWithoutWriter(items: items, genre: genre)
            let fixed = try await e.fixPlan(try await e.repairPlan(fallback, items: items))
            let bleeped = try await e.bleepPlan(fixed, items: items, genre: genre, owner: inputs.owner)
            print("proof: (c) fallback plan \(dir.lastPathComponent): \(bleeped.beats.count) beats, checkPlan \(try await e.checkPlan(bleeped, items: items, genre: genre, owner: inputs.owner).count) issues")
        }
    }

    /// The items with their frames copied to `dir`: the writer's small pictures are made beside the frames, never beside the golden's.
    func copied(_ items: [SensedItem], to dir: URL) throws -> [SensedItem] {
        try? FileManager.default.removeItem(at: dir)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return try items.map { var i = $0
            i.frames = try i.frames.map { var f = $0
                let to = dir.appendingPathComponent(URL(fileURLWithPath: f.file).lastPathComponent)
                if !FileManager.default.fileExists(atPath: to.path) { try FileManager.default.copyItem(atPath: f.file, toPath: to.path) }
                f.file = to.path
                return f
            }
            return i
        }
    }

    // (d) cold and warm: the bundle's load, then timeline + renderPlan twice on one context (live host).
    func testTimings() async throws {
        guard let dir = try goldens().first(where: { $0.lastPathComponent == "roast-dec1" }) ?? goldens().first else { return }
        let work = Self.scratch.appendingPathComponent("timing")
        let t0 = DispatchTime.now().uptimeNanoseconds
        let e = EngineJS(root: Self.root, work: work)
        let cold = try await run(e, dir, work: work.path), coldAll = Self.ms(t0)
        let warm = try await run(e, dir, work: work.path)
        let jit = ProcessInfo.processInfo.environment["JSC_useJIT"] ?? "default"
        print("proof: (d) \(dir.lastPathComponent) JSC_useJIT=\(jit): bundle load \(Int(e.loadMs ?? 0)) ms; cold timeline \(Int(cold.ms.0)) ms + renderPlan \(Int(cold.ms.1)) ms (\(Int(coldAll)) ms from a new EngineJS); warm timeline \(Int(warm.ms.0)) ms + renderPlan \(Int(warm.ms.1)) ms")
    }

    // Errors: a JS exception comes back with its stack; an exec nobody answers fails the call even where the JS catches it; cancel is prompt.
    func testErrorsAndCancel() async throws {
        let e = EngineJS(root: Self.root)
        do { _ = try await e.call("timeline", json: #"[{"inputs": {"genre": "nope", "seeds": {}}, "work": "/tmp/x"}]"#); XCTFail("no error") } catch let x as EngineJSError {
            XCTAssertTrue(x.message.contains("no genre"), x.message)
            XCTAssertTrue(x.stack.contains("engine.bundle.js"), x.stack)
            print("proof: JS error: \(x.message) | stack starts \(x.stack.prefix(80).replacingOccurrences(of: "\n", with: " "))")
        }
        for kind in [HostExec.Kind.mixAudio, .mux, .trimSilence, .synthSound, .bleepTone, .unknown] {
            let args: [String] = switch kind {
            case .mixAudio: ["-i", "a.wav", "-filter_complex", "[0:a]anull[aout]", "-map", "[aout]", "out.wav"]
            case .mux: ["-f", "concat", "-i", "list.txt", "out.mp4"]
            case .trimSilence: ["-i", "a.wav", "-af", "silenceremove=1:0:-42dB", "b.wav"]
            case .synthSound: ["-f", "lavfi", "-i", "anoisesrc", "x.wav"]
            case .bleepTone: ["-f", "lavfi", "-i", "sine=frequency=1000", "x.wav"]
            default: ["-i", "a", "b"]
            }
            XCTAssertEqual(HostExec(cmd: "ffmpeg", args: args).kind, kind)
            do { _ = try await NativeHost(root: Self.root).exec("ffmpeg", args); XCTFail("\(kind) answered") } catch let x as UnsupportedExec { XCTAssertEqual(x.kind, kind) }
        }
        // every exec refused: the JS falls back (stills for clips) and would finish; the call must fail instead
        if let dir = try? goldens().first {
            let refuse = EngineJS(root: Self.root, host: RefusingHost())
            do { _ = try await run(refuse, dir, work: Self.scratch.appendingPathComponent("refused").path); XCTFail("refused exec passed silently") } catch let x as UnsupportedExec {
                print("proof: unsupported exec fails the call: \(x.description.prefix(90))")
            }
        }
        // cancel a story whose writer takes 30 s
        guard let dir = try? goldens().first else { return }
        let items = try copied(try ReelJSON.read(EngineInputs.self, from: dir.appendingPathComponent("inputs.json")).items, to: Self.scratch.appendingPathComponent("frames-cancel"))
        let slow = Task { try await e.story(StoryRequest(items: items, genre: .roast), writer: CannedWriter(usable: items.map(\.id), delay: 30)) }
        try await Task.sleep(nanoseconds: 300_000_000)
        let t0 = DispatchTime.now().uptimeNanoseconds
        slow.cancel()
        let r = await slow.result
        print("proof: cancel returned in \(String(format: "%.1f", Self.ms(t0))) ms: \(r)")
        if case .failure(let x) = r { XCTAssertTrue(x is CancellationError, "\(x)") }
        if case .success = r { XCTFail("not cancelled") }
        XCTAssertLessThan(Self.ms(t0), 1000)
    }

    #if os(macOS)
    // leakSound against ffmpeg's own (ffmpeg as the instrument only): length and the difference of the two waves.
    func testLeakSoundAgainstFFmpeg() async throws {
        let leak = Self.root.url("assets/leaks-local/leak-01.mp4"), ff = "/opt/homebrew/bin/ffmpeg"
        guard FileManager.default.fileExists(atPath: leak.path), FileManager.default.fileExists(atPath: ff) else { throw XCTSkip("no leak or no ffmpeg") }
        let dir = Self.scratch.appendingPathComponent("leak")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let tail = ["-ss", "0.200", "-t", "0.533", "-i", leak.path, "-vn", "-af", "afade=t=in:d=0.03,afade=t=out:st=0.433:d=0.1", "-ar", "48000", "-ac", "2"]
        let mine = dir.appendingPathComponent("mine.wav").path, theirs = dir.appendingPathComponent("ffmpeg.wav").path
        XCTAssertEqual(HostExec(cmd: "ffmpeg", args: tail + [mine]).kind, .leakSound)
        _ = try await NativeHost(root: Self.root).exec("ffmpeg", ["-hide_banner", "-loglevel", "error", "-nostdin", "-y"] + tail + [mine])
        let p = Process()
        p.executableURL = URL(fileURLWithPath: ff)
        p.arguments = ["-hide_banner", "-loglevel", "error", "-nostdin", "-y"] + tail + [theirs]
        try p.run(); p.waitUntilExit()
        let a = try pcm(mine), b = try pcm(theirs)
        let n = min(a.count, b.count)
        var err = 0.0, sig = 0.0
        for i in 0..<n { err += Double((a[i] - b[i]) * (a[i] - b[i])); sig += Double(b[i] * b[i]) }
        let snr = 10 * log10(sig / max(err, 1e-12))
        print("proof: leakSound: \(a.count / 2) frames vs ffmpeg \(b.count / 2); signal to difference \(String(format: "%.1f", snr)) dB")
        XCTAssertLessThan(abs(a.count - b.count) / 2, 1100) // within 23 ms (an AAC frame of seek slack)
    }
    #endif
}

#if os(macOS)
func pcm(_ path: String) throws -> [Float] {
    let f = try AVAudioFile(forReading: URL(fileURLWithPath: path))
    let b = AVAudioPCMBuffer(pcmFormat: f.processingFormat, frameCapacity: AVAudioFrameCount(f.length))!
    try f.read(into: b)
    let ch = b.floatChannelData!
    return (0..<Int(b.frameLength)).flatMap { [ch[0][$0], ch[Int(f.processingFormat.channelCount) - 1][$0]] }
}
#endif

/// A deep comparison of two JSON values (js/check/diff.js): leaves compared, how many differ, by last key.
/// `noise`: numbers within 1e-12 (relative) of each other, not counted as differences: V8 (which made the goldens) and JSC round `**`
/// differently in the last bit (text.mjs back() uses (p - 1) ** 3; node and jsc print -0.827342348851244 vs -0.8273423488512441).
struct Diff {
    var leaves = 0, diffs = 0, maxAbs = 0.0, noise = 0, maxNoise = 0.0
    var first: [String] = []
    var byKey: [String: Int] = [:]
    var summary: String { byKey.isEmpty ? "" : " (" + byKey.sorted { $0.value > $1.value }.map { "\($0.key) \($0.value)" }.joined(separator: ", ") + String(format: "; max |d| %g)", maxAbs) }

    mutating func walk(_ a: JSONValue?, _ b: JSONValue?, _ path: String) {
        switch (a, b) {
        case (.object(let x)?, .object(let y)?):
            for k in Set(x.keys).union(y.keys) { walk(x[k], y[k], "\(path).\(k)") }
        case (.array(let x)?, .array(let y)?):
            for i in 0..<max(x.count, y.count) { walk(i < x.count ? x[i] : nil, i < y.count ? y[i] : nil, "\(path)[\(i)]") }
        default:
            leaves += 1
            if a == b { return }
            if let x = a?.double, let y = b?.double, x.isFinite, y.isFinite {
                if abs(x - y) <= 1e-12 * max(1, abs(y)) { noise += 1; maxNoise = max(maxNoise, abs(x - y)); return }
                maxAbs = max(maxAbs, abs(x - y))
            }
            diffs += 1
            let key = path.split(separator: ".").last.map { String($0.split(separator: "[").first ?? "") } ?? path
            byKey[key, default: 0] += 1
            if first.count < 12 { first.append("\(path): \(a.map { "\($0)" }?.prefix(100) ?? "missing") vs \(b.map { "\($0)" }?.prefix(100) ?? "missing")") }
        }
    }
}

/// exec answered from a golden's hostcalls.json; ffmpeg made no files there, so rename does nothing.
final class RecordedHost: EngineHost {
    var answers: [String: HostExecAnswer] = [:], misses: [String] = [], replayed = 0
    init(_ hostcalls: JSONValue) {
        for c in hostcalls["calls"]?.array ?? [] where c["fn"]?.string == "exec" {
            let cmd = c["args"]![0]!.string!, args = c["args"]![1]!.array!.compactMap(\.string)
            answers[RecordedHost.key(cmd, args)] = HostExecAnswer(stdout: c["answer"]?["stdout"]?.string ?? "", stderr: c["answer"]?["stderr"]?.string ?? "")
        }
    }
    static func key(_ cmd: String, _ args: [String]) -> String { ([cmd] + args).joined(separator: "\u{1}") }
    func exec(_ cmd: String, _ args: [String]) async throws -> HostExecAnswer {
        guard let a = answers[RecordedHost.key(cmd, args)] else { misses.append(args.joined(separator: " ")); throw ReelError.failed("unrecorded exec") }
        replayed += 1
        return a
    }
    func rename(_ from: String, to: String) throws {}
}

/// measureText answered from hostcalls.json (Skia's answers on the Mac), else Core Text.
final class RecordedMeasure: TextMeasuring {
    var answers: [String: TextMetrics] = [:], misses = 0
    let fallback = CoreTextMeasure(fonts: ReelEngineJSTests.fonts)
    init(_ hostcalls: JSONValue) {
        for c in hostcalls["calls"]?.array ?? [] where c["fn"]?.string == "measureText" {
            let a = c["args"]!.array!, r = c["answer"]!
            answers[RecordedMeasure.key(a[3].string!, a[0].string!, a[1].double!, a[2].double!, a[4].string ?? "400", a[5].bool ?? false)] =
                TextMetrics(width: r["width"]!.double!, ascent: r["ascent"]!.double!, descent: r["descent"]!.double!, left: r["left"]?.double ?? 0, right: r["right"]?.double ?? 0)
        }
    }
    static func key(_ t: String, _ f: String, _ s: Double, _ sp: Double, _ w: String, _ i: Bool) -> String { "\(f)|\(s)|\(sp)|\(t)|\(w)|\(i)" }
    func measure(_ text: String, family: String, size: Double, letterSpacing: Double, weight: String, italic: Bool) -> TextMetrics {
        if let a = answers[RecordedMeasure.key(text, family, size, letterSpacing, weight, italic)] { return a }
        misses += 1
        return fallback.measure(text, family: family, size: size, letterSpacing: letterSpacing, weight: weight, italic: italic)
    }
}

/// Every exec refused as no host's job.
final class RefusingHost: EngineHost {
    func exec(_ cmd: String, _ args: [String]) async throws -> HostExecAnswer { throw UnsupportedExec(kind: .unknown, owner: "test", args: args) }
    func rename(_ from: String, to: String) throws {}
}

/// js/check/story.js's stand-in: canned picks and lines, no model.
final class CannedWriter: LineWriting, @unchecked Sendable {
    let name = "canned", variant = "test"
    let usable: [String], delay: Double
    var kinds: [WriterRequest.Kind] = [], pictures = 0
    let lock = NSLock()
    init(usable: [String], delay: Double = 0) { self.usable = usable; self.delay = delay }
    static let say = "that box goes up the stairs again before the van comes back and nobody asks why".split(separator: " ").map(String.init)
    static let caps = ["going for it again", "third try counts", "nobody asked for this", "still not done", "one more, he said", "worth the wait", "it had to be tonight", "the plan held"]

    func answer(_ r: WriterRequest) async throws -> WriterAnswer {
        if delay > 0 { try await Task.sleep(nanoseconds: UInt64(delay * 1e9)) }
        lock.withLock { kinds.append(r.kind); pictures += r.context.filter { $0.hasPrefix("Picture of") }.count }
        let data: JSONValue
        switch r.kind {
        case .pick:
            let item = r.prompt.firstMatch(of: #/the item is (c\d+)/#).map { String($0.1) } ?? usable.first ?? ""
            data = ["payoff": ["item": .string(item), "start": 0], "premise": "A box goes up, then the van leaves.", "angle": "the box",
                    "spine": .array(usable.prefix(2).map { .string($0) }), "montage": [], "cutaway": ""]
        case .lines:
            let re = try NSRegularExpression(pattern: #"^(\d+)\. (?!montage)[^|]*\| shows [^|]*\| at most (\d+) words"#, options: .anchorsMatchLines)
            let ns = r.prompt as NSString
            let beats: [JSONValue] = re.matches(in: r.prompt, range: NSRange(location: 0, length: ns.length)).map { m in
                let n = Int(ns.substring(with: m.range(at: 1)))!, cap = Int(ns.substring(with: m.range(at: 2)))!
                return ["n": .number(Double(n)), "say": .string(CannedWriter.say.prefix(max(1, min(cap, CannedWriter.say.count))).joined(separator: " ")),
                        "text": .string(CannedWriter.caps[(n - 1) % CannedWriter.caps.count])]
            }
            data = ["title": "Box", "beats": .array(beats)]
        case .patch:
            data = ["beats": [], "title": "", "end_card": ""]
        case .draft:
            throw ReelError.failed("the stand-in writes no full draft: the skeleton was expected")
        }
        return WriterAnswer(text: String(decoding: try ReelJSON.encoder().encode(data), as: UTF8.self), model: "canned")
    }
}

