import AVFoundation
import Foundation
import ReelCore

/// The engine's ffmpeg steps on a voice line, done sample for sample with AVFoundation and plain Swift (no ffmpeg in the package).
/// Lines are mono float at the file's own rate; the WAVs written are what ffmpeg writes there: s16le mono.
enum Sound {
    /// Mono samples of `url` (channel 0) and their rate. A Fish mp3 has no Xing/LAME tag: ffmpeg's decoder then keeps the 529-sample
    /// decoder delay at the front (and drops as many at the end), Core Audio removes it. It is put back, so every sample lines up with the
    /// engine's (measured: lag 529, max difference 2e-5 on a cached Fish line).
    static func read(_ url: URL) throws -> (samples: [Float], rate: Double) {
        let file = try AVAudioFile(forReading: url)
        let n = AVAudioFrameCount(file.length)
        guard n > 0, let buf = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: n) else { return ([], file.fileFormat.sampleRate) }
        try file.read(into: buf)
        guard let ch = buf.floatChannelData else { throw ReelError.failed("voice: \(url.lastPathComponent) is not float PCM") }
        var x = Array(UnsafeBufferPointer(start: ch[0], count: Int(buf.frameLength)))
        if url.pathExtension.lowercased() == "mp3", !hasInfoTag(url), x.count > 529 {
            x = [Float](repeating: 0, count: 529) + x.dropLast(529)
        }
        return (x, file.fileFormat.sampleRate)
    }

    /// An mp3 whose first frame carries a Xing/Info tag (ffmpeg and Core Audio then skip differently; not measured, Fish never sends one).
    static func hasInfoTag(_ url: URL) -> Bool {
        guard let h = try? FileHandle(forReadingFrom: url), let head = try? h.read(upToCount: 256) else { return false }
        try? h.close()
        return head.range(of: Data("Xing".utf8)) != nil || head.range(of: Data("Info".utf8)) != nil
    }

    /// 16-bit PCM WAV, mono, rounded the way ffmpeg converts float to s16 (lrintf(x * 32768), clipped).
    static func writeWAV(_ x: [Float], rate: Double, to url: URL) throws {
        let r = UInt32(rate), bytes = UInt32(x.count * 2)
        var d = Data(capacity: 44 + Int(bytes))
        func u32(_ v: UInt32) { withUnsafeBytes(of: v.littleEndian) { d.append(contentsOf: $0) } }
        func u16(_ v: UInt16) { withUnsafeBytes(of: v.littleEndian) { d.append(contentsOf: $0) } }
        d.append(contentsOf: Array("RIFF".utf8)); u32(36 + bytes); d.append(contentsOf: Array("WAVEfmt ".utf8))
        u32(16); u16(1); u16(1); u32(r); u32(r * 2); u16(2); u16(16)
        d.append(contentsOf: Array("data".utf8)); u32(bytes)
        for v in x { u16(UInt16(bitPattern: Int16(max(-32768, min(32767, (v * 32768).rounded(.toNearestOrEven)))))) }
        try d.write(to: url, options: .atomic)
    }

    /// The seconds ffprobe reports for `n` samples (format.duration: rescaled to microseconds, nearest).
    static func seconds(_ n: Int, rate: Double) -> Double { (Double(n) * 1_000_000 / rate).rounded(.toNearestOrAwayFromZero) / 1_000_000 }

    /// ffmpeg 9 `silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.02` (rms detection over a 0.02 s window, in float,
    /// as ffmpeg does it). Measured against ffmpeg 9.0.1 on synthetic signals: the first sample whose window rms passes the threshold (t)
    /// starts the line; up to 0.02 s of what came before is kept, and comes out as ffmpeg's queue flush writes it: the newest count-1
    /// samples up to t, then the oldest sample in its queue (0.02 s + 1 long), then t again.
    static func dropLeadingSilence(_ x: [Float], rate: Double) -> [Float] {
        let window = max(1, Int((0.02 * rate).rounded(.toNearestOrAwayFromZero))), keep = window
        let threshold = Float(pow(10.0, -42.0 / 20))
        var sum: Float = 0
        for t in x.indices {
            let old: Float = t >= window ? x[t - window] : 0
            sum += x[t] * x[t]
            sum -= old * old
            sum = max(sum, 0)
            guard (sum / Float(min(t + 1, window))).squareRoot() > threshold else { continue }
            let count = min(t + 1, keep)
            return Array(x[(t - count + 2)..<(t + 1)]) + [x[max(0, t - keep)]] + x[t...]
        }
        return []
    }

    /// voice.mjs tidy(): `silenceremove,areverse,silenceremove[,chop],areverse`. `chop` (an interrupted line with someone to interrupt it):
    /// the last `chop` seconds go and the new end fades out over 15 ms (atrim + afade on the reversed line).
    static func tidy(_ x: [Float], rate: Double, chop: Double? = nil) -> [Float] {
        var r = Array(dropLeadingSilence(dropLeadingSilence(x, rate: rate).reversed(), rate: rate))
        if let chop {
            r.removeFirst(min(r.count, Int((chop * rate).rounded(.toNearestOrAwayFromZero))))
            let fade = Int((0.015 * rate).rounded(.toNearestOrAwayFromZero))
            for i in 0..<min(fade, r.count) { r[i] *= Float(i) / Float(fade) }
        }
        return r.reversed()
    }

    /// censor.mjs tone(): a 1 kHz sine (lavfi's amplitude 1/8) at volume 1.4, faded in over 10 ms and out over the last 20 ms.
    static func tone(rate: Double, seconds secs: Double) -> [Float] {
        let n = Int((secs * rate).rounded(.toNearestOrAwayFromZero)), fadeIn = 0.01 * rate, fadeOut = 0.02 * rate
        return (0..<n).map { i in
            let t = Double(i), gain = min(1, t / fadeIn) * min(1, (Double(n) - t) / fadeOut)
            return Float(sin(2 * .pi * 1000 * t / rate) * 0.125 * 1.4 * gain)
        }
    }

    /// censor.mjs speakWithBleeps' join: the pieces either side of each [bleep], with 40 ms, the tone (0.32 s x age), 40 ms between them.
    static func bleeped(_ pieces: [[Float]?], rate: Double, age: Double) -> [Float] {
        let gap = [Float](repeating: 0, count: Int((0.04 * rate).rounded())), beep = tone(rate: rate, seconds: (0.32 * age * 1000).rounded() / 1000)
        var out: [Float] = []
        for (k, p) in pieces.enumerated() {
            if let p { out += p }
            if k < pieces.count - 1 { out += gap + beep + gap }
        }
        return out
    }
}
