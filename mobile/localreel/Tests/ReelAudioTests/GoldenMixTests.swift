import Accelerate
import XCTest
import ReelCore
@testable import ReelAudio

#if os(macOS)
/// The five golden reels mixed from their renderplan.json and compared with the audio of the engine's reel.mp4 (both decoded by ffmpeg).
/// LOCALREEL_GOLDEN=<engine/work/golden>. Outputs (private audio) go to .build-reelaudio/golden (gitignored).
final class GoldenMixTests: XCTestCase {
    static let names = ["recap-dec1", "recap-landen2", "roast-dec1", "roast-landen1", "roast-bry2"]
    var golden: URL!
    let out = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        .appendingPathComponent(".build-reelaudio/golden")

    override func setUp() async throws {
        guard let g = ProcessInfo.processInfo.environment["LOCALREEL_GOLDEN"] else { throw XCTSkip("LOCALREEL_GOLDEN unset") }
        try XCTSkipUnless(Instrument.available, "no ffmpeg")
        golden = URL(fileURLWithPath: g)
        try FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
    }

    func job(_ name: String) throws -> RenderJob {
        let dir = golden.appendingPathComponent(name)
        let plan = try ReelJSON.read(RenderPlan.self, from: dir.appendingPathComponent("renderplan.json"))
        let inputs = try ReelJSON.read(EngineInputs.self, from: dir.appendingPathComponent("inputs.json"))
        let ws = Workspace(root: out.appendingPathComponent("ws-\(name)"), cache: out.appendingPathComponent("cache"))
        return RenderJob(timeline: plan.tl, plan: plan, look: inputs.look, root: .checkout(), output: out.appendingPathComponent("\(name).mp4"), workspace: ws)
    }

    // MARK: metrics

    static func energy(_ x: [[Float]], _ r: Range<Int>) -> Double {
        var e = 0.0
        for c in x.indices { let lo = min(r.lowerBound, x[c].count), hi = min(r.upperBound, x[c].count); if hi > lo { var s: Float = 0; x[c][lo..<hi].withUnsafeBufferPointer { vDSP_svesq($0.baseAddress!, 1, &s, vDSP_Length(hi - lo)) }; e += Double(s) } }
        return e
    }
    static func db(_ e: Double, _ n: Int) -> Double { 10 * log10(max(e / Double(max(1, n)), 1e-12)) }

    static func corr(_ a: [[Float]], _ b: [[Float]], lag: Int = 0) -> Double {
        var ab = 0.0, aa = 0.0, bb = 0.0
        for c in 0..<2 {
            let n = min(a[c].count, b[c].count) - abs(lag)
            guard n > 0 else { continue }
            let ao = max(0, lag), bo = max(0, -lag)
            var d: Float = 0, p: Float = 0, q: Float = 0
            a[c].withUnsafeBufferPointer { ap in b[c].withUnsafeBufferPointer { bp in
                vDSP_dotpr(ap.baseAddress! + ao, 1, bp.baseAddress! + bo, 1, &d, vDSP_Length(n))
                vDSP_svesq(ap.baseAddress! + ao, 1, &p, vDSP_Length(n)); vDSP_svesq(bp.baseAddress! + bo, 1, &q, vDSP_Length(n))
            } }
            ab += Double(d); aa += Double(p); bb += Double(q)
        }
        return ab / max(1e-20, (aa * bb).squareRoot())
    }

    /// Energy per octave band (31.5 Hz ... 16 kHz) of the left+right sum, dB.
    static func octaves(_ x: [[Float]]) -> [Double] {
        let n = x[0].count, log2n = vDSP_Length(ceil(log2(Double(n)))), size = 1 << Int(log2n)
        var re = [Float](repeating: 0, count: size / 2), im = re
        var mono = [Float](repeating: 0, count: size)
        for i in 0..<n { mono[i] = x[0][i] + x[1][i] }
        let setup = vDSP_create_fftsetup(log2n, FFTRadix(kFFTRadix2))!
        defer { vDSP_destroy_fftsetup(setup) }
        var power = [Double](repeating: 0, count: size / 2)
        re.withUnsafeMutableBufferPointer { rp in im.withUnsafeMutableBufferPointer { ip in
            var split = DSPSplitComplex(realp: rp.baseAddress!, imagp: ip.baseAddress!)
            mono.withUnsafeBufferPointer { $0.baseAddress!.withMemoryRebound(to: DSPComplex.self, capacity: size / 2) { vDSP_ctoz($0, 2, &split, 1, vDSP_Length(size / 2)) } }
            vDSP_fft_zrip(setup, &split, 1, log2n, FFTDirection(FFT_FORWARD))
            for k in 1..<(size / 2) { power[k] = Double(rp[k] * rp[k] + ip[k] * ip[k]) }
        } }
        return [31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000].map { fc in
            let lo = Int(fc / 2.squareRoot() * Double(size) / 48000), hi = min(size / 2, Int(fc * 2.squareRoot() * Double(size) / 48000))
            return 10 * log10(max(1e-12, power[max(1, lo)..<max(lo + 1, hi)].reduce(0, +)))
        }
    }

