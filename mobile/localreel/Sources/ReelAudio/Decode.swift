import AVFoundation
import Foundation
import ReelCore

/// A file's sound as ffmpeg's demuxer and decoder give it, read with AVAssetReader: native rate and channels, planar Float, in chunks.
/// Measured against ffmpeg on the goldens' sources (ReelAudioTests.testDecodeMatchesFFmpeg): wav exact, AAC in mp4/mov within 3e-7,
/// mp3 within 4e-5, with these two differences handled here:
/// - An mp4's empty edit (iPhone clips whose sound starts 0.1-0.2 s in): AVFoundation plays it as silence, ffmpeg starts the stream at its
///   first real sample and `-ss` / `atrim` count from there. So reading skips to the first non-empty segment.
/// - The end: AVFoundation decodes an mp3's padding past the track's range; reading stops at the track's end, as ffmpeg does.
final class AudioFileReader {
    let rate: Int
    let channels: Int
    /// ffmpeg's start_time of the stream in samples at `rate` (an mp3: encoder delay + 529, a LAME header's skip): what its decoder drops
    /// from the first packet, so the first frame is that much short. The CLI moves the file's start to pts 0, so `t` does not see it.
    let ptsOffset: Int
    /// Samples from the reading start to the end of the track.
    let available: Int
    /// The first sample given, as an index on the track's timeline at `rate` (seconds x rate).
    let start: Int

    private let reader: AVAssetReader
    private let output: AVAssetReaderTrackOutput
    private let first: Int        // absolute sample index (track timeline) of the first sample to give
    private let end: Int          // absolute index past the last
    private var done = false

    /// nil when the file has no sound. `start`: seconds into the stream (ffmpeg `-ss`, counted from its first real sample's time).
    static func open(_ url: URL, start: Double = 0) async throws -> AudioFileReader? {
        let asset = AVURLAsset(url: url)
        guard let track = try await asset.loadTracks(withMediaType: .audio).first else { return nil }
        let (range, segments, formats) = try await track.load(.timeRange, .segments, .formatDescriptions)
        guard let fd = formats.first, let asbd = CMAudioFormatDescriptionGetStreamBasicDescription(fd)?.pointee else {
            throw ReelError.failed("no audio format in \(url.lastPathComponent)")
        }
        let rate = Int(asbd.mSampleRate.rounded()), channels = Int(asbd.mChannelsPerFrame)
        let real = segments.first { !$0.isEmpty }
        let audioStart = real.map { CMTimeGetSeconds($0.timeMapping.target.start) } ?? 0
        var offset = 0
        if asbd.mFormatID == kAudioFormatMPEGLayer3 {
            // ffmpeg's mp3 start_time: the priming AVFoundation trims (the edit's media start) plus the decoder's own 529 samples.
            let primed = real.map { CMTimeGetSeconds($0.timeMapping.source.start) } ?? 0
            offset = Int((primed * Double(rate)).rounded()) + 529
        }
        let s = max(start, audioStart)
        let endT = CMTimeGetSeconds(range.end)
        return try AudioFileReader(asset: asset, track: track, rate: rate, channels: channels, from: s, to: endT, ptsOffset: offset)
    }

    private init(asset: AVAsset, track: AVAssetTrack, rate: Int, channels: Int, from s: Double, to e: Double, ptsOffset: Int) throws {
        self.rate = rate; self.channels = channels; self.ptsOffset = ptsOffset
        reader = try AVAssetReader(asset: asset)
        let lead = max(0, s - 0.25)
        reader.timeRange = CMTimeRange(start: CMTime(seconds: lead, preferredTimescale: 600_000), duration: .positiveInfinity)
        output = AVAssetReaderTrackOutput(track: track, outputSettings: [
            AVFormatIDKey: kAudioFormatLinearPCM, AVLinearPCMBitDepthKey: 32, AVLinearPCMIsFloatKey: true,
            AVLinearPCMIsNonInterleaved: false, AVLinearPCMIsBigEndianKey: false,
        ])
        output.alwaysCopiesSampleData = false
        reader.add(output)
        first = Int((s * Double(rate)).rounded(.toNearestOrAwayFromZero))
        start = first
        end = Int((e * Double(rate)).rounded(.toNearestOrAwayFromZero))
        available = max(0, end - first)
        guard reader.startReading() else { throw ReelError.failed("cannot read sound: \(reader.error?.localizedDescription ?? "?")") }
    }

    deinit { if reader.status == .reading { reader.cancelReading() } }

