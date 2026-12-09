import Foundation
import ReelCore
import ReelSenses
import XCTest

/// The engine's checkout (for its lib/ingest.mjs) and node, or nil: those checks skip (a public checkout without node still passes).
enum Engine {
    /// engine/: LOCALREEL_GOLDEN is engine/work/golden (or one golden in it); else beside this checkout.
    static let root: URL = {
        if var g = ProcessInfo.processInfo.environment["LOCALREEL_GOLDEN"].map({ URL(fileURLWithPath: $0) }) {
            while g.pathComponents.count > 1, g.lastPathComponent != "work" { g.deleteLastPathComponent() }
            if g.lastPathComponent == "work" { return g.deletingLastPathComponent() }
        }
        return URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../../../engine").standardizedFileURL
    }()
    static var node: String? {
        ["/opt/homebrew/bin/node", "/usr/local/bin/node", "/usr/bin/node"].first { FileManager.default.isExecutableFile(atPath: $0) }
    }
    #if os(macOS)
    /// Runs `script` (an ES module, cwd = engine/) with `input` on stdin; its stdout parsed as JSON.
    static func run(_ script: String, input: Data) throws -> JSONValue {
        guard let node else { throw XCTSkip("no node") }
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("reelsenses-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dir) }
        let js = dir.appendingPathComponent("check.mjs"), inp = dir.appendingPathComponent("in.json")
        try script.write(to: js, atomically: true, encoding: .utf8)
        try input.write(to: inp)
        let p = Process()
        p.executableURL = URL(fileURLWithPath: node)
        p.arguments = [js.path, inp.path]
        p.currentDirectoryURL = root
        let out = Pipe(), err = Pipe()
        p.standardOutput = out; p.standardError = err
        try p.run()
        let data = out.fileHandleForReading.readDataToEndOfFile(), e = err.fileHandleForReading.readDataToEndOfFile()
        p.waitUntilExit()
        guard p.terminationStatus == 0 else { throw ReelError.failed("node: \(String(decoding: e, as: UTF8.self))") }
        return try ReelJSON.decoder().decode(JSONValue.self, from: data)
    }
    #endif
}

final class ReelSensesTests: XCTestCase {
    func testBuilds() {
        XCTAssertNotNil(AppleSenses() as MediaSensing)
    }

    func testJSNumbers() {
        XCTAssertEqual(Ingest.fixed(0.125, 2), 0.13) // JS picks the larger n on a tie; printf would give 0.12
        XCTAssertEqual(Ingest.fixed(1.005, 2), 1.0)  // 1.00499999... in binary
        XCTAssertEqual(Ingest.fixed(-2.5, 0), -3)
        XCTAssertEqual(Ingest.fixed(0.5625, 3), 0.563)
        XCTAssertEqual(Ingest.jsRound(-20.5), -20)
        XCTAssertEqual(Ingest.jsRound(2.5), 3)
        XCTAssertEqual(Ingest.ffTime(4799.0 / 48000), 0.0999792)
        XCTAssertEqual(Ingest.ffTime(1094399.0 / 48000), 22.799979)
        XCTAssertEqual(Ingest.ffTime(1.0 / 6), 0.166667)
        XCTAssertEqual(Ingest.ffTime(0), 0)
    }

