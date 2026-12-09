import Foundation
import ReelCore

/// ITU-R BS.1770-4 / EBU R128 as ffmpeg 9's `ebur128=peak=true` measures it (libavfilter/f_ebur128.c): K-weighting (pre-filter and RLB
/// at the input rate), momentary loudness over 400 ms every 100 ms once 400 ms are in, integrated with the -70 LUFS absolute gate and the
/// -10 LU relative gate (gated through the same 0.01 LU histogram), true peak as the largest sample of the signal upsampled to 192 kHz by
/// swresample. Streaming: feed planar blocks with `add`.
final class R128Meter {
    let channels: Int, rate: Int
    private var preB = [Double](repeating: 0, count: 3), preA = [Double](repeating: 0, count: 3)
    private var rlbB: [Double] = [1, -2, 1], rlbA = [Double](repeating: 0, count: 3)
    private var x: [[Double]], y: [[Double]], z: [[Double]]
    private var cache: [[Double]], sum400: [Double]
    private var cachePos = 0, filled = false, sampleCount = 0
    private let bins: Int
    private var hist = [Int](repeating: 0, count: R128Meter.histSize)
    private var keptPower = 0.0, keptCount = 0
    private(set) var integrated = -70.0
    private(set) var maxMomentary = -Double.infinity
    private var upsampler: SwrResampler?
    private var peak = 0.0
    private var sumSquares = 0.0, count = 0

    static let absThres = -70.0, histGrain = 100.0
    static let histSize = Int((10 - absThres) * histGrain) + 1

    init(channels: Int, rate: Int = 48000, truePeak: Bool = true) {
        self.channels = channels; self.rate = rate
        bins = rate * 4 / 10
        x = Array(repeating: [0, 0, 0], count: channels); y = x; z = x
        cache = Array(repeating: [Double](repeating: 0, count: bins), count: channels)
        sum400 = [Double](repeating: 0, count: channels)
        if truePeak { upsampler = SwrResampler(from: rate, to: 192_000, channels: channels) }
        // libebur128's coefficients for any rate (f_ebur128.c init_filters), the BS.1770 ones at 48 kHz.
        var f0 = 1681.974450955533, g = 3.999843853973347, q = 0.7071752369554196
        var k = tan(Double.pi * f0 / Double(rate))
        let vh = pow(10, g / 20), vb = pow(vh, 0.4996667741545416)
        var a0 = 1 + k / q + k * k
        preB = [(vh + vb * k / q + k * k) / a0, 2 * (k * k - vh) / a0, (vh - vb * k / q + k * k) / a0]
        preA = [1, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0]
        f0 = 38.13547087602444; q = 0.5003270373238773; g = 0
        k = tan(Double.pi * f0 / Double(rate))
        a0 = 1 + k / q + k * k
        rlbA = [1, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0]
    }

    static func lufs(_ power: Double) -> Double { -0.691 + 10 * log10(power) }

    func add(_ block: [[Float]]) {
        let n = block.first?.count ?? 0
        guard n > 0 else { return }
        if let up = upsampler { track(up.process(block)) } else { track(block) }
        for i in 0..<n {
            for c in 0..<channels {
                let s = Double(block[c][i])
                sumSquares += s * s
                // pre-filter then RLB, Direct Form I with separate histories, exactly as f_ebur128.c's FILTER macro.
                y[c][2] = y[c][1]; y[c][1] = y[c][0]
                x[c][0] = s
                y[c][0] = x[c][0] * preB[0] + x[c][1] * preB[1] + x[c][2] * preB[2] - y[c][1] * preA[1] - y[c][2] * preA[2]
                x[c][2] = x[c][1]; x[c][1] = x[c][0]
                z[c][2] = z[c][1]; z[c][1] = z[c][0]
                z[c][0] = y[c][0] * rlbB[0] + y[c][1] * rlbB[1] + y[c][2] * rlbB[2] - z[c][1] * rlbA[1] - z[c][2] * rlbA[2]
                let bin = z[c][0] * z[c][0]
                sum400[c] += bin - cache[c][cachePos]
                cache[c][cachePos] = bin
            }
            count += channels
            cachePos += 1
            if cachePos == bins { filled = true; cachePos = 0 }
            sampleCount += 1
            if sampleCount == rate / 10 { sampleCount = 0; step() }
        }
    }

