import Accelerate
import XCTest
import ReelCore
@testable import ReelAudio

// ffmpeg 9 (/opt/homebrew/bin/ffmpeg) is only a measuring instrument here: it runs the same filter on the same input, decodes reels, and
// measures loudness. Package code never calls it. Tests that need it skip without it; golden tests skip without LOCALREEL_GOLDEN.

final class ReelAudioTests: XCTestCase {
    func testBuilds() {
        XCTAssertNotNil(ReelMixer() as ReelMixing)
        XCTAssertNotNil(LoudnessMeter() as LoudnessMeasuring)
    }

    func testFadeAndNumbers() {
        let f = Fade(out: false, duration: 0.06)
        XCTAssertEqual(f.gain(0), 0); XCTAssertEqual(f.gain(1440), 0.5); XCTAssertEqual(f.gain(2880), 1)
        let o = Fade(out: true, start: 1, duration: 0.5)
        XCTAssertEqual(o.gain(47_000), 1); XCTAssertEqual(o.gain(60_000), 0.5); XCTAssertEqual(o.gain(80_000), 0)
        XCTAssertEqual(FFNum.delay(3.5294117647058827), 3529 * 48)
        XCTAssertEqual(FFNum.sec(2.0375), 2.038)
    }
}

#if os(macOS)
/// ffmpeg as an instrument: raw Float32 in and out through temp files.
enum Instrument {
    static let ffmpeg = "/opt/homebrew/bin/ffmpeg"
    static var available: Bool { FileManager.default.isExecutableFile(atPath: ffmpeg) }
    static let tmp: URL = {
        let u = FileManager.default.temporaryDirectory.appendingPathComponent("reelaudio-tests-\(getpid())")
        try? FileManager.default.createDirectory(at: u, withIntermediateDirectories: true)
        return u
    }()

