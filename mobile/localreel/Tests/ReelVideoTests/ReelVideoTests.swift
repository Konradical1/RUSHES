import XCTest
import ReelCore
@testable import ReelVideo

final class ReelVideoTests: XCTestCase {
    func testBuilds() {
        XCTAssertNotNil(ReelRenderer() as ReelRendering)
    }

    /// eq's integer path: int(100 * b + 100) in doubles (brightness -0.1 is -29, not -27), contrast in 1/4096.
    func testEqIntegerPath() {
        let lut = Ops.eqLUT(contrast: 1, brightness: -0.1, gamma: 1)!
        XCTAssertEqual(Int(lut[100]), 100 - 29)
        let card = Ops.eqLUT(contrast: 0.45, brightness: -0.275, gamma: 1)!
        XCTAssertEqual(Int(card[235]), ((235 * 1843) >> 12) + (Int(100.0 * -0.275 + 100.0) * 511) / 200 - 128 - 1843 / 32)
    }

    /// av_lfg_init + vf_noise's first gaussian sample for seed 123457, component 0 (from ffmpeg 9: noise=alls=4:allf=t on grey 128).
    func testNoiseIsDeterministic() {
        let a = Ops.Noise(strength: 4), b = Ops.Noise(strength: 4)
        let p = Pic(64, 32), q = Pic(64, 32)
        p.fill(y: 128); q.fill(y: 128)
        a.apply(p); b.apply(q)
        XCTAssertEqual(Array(UnsafeBufferPointer(start: p.y.p, count: 64 * 32)), Array(UnsafeBufferPointer(start: q.y.p, count: 64 * 32)))
    }

    /// The swscale taps sum to one, and a same-size scale with the same siting is a copy.
    func testScalerIdentity() {
        let s = Pic(720, 1280), o = Pic(720, 1280)
        for y in 0..<s.h { for x in 0..<s.w { s.y.row(y)[x] = UInt8((x * 7 + y * 3) & 255) } }
        SWS.scale(s, to: o, chroma: (64, 64))
        XCTAssertTrue(memcmp(s.y.p, o.y.p, 720 * 1280) == 0)
    }