    /// The next chunk (planar, `channels` arrays), nil at the end.
    func read() throws -> [[Float]]? {
        while !done {
            guard let sb = output.copyNextSampleBuffer() else {
                done = true
                // a damaged file (cut short, its header still promising the whole length) ends where it can no longer be read: the rest
                // is silence, as ffmpeg decodes what is there and stops (one bad clip stopped the whole make)
                if reader.status == .failed { Log.warn("sound read stopped early (the rest is silent): \(reader.error?.localizedDescription ?? "?")") }
                return nil
            }
            let n = CMSampleBufferGetNumSamples(sb)
            guard n > 0, let bb = CMSampleBufferGetDataBuffer(sb) else { continue }
            let p0 = Int((CMTimeGetSeconds(CMSampleBufferGetPresentationTimeStamp(sb)) * Double(rate)).rounded(.toNearestOrAwayFromZero))
            let lo = max(0, first - p0), hi = min(n, end - p0)
            if p0 >= end { done = true; return nil }
            guard hi > lo else { continue }
            var len = 0
            var ptr: UnsafeMutablePointer<CChar>?
            var out = Array(repeating: [Float](repeating: 0, count: hi - lo), count: channels)
            if CMBlockBufferGetDataPointer(bb, atOffset: 0, lengthAtOffsetOut: nil, totalLengthOut: &len, dataPointerOut: &ptr) == kCMBlockBufferNoErr,
               let ptr, len >= n * channels * 4 {
                ptr.withMemoryRebound(to: Float.self, capacity: n * channels) { f in
                    for c in 0..<channels { for i in lo..<hi { out[c][i - lo] = f[i * channels + c] } }
                }
            } else {
                var data = [Float](repeating: 0, count: n * channels)
                let status = data.withUnsafeMutableBytes { CMBlockBufferCopyDataBytes(bb, atOffset: 0, dataLength: min($0.count, CMBlockBufferGetDataLength(bb)), destination: $0.baseAddress!) }
                guard status == kCMBlockBufferNoErr else { throw ReelError.failed("sound buffer unreadable") }
                for c in 0..<channels { for i in lo..<hi { out[c][i - lo] = data[i * channels + c] } }
            }
            return out
        }
        return nil
    }

    /// Where ffmpeg's AAC decoder starts giving sound after `-ss seconds` on an mp4 / mov with video, and its first frame's length.
    /// ffmpeg 9 resamples a 44.1 kHz clip before it cuts at `-ss` (the graph puts aresample ahead of the seek's trim), so the resampler's
    /// phase, and every sample after, depends on this. fftools seeks the video to its last keyframe at or before `seconds`; mov puts the
    /// sound at the last packet starting at or before that keyframe's dts (ffmpeg's dts: shifted down by the track's most negative
    /// composition offset) less the edit's first whole packet past its priming; the decoder drops the priming's length again.
    /// Measured with `ffmpeg -noaccurate_seek -ss` on five iPhone clips, 60 seek points: all but the ones on a keyframe-less start agree.
    /// nil when it does not apply (no video, not AAC, no sample cursors): the caller starts at `seconds`.
    static func ffmpegStart(_ url: URL, seconds ss: Double) async throws -> (at: Double, firstFrame: Int)? {
        let asset = AVURLAsset(url: url)
        guard let a = try await asset.loadTracks(withMediaType: .audio).first,
              let v = try await asset.loadTracks(withMediaType: .video).first, try await v.load(.canProvideSampleCursors) else { return nil }
        let (segs, fds) = try await a.load(.segments, .formatDescriptions)
        guard let fd = fds.first, let asbd = CMAudioFormatDescriptionGetStreamBasicDescription(fd)?.pointee,
              asbd.mFormatID == kAudioFormatMPEG4AAC, asbd.mFramesPerPacket > 0, let real = segs.first(where: { !$0.isEmpty }) else { return nil }
        let rate = asbd.mSampleRate, fpp = Int(asbd.mFramesPerPacket)
        let first = Int((CMTimeGetSeconds(real.timeMapping.target.start) * rate).rounded(.toNearestOrAwayFromZero))
        let primed = Int((CMTimeGetSeconds(real.timeMapping.source.start) * rate).rounded(.toNearestOrAwayFromZero))
        let base = first - primed, pastPriming = primed % fpp == 0 ? 0 : fpp - primed % fpp

        let vseg = try await v.load(.segments).first { !$0.isEmpty }
        let shift = vseg.map { CMTimeSubtract($0.timeMapping.target.start, $0.timeMapping.source.start) } ?? .zero
        func sec(_ t: CMTime) -> Double { CMTimeGetSeconds(CMTimeAdd(t, shift)) }
        guard let c = v.makeSampleCursor(presentationTimeStamp: CMTimeSubtract(CMTime(seconds: ss, preferredTimescale: 600_000), shift)) else { return nil }
        while !(c.currentSampleSyncInfo.sampleIsFullSync.boolValue && sec(c.presentationTimeStamp) <= ss) {
            if c.stepInPresentationOrder(byCount: -1) == 0 { break }
        }
        // ffmpeg's dts_shift: the largest amount a sample's decode time passes its presentation time, over the track.
        var dtsShift = CMTime.zero
        if let all = v.makeSampleCursorAtFirstSampleInDecodeOrder() {
            repeat {
                let over = CMTimeSubtract(all.decodeTimeStamp, all.presentationTimeStamp)
                if CMTimeCompare(over, dtsShift) > 0 { dtsShift = over }
            } while all.stepInDecodeOrder(byCount: 1) == 1
        }
        let dts = CMTimeConvertScale(CMTimeSubtract(CMTimeAdd(c.decodeTimeStamp, shift), dtsShift), timescale: Int32(rate), method: .roundHalfAwayFromZero).value
        let m = max(0, Int((Double(Int(dts) - pastPriming - base) / Double(fpp)).rounded(.down)))
        return (Double(base + m * fpp + primed) / rate, pastPriming == 0 ? fpp : pastPriming)
    }

    /// Everything left, planar (for short files: a voice line, an effect).
    func readAll() throws -> [[Float]] {
        var all = Array(repeating: [Float](), count: channels)
        all.indices.forEach { all[$0].reserveCapacity(available) }
        while let b = try read() { for c in 0..<channels { all[c].append(contentsOf: b[c]) } }
        return all
    }
}