    /// Every ported helper against the engine's own function (engine/lib/ingest.mjs in node) on random and edge inputs.
    func testPortsMatchEngine() throws {
        #if os(macOS)
        guard FileManager.default.fileExists(atPath: Engine.root.appendingPathComponent("lib/ingest.mjs").path), Engine.node != nil else { throw XCTSkip("no engine or node") }
        var g = SystemRandomNumberGenerator()
        func r(_ a: Double, _ b: Double) -> Double { Double.random(in: a..<b, using: &g) }
        func q(_ x: Double, _ d: Int = 3) -> Double { (x * pow(10, Double(d))).rounded() / pow(10, Double(d)) }
        var cases: [JSONValue] = []
        var swift: [JSONValue] = []
        let n = { (x: Double) in JSONValue.number(x) }
        for k in 0..<300 {
            let dur = k % 7 == 0 ? q(r(0.3, 2)) : q(r(0.3, 90), 6)
            let faces = (0..<Int.random(in: 0...3)).map { _ in q(r(0, dur), 2) }, loud = (0..<Int.random(in: 0...3)).map { _ in q(r(0, dur), 6) }
            let cuts = (0..<Int.random(in: 0...3)).map { _ in q(r(0, dur), 6) }, speech: Double? = Bool.random() ? q(r(0, dur), 1) : nil
            let series = (0..<Int.random(in: 0...40)).map { _ in (q(r(0, dur), 6), q(r(-30, 10), 1)) }
            let minV = q(r(-20, 5), 1)
            let motion = (0..<Int.random(in: 0...200)).map { i in (Ingest.ffTime(Double(i) / 6), q(r(0, 0.4), 6)) }
            let level = (0..<Int.random(in: 0...300)).map { i in (max(0, Ingest.ffTime(Double(i + 1) / 10 - 1 / 48000.0) - 0.2), q(r(-60, -5), 1)) }
            cases.append(["dur": n(dur), "faces": .array(faces.map(n)), "loud": .array(loud.map(n)), "cuts": .array(cuts.map(n)), "speech": speech.map(n) ?? .null,
                          "series": .array(series.map { [n($0.0), n($0.1)] }), "min": n(minV),
                          "motion": .array(motion.map { [n($0.0), n($0.1)] }), "level": .array(level.map { [n($0.0), n($0.1)] }),
                          "fixed": .array((0..<20).map { _ in n(q(r(-100, 100), Int.random(in: 2...5))) })])
            let c = Ingest.curveOf(motion: motion, level: level, dur: dur)
            swift.append(["pick": .array(Ingest.pickTimes(dur: dur, faces: faces, speech: speech, loud: loud, cuts: cuts).map(n)),
                          "peaks": .array(Ingest.peaks(series, min: minV).map(n)),
                          "curve": ["motion": .array(c.motion.map(n)), "loud": .array(c.loud.map(n))]])
        }
        // faces: tracks that drift, with expressions; sounds: real classifier ids; heard lines
        let ids = ["speech", "shout", "laughter", "music", "guitar", "drum_kit", "dog", "dog_bark", "cat_meow", "door_slam", "thump_thud", "applause", "singing", "silence", "wind", "bird_chirp_tweet", "cheering"]
        var faceCases: [JSONValue] = [], soundCases: [JSONValue] = [], heardCases: [JSONValue] = []
        for _ in 0..<60 {
            var x = r(0.1, 0.6), y = r(0.1, 0.6), x2 = r(0.1, 0.6)
            let samples = (0..<Int.random(in: 0...60)).map { i -> Ingest.FaceFrame in
                x += r(-0.05, 0.05); y += r(-0.05, 0.05); x2 += r(-0.1, 0.1)
                var f = [[q(x), q(y), q(r(0.03, 0.4)), q(r(0.03, 0.4)), q(r(0, 0.5)), q(r(0, 0.4)), q(r(0, 0.2)), q(r(-0.5, 0.5)), q(r(-1, 1))]]
                if Bool.random() { f.append([q(x2), q(r(0, 0.8)), q(r(0.05, 0.3)), q(r(0.05, 0.3)), q(r(0, 0.5)), q(r(0, 0.4)), q(r(0, 0.2)), 0, 0]) }
                return .init(t: Ingest.fixed(Double(i) / 6, 2), f: Bool.random() || i % 5 != 0 ? f : [])
            }
            faceCases.append(.array(samples.map { ["t": n($0.t), "f": .array($0.f.map { .array($0.map(n)) })] }))
            var t = 0.0
            let windows = (0..<Int.random(in: 0...40)).map { _ -> Ingest.SoundWindow in
                defer { t += Bool.random() ? 0.75 : 2.25 }
                return .init(t0: t, t1: t + 1.5, l: (0..<Int.random(in: 1...4)).map { _ in .init(ids.randomElement()!, q(r(0.2, 1))) })
            }
            soundCases.append(try JSONValue(encoding: windows))
            let spans = Ingest.soundSpans(windows)
            let segs = (0..<Int.random(in: 0...6)).map { i in Ingest.Said(t0: q(r(0, 20), 2), t1: q(r(20, 30), 2), text: ["Thank you.", "[Music] hey there", "(laughs)", "No, it's not", "hey there", "ok 123"][i % 6],
                                                                    words: [(q(r(0, 5), 3), q(r(5, 9), 3), "hey"), (q(r(0, 5), 3), q(r(5, 9), 3), "there")]) }
            heardCases.append(["segs": .array(segs.map { ["t0": n($0.t0), "t1": n($0.t1), "text": .string($0.text), "words": .array($0.words.map { ["t0": n($0.t0), "t1": n($0.t1), "w": .string($0.w)] })] }),
                               "sounds": Bool.random() ? try JSONValue(encoding: spans) : .null])
        }
        let script = """
        import { readFileSync } from 'node:fs';
        import { pickTimes, peaks, curveOf, expressionScores, soundSpans, cleanHeard } from '\(Engine.root.appendingPathComponent("lib/ingest.mjs").absoluteString)';
        const I = JSON.parse(readFileSync(process.argv[2], 'utf8'));
        const out = { cases: I.cases.map(c => ({ pick: pickTimes(c.dur, c), peaks: peaks(c.series, c.min), curve: (({ motion, loud }) => ({ motion, loud }))(curveOf(c.motion, c.level, c.dur)),
          fixed: c.fixed.map(x => [+x.toFixed(0), +x.toFixed(1), +x.toFixed(2)]) })),
          faces: I.faces.map(s => { const e = expressionScores(s); return { scores: e, peaks: peaks(e, 3) }; }),
          sounds: I.sounds.map(w => soundSpans(w.map(x => ({ t0: x.t0, t1: x.t1, l: x.l })))),
          heard: I.heard.map(h => { const l = cleanHeard(h.segs, h.sounds); return { heard: l.map(({ words, ...x }) => x), words: l.flatMap((h, k) => (h.words ?? []).map(w => [+w.t0.toFixed(2), +w.t1.toFixed(2), w.w, k])) }; }) };
        process.stdout.write(JSON.stringify(out));
        """
        let input: JSONValue = ["cases": .array(cases), "faces": .array(faceCases), "sounds": .array(soundCases), "heard": .array(heardCases)]
        let js = try Engine.run(script, input: ReelJSON.encoder().encode(input))
        var bad = 0
        func same(_ a: JSONValue?, _ b: JSONValue?, _ what: String) { if a != b { bad += 1; if bad < 8 { print("DIFF \(what):\n swift \(String(describing: a))\n js    \(String(describing: b))") } } }
        for (i, c) in cases.enumerated() {
            let j = js["cases"]![i]!
            same(swift[i]["pick"], j["pick"], "pickTimes \(i)")
            same(swift[i]["peaks"], j["peaks"], "peaks \(i)")
            same(swift[i]["curve"], j["curve"], "curveOf \(i)")
            same(.array(c["fixed"]!.array!.map { x in .array([0, 1, 2].map { d in n(Ingest.fixed(x.double!, d)) }) }), j["fixed"], "toFixed \(i)")
        }
        for (i, f) in faceCases.enumerated() {
            let samples = f.array!.map { Ingest.FaceFrame(t: $0["t"]!.double!, f: $0["f"]!.array!.map { $0.array!.map { $0.double! } }) }
            let e = Ingest.expressionScores(samples)
            let jsScores = js["faces"]![i]!["scores"]!.array!.map { ($0[0]!.double!, $0[1]!.double!) }
            if jsScores.count != e.count || zip(jsScores, e).contains(where: { $0.0 != $1.0 || abs($0.1 - $1.1) > 1e-12 }) { same(.string("\(e)"), .string("\(jsScores)"), "expressionScores \(i)") }
            same(.array(Ingest.peaks(e, min: 3).map(n)), js["faces"]![i]!["peaks"], "expression peaks \(i)")
        }
        for (i, w) in soundCases.enumerated() {
            same(try JSONValue(encoding: Ingest.soundSpans(try w.decode(as: [Ingest.SoundWindow].self))), js["sounds"]![i], "soundSpans \(i)")
        }
        for (i, h) in heardCases.enumerated() {
            let segs = h["segs"]!.array!.map { s in Ingest.Said(t0: s["t0"]!.double!, t1: s["t1"]!.double!, text: s["text"]!.string!, words: s["words"]!.array!.map { ($0["t0"]!.double!, $0["t1"]!.double!, $0["w"]!.string!) }) }
            let sounds: [SoundSpan]? = h["sounds"] == .null ? nil : try h["sounds"]!.decode(as: [SoundSpan].self)
            let c = Ingest.cleanHeard(segs, sounds: sounds)
            same(try JSONValue(encoding: c.heard), js["heard"]![i]!["heard"], "cleanHeard \(i)")
            same(.array(c.words.map { .array($0) }), js["heard"]![i]!["words"], "cleanHeard words \(i)")
        }
        print("ports vs engine: \(cases.count * 4 + faceCases.count * 2 + soundCases.count + heardCases.count * 2) comparisons, \(bad) differ")
        XCTAssertEqual(bad, 0)
        #else
        throw XCTSkip("macOS only")
        #endif
    }