    #if os(macOS)
    /// The Swift bicubic against ffmpeg's (`scale=W:H` on gray, flags bicubic): every sample equal.
    func testScalerMatchesFFmpeg() throws {
        let ff = "/opt/homebrew/bin/ffmpeg"
        guard FileManager.default.isExecutableFile(atPath: ff) else { throw XCTSkip("no ffmpeg (test instrument)") }
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("reelvideo-sws-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dir) }
        for (sw, sh, dw, dh) in [(720, 1280, 1080, 1920), (1080, 1920, 108, 192), (108, 192, 1080, 1920), (1280, 720, 1080, 608), (2160, 3840, 1080, 1920)] {
            let s = Pic(sw, sh)
            var r: UInt32 = 1
            for y in 0..<sh { let row = s.y.row(y); for x in 0..<sw { r = r &* 1_103_515_245 &+ 12345; row[x] = UInt8(truncatingIfNeeded: ((x / 3 + y / 5) & 255) / 2 + Int(r >> 26)) } }
            let src = dir.appendingPathComponent("s.gray"), dst = dir.appendingPathComponent("d.gray")
            try Data(bytes: s.y.p, count: sw * sh).write(to: src)
            let p = Process()
            p.executableURL = URL(fileURLWithPath: ff)
            p.arguments = ["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "gray", "-s", "\(sw)x\(sh)", "-i", src.path, "-vf", "scale=\(dw):\(dh)", "-f", "rawvideo", "-pix_fmt", "gray", dst.path]
            try p.run(); p.waitUntilExit()
            let want = try Data(contentsOf: dst)
            let o = Pic(dw, dh)
            SWS.scale(s.y, to: o.y)
            let got = Data(bytes: o.y.p, count: dw * dh)
            let bad = zip(want, got).filter { $0 != $1 }.count
            XCTAssertEqual(bad, 0, "\(sw)x\(sh) -> \(dw)x\(dh): \(bad) samples differ")
        }
    }

    /// Render the golden makes (LOCALREEL_GOLDEN; LOCALREEL_GOLDEN_ONLY=a,b to pick) with the engine's own sprite PNGs and its reel's
    /// sound, into .build-reelvideo/golden-out (gitignored), then measure each against its reel.mp4 with ffmpeg (the instrument):
    /// frame counts equal, per-frame SSIM / PSNR (mean, 5th percentile, the 10 worst frames), the scene-cut frames equal, mean SSIM
    /// >= 0.95. LOCALREEL_RAW=1 also writes raw yuv420p; LOCALREEL_FRAMES=n stops early; LOCALREEL_NO_OVERLAYS / _NO_AUDIO leave them out.
    func testGoldenRenders() async throws {
        let env = ProcessInfo.processInfo.environment
        guard let base = env["LOCALREEL_GOLDEN"] else { throw XCTSkip("LOCALREEL_GOLDEN is not set") }
        let names = env["LOCALREEL_GOLDEN_ONLY"].map { $0.split(separator: ",").map(String.init) }
            ?? ["recap-dec1", "recap-landen2", "roast-dec1", "roast-landen1", "roast-bry2"]
        let out = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../.build-reelvideo/golden-out").standardizedFileURL
        try FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
        for name in names {
            let dir = URL(fileURLWithPath: base).appendingPathComponent(name)
            var plan = try ReelJSON.read(RenderPlan.self, from: dir.appendingPathComponent("renderplan.json"))
            let inputs = try ReelJSON.read(EngineInputs.self, from: dir.appendingPathComponent("inputs.json"))
            let overlays = try GoldenOverlayProvider(overlays: dir.appendingPathComponent("overlays.json"), plan: plan)
            let short = env["LOCALREEL_FRAMES"].flatMap(Int.init)
            if let k = short { plan.reel.frames = min(plan.reel.frames, k) }
            let ws = try Workspace.make(under: out.appendingPathComponent("work"), name: name)
            let peak = Peak()
            let golden = dir.appendingPathComponent("reel.mp4")
            let job = RenderJob(timeline: plan.tl, plan: plan, look: inputs.look, root: .checkout(), overlays: env["LOCALREEL_NO_OVERLAYS"] == "1" ? nil : overlays,
                                audio: env["LOCALREEL_NO_AUDIO"] == "1" ? nil : golden, output: out.appendingPathComponent("\(name).mp4"), workspace: ws,
                                options: RenderOptions(hardwareCodec: true, progress: { _ in peak.sample() }))
            let raw = env["LOCALREEL_RAW"] == "1" ? out.appendingPathComponent("\(name).yuv") : nil
            let t0 = Date()
            let reel = try await ReelRenderer(rawOutput: raw).render(job)
            print(String(format: "RENDERED %@ frames=%d seconds=%.2f peakFootprint=%.0fMB -> %@", name, plan.reel.frames, Date().timeIntervalSince(t0), peak.mb, reel.path))
            try? FileManager.default.removeItem(at: ws.root)
            guard short == nil, FileManager.default.isExecutableFile(atPath: FF.ffmpeg) else { continue }
            let m = try FF.measure(reel, against: golden)
            let shot = shotOf(plan)
            print(String(format: "MEASURED %@ frames=%d/%d SSIM mean=%.4f p5=%.4f min=%.4f PSNR-Y mean=%.2f p5=%.2f cuts=%@ goldenCuts=%@", name, m.frames.0, m.frames.1,
                         m.ssim.mean, m.ssim.p5, m.ssim.min, m.psnr.mean, m.psnr.p5, m.cuts.0.description, m.cuts.1.description))
            for k in m.worst { print(String(format: "  worst f%d t=%.3f ssim=%.4f psnr=%.2f %@", k, Double(k) / 30, m.ssim.all[k], m.psnr.all[k], shot(k))) }
            XCTAssertEqual(m.frames.0, m.frames.1, "\(name): frame count")
            XCTAssertEqual(m.cuts.0, m.cuts.1, "\(name): scene cuts")
            XCTAssertGreaterThanOrEqual(m.ssim.mean, 0.95, "\(name): mean SSIM")
        }
    }
    #endif
}

#if os(macOS)
/// The highest footprint seen while sampled (the renderer reports progress every frame).
final class Peak: @unchecked Sendable {
    private(set) var mb = 0.0
    private var n = 0
    func sample() { n += 1; if n % 5 == 0 { mb = max(mb, residentMB()) } }
}

/// Which shot, transition side or effect reel frame k falls in (for the worst-frame list).
func shotOf(_ plan: RenderPlan) -> (Int) -> String {
    var spans: [(Int, Int, String)] = []
    var n = 0
    for (i, s) in plan.tl.shots.enumerated() {
        let f = plan.pictures[i].frames
        for e in s.edges ?? [] { let a = e.side == "in" ? n : n + f - e.n; spans.append((a, a + e.n, "\(e.kind)-\(e.side)")) }
        for p in plan.pictures[i].motion?.punches ?? [] { let k = n + Int((p.at * 30).rounded()); spans.append((k, k + 8, "punch")) }
        spans.append((n, n + f, "shot\(i) \(s.kind)"))
        n += f
    }
    return { k in spans.filter { $0.0 <= k && k < $0.1 }.map(\.2).joined(separator: ", ") }
}

/// ffmpeg / ffprobe as measuring instruments (never in the package).
enum FF {
    static let ffmpeg = "/opt/homebrew/bin/ffmpeg", ffprobe = "/opt/homebrew/bin/ffprobe"
    struct Stats { var all: [Double]; var mean: Double { all.reduce(0, +) / Double(max(1, all.count)) }; var p5: Double { all.sorted()[all.count / 20] }; var min: Double { all.min() ?? 0 } }
    struct Measure { var frames: (Int, Int); var ssim: Stats; var psnr: Stats; var worst: [Int]; var cuts: ([Int], [Int]) }

    @discardableResult static func run(_ tool: String, _ args: [String]) throws -> String {
        let p = Process(), pipe = Pipe()
        p.executableURL = URL(fileURLWithPath: tool); p.arguments = args; p.standardError = pipe; p.standardOutput = pipe
        try p.run()
        let data = pipe.fileHandleForReading.readDataToEndOfFile()
        p.waitUntilExit()
        return String(decoding: data, as: UTF8.self)
    }

    static func count(_ f: URL) throws -> Int {
        Int(try run(ffprobe, ["-v", "error", "-count_frames", "-select_streams", "v:0", "-show_entries", "stream=nb_read_frames", "-of", "csv=p=0", f.path])
            .filter(\.isNumber)) ?? -1
    }

    /// Scene-change frames (score > 0.3).
    static func cuts(_ f: URL) throws -> [Int] {
        let log = try run(ffmpeg, ["-v", "info", "-i", f.path, "-vf", "settb=1/30,setpts=N,select='gt(scene,0.3)',showinfo", "-f", "null", "-"])
        return log.split(separator: "\n").filter { $0.contains("Parsed_showinfo") }.compactMap { $0.firstMatch(of: #/ pts:\s*(\d+)/#).flatMap { Int($0.1) } }
    }

    /// Both streams renumbered 0, 1, 2 ... on 1/30 (`setpts=N/30/TB` truncates on a 1/1000 time base and pairs the wrong frames).
    static func measure(_ a: URL, against b: URL) throws -> Measure {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("reelvideo-measure-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dir) }
        let s = dir.appendingPathComponent("ssim.txt").path, p = dir.appendingPathComponent("psnr.txt").path
        let norm = "settb=1/30,setpts=N,setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709,format=yuv420p"
        try run(ffmpeg, ["-v", "error", "-i", a.path, "-i", b.path, "-filter_complex",
                         "[0:v]\(norm),split[a0][a1];[1:v]\(norm),split[b0][b1];[a0][b0]ssim=stats_file=\(s)[o0];[a1][b1]psnr=stats_file=\(p)[o1]",
                         "-map", "[o0]", "-f", "null", "-", "-map", "[o1]", "-f", "null", "-"])
        let ssim = try String(contentsOfFile: s, encoding: .utf8).matches(of: #/All:([\d.]+)/#).compactMap { Double($0.1) }
        let psnr = try String(contentsOfFile: p, encoding: .utf8).matches(of: #/psnr_y:([\d.inf]+)/#).map { Double($0.1) ?? 99 }
        let worst = Array(ssim.indices.sorted { ssim[$0] < ssim[$1] }.prefix(10))
        return Measure(frames: (try count(a), try count(b)), ssim: Stats(all: ssim), psnr: Stats(all: psnr), worst: worst, cuts: (try cuts(a), try cuts(b)))
    }
}

/// This process's footprint now (phys_footprint, what iOS counts against an app), MB.
func residentMB() -> Double {
    var info = task_vm_info_data_t()
    var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<natural_t>.size)
    let kr = withUnsafeMutablePointer(to: &info) { $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count) } }
    return kr == KERN_SUCCESS ? Double(info.phys_footprint) / 1_048_576 : -1
}
#endif
