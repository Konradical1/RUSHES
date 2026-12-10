import AVFoundation
import Foundation
import ReelCore

/// The sound of a reel (tl-schema section 8) from `job.plan.mix`, as render.mjs mixGraph + master make it with ffmpeg 9: every clip,
/// voice line, effect and riser cut, faded, levelled and placed to the sample (adelay in whole ms); the stem bed looped, summed, entered,
/// windowed, ducked under talk and under the narrator (sidechaincompress); everything summed (amix normalize=0), limited (alimiter 0.84,
/// 5 ms look-ahead), faded and cut to the reel's length; then mastered to -14 LUFS: one gain and the limiter, encoded, measured, and done
/// again (up to three encodes) until the file is within 0.2 LU and under -1 dBTP (render.mjs master()).
///
/// Bounded memory: the bed streams in 4096-sample blocks; each other source is decoded when it starts and freed when it ends (its own
/// length); the mix before mastering goes to a Float CAF in the workspace, and every pass streams it again.
/// `output` ending in .m4a / .mp4 / .aac: AAC 160 kb/s (what the engine muxes); anything else (.caf, .wav): 32-bit float PCM.
public struct ReelMixer: ReelMixing {
    /// 0...1 over the mix and the master passes.
    public var progress: (@Sendable (Double) -> Void)?
    public init(progress: (@Sendable (Double) -> Void)? = nil) { self.progress = progress }

    static let rate = 48000, block = 4096
    static let reelLUFS = -14.0
    static let aacHeadroom = pow(10, -0.15 / 20)

    public func mix(_ job: RenderJob, to output: URL) async throws -> MixResult {
        let dir = try job.workspace.dir("mix")
        let pre = dir.appendingPathComponent("premaster-\(UUID().uuidString.prefix(8)).caf")
        defer { try? FileManager.default.removeItem(at: pre) }
        try await premaster(job, to: pre)
        let got = try await master(pre, to: output, limit: job.plan.mix.limiter)
        return MixResult(file: output, loudness: got.last?.got)
    }

    // MARK: - the mix (render.mjs soundOf/clipSound)

    enum Bus { case main, voice, under }

    /// One sound placed on the reel: local stereo 48 kHz samples from `start`.
    final class Placed {
        let bus: Bus, start: Int
        var samples: [[Float]]?
        let make: () async throws -> [[Float]]
        init(bus: Bus, start: Int, make: @escaping () async throws -> [[Float]]) { self.bus = bus; self.start = start; self.make = make }
    }

