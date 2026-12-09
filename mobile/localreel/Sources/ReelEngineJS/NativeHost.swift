import AVFoundation
import CryptoKit
import Foundation
import ImageIO
import ReelCore
import UniformTypeIdentifiers

/// What answers the media half of RushesHost: `exec(cmd, args)` (ffprobe / ffmpeg as the engine wrote them) and `rename(from, to)` (fs shim).
/// `NativeHost` on the device; tests replay a golden's recorded answers.
public protocol EngineHost: AnyObject {
    func exec(_ cmd: String, _ args: [String]) async throws -> HostExecAnswer
    func rename(_ from: String, to: String) throws
}

/// An ffmpeg job this host does not do (another module's, or one nobody knows). It fails the whole engine call, even when the JS catches it.
public struct UnsupportedExec: Error, CustomStringConvertible {
    public let kind: HostExec.Kind
    public let owner: String
    public let args: [String]
    public var description: String { "exec \(kind.rawValue) is not answered by the engine host (\(owner)): \(args.prefix(12).joined(separator: " "))" }
}

/// The engine's ffmpeg / ffprobe calls answered with Apple frameworks (README.md "Host exec kinds"): probes in ffprobe's JSON shape,
/// pieces as `PieceDescriptor`s through `PieceStore`, levels through `LoudnessMeasuring`, a light leak's sound as a real WAV.
public final class NativeHost: EngineHost, @unchecked Sendable {
    public let root: EngineRoot
    public let pieces: PieceStore
    public let probe: EngineProbe
    public let loudness: LoudnessMeasuring?
    private var probes: [String: ProbeResult] = [:]
    private let lock = NSLock()

    public init(root: EngineRoot, pieces: PieceStore = PieceStore(media: EngineProbe()), probe: EngineProbe = EngineProbe(), loudness: LoudnessMeasuring? = nil) {
        self.root = root; self.pieces = pieces; self.probe = probe; self.loudness = loudness
    }

    public func rename(_ from: String, to: String) throws { try pieces.rename(from, to: to) }

