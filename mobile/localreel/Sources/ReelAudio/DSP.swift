import Accelerate
import Foundation

// The few ffmpeg 9 audio filters the engine's mix graph (render.mjs soundOf / clipSound / master) uses, ported sample for sample:
// swresample (aresample, auto format conversion), afade, biquad highpass/lowpass/bandpass, aecho, sidechaincompress, alimiter.
// Each is checked against /opt/homebrew/bin/ffmpeg on the same input in Tests/ReelAudioTests (FilterParityTests).

/// Numbers as the engine prints them into the graph: JS `x.toFixed(3)` read back, and `Math.round(t * 1000)` ms of `adelay`.
enum FFNum {
    static func fixed(_ x: Double, _ digits: Int) -> Double {
        Double(String(format: "%.\(digits)f", x)) ?? x
    }
    static func sec(_ x: Double) -> Double { fixed(x, 3) }
    /// Samples at 48 kHz for a duration ffmpeg parses as AV_TIME_BASE microseconds and rescales (av_rescale_q, round half away).
    static func samples(_ seconds: Double, rate: Int = 48000) -> Int {
        Int((seconds * Double(rate)).rounded(.toNearestOrAwayFromZero))
    }
    /// adelay=<ms>: the engine rounds t0 to whole ms (Math.round, half up).
    static func delay(_ t0: Double, rate: Int = 48000) -> Int { Int((t0 * 1000 + 0.5).rounded(.down)) * rate / 1000 }
}

// MARK: - swresample

/// libswresample's polyphase resampler with its defaults (filter_size 32, Kaiser beta 9, cutoff 0.97, exact_rational on): the phase
/// count is out/gcd(in, out), the window `ceil(32 / factor)` taps, factor = min(out * 0.97 / in, 1). The first output sample is
/// input sample 0 (the history before it is the input mirrored, swr's invert_initial_buffer); at the end half a window is mirrored
/// (swri_resample_flush). Streaming, one channel per instance state, planar Float.
final class SwrResampler {
    let inRate: Int, outRate: Int, channels: Int
    private let phases: Int, taps: Int, center: Int, step: Int
    private let bank: [Double]
    /// Input kept: `hist` holds input samples from absolute index `base` (Double, so each output is one vDSP_dotprD).
    private var hist: [[Double]]
    private var base = 0
    private var consumed = 0          // input samples appended so far
    private var k = 0                 // next output index
    private var ended = false

    init(from inRate: Int, to outRate: Int, channels: Int) {
        self.inRate = inRate; self.outRate = outRate; self.channels = channels
        let g = SwrResampler.gcd(inRate, outRate)
        phases = outRate / g
        step = inRate / g
        let factor = min(Double(outRate) * 0.97 / Double(inRate), 1)
        let length = max(Int((32 / factor).rounded(.up)), 1)
        taps = length + length % 2
        center = (taps - 1) / 2
        bank = SwrResampler.filter(phases: phases, taps: taps, factor: factor)
        hist = Array(repeating: [], count: channels)
    }

    static func gcd(_ a: Int, _ b: Int) -> Int { b == 0 ? a : gcd(b, a % b) }

    /// swresample/resample.c build_filter, Kaiser, Float bank of `phases` x `taps`, normalised by the sum of phase 0.
    static func filter(phases: Int, taps: Int, factor: Double, beta: Double = 9) -> [Double] {
        let center = (taps - 1) / 2
        var out = [Double](repeating: 0, count: phases * taps)
        var norm = 0.0
        for ph in 0..<phases {
            for i in 0..<taps {
                let x = Double.pi * (Double(i - center) - Double(ph) / Double(phases)) * factor
                var y = x == 0 ? 1.0 : sin(x) / x
                let w = 2 * x / (factor * Double(taps) * Double.pi)
                y *= besselI0(beta * sqrt(max(1 - w * w, 0)))
                out[ph * taps + i] = y
                if ph == 0 { norm += y }
            }
        }
        // swr writes phases > count/2 mirrored from the first half (same values up to rounding); computing each directly is equivalent.
        return out.map { Float($0 / norm) }.map(Double.init)
    }

    static func besselI0(_ x: Double) -> Double {
        var sum = 1.0, term = 1.0, k = 1.0
        let q = x * x / 4
        while term > 1e-21 * sum { term *= q / (k * k); sum += term; k += 1 }
        return sum
    }