    /// The mix before mastering ([aout] of the engine's graph), written to `url` as Float CAF. `bedOnly` (tests): the bed after its ducker
    /// alone, without the limiter and the last fade.
    func premaster(_ job: RenderJob, to url: URL, bedOnly: Bool = false) async throws {
        let mix = job.plan.mix, total = FFNum.samples(FFNum.sec(mix.total))
        let sources = mix.sources
        var placed: [Placed] = []
        var bed: BedStream?
        let hasVoice = sources.contains { $0.kind == "voice" }
        for s in sources {
            switch s.kind {
            case "clip":
                placed.append(Placed(bus: .main, start: FFNum.delay(s.t0 ?? 0)) { try await ReelMixer.clip(s, job: job) })
            case "voice":
                placed.append(Placed(bus: .voice, start: FFNum.delay(s.t0 ?? 0)) { try await ReelMixer.voice(s, job: job) })
            case "fx":
                let ducked = hasVoice && s.ducked == true // the JS marks a dress layer's sting (render.mjs mixGraph `stung`)
                placed.append(Placed(bus: ducked ? .under : .main, start: FFNum.delay(s.t0 ?? 0)) { try await ReelMixer.effect(s, job: job, total: mix.total) })
            case "riser":
                placed.append(Placed(bus: .main, start: FFNum.delay(s.t0 ?? 0)) { try await ReelMixer.riser(s, job: job) })
            case "bed":
                bed = try await BedStream(s, job: job, total: mix.total)
            default:
                throw ReelError.failed("unknown mix source kind \(s.kind)")
            }
        }
        var duck = hasVoice ? SidechainCompressor(threshold: 0.06, ratio: 2, attackMs: 20, releaseMs: 800) : nil
        if let sc = sources.first(where: { $0.kind == "bed" })?.sidechain, let t = sc["threshold"]?.double, let r = sc["ratio"]?.double,
           let a = sc["attack_ms"]?.double, let rel = sc["release_ms"]?.double, hasVoice {
            duck = SidechainCompressor(threshold: t, ratio: r, attackMs: a, releaseMs: rel)
        }
        var limiter = Limiter(limit: mix.limiter)
        let fadeOut = Fade(out: true, start: FFNum.sec(max(0, mix.total - 0.4)), duration: 0.4)

        let settings: [String: Any] = [AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: ReelMixer.rate, AVNumberOfChannelsKey: 2,
                                       AVLinearPCMBitDepthKey: 32, AVLinearPCMIsFloatKey: true, AVLinearPCMIsNonInterleaved: false]
        let file = try AVAudioFile(forWriting: url, settings: settings, commonFormat: .pcmFormatFloat32, interleaved: false)
        defer { if #available(iOS 18, macOS 15, *) { file.close() } } // before iOS 18 it closes when it goes (deinit), before this returns
        var at = 0
        while at < total {
            try Task.checkCancellation()
            let n = min(ReelMixer.block, total - at)
            var main = ReelMixer.zeros(n), voice = ReelMixer.zeros(n), under = ReelMixer.zeros(n)
            if let bed { ReelMixer.add(try await bed.next(n), into: &under, at: 0) }
            for p in placed where p.start < at + n {
                if p.samples == nil { p.samples = try await p.make() }
                guard let s = p.samples else { continue }
                let len = s[0].count
                if p.start + len <= at { continue }
                let lo = max(0, at - p.start), hi = min(len, at + n - p.start)
                guard hi > lo else { continue }
                switch p.bus {
                case .main: ReelMixer.add(s, range: lo..<hi, into: &main, at: p.start + lo - at)
                case .voice: ReelMixer.add(s, range: lo..<hi, into: &voice, at: p.start + lo - at)
                case .under: ReelMixer.add(s, range: lo..<hi, into: &under, at: p.start + lo - at)
                }
            }
            placed.removeAll { p in p.samples.map { p.start + $0[0].count <= at + n } ?? false }
            if duck != nil { duck!.run(&under, key: voice) }
            if bedOnly {
                main = under
            } else {
                ReelMixer.add(voice, into: &main, at: 0)
                ReelMixer.add(under, into: &main, at: 0)
                limiter.run(&main)
                for c in 0..<2 { for i in 0..<n { main[c][i] *= fadeOut.gain(at + i) } }
            }
            try file.write(from: ReelMixer.buffer(main))
            at += n
            progress?(0.5 * Double(at) / Double(total))
        }
    }

    // MARK: sources

    /// A clip shot's own sound (clipSound): `from` s into its piece or source, cut to `dur`, freeze / slowmo bend, faded in over 0.06 s and
    /// out over 0.08 s (the last shot 1.2 s), its level (or the ramp up to its loud moment, evaluated per frame), stereo.
    static func clip(_ s: MixSource, job: RenderJob) async throws -> [[Float]] {
        guard let path = s.file else { throw ReelError.failed("clip sound without a file (shot \(s.shot ?? -1))") }
        let dur = FFNum.sec(s.dur ?? 0), d = FFNum.samples(dur)
        var silence: [[Double]] = []
        var native: [[Float]], rate: Int, extra = 0.25, drop = 0, firstFrame: Int?
        let from = s.from ?? 0
        switch try job.pieces.resolve(job.url(path).path) {
        case .media(let url):
            // A real piece or a source read straight (`-ss from -t dur+0.25 -i src`; a piece: `-i piece`, read whole). ffmpeg resamples
            // from where its decoder starts and cuts at `from` after (AudioFileReader.ffmpegStart), so this does the same.
            let seek = from > 0 ? try await AudioFileReader.ffmpegStart(url, seconds: from) : nil
            guard let r = try await AudioFileReader.open(url, start: seek?.at ?? from) else { return zeros(d) }
            rate = r.rate
            let lead = max(0, Int((from * Double(rate)).rounded(.toNearestOrAwayFromZero)) - r.start)
            native = try readSome(r, seconds: dur + extra + Double(lead) / Double(rate))
            // The trim keeps output samples from pts 0; the first frame's pts is ROUNDED_DIV((start - from) x 48000, rate).
            drop = rate == ReelMixer.rate ? lead : (lead * ReelMixer.rate + rate / 2) / rate
            firstFrame = seek?.firstFrame
        case .virtual(let p, _):
            // The cut it stands for: `-ss start -t take -i source ... -ac 2 -ar 48000`, then muteNames' silence.
            guard p.audio, let r = try await AudioFileReader.open(job.url(p.source), start: p.start + from) else { return zeros(d) }
            extra = 0
            let take = p.take.map { $0 - from } ?? dur
            (native, rate) = (try readSome(r, seconds: min(take, dur + 0.25)), r.rate)
            silence = p.silence ?? []
        }
        var x = stereo(resample(native, from: rate))
        if drop > 0 { x = x.map { Array($0.dropFirst(drop)) } }
        if !silence.isEmpty {
            // volume=0:enable='between(t,a,b)+...' on the piece's 1024-sample frames, t at each frame's start.
            for f in stride(from: 0, to: x[0].count, by: 1024) {
                let t = Double(f) / Double(ReelMixer.rate)
                guard silence.contains(where: { $0.count == 2 && t >= $0[0] && t <= $0[1] }) else { continue }
                for c in 0..<2 { for i in f..<min(f + 1024, x[c].count) { x[c][i] = 0 } }
            }
        }
        x = trim(x, d)
        if let w = s.warp, let kind = w["kind"]?.string, let at = w["at"]?.double {
            x = trim(bend(x, kind: kind, at: at, hold: w["hold"]?.double ?? 0.8, dur: s.dur ?? 0), d)
        }
        let fin = Fade(out: false, duration: s.fadeIn ?? 0.06)
        let fo = s.fadeOut?.double ?? 0.08
        let fout = Fade(out: true, start: FFNum.sec(max(0, dur - fo)), duration: fo)
        let ramp = s.gainRamp.flatMap { r -> (Double, Double, Double, Double)? in
            guard let a = r["from"]?.double, let b = r["to"]?.double, let at = r["at"]?.double else { return nil }
            return (a, FFNum.fixed(b - a, 3), FFNum.sec(at - (s.t0 ?? 0)), r["over"]?.double ?? 0.25)
        }
        let gain = Float(s.gain ?? 1)
        var grid = FrameGrid(packet: 1024, rate: rate, length: nil, end: native.first?.count ?? 0, first: firstFrame, drop: drop)
        for i in 0..<x[0].count {
            var g = fin.gain(i) * fout.gain(i)
            if let (a, k, at, over) = ramp {
                g *= Float(a + k * min(1, max(0, (grid.t(i) - at) / over)))
            } else { g *= gain }
            x[0][i] *= g; x[1][i] *= g
        }
        return x
    }

    /// clipSound's bend (render.mjs warpOf): up to `a` as it was, fading out over its last 0.03 s; then a freeze's `hold` of silence and
    /// the rest, or the rest at half speed an octave down (asetrate=24000,aresample=48000).
    static func bend(_ x: [[Float]], kind: String, at: Double, hold: Double, dur: Double) -> [[Float]] {
        let a = FFNum.fixed(max(0.05, min(at, dur - 0.15)), 3), h = FFNum.fixed(min(hold, dur), 3)
        let cut = min(x[0].count, FFNum.samples(a))
        let fade = Fade(out: true, start: FFNum.sec(max(0, a - 0.03)), duration: 0.03)
        var head = x.map { Array($0[..<cut]) }
        for c in 0..<2 { for i in head[c].indices { head[c][i] *= fade.gain(i) } }
        var tail = x.map { Array($0[cut...]) }
        if kind == "freeze" {
            let gap = Int((h * 1000).rounded(.toNearestOrAwayFromZero)) * ReelMixer.rate / 1000
            tail = tail.map { [Float](repeating: 0, count: gap) + $0 }
        } else {
            let swr = SwrResampler(from: 24000, to: ReelMixer.rate, channels: 2)
            let a = swr.process(tail), b = swr.finish()
            tail = [a[0] + b[0], a[1] + b[1]]
        }
        return [head[0] + tail[0], head[1] + tail[1]]
    }

    /// A narrator line: asetrate=<rate x age>, aresample=48000, highpass=f=70, volume (3 decimals), stereo.
    static func voice(_ s: MixSource, job: RenderJob) async throws -> [[Float]] {
        guard let path = s.file, let r = try await AudioFileReader.open(job.url(path)) else { throw ReelError.failed("voice line without sound: \(s.file ?? "-")") }
        let asIf = Int((s.rate ?? Double(r.rate)).rounded())
        var x = resample(try r.readAll(), from: asIf)
        if let f = s.highpass {
            var hp = Biquad(.highpass, frequency: f, channels: x.count)
            for c in x.indices { hp.run(&x[c], channel: c) }
        }
        let g = Float(FFNum.fixed(s.gain ?? 1, 3))
        for c in x.indices { for i in x[c].indices { x[c][i] *= g } }
        return stereo(x)
    }

    /// An effect: cut to `dur` with a 15 ms fade when it has one (a bleep), its level, under the next line down to 0.4 over 0.25 s from
    /// `duckAt`, faded out with the music over the reel's last 1.2 s, stereo. A missing bleep file is made the way censor.mjs makes it.
    static func effect(_ s: MixSource, job: RenderJob, total: Double) async throws -> [[Float]] {
        guard let path = s.file else { throw ReelError.failed("effect without a file: \(s.name ?? "-")") }
        let url = job.url(path)
        var native: [[Float]], rate: Int, offset = 0
        if !FileManager.default.fileExists(atPath: url.path), s.name == "bleep" {
            (native, rate) = (Synth.bleep(), ReelMixer.rate)
        } else {
            guard let r = try await AudioFileReader.open(url) else { throw ReelError.failed("no sound in effect \(url.lastPathComponent)") }
            (native, rate, offset) = (try r.readAll(), r.rate, r.ptsOffset)
        }
        if let dur = s.dur {
            let d = FFNum.samples(FFNum.sec(dur), rate: rate)
            native = trim(native, d)
            let f = Fade(out: true, start: FFNum.sec(max(0, dur - 0.015)), duration: 0.015, rate: rate)
            for c in native.indices { for i in native[c].indices { native[c][i] *= f.gain(i) } }
        }
        var x = stereo(resample(native, from: rate))
        let g = Float(FFNum.fixed(s.gain ?? 1, 3))
        // The decoder drops an mp3's priming (its pts offset) from the first packet, so the first frame is that much short.
        let packet = FrameGrid.packet(of: url, rate: rate)
        var grid = FrameGrid(packet: packet, rate: rate, length: nil, end: native.first?.count ?? 0, first: offset % packet == 0 ? nil : packet - offset % packet)
        let fout = Fade(out: true, start: FFNum.sec(max(0, total - 1.2 - (s.t0 ?? 0))), duration: 1.2)
        let duckAt = s.duckAt.map { FFNum.sec($0) }
        for i in x[0].indices {
            var v = g
            if let at = duckAt { v *= Float(1 - 0.6 * min(1, max(0, (grid.t(i) - at) / 0.25))) }
            v *= fout.gain(i)
            x[0][i] *= v; x[1][i] *= v
        }
        return x
    }

    /// The riser (soundOf): from `skip` s in, faded in (0.25 s after a skip, else 0.02 s), its level, stereo.
    static func riser(_ s: MixSource, job: RenderJob) async throws -> [[Float]] {
        guard let path = s.file, let r = try await AudioFileReader.open(job.url(path), start: FFNum.sec(s.skip ?? 0)) else {
            throw ReelError.failed("riser without sound: \(s.file ?? "-")")
        }
        var native = try r.readAll()
        let f = Fade(out: false, duration: s.fadeIn ?? ((s.skip ?? 0) > 0 ? 0.25 : 0.02), rate: r.rate)
        for c in native.indices { for i in native[c].indices { native[c][i] *= f.gain(i) } }
        var x = stereo(resample(native, from: r.rate))
        let g = Float(FFNum.fixed(s.gain ?? 1, 3))
        for c in 0..<2 { for i in x[c].indices { x[c][i] *= g } }
        return x
    }

    // MARK: the bed

    /// A stem bed, streamed: each stem looped (`-stream_loop -1`), cut at the reel's end, faded in over 20 ms up to its entry, summed,
    /// times the stack's gain, resampled to 48 kHz; faded in (look.bedFade) and out over the last 1.2 s, times the look's bedVol; down in
    /// its windows (later windows first) and under talk in a clip (per frame, as volume=eval=frame). A track bed (no stems: the store
    /// build's CC0 / CC BY beds) is one looped file cut from its `start` and brought to -16 LUFS (trackGain), then the same.
    final class BedStream {
        private var stems: [LoopedStem] = []
        private let swr: SwrResampler?
        private var out: [[Float]] = [[], []]
        private var pos = 0, inPos = 0
        private let rate: Int, stackGain: Float, bedVol: Float
        private let fin: Fade, fout: Fade
        /// Windows and talk spans with their numbers as the graph prints them, worked out once (String formatting per sample is slow).
        private let windows: [Window], talk: [(from: Double, to: Double, depth: Double)], ramp: Double
        private var grid: FrameGrid
        private let endIn: Int

        init(_ s: MixSource, job: RenderJob, total: Double) async throws {
            let track = s.stems?.isEmpty ?? true, start = s.extra["start"]?.double ?? 0 // a track bed's first beat (not a declared field)
            if track {
                guard let f = s.file else { throw ReelError.failed("a music bed with neither stems nor a file") }
                stems = [try await LoopedStem(url: job.url(f), entry: 0)]
            }
            for st in s.stems ?? [] {
                guard let f = st["file"]?.string else { continue }
                let entry = st["entry"]?.double ?? 0
                stems.append(try await LoopedStem(url: job.url(f), entry: entry))
            }
            guard let r0 = stems.first?.rate, stems.allSatisfy({ $0.rate == r0 }) else { throw ReelError.failed("bed stems at different rates") }
            rate = r0
            swr = rate == ReelMixer.rate ? nil : SwrResampler(from: rate, to: ReelMixer.rate, channels: 2)
            stackGain = track ? try await BedStream.trackGain(stems[0].url, from: start, seconds: total) : Float(s.stackGain ?? 1)
            bedVol = Float(s.gain ?? 1)
            endIn = FFNum.samples(FFNum.sec(total), rate: rate)
            fin = Fade(out: false, duration: s.fadeIn ?? 0.4)
            let fo = s.fadeOut?["at"]?.double ?? max(0, total - 1.2), fd = s.fadeOut?["dur"]?.double ?? 1.2
            fout = Fade(out: true, start: FFNum.sec(fo), duration: fd)
            ramp = s.talkRamp ?? 0.15
            windows = (s.windows ?? []).map { Window(t0: FFNum.sec($0.t0), t1: FFNum.sec($0.t1), gain: $0.gain, fade: $0.fade) }
            talk = (s.talk ?? []).map { [ramp] m in (FFNum.sec(m.t0 - ramp), FFNum.sec(m.t1 + ramp), FFNum.fixed(1 - m.gain, 2)) }
            // amix gives a frame when every stem has one: the union of the stems' packet grids (one grid when they loop together).
            var g = FrameGrid(packet: FrameGrid.packet(of: stems[0].url, rate: rate), rate: rate, length: stems[0].length, end: endIn)
            for st in stems.dropFirst() where st.length != stems[0].length {
                let o = FrameGrid(packet: FrameGrid.packet(of: st.url, rate: rate), rate: rate, length: st.length, end: endIn)
                g = FrameGrid(merging: g, o)
            }
            grid = g
            // atrim=start: a track plays from its first beat
            if track, start > 0 { _ = try await stems[0].next(Int((start * Double(rate)).rounded()), at: 0) }
        }

        /// loudnorm=I=-16 as one gain: the integrated loudness of the part that plays (`seconds` from `start`, looped as -stream_loop
        /// does) brought to -16 LUFS. ponytail: loudnorm's own moving gain and its -2 dBTP limiter are not copied (the tracks come
        /// levelled, so one gain lands close; the master's limiter still holds the peaks); copy them if a phone reel's music sounds off
        /// next to the same bed from the server.
        static func trackGain(_ url: URL, from start: Double, seconds: Double) async throws -> Float {
            let st = try await LoopedStem(url: url, entry: 0)
            let m = R128Meter(channels: 2, rate: st.rate, truePeak: false)
            if start > 0 { _ = try await st.next(Int((start * Double(st.rate)).rounded()), at: 0) }
            var left = Int((seconds * Double(st.rate)).rounded())
            while left > 0 {
                let k = min(ReelMixer.block, left)
                m.add(try await st.next(k, at: 0))
                left -= k
            }
            return m.integrated > R128Meter.absThres ? Float(pow(10, (-16 - m.integrated) / 20)) : 1
        }

        func next(_ n: Int) async throws -> [[Float]] {
            while out[0].count < n {
                if inPos >= endIn {
                    guard let swr else { break }
                    let tail = swr.finish()
                    if tail[0].isEmpty { break }
                    append(tail); continue
                }
                let k = min(ReelMixer.block, endIn - inPos)
                var sum = ReelMixer.zeros(k)
                for st in stems { ReelMixer.add(try await st.next(k, at: inPos), into: &sum, at: 0) }
                for c in 0..<2 { for i in 0..<k { sum[c][i] *= stackGain } }
                inPos += k
                append(swr?.process(sum) ?? sum)
            }
            var b = out.map { Array($0.prefix(n)) }
            for c in 0..<2 { out[c].removeFirst(min(n, out[c].count)); if b[c].count < n { b[c] += [Float](repeating: 0, count: n - b[c].count) } }
            return b
        }

        private func append(_ x: [[Float]]) {
            var x = x
            let base = pos
            for i in 0..<x[0].count {
                let j = base + i, t = grid.t(j)
                var g = Double(fin.gain(j) * fout.gain(j) * bedVol)
                g *= ReelMixer.windowGain(windows, t)
                for m in talk {
                    let up = min(1, max(0, (t - m.from) / ramp)), down = min(1, max(0, (m.to - t) / ramp))
                    g *= 1 - m.depth * up * down
                }
                x[0][i] = Float(Double(x[0][i]) * g); x[1][i] = Float(Double(x[1][i]) * g)
            }
            pos += x[0].count
            out[0] += x[0]; out[1] += x[1]
        }
    }

    /// A music window, t0 / t1 in the graph's 3 decimals.
    struct Window { var t0: Double, t1: Double, gain: Double, fade: Double? }

    /// The music's level at t: `if(between(t,t0,t1), gain or gain + (1 - gain) * clip(1 - (t - t0) / fade, 0, 1), rest)`, the last window outermost.
    static func windowGain(_ ws: [Window], _ t: Double) -> Double {
        for m in ws.reversed() where t >= m.t0 && t <= m.t1 {
            if let f = m.fade, f != 0 { return m.gain + (1 - m.gain) * min(1, max(0, 1 - (t - m.t0) / f)) }
            return m.gain
        }
        return 1
    }

    /// One stem at its own rate, looped, with its entry fade (afade=t=in:st=entry-0.02:d=0.02, silent before).
    final class LoopedStem {
        let url: URL, rate: Int, length: Int
        private var reader: AudioFileReader?
        private var buf: [[Float]] = [[], []]
        private var head = 0
        private let fade: Fade?
        init(url: URL, entry: Double) async throws {
            self.url = url
            guard let r = try await AudioFileReader.open(url) else { throw ReelError.failed("stem without sound: \(url.lastPathComponent)") }
            reader = r; rate = r.rate; length = r.available
            fade = entry > 0 ? Fade(out: false, start: FFNum.sec(max(0, entry - 0.02)), duration: 0.02, rate: r.rate) : nil
        }
        /// `n` samples starting at stem sample `at` (stereo).
        func next(_ n: Int, at: Int) async throws -> [[Float]] {
            var spins = 0
            while buf[0].count - head < n {
                if let b = try reader?.read() {
                    // A reader can hand back seconds at once: drop what was given before appending, never per block.
                    if head > 0 { buf = buf.map { Array($0[head...]) }; head = 0 }
                    let s = ReelMixer.stereoRaw(b); buf[0] += s[0]; buf[1] += s[1]; spins = 0; continue
                }
                spins += 1
                guard spins < 3 else { throw ReelError.failed("stem \(url.lastPathComponent) is empty") }
                reader = try await AudioFileReader.open(url)
            }
            var b = buf.map { Array($0[head..<(head + n)]) }
            head += n
            if let fade { for c in 0..<2 { for i in 0..<n { b[c][i] *= fade.gain(at + i) } } }
            return b
        }
    }

    // MARK: - the master (render.mjs master)

    /// -14 LUFS from the measured mix (gain in 0.01 dB, within +-12), the limiter at `limit`, encoded; measured again and redone with the
    /// gain moved by what was missing and the ceiling lowered by the excess while the file is off by more than 0.2 LU or over -1 dBTP
    /// (three encodes at most). Returns each pass: its gain, ceiling and measure (as ffmpeg prints it: tenths); the file is the last.
    func master(_ pre: URL, to output: URL, limit start: Double) async throws -> [(gainDB: Double, limit: Double, got: Loudness)] {
        var gain = ReelMixer.reelLUFS - (try await LoudnessMeter(truePeak: false).loudness(of: pre)).integrated
        if !gain.isFinite { gain = 0 }
        var limit = start, passes: [(gainDB: Double, limit: Double, got: Loudness)] = []
        for k in 0... {
            let g = FFNum.fixed(min(12, max(-12, gain)), 2)
            try await encode(pre, to: output, gainDB: g, limit: limit, pass: k)
            let got = try await LoudnessMeter().loudness(of: output)
            passes.append((g, FFNum.fixed(limit, 3), got))
            let short = ReelMixer.reelLUFS - got.integrated, over = got.truePeak + 1
            if k == 2 || !(abs(short) > 0.2 || over > 0) { return passes }
            if short.isFinite { gain += short }
            if over > 0 { limit *= pow(10, -(over + 0.2) / 20) }
        }
        fatalError("unreachable")
    }

    /// volume=<g>dB,alimiter=limit=<limit>:level=false over the pre-master, written as AAC 160 kb/s or Float PCM by `output`'s extension.
    func encode(_ pre: URL, to output: URL, gainDB: Double, limit: Double, pass: Int) async throws {
        try? FileManager.default.removeItem(at: output)
        let aac = ["m4a", "mp4", "aac"].contains(output.pathExtension.lowercased())
        let settings: [String: Any] = aac
            ? [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: ReelMixer.rate, AVNumberOfChannelsKey: 2, AVEncoderBitRateKey: 160_000]
            : [AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: ReelMixer.rate, AVNumberOfChannelsKey: 2, AVLinearPCMBitDepthKey: 32,
               AVLinearPCMIsFloatKey: true, AVLinearPCMIsNonInterleaved: false]
        let src = try AVAudioFile(forReading: pre, commonFormat: .pcmFormatFloat32, interleaved: false)
        let dst = try AVAudioFile(forWriting: output, settings: settings, commonFormat: .pcmFormatFloat32, interleaved: false)
        defer { if #available(iOS 18, macOS 15, *) { dst.close() } } // before iOS 18 it closes when it goes (deinit), before this returns
        let g = Float(pow(10, gainDB / 20))
        // Apple's AAC encoder overshoots the limiter's ceiling by up to 0.12 dB more than ffmpeg's (measured on the goldens), so an AAC
        // master is limited that much lower to keep its true peak at or under the engine's.
        var lim = Limiter(limit: FFNum.fixed(limit, 3) * (aac ? ReelMixer.aacHeadroom : 1))
        let total = Double(max(1, src.length))
        guard let buf = AVAudioPCMBuffer(pcmFormat: src.processingFormat, frameCapacity: AVAudioFrameCount(ReelMixer.block)) else { throw ReelError.failed("no buffer") }
        while src.framePosition < src.length {
            try Task.checkCancellation()
            try src.read(into: buf, frameCount: AVAudioFrameCount(ReelMixer.block))
            let n = Int(buf.frameLength)
            guard n > 0, let ch = buf.floatChannelData else { break }
            var x = [Array(UnsafeBufferPointer(start: ch[0], count: n)), Array(UnsafeBufferPointer(start: ch[src.processingFormat.channelCount > 1 ? 1 : 0], count: n))]
            for c in 0..<2 { for i in 0..<n { x[c][i] *= g } }
            lim.run(&x)
            try dst.write(from: ReelMixer.buffer(x))
            progress?(0.5 + 0.5 * (Double(pass) + Double(src.framePosition) / total) / 3)
        }
    }

    // MARK: - helpers

    static func zeros(_ n: Int) -> [[Float]] { [[Float](repeating: 0, count: n), [Float](repeating: 0, count: n)] }

    static func add(_ x: [[Float]], into y: inout [[Float]], at: Int) {
        add(x, range: 0..<min(x[0].count, y[0].count - at), into: &y, at: at)
    }

    static func add(_ x: [[Float]], range: Range<Int>, into y: inout [[Float]], at: Int) {
        for c in 0..<2 {
            let src = x[min(c, x.count - 1)]
            for (k, i) in range.enumerated() { y[c][at + k] += src[i] }
        }
    }

    static func trim(_ x: [[Float]], _ n: Int) -> [[Float]] {
        x.map { $0.count >= n ? Array($0[..<n]) : $0 }
    }

    /// Up to `seconds` of a reader's sound from where it starts.
    static func readSome(_ r: AudioFileReader, seconds: Double) throws -> [[Float]] {
        let want = FFNum.samples(seconds, rate: r.rate)
        var all = Array(repeating: [Float](), count: r.channels)
        while all[0].count < want, let b = try r.read() { for c in 0..<r.channels { all[c].append(contentsOf: b[c]) } }
        return all.map { Array($0.prefix(want)) }
    }

    /// aresample=48000 (swr) of a whole short sound.
    static func resample(_ x: [[Float]], from rate: Int) -> [[Float]] {
        guard rate != ReelMixer.rate, !x.isEmpty else { return x }
        let swr = SwrResampler(from: rate, to: ReelMixer.rate, channels: x.count)
        let a = swr.process(x), b = swr.finish()
        return zip(a, b).map { $0 + $1 }
    }

    /// aformat=channel_layouts=stereo: mono goes to both sides at -3 dB (swresample's matrix, measured: 0.7071), stereo as is.
    static func stereo(_ x: [[Float]]) -> [[Float]] {
        guard x.count == 1 else { return Array(x.prefix(2)) }
        let m = x[0].map { $0 * Float(0.5.squareRoot()) }
        return [m, m]
    }

    /// A stem's channels as two (amix of stereo stems; a mono stem upmixed as aformat would).
    static func stereoRaw(_ x: [[Float]]) -> [[Float]] { stereo(x) }

    /// Where volume=eval=frame's frames start at 48 kHz (its `t` is the start of the frame a sample falls in), as ffmpeg 9 cuts them:
    /// the demuxer's packets (wav: 1 << log2(rate / 10) samples, 4096 at 44.1 / 48 kHz; mp3 1152; AAC 1024), a looped file starting its
    /// packets again at each loop (a short one at the seam), then swresample's output after each packet, floor((n - 16) * out / in) + 1
    /// (measured on the goldens' beds with ashowinfo).
    struct FrameGrid {
        private(set) var starts: [Int] = [0]
        private var k = 0

        /// `first`: the first packet's length when it differs (a decoder dropping priming); `drop`: output samples cut off the front.
        init(packet: Int, rate: Int, length: Int?, end: Int, first: Int? = nil, drop: Int = 0) {
            let loop = length.map { max(1, $0) } ?? Int.max
            var native = [Int]()
            var at = 0
            while at < end {
                let next = min(end, at + (at == 0 ? first ?? packet : packet), (at / loop + 1) * loop)
                native.append(next); at = next
            }
            for b in native.dropLast() {
                // swresample has given output j once input reaches j x in / out + 16 (its 32 taps' far half).
                let s = (rate == ReelMixer.rate ? b : max(0, b - 16) * ReelMixer.rate / rate + 1) - drop
                if s > starts.last! { starts.append(s) }
            }
        }

        /// wav packets for a rate (libavformat ff_pcm_default_packet_size).
        static func wavPacket(_ rate: Int) -> Int { 1 << Int(log2(Double(max(10, rate / 10)))) }

        /// Seconds at the start of the frame of sample `i`; `i` must not go down between calls.
        mutating func t(_ i: Int) -> Double {
            if i < starts[k] { k = 0 }
            while k + 1 < starts.count, starts[k + 1] <= i { k += 1 }
            return Double(starts[k]) / Double(ReelMixer.rate)
        }

        /// The packet a file's demuxer gives.
        static func packet(of url: URL, rate: Int) -> Int {
            switch url.pathExtension.lowercased() {
            case "wav", "wave", "aif", "aiff", "caf": return wavPacket(rate)
            case "mp3": return 1152
            default: return 1024
            }
        }
    }

    static func buffer(_ x: [[Float]]) throws -> AVAudioPCMBuffer {
        let n = x[0].count
        guard let fmt = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: Double(ReelMixer.rate), channels: 2, interleaved: false),
              let b = AVAudioPCMBuffer(pcmFormat: fmt, frameCapacity: AVAudioFrameCount(max(1, n))), let ch = b.floatChannelData else {
            throw ReelError.failed("no audio buffer")
        }
        b.frameLength = AVAudioFrameCount(n)
        for c in 0..<2 { x[c].withUnsafeBufferPointer { ch[c].update(from: $0.baseAddress!, count: n) } }
        return b
    }
}

/// The engine's generated sounds, made natively when their file is missing (the engine root normally carries them).
enum Synth {
    /// censor.mjs bleepFile: `sine=frequency=1000:sample_rate=48000:duration=2,volume=1.4,afade=t=in:d=0.01,afade=t=out:st=1.980:d=0.02`
    /// then `-ac 2` (-3 dB each side). ffmpeg's sine is 1/8 of full scale.
    static func bleep(seconds: Double = 2, rate: Int = 48000) -> [[Float]] {
        let n = Int(seconds * Double(rate))
        let fin = Fade(out: false, duration: 0.01, rate: rate), fout = Fade(out: true, start: FFNum.fixed(seconds - 0.02, 3), duration: 0.02, rate: rate)
        let m = (0..<n).map { i in Float(sin(2 * Double.pi * 1000 * Double(i) / Double(rate)) * 0.125 * 1.4) * fin.gain(i) * fout.gain(i) }
        return ReelMixer.stereo([m])
    }
}

extension ReelMixer.FrameGrid {
    init(merging a: Self, _ b: Self) {
        self.init(packet: 1, rate: ReelMixer.rate, length: nil, end: 0)
        starts = Set(a.starts).union(b.starts).sorted()
    }
}