    public func exec(_ cmd: String, _ args: [String]) async throws -> HostExecAnswer {
        let x = HostExec(cmd: cmd, args: args)
        func need(_ v: String?, _ what: String) throws -> String {
            guard let v else { throw ReelError.failed("exec \(x.kind.rawValue): no \(what) in \(x.args.joined(separator: " "))") }
            return v
        }
        switch x.kind {
        case .probe:
            let f = try need(x.args.last, "file")
            if case .virtual(let d, _) = try pieces.resolve(f) { return try .probe(d.probeAnswer) }
            return try .probe(try await source(f, hash: x.args.contains("-show_data_hash")))
        case .cutVideo:
            let d = try PieceDescriptor(cut: x, source: try await source(try need(x.inputs.first, "input")))
            try pieces.write(d, to: try need(x.output, "output"))
        case .still:
            let src = try need(x.inputs.first, "input"), out = try need(x.output, "output"), f = try need(x.vf ?? x.filterComplex, "filter")
            let bound = f.firstMatch(of: #/scale='min\((\d+),iw\)'/#).flatMap { Int($0.1) } ?? 1920
            if bound >= 1920 {
                let (w, h) = try NativeHost.uprightSize(src)
                try pieces.write(try PieceDescriptor(still: x, sourceWidth: w, sourceHeight: h), to: out)
            } else {
                try NativeHost.smallJPEG(src, to: out, bound: bound) // a writer's picture: read back as base64, so a real JPEG
            }
        case .muteSpans, .censorMosaic:
            let inp = try need(x.inputs.first, "input")
            guard case .virtual(var d, _) = try pieces.resolve(inp) else { throw ReelError.failed("exec \(x.kind.rawValue) needs a virtual piece, not \(inp)") }
            if x.kind == .muteSpans { d.silence = (d.silence ?? []) + PieceDescriptor.silence(from: x.af ?? "") }
            else { d.mosaics = (d.mosaics ?? []) + PieceDescriptor.mosaics(from: x.vf ?? "") }
            try pieces.write(d, to: try need(x.output, "output"))
        case .leakSound:
            try await NativeHost.leakSound(x)
        case .fxLevel, .meanVolume:
            guard let loudness else { throw ReelError.unavailable("no LoudnessMeasuring for exec \(x.kind.rawValue)") }
            let l = try await loudness.loudness(of: URL(fileURLWithPath: try need(x.inputs.first, "input")))
            return x.kind == .fxLevel ? .fxLevel(maxMomentary: l.maxMomentary, truePeak: l.truePeak) : .meanVolume(l.meanDB)
        case .stackLevel:
            // ponytail: packed levels only; measuring a stack would need a mix of its stems (ReelAudio) on the phone.
            let stack = URL(fileURLWithPath: try need(x.inputs.first, "input")).deletingLastPathComponent().lastPathComponent
            let levels = (try? JSONSerialization.jsonObject(with: Data(contentsOf: root.stackLevels))) as? [String: [String: Double]]
            guard let lufs = levels?[stack]?["lufs"] else { throw ReelError.failed("no level for stack \(stack) in \(root.stackLevels.path)") }
            return .loudness(integrated: lufs)
        case .bleepTone, .synthSound:
            throw UnsupportedExec(kind: x.kind, owner: "pre-rendered into the engine root by scripts/pack-engine-root.sh; the root is read-only", args: x.args)
        case .trimSilence, .bleepVoice:
            throw UnsupportedExec(kind: x.kind, owner: "ReelVoice", args: x.args)
        case .loudness, .master, .mixAudio:
            throw UnsupportedExec(kind: x.kind, owner: "ReelAudio", args: x.args)
        case .renderStill, .renderPicture, .mux:
            throw UnsupportedExec(kind: x.kind, owner: "ReelVideo", args: x.args)
        case .unknown:
            throw UnsupportedExec(kind: x.kind, owner: "nobody: an ffmpeg call no rule knows", args: x.args)
        }
        return .made
    }

    /// A source's probe, once per file (the cut probes a clip again for its piece).
    func source(_ path: String, hash: Bool = false) async throws -> ProbeResult {
        if !hash, let p = lock.withLock({ probes[path] }) { return p }
        let p = try await probe.probe(URL(fileURLWithPath: path), dataHash: hash)
        if !hash { lock.withLock { probes[path] = p } }
        return p
    }

    /// A picture's size as ffmpeg reads it: EXIF orientation applied, a HEIC's whole grid.
    static func uprightSize(_ path: String) throws -> (Int, Int) {
        guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil),
              let p = CGImageSourceCopyPropertiesAtIndex(src, CGImageSourceGetPrimaryImageIndex(src), nil) as? [CFString: Any],
              let w = p[kCGImagePropertyPixelWidth] as? Int, let h = p[kCGImagePropertyPixelHeight] as? Int else { throw ReelError.failed("not a picture: \(path)") }
        return ((p[kCGImagePropertyOrientation] as? Int) ?? 1) >= 5 ? (h, w) : (w, h)
    }