    /// Input sample `i` (absolute), with swr's mirrors before 0 and past the end once the input ended.
    @inline(__always) private func at(_ c: Int, _ i: Int) -> Double {
        var j = i
        if j < 0 { j = -j }
        if j >= consumed {
            guard ended else { return 0 }
            let reflection = (min(consumed, taps) + 1) / 2
            let over = j - consumed
            guard over < reflection else { return 0 }
            j = consumed - 1 - over
        }
        let r = j - base
        return r >= 0 && r < hist[c].count ? hist[c][r] : 0
    }

    /// Feed input (planar) and get every output sample it makes possible.
    func process(_ input: [[Float]]) -> [[Float]] {
        for c in 0..<channels { hist[c].append(contentsOf: input[c].lazy.map(Double.init)) }
        consumed += input.first?.count ?? 0
        return drain()
    }

    /// The input ended: the rest of the output (the swr flush, reflected), up to ceil(in * out / in_rate) samples in all.
    func finish() -> [[Float]] {
        ended = true
        return drain()
    }

    private func drain() -> [[Float]] {
        var out = Array(repeating: [Float](), count: channels)
        let total = ended ? Int((Double(consumed) * Double(outRate) / Double(inRate)).rounded(.up)) : Int.max
        while k < total {
            let pos = k * step, s = pos / phases, ph = pos % phases
            let last = s - center + taps - 1
            if !ended && last >= consumed { break }
            let i0 = s - center, f = ph * taps
            for c in 0..<channels {
                var v = 0.0
                if i0 >= base, i0 + taps <= consumed {
                    hist[c].withUnsafeBufferPointer { h in bank.withUnsafeBufferPointer { b in
                        vDSP_dotprD(h.baseAddress! + (i0 - base), 1, b.baseAddress! + f, 1, &v, vDSP_Length(taps))
                    } }
                } else {
                    for i in 0..<taps { v += at(c, i0 + i) * bank[f + i] }
                }
                out[c].append(Float(v))
            }
            k += 1
        }
        // Keep only what the next outputs can reach (and the mirror of the first `taps` samples).
        let need = max(0, (k * step) / phases - center - 1)
        if need > base + 4096 && need > taps * 2 {
            let drop = need - base
            for c in 0..<channels { hist[c].removeFirst(min(drop, hist[c].count)) }
            base += drop
        }
        return out
    }
}

// MARK: - afade

/// afade (curve tri): in: gain clip((n - start) / len), silent before start; out: clip((start + len - n) / len), silent after.
struct Fade {
    var out: Bool
    var start: Int
    var length: Int
    init(out: Bool, start: Double = 0, duration: Double, rate: Int = 48000) {
        self.out = out; self.start = FFNum.samples(start, rate: rate); self.length = FFNum.samples(duration, rate: rate)
    }
    @inline(__always) func gain(_ n: Int) -> Float {
        let idx = out ? Double(start + length - n) : Double(n - start)
        return Float(min(1, max(0, idx / Double(max(1, length)))))
    }
}

// MARK: - biquads

/// libavfilter/af_biquads.c: highpass / lowpass (width_type q, default width 0.707) and bandpass (csg 0), Direct Form I in Double.
struct Biquad {
    enum Kind { case highpass, lowpass, bandpass }
    private var b0 = 0.0, b1 = 0.0, b2 = 0.0, a1 = 0.0, a2 = 0.0
    private var x1: [Double], x2: [Double], y1: [Double], y2: [Double]

    init(_ kind: Kind, frequency f: Double, q: Double = 0.707, rate: Int = 48000, channels: Int) {
        let w0 = 2 * Double.pi * f / Double(rate), alpha = sin(w0) / (2 * q), c = cos(w0)
        var a0 = 1.0
        switch kind {
        case .highpass: a0 = 1 + alpha; a1 = -2 * c; a2 = 1 - alpha; b0 = (1 + c) / 2; b1 = -(1 + c); b2 = (1 + c) / 2
        case .lowpass: a0 = 1 + alpha; a1 = -2 * c; a2 = 1 - alpha; b0 = (1 - c) / 2; b1 = 1 - c; b2 = (1 - c) / 2
        case .bandpass: a0 = 1 + alpha; a1 = -2 * c; a2 = 1 - alpha; b0 = alpha; b1 = 0; b2 = -alpha
        }
        b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0
        x1 = .init(repeating: 0, count: channels); x2 = x1; y1 = x1; y2 = x1
    }