    /// What plays in reel seconds a..<b (mix sources).
    static func playing(_ plan: MixPlan, _ a: Double, _ b: Double) -> String {
        plan.sources.compactMap { s -> String? in
            let t0 = s.t0 ?? 0, t1 = s.dur.map { t0 + $0 } ?? (s.kind == "bed" ? plan.total : t0 + 1.5)
            guard (s.kind == "bed" || (t0 < b && t1 > a)) else { return nil }
            return s.kind == "clip" ? "clip\(s.shot ?? 0)" : s.kind == "fx" ? "fx:\(s.name ?? "")" : s.kind == "voice" ? "voice" : s.kind
        }.joined(separator: "+")
    }

    /// The engine's pre-master mix ([aout] of mix.json's graph) rendered by ffmpeg.
    func goldenPremaster(_ name: String) throws -> [[Float]] {
        let mix = try JSONSerialization.jsonObject(with: Data(contentsOf: golden.appendingPathComponent("\(name)/mix.json"))) as! [String: Any]
        let ff = mix["ffmpeg"] as! [String: Any]
        let o = out.appendingPathComponent("\(name)-goldpre.f32")
        try Instrument.run((ff["inputs"] as! [String]) + ["-filter_complex", (ff["graph"] as! [String]).joined(separator: ";"), "-map", "[aout]", "-c:a", "pcm_f32le", "-f", "f32le", o.path])
        return try Instrument.read(o, channels: 2)
    }