    /// ff.mjs still at min(bound): upright, at most `bound` px a side, JPEG.
    static func smallJPEG(_ path: String, to out: String, bound: Int) throws {
        guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil),
              let img = CGImageSourceCreateThumbnailAtIndex(src, CGImageSourceGetPrimaryImageIndex(src), [kCGImageSourceCreateThumbnailFromImageAlways: true,
                  kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: bound] as CFDictionary),
              let dst = CGImageDestinationCreateWithURL(URL(fileURLWithPath: out) as CFURL, UTType.jpeg.identifier as CFString, 1, nil) else {
            throw ReelError.failed("could not make a small picture of \(path)")
        }
        CGImageDestinationAddImage(dst, img, [kCGImageDestinationLossyCompressionQuality: 0.8] as CFDictionary)
        guard CGImageDestinationFinalize(dst) else { throw ReelError.failed("could not write \(out)") }
    }

    /// transitions.mjs place: `-ss F -t L -i leak -vn -af afade=t=in:d=0.03,afade=t=out:st=S:d=0.1 -ar 48000 -ac 2 out.wav`, linear fades.
    static func leakSound(_ x: HostExec) async throws {
        guard let src = x.inputs.first, let out = x.output, let from = x.seek, let len = x.take else { throw ReelError.failed("not a leak sound: \(x.args)") }
        let outSt = (x.af ?? "").firstMatch(of: #/afade=t=out:st=([\d.]+):d=([\d.]+)/#).map { (Double($0.1)!, Double($0.2)!) } ?? (max(0, len - 0.1), 0.1)
        let asset = AVURLAsset(url: URL(fileURLWithPath: src))
        guard let track = try await asset.loadTracks(withMediaType: .audio).first else { throw ReelError.failed("no sound in \(src)") }
        let reader = try AVAssetReader(asset: asset)
        reader.timeRange = CMTimeRange(start: CMTime(seconds: from, preferredTimescale: 48000), duration: CMTime(seconds: len, preferredTimescale: 48000))
        let output = AVAssetReaderTrackOutput(track: track, outputSettings: [AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 48000, AVNumberOfChannelsKey: 2,
            AVLinearPCMBitDepthKey: 32, AVLinearPCMIsFloatKey: true, AVLinearPCMIsNonInterleaved: false, AVLinearPCMIsBigEndianKey: false])
        reader.add(output)
        guard reader.startReading() else { throw reader.error ?? ReelError.failed("cannot read \(src)") }
        var pcm: [Float] = []
        while let buf = output.copyNextSampleBuffer(), let block = CMSampleBufferGetDataBuffer(buf) {
            let n = CMBlockBufferGetDataLength(block), at = pcm.count
            pcm += [Float](repeating: 0, count: n / 4)
            _ = pcm.withUnsafeMutableBytes { CMBlockBufferCopyDataBytes(block, atOffset: 0, dataLength: n, destination: $0.baseAddress! + at * 4) }
        }
        let frames = pcm.count / 2
        guard frames > 0, let format = AVAudioFormat(standardFormatWithSampleRate: 48000, channels: 2),
              let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(frames)), let ch = buffer.floatChannelData else {
            throw ReelError.failed("no sound read from \(src)")
        }
        buffer.frameLength = AVAudioFrameCount(frames)
        for i in 0..<frames {
            let t = Double(i) / 48000
            let g = Float(min(1, t / 0.03) * (t > outSt.0 ? max(0, 1 - (t - outSt.0) / outSt.1) : 1))
            ch[0][i] = pcm[2 * i] * g; ch[1][i] = pcm[2 * i + 1] * g
        }
        // transitions.mjs makes the folder first (mkdir -p); without it AVAudioFile fails with 'wht?' and the leak plays silent
        try FileManager.default.createDirectory(at: URL(fileURLWithPath: out).deletingLastPathComponent(), withIntermediateDirectories: true)
        let file = try AVAudioFile(forWriting: URL(fileURLWithPath: out), settings: [AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 48000,
            AVNumberOfChannelsKey: 2, AVLinearPCMBitDepthKey: 16, AVLinearPCMIsFloatKey: false], commonFormat: .pcmFormatFloat32, interleaved: false)
        try file.write(from: buffer)
    }
}

/// ffprobe `-print_format json -show_format -show_streams [-show_data_hash MD5]` from AVFoundation, with the fields the engine reads as ffprobe
/// works them out: avg_frame_rate = frames x timescale / the samples' summed durations (mov.c; what render.mjs direct() keeps as the
/// shot's rate), the display matrix's rotation, SAR only when the file says one, colour transfer/primaries/matrix, nb_frames, the codec's
/// extradata MD5. Pictures go to ReelCore's AppleMediaProbe (upright, as ffmpeg reads them).
public struct EngineProbe: MediaProbing {
    public init() {}

    public func probe(_ file: URL) async throws -> ProbeResult { try await probe(file, dataHash: false) }