    private func step() {
        var power = 1e-12
        if filled { power = 0; for c in 0..<channels { power += sum400[c] }; power /= Double(bins) }
        let m = R128Meter.lufs(power)
        maxMomentary = max(maxMomentary, m)
        guard m >= R128Meter.absThres else { return }
        let ipower = min(max(Int((R128Meter.histGrain * (m - R128Meter.absThres)).rounded(.toNearestOrEven)), 0), R128Meter.histSize - 1)
        hist[ipower] += 1
        keptPower += power; keptCount += 1
        var rel = keptPower / Double(keptCount)
        if rel == 0 { rel = 1e-12 }
        let gate = R128Meter.lufs(rel) - 10
        let gatePos = min(max(Int((R128Meter.histGrain * (gate - R128Meter.absThres)).rounded(.toNearestOrEven)), 0), R128Meter.histSize - 1)
        var sum = 0.0, nb = 0
        for i in gatePos..<R128Meter.histSize where hist[i] > 0 {
            nb += hist[i]
            sum += Double(hist[i]) * pow(10, (Double(i) / R128Meter.histGrain + R128Meter.absThres + 0.691) / 10)
        }
        if nb > 0 { integrated = R128Meter.lufs(sum / Double(nb)) }
    }

    private func track(_ up: [[Float]]) { for ch in up { for v in ch { peak = max(peak, Double(abs(v))) } } }

    /// Call once the input ended (flushes the upsampler's tail into the true peak).
    func finish() { if let up = upsampler { track(up.finish()) } }

    var truePeak: Double { 20 * log10(max(peak, 1e-20)) }
    /// volumedetect's mean_volume: mean square of every sample of every channel, dB.
    var meanDB: Double { count > 0 ? 10 * log10(max(sumSquares / Double(count), 1e-20)) : -Double.infinity }

    /// What the engine reads off ffmpeg's printout (one decimal: `I: -14.2 LUFS`, `Peak: -1.3`, ` M: -9.8`, `mean_volume: -24.0 dB`).
    var printed: Loudness {
        Loudness(integrated: R128Meter.tenth(integrated), truePeak: R128Meter.tenth(truePeak), maxMomentary: R128Meter.tenth(maxMomentary), meanDB: R128Meter.tenth(meanDB))
    }
    static func tenth(_ v: Double) -> Double { v.isFinite ? (v * 10).rounded(.toNearestOrAwayFromZero) / 10 : v }
}

/// EBU R128 integrated / max momentary loudness and true peak of a file, and volumedetect's mean (levelFx, voice lift, mastering).
/// Values are rounded to a tenth, as ffmpeg prints them and the engine reads them. A file under 0.5 s is padded with silence to 0.5 s
/// first (the engine's fxLevel runs `apad=whole_dur=0.5,ebur128=peak=true`; padding changes no other number of a longer file).
public struct LoudnessMeter: LoudnessMeasuring {
    /// Fraction of the file read, 0...1.
    public var progress: (@Sendable (Double) -> Void)?
    /// false: skip the 4x oversampling (truePeak comes back as the sample peak); for a reading only the loudness is wanted from.
    public var truePeak: Bool
    public init(truePeak: Bool = true, progress: (@Sendable (Double) -> Void)? = nil) { self.truePeak = truePeak; self.progress = progress }

    public func loudness(of file: URL) async throws -> Loudness {
        guard let r = try await AudioFileReader.open(file) else { throw ReelError.failed("no sound in \(file.lastPathComponent)") }
        let m = R128Meter(channels: r.channels, rate: r.rate, truePeak: truePeak)
        var seen = 0
        while let b = try r.read() {
            try Task.checkCancellation()
            m.add(b); seen += b[0].count
            progress?(min(1, Double(seen) / Double(max(1, r.available))))
        }
        let meanDB = m.meanDB
        let pad = r.rate / 2 - seen
        if pad > 0 { m.add(Array(repeating: [Float](repeating: 0, count: pad), count: r.channels)) }
        m.finish()
        var out = m.printed
        out.meanDB = R128Meter.tenth(meanDB)
        return out
    }
}