    mutating func run(_ x: inout [Float], channel c: Int) {
        var i1 = x1[c], i2 = x2[c], o1 = y1[c], o2 = y2[c]
        for n in x.indices {
            let v = Double(x[n])
            let o = b0 * v + b1 * i1 + b2 * i2 - a1 * o1 - a2 * o2
            i2 = i1; i1 = v; o2 = o1; o1 = o
            x[n] = Float(o)
        }
        x1[c] = i1; x2[c] = i2; y1[c] = o1; y2[c] = o2
    }
}

// MARK: - aecho

/// libavfilter/af_aecho.c: out = (in * inGain + sum(in[n - d_k] * decay_k)) * outGain, delays in ms. Feed-forward (echoes of the dry input).
struct Echo {
    let inGain: Double, outGain: Double, delays: [Int], decays: [Double]
    private var ring: [[Double]]
    private var pos = 0
    init(inGain: Double, outGain: Double, delaysMs: [Double], decays: [Double], rate: Int = 48000, channels: Int) {
        self.inGain = inGain; self.outGain = outGain; self.decays = decays
        delays = delaysMs.map { Int($0 * Double(rate) / 1000) }
        ring = Array(repeating: [Double](repeating: 0, count: (delays.max() ?? 0) + 1), count: channels)
    }
    /// Seconds of tail after the input ends (aecho pads by its longest delay).
    var tail: Int { delays.max() ?? 0 }

    mutating func run(_ x: inout [[Float]]) {
        let size = ring[0].count
        for n in 0..<(x.first?.count ?? 0) {
            for c in x.indices {
                let v = Double(x[c][n])
                var o = v * inGain
                for (d, k) in zip(delays, decays) { o += ring[c][(pos - d + size) % size] * k }
                ring[c][pos] = v
                x[c][n] = Float(o * outGain)
            }
            pos = (pos + 1) % size
        }
    }
}

// MARK: - sidechaincompress

/// libavfilter/af_sidechaincompress.c with the engine's settings: downward, RMS detection, link average, knee 2.82843, makeup 1, mix 1.
struct SidechainCompressor {
    let threshold: Double, ratio: Double
    private let attackCoeff: Double, releaseCoeff: Double
    private let thres: Double, kneeStart: Double, kneeStop: Double, adjKneeStart: Double, compressedKneeStop: Double
    private let knee = 2.82843
    private var linSlope = 0.0

    init(threshold: Double = 0.125, ratio: Double = 2, attackMs: Double = 20, releaseMs: Double = 250, rate: Int = 48000) {
        self.threshold = threshold; self.ratio = ratio
        thres = log(threshold)
        let linKneeStart = threshold / knee.squareRoot(), linKneeStop = threshold * knee.squareRoot()
        adjKneeStart = linKneeStart * linKneeStart
        kneeStart = log(linKneeStart); kneeStop = log(linKneeStop)
        compressedKneeStop = (kneeStop - thres) / ratio + thres
        attackCoeff = min(1, 1 / (attackMs * Double(rate) / 4000))
        releaseCoeff = min(1, 1 / (releaseMs * Double(rate) / 4000))
    }

    private func outputGain(_ lin: Double) -> Double {
        let slope = log(lin) * 0.5
        var gain = (slope - thres) / ratio + thres
        let delta = 1 / ratio
        if knee > 1, slope < kneeStop {
            gain = SidechainCompressor.hermite(slope, kneeStart, kneeStop, kneeStart, compressedKneeStop, 1, delta)
        }
        return exp(gain - slope)
    }

    static func hermite(_ x: Double, _ x0: Double, _ x1: Double, _ p0: Double, _ p1: Double, _ m0: Double, _ m1: Double) -> Double {
        let width = x1 - x0, t = (x - x0) / width, m0w = m0 * width, m1w = m1 * width
        let t2 = t * t, t3 = t2 * t
        let ct2 = -3 * p0 - 2 * m0w + 3 * p1 - m1w, ct3 = 2 * p0 + m0w - 2 * p1 + m1w
        return ct3 * t3 + ct2 * t2 + m0w * t + p0
    }