    public func probe(_ file: URL, dataHash: Bool) async throws -> ProbeResult {
        if let type = UTType(filenameExtension: file.pathExtension), type.conforms(to: .image) { return try await AppleMediaProbe().probe(file) }
        let size = (try? FileManager.default.attributesOfItem(atPath: file.path)[.size] as? Int).map { String($0) } ?? nil
        let asset = AVURLAsset(url: file)
        let f6 = { (x: Double) in String(format: "%.6f", x) }
        var streams: [ProbeStream] = []
        for t in try await asset.load(.tracks) where t.mediaType == .video || t.mediaType == .audio {
            let (range, descs) = try await t.load(.timeRange, .formatDescriptions)
            var s = ProbeStream(.init(codec_type: t.mediaType == .video ? "video" : "audio"))
            s.index = streams.count
            s.duration = f6(range.duration.seconds)
            let fd = descs.first
            let fourcc = fd.map { CMFormatDescriptionGetMediaSubType($0) } ?? 0
            s.codec_name = EngineProbe.codecs[fourcc] ?? String(bytes: withUnsafeBytes(of: fourcc.bigEndian, Array.init), encoding: .ascii)?.trimmingCharacters(in: .whitespaces).lowercased()
            if t.mediaType == .video {
                let (size, transform, scale) = try await t.load(.naturalSize, .preferredTransform, .naturalTimeScale)
                s.width = Int(size.width.rounded()); s.height = Int(size.height.rounded())
                let degrees = (atan2(Double(transform.b), Double(transform.a)) * 180 / .pi).rounded()
                if degrees != 0 { s.side_data_list = [["side_data_type": "Display Matrix", "rotation": .number(-degrees == -180 ? 180 : -degrees)]] }
                if let (n, total) = EngineProbe.samples(t, timescale: scale, file: file), n > 0, total > 0 {
                    let a = n * Int64(scale), g = EngineProbe.gcd(a, total)
                    s.avg_frame_rate = "\(a / g)/\(total / g)"
                    s.extra["nb_frames"] = .string(String(n))
                }
                if let fd {
                    let ext = CMFormatDescriptionGetExtensions(fd) as? [CFString: Any] ?? [:]
                    s.color_transfer = (ext[kCMFormatDescriptionExtension_TransferFunction] as? String).map { EngineProbe.names[$0] ?? $0 }
                    s.color_primaries = (ext[kCMFormatDescriptionExtension_ColorPrimaries] as? String).map { EngineProbe.names[$0] ?? $0 }
                    s.color_space = (ext[kCMFormatDescriptionExtension_YCbCrMatrix] as? String).map { EngineProbe.matrices[$0] ?? $0 }
                    if let par = ext[kCMFormatDescriptionExtension_PixelAspectRatio] as? [CFString: Int],
                       let h = par[kCMFormatDescriptionKey_PixelAspectRatioHorizontalSpacing], let v = par[kCMFormatDescriptionKey_PixelAspectRatioVerticalSpacing], h != v {
                        s.sample_aspect_ratio = "\(h):\(v)"
                    }
                    if dataHash, let atoms = ext[kCMFormatDescriptionExtension_SampleDescriptionExtensionAtoms] as? [String: Any],
                       let data = ["avcC", "hvcC"].lazy.compactMap({ atoms[$0] as? Data }).first {
                        s.extra["extradata_hash"] = .string("MD5:" + Insecure.MD5.hash(data: data).map { String(format: "%02x", $0) }.joined())
                    }
                }
            } else if let fd, let d = CMAudioFormatDescriptionGetStreamBasicDescription(fd)?.pointee {
                s.sample_rate = String(Int(d.mSampleRate)); s.channels = Int(d.mChannelsPerFrame)
            }
            streams.append(s)
        }
        var format = ProbeFormat(.init(duration: f6(try await asset.load(.duration).seconds), size: size))
        format.format_name = "mov,mp4,m4a,3gp,3g2,mj2"
        return ProbeResult(streams: streams, format: format)
    }

    /// The track's sample count and the sum of its samples' durations in `timescale` units (the stts table, before any edit list), as
    /// ffprobe counts them. Read from the file's stts box: AVFoundation's sample cursor gives the last sample its neighbour's duration
    /// (an iPhone clip's stts [(366, 20), (1, 40)] comes back as 367 x 20, 30 fps where ffprobe says 5505/184). The cursor is the fallback.
    static func samples(_ t: AVAssetTrack, timescale: CMTimeScale, file: URL) -> (Int64, Int64)? {
        if let s = stts(file, track: t.trackID), s.0 > 0 { return s }
        guard let c = t.makeSampleCursorAtFirstSampleInDecodeOrder() else { return nil }
        var n: Int64 = 0, total: Int64 = 0
        repeat {
            n += 1
            total += CMTimeConvertScale(c.currentSampleDuration, timescale: timescale, method: .roundHalfAwayFromZero).value
        } while c.stepInDecodeOrder(byCount: 1) == 1
        return (n, total)
    }