    func testRollHelpers() {
        func item(_ id: String, _ kind: String, _ hash: String, _ epoch: Double, look: String?, origin: String = "camera", gps: GPS? = nil) -> SensedItem {
            var it = SensedItem(.init(id: id, name: id, file: "/x/\(id)", kind: kind, hash: hash, epoch: epoch, origin: origin, dur: 0, hasAudio: false, aspect: 1))
            it.taken = "2026-12-01T10:00"; it.look = look; it.gps = gps
            return it
        }
        var items = [item("c01", "photo", "a", 0, look: "ffff000000000000", gps: GPS(lat: 40, lon: -84)),
                     item("c02", "photo", "b", 5000, look: "ffff000000000007", gps: GPS(lat: 40.0005, lon: -84)), // a burst: 3 bits apart
                     item("c03", "video", "a", 9000, look: nil, gps: GPS(lat: 40.1, lon: -84)), // same file as c01
                     item("c04", "photo", "c", 30000, look: "ffff000000000000")] // too late for the burst
        XCTAssertEqual(Ingest.duplicates(items).map { "\($0.item)>\($0.of)" }, ["1>0", "2>0"])
        Ingest.labelPlaces(&items)
        XCTAssertEqual(items.map(\.place), ["place A", "place A", "place B, about 7 miles from where the roll starts", nil])
        XCTAssertTrue(items.allSatisfy { $0.gps == nil })
        XCTAssertEqual(Ingest.mirrorVerdict(recorded: 2, flipped: 13), true)
        XCTAssertEqual(Ingest.mirrorVerdict(recorded: 20, flipped: 5), false)
        XCTAssertNil(Ingest.mirrorVerdict(recorded: 4, flipped: 9))
        XCTAssertEqual(Ingest.bigFrames(times: [0, 0.5, 2, 3, 3.5], sizes: [10, 50, 40, 45, 30]), [1, 3, 2])
    }
}