    @discardableResult
    static func run(_ args: [String]) throws -> String {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: ffmpeg)
        p.arguments = ["-hide_banner", "-nostdin", "-y"] + args
        let err = Pipe(); p.standardError = err; p.standardOutput = FileHandle.nullDevice
        try p.run()
        let data = err.fileHandleForReading.readDataToEndOfFile()
        p.waitUntilExit()
        let s = String(decoding: data, as: UTF8.self)
        guard p.terminationStatus == 0 else { throw ReelError.failed("ffmpeg failed: \(s.suffix(400))") }
        return s
    }

    static func write(_ x: [[Float]], _ name: String) throws -> URL {
        let u = tmp.appendingPathComponent(name), n = x[0].count
        var inter = [Float](repeating: 0, count: n * x.count)
        for c in x.indices { for i in 0..<n { inter[i * x.count + c] = x[c][i] } }
        try inter.withUnsafeBytes { try Data($0).write(to: u) }
        return u
    }

    static func read(_ u: URL, channels: Int) throws -> [[Float]] {
        let d = try Data(contentsOf: u)
        let f = d.withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
        let n = f.count / channels
        return (0..<channels).map { c in (0..<n).map { f[$0 * channels + c] } }
    }

    /// ffmpeg -af `filter` over `x` (planar, `rate`), back as planar Float32 with `outChannels`.
    static func filter(_ x: [[Float]], rate: Int, _ filter: String, outChannels: Int? = nil) throws -> [[Float]] {
        let id = UUID().uuidString.prefix(8)
        let i = try write(x, "in-\(id).f32"), o = tmp.appendingPathComponent("out-\(id).f32")
        try run(["-f", "f32le", "-ar", "\(rate)", "-ac", "\(x.count)", "-i", i.path, "-af", filter, "-f", "f32le", "-c:a", "pcm_f32le", o.path])
        return try read(o, channels: outChannels ?? x.count)
    }

    /// Decode any file's sound as 48 kHz stereo Float32 (pan keeps channels as they are; a mono file is put on both sides as is).
    static func decode(_ u: URL) throws -> [[Float]] {
        let o = tmp.appendingPathComponent("dec-\(UUID().uuidString.prefix(8)).f32")
        try run(["-i", u.path, "-vn", "-c:a", "pcm_f32le", "-ar", "48000", "-af", "aformat=channel_layouts=stereo", "-f", "f32le", o.path])
        return try read(o, channels: 2)
    }

    /// ffmpeg ebur128=peak=true summary: I, TP, max M (the last `I:` and `Peak:`, the largest ` M:`).
    static func ebur128(_ u: URL, pad: Bool = false) throws -> (i: Double, tp: Double, m: Double) {
        let s = try run(["-loglevel", "info", "-i", u.path, "-vn", "-af", (pad ? "apad=whole_dur=0.5," : "") + "ebur128=peak=true", "-f", "null", "-"])
        func all(_ re: Regex<(Substring, Substring)>) -> [Double] { s.matches(of: re).compactMap { Double($0.1) } }
        return (all(#/I:\s+(-?[\d.]+) LUFS/#).last ?? .nan, all(#/Peak:\s+(-?[\d.]+)/#).last ?? .nan, all(#/\sM:\s*(-?[\d.]+)/#).max() ?? .nan)
    }

    static func meanVolume(_ u: URL) throws -> Double {
        let s = try run(["-loglevel", "info", "-i", u.path, "-vn", "-af", "volumedetect", "-f", "null", "-"])
        return s.firstMatch(of: #/mean_volume:\s+(-?[\d.]+) dB/#).flatMap { Double($0.1) } ?? .nan
    }
}

/// A test signal: tones, noise and loud bursts (deterministic).
func testSignal(seconds: Double, rate: Int, channels: Int, loud: Double = 1) -> [[Float]] {
    var seed: UInt32 = 12345
    func rnd() -> Double { seed = seed &* 1_664_525 &+ 1_013_904_223; return Double(seed) / Double(UInt32.max) * 2 - 1 }
    let n = Int(seconds * Double(rate))
    return (0..<channels).map { c in
        (0..<n).map { i in
            let t = Double(i) / Double(rate)
            let burst = (Int(t * 3) % 2 == 0) ? 1.0 : 0.15
            return Float(loud * burst * (0.4 * sin(2 * .pi * (220 + 110 * Double(c)) * t) + 0.25 * sin(2 * .pi * 3150 * t) + 0.3 * rnd()))
        }
    }
}

func maxDiff(_ a: [[Float]], _ b: [[Float]], from: Int = 0, to: Int? = nil) -> (diff: Float, peak: Float) {
    var d: Float = 0, p: Float = 0
    for c in 0..<min(a.count, b.count) {
        let n = min(a[c].count, b[c].count, to ?? .max)
        for i in from..<n { d = max(d, abs(a[c][i] - b[c][i])); p = max(p, abs(b[c][i])) }
    }
    return (d, p)
}

final class FilterParityTests: XCTestCase {
    override func setUp() async throws {
        try XCTSkipUnless(Instrument.available, "no ffmpeg on this machine")
    }

    func check(_ name: String, _ ours: [[Float]], _ theirs: [[Float]], tolerance: Float, from: Int = 0, to: Int? = nil) {
        let (d, p) = maxDiff(ours, theirs, from: from, to: to)
        print("PARITY \(name): max |ours - ffmpeg| \(d) (peak \(p)), samples ours \(ours[0].count) ffmpeg \(theirs[0].count)")
        XCTAssertLessThan(d, tolerance, name)
    }

    func testResampleMatchesSwr() throws {
        for (rate, ch) in [(44100, 2), (24000, 1), (22050, 1), (32000, 2)] {
            let x = testSignal(seconds: 1.3, rate: rate, channels: ch)
            let ff = try Instrument.filter(x, rate: rate, "aresample=48000")
            let ours = ReelMixer.resample(x, from: rate)
            check("aresample \(rate)->48000", ours, ff, tolerance: 2e-5)
            XCTAssertEqual(ours[0].count, ff[0].count, "length \(rate)")
        }
    }

    func testBiquadsMatch() throws {
        let x = testSignal(seconds: 1, rate: 48000, channels: 2)
        for (kind, f) in [(Biquad.Kind.highpass, "highpass=f=70"), (.lowpass, "lowpass=f=3400"), (.bandpass, "bandpass=f=900")] {
            var y = x, bq = Biquad(kind, frequency: Double(f.split(separator: "=").last!)!, q: kind == .bandpass ? 0.5 : 0.707, channels: 2)
            if kind == .bandpass { y = x; bq = Biquad(kind, frequency: 900, q: 0.5, channels: 2) }
            for c in 0..<2 { bq.run(&y[c], channel: c) }
            let ff = try Instrument.filter(x, rate: 48000, kind == .bandpass ? "bandpass=f=900:width_type=q:w=0.5" : f)
            check(f, y, ff, tolerance: 1e-4) // ffmpeg runs the biquad in Float: 70 Hz highpass differs by 7e-5 (-83 dB)
        }
    }

    func testEchoMatches() throws {
        var x = testSignal(seconds: 1, rate: 48000, channels: 1)
        let ff = try Instrument.filter(x, rate: 48000, "aecho=0.8:0.5:90|160:0.25|0.15")
        var e = Echo(inGain: 0.8, outGain: 0.5, delaysMs: [90, 160], decays: [0.25, 0.15], channels: 1)
        e.run(&x)
        check("aecho", x, ff, tolerance: 1e-6, to: x[0].count)
    }

    func testFadesMatch() throws {
        var x = testSignal(seconds: 2, rate: 48000, channels: 2)
        let ff = try Instrument.filter(x, rate: 48000, "afade=t=in:d=0.06,afade=t=out:st=1.449:d=0.08")
        let a = Fade(out: false, duration: 0.06), b = Fade(out: true, start: 1.449, duration: 0.08)
        for c in 0..<2 { for i in x[c].indices { x[c][i] *= a.gain(i) * b.gain(i) } }
        check("afade", x, ff, tolerance: 1e-6)
    }

    func testLimiterMatches() throws {
        let x = testSignal(seconds: 3, rate: 48000, channels: 2, loud: 2.2)
        for limit in [0.84, 0.7] {
            let ff = try Instrument.filter(x, rate: 48000, "alimiter=limit=\(limit):level=false")
            var y = x, l = Limiter(limit: limit)
            l.run(&y)
            check("alimiter \(limit)", y, ff, tolerance: 1e-5)
        }
    }

    func testSidechainMatches() throws {
        let music = testSignal(seconds: 3, rate: 48000, channels: 2, loud: 0.5)
        var key = testSignal(seconds: 3, rate: 48000, channels: 2, loud: 0.8)
        for i in 0..<key[0].count where (i / 30000) % 2 == 1 { key[0][i] = 0; key[1][i] = 0 }
        let m = try Instrument.write(music, "m.f32"), k = try Instrument.write(key, "k.f32"), o = Instrument.tmp.appendingPathComponent("sc.f32")
        try Instrument.run(["-f", "f32le", "-ar", "48000", "-ac", "2", "-i", m.path, "-f", "f32le", "-ar", "48000", "-ac", "2", "-i", k.path,
                            "-filter_complex", "[0:a][1:a]sidechaincompress=threshold=0.06:ratio=2:attack=20:release=800[o]", "-map", "[o]", "-c:a", "pcm_f32le", "-f", "f32le", o.path])
        let ff = try Instrument.read(o, channels: 2)
        var y = music, sc = SidechainCompressor(threshold: 0.06, ratio: 2, attackMs: 20, releaseMs: 800)
        sc.run(&y, key: key)
        check("sidechaincompress", y, ff, tolerance: 1e-5)
    }

    func testMonoToStereoIsMinus3dB() throws {
        let x = testSignal(seconds: 0.5, rate: 48000, channels: 1)
        let ff = try Instrument.filter(x, rate: 48000, "aformat=channel_layouts=stereo", outChannels: 2)
        check("mono->stereo", ReelMixer.stereo(x), ff, tolerance: 1e-6)
    }
}
#endif
