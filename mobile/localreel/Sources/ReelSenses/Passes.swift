import Accelerate
import AVFoundation
import CoreImage
import ImageIO
import UniformTypeIdentifiers
import Foundation
import ReelCore
import SoundAnalysis

// ingest.mjs senseClip's one ffmpeg pass, on AVFoundation: the picture at `fps=min(6, 400/dur)` scaled to fit 640 (scene score and faces),
// then the sound (ebur128 momentary loudness every 0.1 s, Sound Analysis labels). One decoder at a time; nothing is held but the frame in
// hand and the one before it.

// MARK: - picture

enum VideoPass {
    /// One sample the fps filter gives: its index `n`, its time as ffmpeg prints it (`pts_time`), whether it repeats the one before.
    struct Sample { var n: Int; var t: Double; var repeated: Bool }

    /// `fps.toFixed(3)` as the rational ffmpeg parses it: N/1000.
    static func rate(dur: Double) -> (num: Int64, den: Int64) {
        let n = Int64((Ingest.fixed(min(6, 400 / dur), 3) * 1000).rounded())
        var a = n, b: Int64 = 1000
        while b != 0 { (a, b) = (b, a % b) }
        return (n / a, 1000 / a)
    }

    /// Decodes the first video track at the 640 fit (coded orientation: Vision and the scene score are told how it turns) and hands each
    /// sample of vf_fps (round=near: slot n takes the last frame whose time rounds to n or less; the last frame repeats up to the end) to `each`.
    static func run(_ file: URL, facts: Probe.Facts, dur: Double, bound: Int = 640, progress: (Double) -> Void = { _ in },
                    each: (Sample, CVPixelBuffer) throws -> Void) async throws {
        let asset = AVURLAsset(url: file)
        guard let track = try await asset.loadTracks(withMediaType: .video).first else { throw ReelError.failed("no video track") }
        let (uw, uh) = FFScale.fitDown(w: facts.uprightWidth, h: facts.uprightHeight, maxW: bound, maxH: bound)
        let (cw, ch) = facts.orientation.rawValue >= 5 ? (uh, uw) : (uw, uh)
        let reader = try AVAssetReader(asset: asset)
        let out = AVAssetReaderTrackOutput(track: track, outputSettings: [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
            kCVPixelBufferWidthKey as String: cw, kCVPixelBufferHeightKey as String: ch])
        out.alwaysCopiesSampleData = false
        reader.add(out)
        guard reader.startReading() else { throw reader.error ?? ReelError.failed("cannot read the video") }
        defer { reader.cancelReading() }
        let (num, den) = rate(dur: dur)
        // av_rescale_q_rnd(pts, 1/timescale, den/num, NEAR_INF)
        func slot(_ t: CMTime) -> Int64 {
            let a = t.value * num, b = Int64(t.timescale) * den
            return a >= 0 ? (2 * a + b) / (2 * b) : -((-2 * a + b) / (2 * b))
        }
        var held: (slot: Int64, seq: Int, buffer: CVPixelBuffer)?, next: Int64?, emitted = 0, seq = 0, lastSeq = -1, end = CMTime.zero
        func emit(_ h: (slot: Int64, seq: Int, buffer: CVPixelBuffer)) throws {
            try each(Sample(n: emitted, t: Ingest.ffTime(Double(next!) * Double(den) / Double(num)), repeated: h.seq == lastSeq), h.buffer)
            lastSeq = h.seq; emitted += 1; next! += 1
        }
        while let sb = out.copyNextSampleBuffer() {
            try Task.checkCancellation()
            guard let pb = CMSampleBufferGetImageBuffer(sb) else { continue }
            let pts = CMSampleBufferGetPresentationTimeStamp(sb), d = CMSampleBufferGetDuration(sb)
            end = d.isValid && d.seconds > 0 ? pts + d : pts
            let f = (slot: slot(pts), seq: seq, buffer: pb)
            seq += 1
            if let h = held {
                if next == nil { next = h.slot }
                while f.slot > next! { try emit(h) } // else the newer frame stands for this slot and h is dropped
            }
            held = f
            progress(min(1, pts.seconds / max(dur, 0.01)))
        }
        if reader.status == .failed { throw reader.error ?? ReelError.failed("decoding failed") }
        if let h = held { // EOF: the last frame repeats up to the end of the stream
            if next == nil { next = h.slot }
            let stop = slot(end > .zero ? end : CMTime(seconds: dur, preferredTimescale: 600))
            while next! < stop { try emit(h) }
        }
    }