    /// The engine's own bed after its ducker ([duck], or [bed] with no narrator), rendered by ffmpeg from mix.json's graph with the final
    /// amix weighting only it (no limiter, no last fade).
    func goldenBed(_ name: String) throws -> [[Float]] {
        let mix = try JSONSerialization.jsonObject(with: Data(contentsOf: golden.appendingPathComponent("\(name)/mix.json"))) as! [String: Any]
        let ff = mix["ffmpeg"] as! [String: Any], inputs = ff["inputs"] as! [String]
        var graph = ff["graph"] as! [String]
        let last = graph.removeLast()
        let labels = last.matches(of: #/\[([^\]]+)\]/#).map { String($0.1) }.dropLast()
        let want = labels.contains("duck") ? "duck" : "bed"
        let weights = labels.map { $0 == want ? "1" : "0" }.joined(separator: " ")
        let head = String(last[..<last.range(of: "amix=")!.lowerBound])
        graph.append("\(head)amix=inputs=\(labels.count):normalize=0:dropout_transition=0:weights='\(weights)',atrim=duration=\(String(format: "%.3f", mix["total"] as! Double))[aout]")
        let o = out.appendingPathComponent("\(name)-goldbed.f32")
        try Instrument.run(inputs + ["-filter_complex", graph.joined(separator: ";"), "-map", "[aout]", "-c:a", "pcm_f32le", "-f", "f32le", o.path])
        return try Instrument.read(o, channels: 2)
    }

    // MARK: the proof

    func testGoldenMixes() async throws {
        var report: [String] = []
        for name in GoldenMixTests.names {
            let j = try job(name)
            let m4a = out.appendingPathComponent("\(name)-ours.m4a")
            let t0 = Date()
            let res = try await ReelMixer().mix(j, to: m4a)
            let secs = Date().timeIntervalSince(t0)
            let ours = try Instrument.decode(m4a), theirs = try Instrument.decode(golden.appendingPathComponent("\(name)/reel.mp4"))
            let total = FFNum.samples(FFNum.sec(j.plan.mix.total))
            let a = try Instrument.ebur128(m4a), b = try Instrument.ebur128(golden.appendingPathComponent("\(name)/reel.mp4"))
            let c0 = GoldenMixTests.corr(ours, theirs)
            var best = (0, c0)
            for lag in stride(from: -480, through: 480, by: 1) where lag != 0 { let c = GoldenMixTests.corr(ours, theirs, lag: lag); if c > best.1 { best = (lag, c) } }
            // per-second RMS envelope
            var diffs: [(Int, Double, Double, Double)] = []
            for s in 0..<Int((Double(total) / 48000).rounded(.up)) {
                let r = (s * 48000)..<min(total, (s + 1) * 48000)
                let ea = GoldenMixTests.db(GoldenMixTests.energy(ours, r), r.count * 2), eb = GoldenMixTests.db(GoldenMixTests.energy(theirs, r), r.count * 2)
                diffs.append((s, ea - eb, ea, eb))
            }
            let meanAbs = diffs.map { abs($0.1) }.reduce(0, +) / Double(diffs.count)
            let worst = diffs.max { abs($0.1) < abs($1.1) }!
            let oa = GoldenMixTests.octaves(ours), ob = GoldenMixTests.octaves(theirs)
            let bands = zip(oa, ob).map { $0 - $1 }
            // music under each voice line (roast) / each talk and music window (recap): the bed alone, ours vs the engine's
            let bedTheirs = try goldenBed(name)
            let caf = out.appendingPathComponent("\(name)-ourbed.caf")
            try await ReelMixer().premaster(j, to: caf, bedOnly: true)
            let bedOurs = try Instrument.decode(caf)
            var ducks: [(String, Double)] = []
            let bedSrc = j.plan.mix.sources.first { $0.kind == "bed" }
            var windows = j.plan.mix.sources.filter { $0.kind == "voice" }.map { ("voice@\(String(format: "%.2f", $0.t0 ?? 0))", $0.t0 ?? 0, ($0.t0 ?? 0) + ($0.dur ?? 0)) }
            windows += (bedSrc?.talk ?? []).map { ("talk@\(String(format: "%.2f", $0.t0))", $0.t0, $0.t1) }
            windows += (bedSrc?.windows ?? []).map { ("music@\(String(format: "%.2f", $0.t0))", $0.t0, $0.t1) }
            for (label, w0, w1) in windows {
                let r = FFNum.samples(w0)..<min(total, FFNum.samples(w1))
                guard r.count > 0 else { continue }
                let da = GoldenMixTests.db(GoldenMixTests.energy(bedOurs, r), r.count * 2), dbb = GoldenMixTests.db(GoldenMixTests.energy(bedTheirs, r), r.count * 2)
                ducks.append((label, dbb < -90 && da < -90 ? 0 : da - dbb))
            }
            let worstDuck = ducks.map { abs($0.1) }.max() ?? 0
            // the mix before mastering, ours vs ffmpeg running the engine's graph: the mixing alone, no encoder in between
            let preCaf = out.appendingPathComponent("\(name)-ourpre.caf")
            try await ReelMixer().premaster(j, to: preCaf)
            let preOurs = try Instrument.decode(preCaf), preTheirs = try goldenPremaster(name)
            var noise = 0.0
            for c in 0..<2 { for i in 0..<min(preOurs[c].count, preTheirs[c].count) { let d = Double(preOurs[c][i] - preTheirs[c][i]); noise += d * d } }
            let snr = 10 * log10(GoldenMixTests.energy(preTheirs, 0..<total) / max(noise, 1e-30))
            let (pd, _) = maxDiff(preOurs, preTheirs)
            let passes = try await ReelMixer().master(preCaf, to: out.appendingPathComponent("\(name)-ours2.m4a"), limit: j.plan.mix.limiter)
            print(String(format: "PREMASTER %@: xcorr %.6f SNR %.1f dB max diff %.5f | passes %@", name, GoldenMixTests.corr(preOurs, preTheirs), snr, pd,
                         passes.map { String(format: "%.2fdB/%.3f -> I %.1f TP %.1f", $0.gainDB, $0.limit, $0.got.integrated, $0.got.truePeak) }.joined(separator: "; ")))
            let line = String(format: "%@: %.2fs | I ours %.1f golden %.1f | TP ours %.1f golden %.1f | samples ours %d golden %d (total %d) | xcorr0 %.4f best %d:%.4f | env mean %.2f dB, worst s%d %+.2f dB (ours %.1f golden %.1f: %@) | octaves %@ | duck worst %.2f dB of %d %@ | meter I %.1f",
                              name, secs, a.i, b.i, a.tp, b.tp, ours[0].count, theirs[0].count, total, c0, best.0, best.1, meanAbs, worst.0, worst.1, worst.2, worst.3,
                              GoldenMixTests.playing(j.plan.mix, Double(worst.0), Double(worst.0 + 1)),
                              bands.map { String(format: "%+.1f", $0) }.joined(separator: ","), worstDuck, ducks.count,
                              ducks.map { "\($0.0)=\(String(format: "%+.2f", $0.1))" }.joined(separator: " "), res.loudness?.integrated ?? .nan)
            func peak(_ x: [[Float]]) -> Double { let m = R128Meter(channels: 2); m.add(x); m.finish(); return m.truePeak }
            print(String(format: "TRUEPEAK %@: ours %.3f golden %.3f dBTP (unrounded, our meter on ffmpeg's decode)", name, peak(ours), peak(theirs)))
            print("GOLDEN \(line)")
            report.append(line)
            XCTAssertEqual(ours[0].count, theirs[0].count, "\(name) length")
            XCTAssertEqual(ours[0].count, total, "\(name) length vs plan")
            XCTAssertLessThanOrEqual(abs(a.i - b.i), 0.3, "\(name) loudness")
            XCTAssertLessThanOrEqual(a.tp, b.tp, "\(name) true peak")
            XCTAssertLessThanOrEqual(peak(ours), peak(theirs), "\(name) true peak, unrounded")
            XCTAssertGreaterThan(c0, 0.95, "\(name) correlation")
            XCTAssertLessThanOrEqual(worstDuck, 1.0, "\(name) music under talk")
        }
        try report.joined(separator: "\n").write(to: out.appendingPathComponent("report.txt"), atomically: true, encoding: .utf8)
    }
}

/// ITU-R BS.1770-4 integrated loudness, max momentary and true peak against ffmpeg's ebur128 on ten files, and volumedetect's mean.
final class LoudnessParityTests: XCTestCase {
    func testTenFilesAgainstEbur128() async throws {
        guard let g = ProcessInfo.processInfo.environment["LOCALREEL_GOLDEN"] else { throw XCTSkip("LOCALREEL_GOLDEN unset") }
        try XCTSkipUnless(Instrument.available, "no ffmpeg")
        let gold = URL(fileURLWithPath: g), engine = gold.deletingLastPathComponent().deletingLastPathComponent()
        var files = GoldenMixTests.names.map { gold.appendingPathComponent("\($0)/reel.mp4") }
        for rel in ["assets/sfx-local/message-received.wav", "assets/sfx-local/mentality.mp3", "assets/sfx-local/undertaker-bell.mp3",
                    "assets/music-local/rnblofi/drums.wav", "cache/bleep-3.wav"] { files.append(engine.appendingPathComponent(rel)) }
        let voice = try FileManager.default.contentsOfDirectory(atPath: engine.appendingPathComponent("work").path)
            .filter { $0.hasSuffix("-roast") }.sorted().first.map { engine.appendingPathComponent("work/\($0)/vo/line-00.wav") }
        if let voice, FileManager.default.fileExists(atPath: voice.path) { files.append(voice) }
        var worst = (i: 0.0, tp: 0.0, m: 0.0, mean: 0.0)
        for f in files where FileManager.default.fileExists(atPath: f.path) {
            let ours = try await LoudnessMeter().loudness(of: f)
            let ff = try Instrument.ebur128(f, pad: true), mean = try Instrument.meanVolume(f)
            print(String(format: "LOUDNESS %@: I %.1f/%.1f TP %.1f/%.1f Mmax %.1f/%.1f mean %.1f/%.1f (ours/ffmpeg)", f.lastPathComponent,
                         ours.integrated, ff.i, ours.truePeak, ff.tp, ours.maxMomentary, ff.m, ours.meanDB, mean))
            if ff.i > -70 { worst.i = max(worst.i, abs(ours.integrated - ff.i)) }
            worst.tp = max(worst.tp, abs(ours.truePeak - ff.tp)); worst.m = max(worst.m, abs(ours.maxMomentary - ff.m)); worst.mean = max(worst.mean, abs(ours.meanDB - mean))
        }
        print("LOUDNESS worst |diff|: I \(worst.i) TP \(worst.tp) Mmax \(worst.m) mean \(worst.mean)")
        XCTAssertLessThanOrEqual(worst.i, 0.1 + 1e-9)
        XCTAssertLessThanOrEqual(worst.m, 0.1 + 1e-9)
        XCTAssertLessThanOrEqual(worst.tp, 0.2 + 1e-9)
        XCTAssertLessThanOrEqual(worst.mean, 0.1 + 1e-9)
    }