    /// Duck `x` (planar) by the key `key` (planar), sample for sample.
    mutating func run(_ x: inout [[Float]], key: [[Float]]) {
        let n = x.first?.count ?? 0, kc = key.count
        for i in 0..<n {
            var a = 0.0
            for c in 0..<kc { a += abs(Double(key[c][i])) }
            a /= Double(kc)
            a *= a
            linSlope += (a - linSlope) * (a > linSlope ? attackCoeff : releaseCoeff)
            var gain = 1.0
            if linSlope > 0, linSlope > adjKneeStart { gain = outputGain(linSlope) }
            for c in x.indices { x[c][i] = Float(Double(x[c][i]) * gain) }
        }
    }
}

// MARK: - alimiter

/// libavfilter/af_alimiter.c (attack 5 ms, release 50 ms, asc off, latency off): a 5 ms look-ahead buffer, so the output is the input
/// 240 samples (48 kHz) late, the first 240 samples silent and the last 240 never played, exactly as ffmpeg leaves it.
struct Limiter {
    let limit: Double, level: Double
    private let release: Double, rate: Double, channels: Int, bufferSize: Int
    private var buffer: [Double], nextpos: [Int], nextdelta: [Double]
    private var att = 1.0, delta = 0.0, pos = 0, nextiter = 0, nextlen = 0

    init(limit: Double, attackMs: Double = 5, releaseMs: Double = 50, autoLevel: Bool = false, rate: Int = 48000, channels: Int = 2) {
        self.limit = limit; self.level = autoLevel ? 1 / limit : 1
        release = releaseMs / 1000; self.rate = Double(rate); self.channels = channels
        let obuffer = Int(Double(rate * channels) * 100 / 1000) + channels
        buffer = .init(repeating: 0, count: obuffer); nextdelta = .init(repeating: 0, count: obuffer); nextpos = .init(repeating: -1, count: obuffer)
        var size = Int(Double(rate) * (attackMs / 1000) * Double(channels))
        size -= size % channels
        bufferSize = size
    }

    mutating func run(_ x: inout [[Float]]) {
        let n = x.first?.count ?? 0, ch = channels, size = bufferSize
        for i in 0..<n {
            var peak = 0.0
            for c in 0..<ch { let s = Double(x[c][i]); buffer[pos + c] = s; peak = max(peak, abs(s)) }
            if peak > limit {
                let patt = min(limit / peak, 1)
                let rdelta = (1 - patt) / (rate * release)
                let d = (limit / peak - att) / Double(size) * Double(ch)
                if d < delta {
                    delta = d
                    nextpos[0] = pos; nextpos[1] = -1; nextdelta[0] = rdelta
                    nextlen = 1; nextiter = 0
                } else {
                    var found = false, j0 = nextiter
                    var k = nextiter
                    while k < nextiter + nextlen {
                        let j = k % size
                        var ppeak = 0.0
                        for c in 0..<ch { ppeak = max(ppeak, abs(buffer[nextpos[j] + c])) }
                        let div = Double(((size - nextpos[j] + pos) % size) / ch)
                        let pdelta = (limit / peak - limit / ppeak) / div
                        if pdelta < nextdelta[j] { nextdelta[j] = pdelta; found = true; j0 = k; break }
                        k += 1
                    }
                    if found {
                        nextlen = j0 - nextiter + 1
                        nextpos[(nextiter + nextlen) % size] = pos
                        nextdelta[(nextiter + nextlen) % size] = rdelta
                        nextpos[(nextiter + nextlen + 1) % size] = -1
                        nextlen += 1
                    }
                }
            }
            let b = (pos + ch) % size
            peak = 0
            for c in 0..<ch { peak = max(peak, abs(buffer[b + c])) }
            att += delta
            for c in 0..<ch { x[c][i] = Float(buffer[b + c] * att) }
            if b == nextpos[nextiter] {
                delta = nextdelta[nextiter]
                att = limit / peak
                nextlen -= 1
                nextpos[nextiter] = -1
                nextiter = (nextiter + 1) % size
            }
            if att > 1 { att = 1; delta = 0; nextiter = 0; nextlen = 0; nextpos[0] = -1 }
            if att <= 0 { att = 0.0000000000001; delta = (1 - att) / (rate * release) }
            if att != 1, (1 - att) < 0.0000000000001 { att = 1 }
            if delta != 0, abs(delta) < 0.00000000000001 { delta = 0 }
            for c in 0..<ch { x[c][i] = Float(min(limit, max(-limit, Double(x[c][i]))) * level) }
            pos = (pos + ch) % size
        }
    }
}