    /// select's scene score from consecutive luma planes: min(mafd, |mafd - prev mafd|) / 100, clipped to 0..1.
    struct Scene {
        var prev: [Float]? = nil, prevMafd = 0.0, scratch: [Float] = []
        mutating func score(_ pb: CVPixelBuffer) -> Double {
            CVPixelBufferLockBaseAddress(pb, .readOnly)
            defer { CVPixelBufferUnlockBaseAddress(pb, .readOnly) }
            let w = CVPixelBufferGetWidthOfPlane(pb, 0), h = CVPixelBufferGetHeightOfPlane(pb, 0), stride = CVPixelBufferGetBytesPerRowOfPlane(pb, 0)
            guard let base = CVPixelBufferGetBaseAddressOfPlane(pb, 0)?.assumingMemoryBound(to: UInt8.self) else { return 0 }
            var cur = [Float](repeating: 0, count: w * h)
            cur.withUnsafeMutableBufferPointer { c in
                for y in 0..<h { vDSP_vfltu8(base + y * stride, 1, c.baseAddress! + y * w, 1, vDSP_Length(w)) }
            }
            defer { prev = cur }
            guard let prev, prev.count == cur.count else { return 0 }
            if scratch.count != cur.count { scratch = [Float](repeating: 0, count: cur.count) }
            var sad: Float = 0
            vDSP_vsub(prev, 1, cur, 1, &scratch, 1, vDSP_Length(cur.count))
            vDSP_svemg(scratch, 1, &sad, vDSP_Length(cur.count))
            let mafd = Double(sad) / Double(cur.count), diff = abs(mafd - prevMafd)
            prevMafd = mafd
            return min(max(min(mafd, diff) / 100, 0), 1)
        }
    }
}

/// A 6 fps sample as the engine's Vision saw it: the 640 frame through a JPEG (`-q:v 5`; ImageIO 0.5 is about that size) and back.
/// The landmarks' small numbers (mouth, eyes, brows) move with the compression, and the expression peaks with them.
final class SampleJPEG {
    let ctx = CIContext(options: [.cacheIntermediates: false])
    var quality = 0.5
    func picture(_ pb: CVPixelBuffer, _ o: CGImagePropertyOrientation) -> See.Picture {
        let ci = CIImage(cvPixelBuffer: pb)
        guard let cg = ctx.createCGImage(ci, from: ci.extent, format: .RGBA8, colorSpace: CGColorSpace(name: CGColorSpace.sRGB)), let data = CFDataCreateMutable(nil, 0),
              let d = CGImageDestinationCreateWithData(data, UTType.jpeg.identifier as CFString, 1, nil) else { return .buffer(pb, o) }
        CGImageDestinationAddImage(d, cg, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
        guard CGImageDestinationFinalize(d), let src = CGImageSourceCreateWithData(data, nil), let back = CGImageSourceCreateImageAtIndex(src, 0, nil) else { return .buffer(pb, o) }
        return .oriented(back, o)
    }
}

// MARK: - sound

enum AudioPass {
    struct Result { var level: [(Double, Double)]; var windows: [Ingest.SoundWindow]? }