    /// (samples, sum of deltas) of the stts box of track `id` (tkhd), in its mdhd timescale; nil when the file has no such box.
    static func stts(_ file: URL, track id: CMPersistentTrackID) -> (Int64, Int64)? {
        guard let h = try? FileHandle(forReadingFrom: file) else { return nil }
        defer { try? h.close() }
        func u32(_ d: Data, _ o: Int) -> Int { d[d.startIndex + o..<d.startIndex + o + 4].reduce(0) { $0 << 8 | Int($1) } }
        // the top level, by seeking: moov can sit after gigabytes of mdat
        var off: UInt64 = 0, moov: Data?
        while moov == nil, (try? h.seek(toOffset: off)) != nil, let head = try? h.read(upToCount: 16), head.count >= 8 {
            var size = UInt64(u32(head, 0)), body: UInt64 = 8
            if size == 1, head.count == 16 { size = UInt64(u32(head, 8)) << 32 | UInt64(u32(head, 12)); body = 16 }
            guard size >= body else { return nil }
            if head[head.startIndex + 4..<head.startIndex + 8] == Data("moov".utf8) {
                try? h.seek(toOffset: off + body)
                moov = try? h.read(upToCount: Int(size - body))
            }
            off += size
        }
        guard let moov else { return nil }
        // children of a box body as (type, body)
        func boxes(_ d: Data) -> [(String, Data)] {
            var out: [(String, Data)] = [], o = 0
            while o + 8 <= d.count {
                let size = u32(d, o)
                guard size >= 8, o + size <= d.count else { break }
                out.append((String(decoding: d[d.startIndex + o + 4..<d.startIndex + o + 8], as: UTF8.self), d[d.startIndex + o + 8..<d.startIndex + o + size]))
                o += size
            }
            return out
        }
        func child(_ d: Data, _ path: String...) -> Data? { path.reduce(d as Data?) { d, t in d.flatMap { boxes($0).first { $0.0 == t }?.1 } } }
        for (type, trak) in boxes(moov) where type == "trak" {
            guard let tkhd = child(trak, "tkhd"), tkhd.count >= 16, u32(tkhd, tkhd.first == 1 ? 20 : 12) == Int(id),
                  let stts = child(trak, "mdia", "minf", "stbl", "stts"), stts.count >= 8 else { continue }
            let n = u32(stts, 4)
            guard stts.count >= 8 + 8 * n else { return nil }
            var count: Int64 = 0, total: Int64 = 0
            for i in 0..<n { let c = Int64(u32(stts, 8 + 8 * i)); count += c; total += c * Int64(u32(stts, 12 + 8 * i)) }
            return (count, total)
        }
        return nil
    }

    static func gcd(_ a: Int64, _ b: Int64) -> Int64 { b == 0 ? max(1, a) : gcd(b, a % b) }

    static let codecs: [FourCharCode: String] = [kCMVideoCodecType_HEVC: "hevc", 0x6865_7631: "hevc", kCMVideoCodecType_H264: "h264", kAudioFormatMPEG4AAC: "aac",
                                                     kCMVideoCodecType_JPEG: "mjpeg", kAudioFormatLinearPCM: "pcm_s16le"]
    static let names: [String: String] = [
        kCMFormatDescriptionTransferFunction_ITU_R_2100_HLG as String: "arib-std-b67", kCMFormatDescriptionTransferFunction_SMPTE_ST_2084_PQ as String: "smpte2084",
        kCMFormatDescriptionTransferFunction_ITU_R_709_2 as String: "bt709", // the same string as ColorPrimaries_ITU_R_709_2
        kCMFormatDescriptionColorPrimaries_ITU_R_2020 as String: "bt2020", kCMFormatDescriptionColorPrimaries_P3_D65 as String: "smpte432",
    ]
    static let matrices: [String: String] = [kCMFormatDescriptionYCbCrMatrix_ITU_R_709_2 as String: "bt709", kCMFormatDescriptionYCbCrMatrix_ITU_R_2020 as String: "bt2020nc",
                                             kCMFormatDescriptionYCbCrMatrix_ITU_R_601_4 as String: "smpte170m"]
}