    /// The decoder against ffmpeg's on the goldens' kinds of sources (wav, mp3, AAC in mp4/mov with an empty edit): same first sample.
    func testDecodeMatchesFFmpeg() async throws {
        guard let g = ProcessInfo.processInfo.environment["LOCALREEL_GOLDEN"] else { throw XCTSkip("LOCALREEL_GOLDEN unset") }
        try XCTSkipUnless(Instrument.available, "no ffmpeg")
        let mix = try ReelJSON.read(MixPlan.self, from: URL(fileURLWithPath: g).appendingPathComponent("recap-landen2/mix.json"))
        let engine = URL(fileURLWithPath: g).deletingLastPathComponent().deletingLastPathComponent()
        var files = mix.sources.compactMap(\.file).map { URL(fileURLWithPath: $0) }
        files.append(engine.appendingPathComponent("assets/sfx-local/god-damn.mp3"))
        for f in Set(files) where FileManager.default.fileExists(atPath: f.path) {
            guard let r = try await AudioFileReader.open(f) else { continue }
            let ours = try r.readAll()
            let o = Instrument.tmp.appendingPathComponent("d.f32")
            try Instrument.run(["-i", f.path, "-vn", "-c:a", "pcm_f32le", "-f", "f32le", o.path])
            let ff = try Instrument.read(o, channels: r.channels)
            let (d, p) = maxDiff(ours, ff)
            print("DECODE \(f.lastPathComponent): ours \(ours[0].count) ffmpeg \(ff[0].count) samples, max diff \(d) (peak \(p))")
            XCTAssertLessThan(d, 1e-3, f.lastPathComponent)
            XCTAssertLessThanOrEqual(abs(ours[0].count - ff[0].count), 2048, f.lastPathComponent)
        }
    }
}
#endif

#if os(macOS)
/// Each source's chain alone: the engine's graph line for it run by ffmpeg on its own input, against ReelMixer's function for that source.
final class GoldenSourceTests: XCTestCase {
    func testEachSourceChain() async throws {
        guard let g = ProcessInfo.processInfo.environment["LOCALREEL_GOLDEN"] else { throw XCTSkip("LOCALREEL_GOLDEN unset") }
        try XCTSkipUnless(Instrument.available, "no ffmpeg")
        let t = GoldenMixTests(); t.golden = URL(fileURLWithPath: g)
        try FileManager.default.createDirectory(at: t.out, withIntermediateDirectories: true)
        var worst: [String: Double] = [:]
        for name in GoldenMixTests.names {
            let j = try t.job(name)
            let mix = try JSONSerialization.jsonObject(with: Data(contentsOf: t.golden.appendingPathComponent("\(name)/mix.json"))) as! [String: Any]
            let ff = mix["ffmpeg"] as! [String: Any], args = ff["inputs"] as! [String], graph = ff["graph"] as! [String]
            var inputs: [[String]] = [], cur: [String] = [], k = 0
            while k < args.count { cur.append(args[k]); if args[k] == "-i" { cur.append(args[k + 1]); inputs.append(cur); cur = []; k += 1 }; k += 1 }
            let voices = j.plan.mix.sources.filter { $0.kind == "voice" }, fx = j.plan.mix.sources.filter { $0.kind == "fx" }
            for line in graph {
                guard let label = line.firstMatch(of: #/\[((ca|vo|fx)(\d+))\]$/#), let input = line.firstMatch(of: #/^\[(\d+):a\]/#).flatMap({ Int($0.1) }) else { continue }
                let n = Int(label.3)!
                let src: MixSource? = label.2 == "ca" ? j.plan.mix.sources.first { $0.kind == "clip" && $0.shot == n } : label.2 == "vo" ? voices[n] : fx[n]
                guard let s = src else { continue }
                let o = t.out.appendingPathComponent("src.f32")
                let chain = line.replacingOccurrences(of: "[\(input):a]", with: "[0:a]")
                try Instrument.run(inputs[input] + ["-filter_complex", chain, "-map", "[\(label.1)]", "-c:a", "pcm_f32le", "-f", "f32le", o.path])
                let theirs = try Instrument.read(o, channels: 2)
                let ours: [[Float]] = label.2 == "ca" ? try await ReelMixer.clip(s, job: j) : label.2 == "vo" ? try await ReelMixer.voice(s, job: j)
                    : try await ReelMixer.effect(s, job: j, total: j.plan.mix.total)
                let d = FFNum.delay(s.t0 ?? 0)
                var e = 0.0, p = 0.0, first = -1
                let len = min(ours[0].count, theirs[0].count - d)
                for c in 0..<2 { for i in 0..<len { let x = Double(ours[c][i] - theirs[c][d + i]); e += x * x; p += Double(theirs[c][d + i] * theirs[c][d + i]); if first < 0, abs(x) > 1e-3 { first = i } } }
                let snr = 10 * log10(p / max(e, 1e-30))
                var best = (0, -2.0)
                if snr < 60 {
                    let padded = theirs.map { Array($0[d...]) }
                    for lag in -2100...2100 { let c = GoldenMixTests.corr(ours, padded, lag: lag); if c > best.1 { best = (lag, c) } }
                    _ = try Instrument.write(ours, "src-\(name)-\(label.1)-ours.f32"); _ = try Instrument.write(padded, "src-\(name)-\(label.1)-ffmpeg.f32")
                    print("SOURCE   best lag \(best.0) corr \(best.1) at lag 0 \(GoldenMixTests.corr(ours, padded))")
                }
                print(String(format: "SOURCE %@ %@: ours %d ffmpeg %d (+%d delay) SNR %.1f dB, first |diff|>1e-3 at %.4f s", name, String(label.1), ours[0].count, theirs[0].count - d, d, snr, first < 0 ? -1 : Double(first) / 48000))
                worst[String(label.2)] = min(worst[String(label.2)] ?? 999, snr)
            }
        }
        print("SOURCE worst SNR by kind: \(worst)")
    }
}
#endif

#if os(macOS)
/// Where a mix's time goes: each source made alone, the pre-master, the loudness reading, one encode.
final class GoldenTimingTests: XCTestCase {
    func testWhereTimeGoes() async throws {
        guard let g = ProcessInfo.processInfo.environment["LOCALREEL_GOLDEN"] else { throw XCTSkip("LOCALREEL_GOLDEN unset") }
        let t = GoldenMixTests(); t.golden = URL(fileURLWithPath: g)
        try FileManager.default.createDirectory(at: t.out, withIntermediateDirectories: true)
        for name in GoldenMixTests.names {
            let j = try t.job(name)
            var parts: [String] = []
            func time(_ label: String, _ f: () async throws -> Void) async rethrows { let t0 = Date(); try await f(); parts.append(String(format: "%@ %.2f", label, Date().timeIntervalSince(t0))) }
            var srcTotal = 0.0
            for s in j.plan.mix.sources where s.kind != "bed" {
                let t0 = Date()
                switch s.kind {
                case "clip": _ = try await ReelMixer.clip(s, job: j)
                case "voice": _ = try await ReelMixer.voice(s, job: j)
                case "fx": _ = try await ReelMixer.effect(s, job: j, total: j.plan.mix.total)
                case "riser": _ = try await ReelMixer.riser(s, job: j)
                default: continue
                }
                srcTotal += Date().timeIntervalSince(t0)
            }
            parts.append(String(format: "sources %.2f", srcTotal))
            let bed = t.out.appendingPathComponent("\(name)-tbed.caf"), pre = t.out.appendingPathComponent("\(name)-tpre.caf")
            try await time("bed-only premaster") { try await ReelMixer().premaster(j, to: bed, bedOnly: true) }
            try await time("premaster") { try await ReelMixer().premaster(j, to: pre) }
            try await time("loudness(noTP)") { _ = try await LoudnessMeter(truePeak: false).loudness(of: pre) }
            let m4a = t.out.appendingPathComponent("\(name)-t.m4a")
            try await time("encode") { try await ReelMixer().encode(pre, to: m4a, gainDB: 2, limit: 0.84, pass: 0) }
            try await time("loudness(TP)") { _ = try await LoudnessMeter().loudness(of: m4a) }
            print("TIMING \(name): " + parts.joined(separator: " | "))
        }
    }
}
#endif