    /// The first audio track decoded at 48 kHz float (ebur128 runs at 48 kHz), `channels` 1 or 2, handed over in chunks. Returns the
    /// track's start (its leading empty edit, ffprobe's `start_time`): AVFoundation fills it with silence, ffmpeg starts the stream there
    /// (its 16 kHz WAV has no such silence), so it is skipped here and the caller adds it back where ffmpeg's timestamps would.
    @discardableResult
    static func decode(_ file: URL, rate: Double = 48000, channels: Int? = nil, each: (UnsafePointer<Float>, Int, Int) throws -> Void) async throws -> Double {
        let asset = AVURLAsset(url: file)
        guard let track = try await asset.loadTracks(withMediaType: .audio).first else { return 0 }
        let lead = try await track.load(.segments).prefix { $0.isEmpty }.reduce(0) { $0 + $1.timeMapping.target.duration.seconds }
        var skip = Int((lead * rate).rounded())
        let native = try await track.load(.formatDescriptions).first.flatMap { CMAudioFormatDescriptionGetStreamBasicDescription($0)?.pointee.mChannelsPerFrame } ?? 2
        let ch = channels ?? Int(min(max(native, 1), 2))
        let reader = try AVAssetReader(asset: asset)
        let out = AVAssetReaderTrackOutput(track: track, outputSettings: [
            AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: rate, AVNumberOfChannelsKey: ch,
            AVLinearPCMBitDepthKey: 32, AVLinearPCMIsFloatKey: true, AVLinearPCMIsNonInterleaved: false, AVLinearPCMIsBigEndianKey: false])
        reader.add(out)
        guard reader.startReading() else { throw reader.error ?? ReelError.failed("cannot read the sound") }
        defer { reader.cancelReading() }
        while let sb = out.copyNextSampleBuffer() {
            try Task.checkCancellation()
            guard let bb = CMSampleBufferGetDataBuffer(sb) else { continue }
            var len = 0, ptr: UnsafeMutablePointer<CChar>?
            guard CMBlockBufferGetDataPointer(bb, atOffset: 0, lengthAtOffsetOut: nil, totalLengthOut: &len, dataPointerOut: &ptr) == noErr, let ptr else { continue }
            func hand(_ p: UnsafePointer<Float>) throws {
                let frames = len / 4 / ch, drop = min(skip, frames)
                skip -= drop
                if frames > drop { try each(p + drop * ch, frames - drop, ch) }
            }
            if CMBlockBufferIsRangeContiguous(bb, atOffset: 0, length: len) {
                try ptr.withMemoryRebound(to: Float.self, capacity: len / 4) { try hand($0) }
            } else {
                var d = Data(count: len)
                d.withUnsafeMutableBytes { _ = CMBlockBufferCopyDataBytes(bb, atOffset: 0, dataLength: len, destination: $0.baseAddress!) }
                try d.withUnsafeBytes { try hand($0.bindMemory(to: Float.self).baseAddress!) }
            }
        }
        if reader.status == .failed { throw reader.error ?? ReelError.failed("decoding the sound failed") }
        return lead
    }

    /// ffmpeg's ebur128 momentary loudness (K-weighted, 400 ms, every 100 ms), printed to 0.1 LU: `[max(0, t - 0.2), M]` for M > -70.
    final class Meter {
        static let rate = 48000.0
        let pre: [Double], rlb: [Double], channels: Int
        var state: [Double] // per channel: x1 x2 y1 y2 z1 z2
        var sums: [Double], blocks: [[Double]]
        var count = 0, total = 0, start = 0
        var level: [(Double, Double)] = []
        /// `start`: the stream's first sample (ffmpeg's pts) at 48 kHz.
        init(channels: Int, start: Int = 0) {
            self.channels = channels; self.start = start
            var f0 = 1681.974450955533, Q = 0.7071752369554196
            var K = tan(Double.pi * f0 / Meter.rate)
            let Vh = pow(10, 3.999843853973347 / 20), Vb = pow(Vh, 0.4996667741545416), a0 = 1 + K / Q + K * K
            pre = [(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0]
            f0 = 38.13547087602444; Q = 0.5003270373238773; K = tan(Double.pi * f0 / Meter.rate)
            let g = 1 + K / Q + K * K
            rlb = [1, -2, 1, 2 * (K * K - 1) / g, (1 - K / Q + K * K) / g]
            state = Array(repeating: 0, count: channels * 6); sums = Array(repeating: 0, count: channels); blocks = Array(repeating: [], count: channels)
        }
        func add(_ p: UnsafePointer<Float>, frames: Int) {
            let (b0, b1, b2, a1, a2) = (pre[0], pre[1], pre[2], pre[3], pre[4]), (r1, r2) = (rlb[3], rlb[4]), ch = channels
            var st = state, sm = sums
            st.withUnsafeMutableBufferPointer { s in
                sm.withUnsafeMutableBufferPointer { u in
                    for i in 0..<frames {
                        for c in 0..<ch {
                            let k = c * 6, x = Double(p[i * ch + c])
                            let y = b0 * x + b1 * s[k] + b2 * s[k + 1] - a1 * s[k + 2] - a2 * s[k + 3]
                            let z = y - 2 * s[k + 2] + s[k + 3] - r1 * s[k + 4] - r2 * s[k + 5]
                            s[k + 1] = s[k]; s[k] = x; s[k + 3] = s[k + 2]; s[k + 2] = y; s[k + 5] = s[k + 4]; s[k + 4] = z
                            u[c] += z * z
                        }
                        total += 1; count += 1
                        if count == 4800 { count = 0; block(u) }
                    }
                }
            }
            state = st; sums = sm
        }
        private func block(_ u: UnsafeMutableBufferPointer<Double>) {
            for c in 0..<channels { blocks[c].append(u[c]); if blocks[c].count > 4 { blocks[c].removeFirst() }; u[c] = 0 }
            let filled = total >= 19200
            var power = 1e-12
            if filled { for c in 0..<channels { power += blocks[c].reduce(0, +) }; power /= 19200 }
            let m = Double(String(format: "%.1f", 10 * log10(power) - 0.691))!
            if m > -70 { level.append((max(0, Ingest.ffTime(Double(start + total - 1) / Meter.rate) - 0.2), m)) }
        }
    }

    final class Heard: NSObject, SNResultsObserving {
        private let lock = NSLock()
        private var list: [Ingest.SoundWindow] = []
        var failed = false
        var windows: [Ingest.SoundWindow] { lock.withLock { list } }
        func request(_ request: SNRequest, didProduce result: SNResult) {
            guard let c = result as? SNClassificationResult else { return }
            let top = c.classifications.filter { $0.confidence >= 0.2 }.prefix(4).map { Ingest.SoundWindow.Label($0.identifier, See.r($0.confidence)) }
            if !top.isEmpty { lock.withLock { list.append(.init(t0: See.r(c.timeRange.start.seconds), t1: See.r(c.timeRange.end.seconds), l: top)) } }
        }
        func request(_ request: SNRequest, didFailWithError error: Error) { lock.withLock { failed = true } }
    }

    /// Loudness and sound labels in one decode. Labels: Apple's classifier on the mono mix, 1.5 s windows half overlapped (sense.swift sound).
    static func run(_ file: URL, labels: Bool = true) async throws -> Result {
        var meter: Meter?
        var analyzer: SNAudioStreamAnalyzer?, heard: Heard?
        let mono = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 48000, channels: 1, interleaved: false)!
        if labels, let req = try? SNClassifySoundRequest(classifierIdentifier: .version1) {
            req.windowDuration = CMTime(seconds: 1.5, preferredTimescale: 48000)
            req.overlapFactor = 0.5
            let a = SNAudioStreamAnalyzer(format: mono), h = Heard()
            if (try? a.add(req, withObserver: h)) != nil { analyzer = a; heard = h }
        }
        var position: AVAudioFramePosition = 0
        let asset = AVURLAsset(url: file)
        let lead = try await asset.loadTracks(withMediaType: .audio).first?.load(.segments).prefix { $0.isEmpty }.reduce(0) { $0 + $1.timeMapping.target.duration.seconds } ?? 0
        try await decode(file) { p, frames, ch in
            if meter == nil { meter = Meter(channels: ch, start: Int((lead * Meter.rate).rounded())) }
            meter!.add(p, frames: frames)
            guard let analyzer, let buf = AVAudioPCMBuffer(pcmFormat: mono, frameCapacity: AVAudioFrameCount(frames)) else { return }
            buf.frameLength = AVAudioFrameCount(frames)
            let m = buf.floatChannelData![0]
            for i in 0..<frames { var s: Float = 0; for c in 0..<ch { s += p[i * ch + c] }; m[i] = s / Float(ch) } // ffmpeg -ac 1: (L + R) / 2
            analyzer.analyze(buf, atAudioFramePosition: position)
            position += AVAudioFramePosition(frames)
        }
        analyzer?.completeAnalysis()
        let windows = heard.flatMap { $0.failed ? nil : $0.windows.sorted { $0.t0 < $1.t0 } }
        return Result(level: meter?.level ?? [], windows: windows)
    }
}
