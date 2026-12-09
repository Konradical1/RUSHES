import Foundation

// PIECES. The engine cuts every shot it does not read straight from its source into a piece file with ffmpeg (render.mjs cut / cutShot,
// censor.mjs). On the phone a piece is VIRTUAL: the engine host answers that ffmpeg call by writing a PieceDescriptor as JSON at the piece's
// path, and answers the ffprobe of it from the descriptor. The renderers read every shot's picture and sound through PieceStore, which
// gives a real media file (a golden's pieces, a source read straight) or a descriptor, never anything else.

/// What one cut would have made, as data. Each field and the ffmpeg it stands for (render.mjs cutShot/cutFilters/cutSize, ff.mjs still,
/// censor.mjs muteNames/censorPieces, 2026-12-09):
/// - `kind` "video": `-ss start -t take -i source -vf <cutFilters> ... -c:a aac -b:a 128k -ac 2 -ar 48000 pNN.mp4`;
///   "photo": `-i source -vf scale=...,format=gbrap,premultiply=inplace=1 -frames:v 1 -q:v 3 pNN.jpg` (HEIC: `[0:g:0]`, the whole grid).
/// - `start`, `take`: `-ss`, `-t` (input seeking: the piece's 0 is the source's `start`).
/// - `width`, `height`: the picture after `scale='min(1080,iw)':'min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2`
///   (a photo: min(1920,iw) x min(1920,ih); a writer's picture min(640) or min(384)), of the source as seen: ffmpeg turns a clip by its
///   display matrix first (autorotate), so `rotation`/`mirror` are the source's own and the piece is upright. `FFScale.fitDown`.
/// - `toneMap`: `:out_color_matrix=bt709:out_primaries=bt709:out_transfer=bt709` on scale (an HDR / HLG source to SDR BT.709).
/// - `range` "tv" (`out_range=tv`), `pixelFormat` "yuv420p" (`format=yuv420p`), `fps` 30 (`fps=30`, by timestamp; first when the source
///   runs over 30 a second: `fpsFirst`, same frames).
/// - `frames`: video frames in the piece: ceil(take * 30) (what ffprobe of a real piece says: 3.779 s -> 114, 1.165 -> 35, 1.45 -> 44).
/// - `audio`: the piece has the source's sound as AAC 48 kHz stereo (the source has audio).
/// - `blur`: names in a photo (render.mjs blurOf): over each rect (0..1 of the scaled picture) `gblur=sigma=40:steps=3` of that crop.
/// - `flatten`: a photo's transparency flattened onto black (`format=gbrap,premultiply=inplace=1`).
/// - `silence`: muteNames `-c:v copy -af volume=0:enable='between(t,a,b)+...'`: piece seconds where the sound is 0.
/// - `mosaics`: censorPieces mosaicOf: a raised finger pixelated, see `Mosaic`.
public struct PieceDescriptor: Codable, Equatable, Sendable {
    public static let tag = "rushes-piece/1"
    /// Always `PieceDescriptor.tag`: how PieceStore tells a descriptor from media.
    public var piece: String = PieceDescriptor.tag
    public var kind: String
    public var source: String
    public var start: Double
    public var take: Double?
    public var width: Int
    public var height: Int
    public var sourceWidth: Int?
    public var sourceHeight: Int?
    public var rotation: Double?
    public var mirror: Bool?
    public var toneMap: Bool
    public var range: String = "tv"
    public var pixelFormat: String = "yuv420p"
    public var fps: Int?
    public var fpsFirst: Bool?
    public var frames: Int?
    public var audio: Bool
    public var blur: [Box]?
    public var flatten: Bool?
    public var silence: [[Double]]?
    public var mosaics: [Mosaic]?
    /// Read straight from the source (render.mjs direct, RUSHES_NOCUT): no piece file exists; synthesized by `PieceStore.source(for:)`.
    public var direct: Bool?

    public init(kind: String, source: String, start: Double = 0, take: Double? = nil, width: Int, height: Int, toneMap: Bool = false, audio: Bool = false) {
        self.kind = kind; self.source = source; self.start = start; self.take = take; self.width = width; self.height = height
        self.toneMap = toneMap; self.audio = audio
    }

    /// A pixelated box (censor.mjs mosaicOf): a `bw` x `bh` crop at the key's (x, y) (piece px, top left), scaled down to `cols` x `rows`
    /// by area averaging and back up by nearest neighbour, laid back at the same place. Between keys (piece seconds) x and y move in a
    /// straight line; before the first and after the last they hold. `enable`: only between these piece seconds (none: always).
    public struct Mosaic: Codable, Equatable, Sendable {
        public var bw: Int, bh: Int, cols: Int, rows: Int
        public var keys: [Key]
        public var enable: [Double]?
        public struct Key: Codable, Equatable, Hashable, Sendable { public var t: Double, x: Double, y: Double }

        /// The box's top left at piece second t.
        public func at(_ t: Double) -> (x: Double, y: Double) {
            guard let first = keys.first, let last = keys.last else { return (0, 0) }
            if t < first.t || keys.count == 1 { return (first.x, first.y) }
            for (a, b) in zip(keys, keys.dropFirst()) where t < b.t {
                let k = (t - a.t) / max(0.001, b.t - a.t)
                return (a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k)
            }
            return (last.x, last.y)
        }
    }

    // MARK: from the engine's ffmpeg calls

    /// A clip's piece from its cut command (`HostExec.Kind.cutVideo`) and its source's probe.
    public init(cut x: HostExec, source p: ProbeResult) throws {
        guard x.kind == .cutVideo, let src = x.inputs.first, let vf = x.vf else { throw ReelError.failed("not a cut: \(x.args.prefix(6).joined(separator: " "))") }
        guard let up = p.upright else { throw ReelError.failed("no picture in \(src)") }
        let (w, h) = FFScale.fitDown(w: up.w, h: up.h, maxW: Reel.width, maxH: Reel.height)
        self.init(kind: "video", source: src, start: x.seek ?? 0, take: x.take, width: w, height: h,
                  toneMap: vf.contains("out_color_matrix=bt709"), audio: p.hasAudio)
        sourceWidth = up.w; sourceHeight = up.h
        rotation = p.rotation == 0 ? nil : p.rotation
        fps = Reel.fps
        fpsFirst = vf.hasPrefix("fps=")
        frames = take.map(PieceDescriptor.frames(take:))
    }

    /// A photo's piece (or a writer's small picture) from its still command (`HostExec.Kind.still`) and the source's upright size.
    public init(still x: HostExec, sourceWidth sw: Int, sourceHeight sh: Int) throws {
        guard x.kind == .still, let src = x.inputs.first, let f = x.vf ?? x.filterComplex else { throw ReelError.failed("not a still: \(x.args.prefix(6).joined(separator: " "))") }
        let bound = f.firstMatch(of: #/scale='min\((\d+),iw\)':'min\((\d+),ih\)'/#).map { (Int($0.1) ?? 1920, Int($0.2) ?? 1920) } ?? (1920, 1920)
        let (w, h) = FFScale.fitDown(w: sw, h: sh, maxW: bound.0, maxH: bound.1)
        self.init(kind: "photo", source: src, width: w, height: h)
        sourceWidth = sw; sourceHeight = sh
        flatten = true
        let rects = f.matches(of: #/crop=iw\*([\d.]+):ih\*([\d.]+):iw\*([\d.]+):ih\*([\d.]+),gblur/#).map { Box(x: Double($0.3)!, y: Double($0.4)!, w: Double($0.1)!, h: Double($0.2)!) }
        blur = rects.isEmpty ? nil : rects
    }

    /// muteNames' spans: `volume=0:enable='between(t,a,b)+...'`.
    public static func silence(from af: String) -> [[Double]] {
        af.matches(of: #/between\(t,([-\d.]+),([-\d.]+)\)/#).map { [Double($0.1)!, Double($0.2)!] }
    }

    /// censorPieces' mosaics from its `-vf` (one per hand on a photo, joined by commas; a clip's ends in `,format=yuv420p`).
    public static func mosaics(from vf: String) -> [Mosaic] {
        vf.matches(of: #/crop=w=(\d+):h=(\d+):x='([^']*)':y='([^']*)',scale=(\d+):(\d+):flags=area/#).map { m in
            let xs = keys(String(m.3)), ys = keys(String(m.4))
            let enable = vf.firstMatch(of: #/:enable='between\(t,([\d.]+),([\d.]+)\)'/#).map { [Double($0.1)!, Double($0.2)!] }
            return Mosaic(bw: Int(m.1)!, bh: Int(m.2)!, cols: Int(m.5)!, rows: Int(m.6)!,
                          keys: zip(xs, ys).map { Mosaic.Key(t: $0.0.t, x: $0.0.v, y: $0.1.v) }, enable: enable)
        }
    }

    /// mosaicOf's path expression back to its keys: `if(lt(t,T0),X0,if(lt(t,T1),X0+D*(t-T0)/L,...,Xn))`, or a plain number.
    static func keys(_ e: String) -> [(t: Double, v: Double)] {
        let times = e.matches(of: #/lt\(t,([-\d.]+)\)/#).map { Double($0.1)! }
        guard !times.isEmpty else { return [(0, Double(e) ?? 0)] }
        let segs = e.matches(of: #/(-?[\d.]+)\+(-?[\d.]+)\*\(t-/#).map { (Double($0.1)!, Double($0.2)!) }
        var values = [segs.first?.0 ?? e.firstMatch(of: #/lt\(t,[-\d.]+\),(-?[\d.]+)/#).map { Double($0.1)! } ?? 0]
        for s in segs { values.append(s.0 + s.1) }
        return zip(times, values).map { ($0, $1) }
    }

    /// Frames of a piece cut to `take` seconds at 30 a second.
    public static func frames(take: Double) -> Int { Int((take * Double(Reel.fps) - 1e-6).rounded(.up)) }

    // MARK: answers

    /// What ffprobe says of the piece this stands for: the fields the engine reads (render.mjs cutShot: width, height, duration, audio).
    public var probeAnswer: ProbeResult {
        var v = ProbeStream(.init(codec_type: "video"))
        v.index = 0
        v.width = width; v.height = height
        v.sample_aspect_ratio = "1:1"
        let f6 = { (x: Double) in String(format: "%.6f", x) }
        var streams = [v], dur = "0.040000"
        if kind == "photo" {
            streams[0].codec_name = "mjpeg"; streams[0].avg_frame_rate = "25/1"; streams[0].r_frame_rate = "25/1"; streams[0].duration = dur
        } else {
            let n = frames ?? take.map(PieceDescriptor.frames(take:)) ?? 0
            dur = f6(Double(n) / Double(Reel.fps))
            streams[0].codec_name = "h264"; streams[0].avg_frame_rate = "30/1"; streams[0].r_frame_rate = "30/1"; streams[0].duration = dur
            if toneMap { streams[0].color_transfer = "bt709"; streams[0].color_space = "bt709"; streams[0].color_primaries = "bt709" }
            if audio {
                var a = ProbeStream(.init(codec_type: "audio"))
                a.index = 1; a.codec_name = "aac"; a.sample_rate = "48000"; a.channels = 2; a.duration = f6(take ?? 0)
                streams.append(a)
            }
        }
        return ProbeResult(streams: streams, format: ProbeFormat(.init(duration: dur, size: "0")))
    }
}

/// ffmpeg's `scale='min(maxW,iw)':'min(maxH,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2`, as render.mjs cutSize works it out.
public enum FFScale {
    public static func fitDown(w: Int, h: Int, maxW: Int, maxH: Int) -> (Int, Int) {
        guard w > 0, h > 0 else { return (0, 0) }
        func round(_ x: Double) -> Int { Int((x + 0.5).rounded(.down)) } // JS Math.round
        var ow = min(maxW, w), oh = min(maxH, h)
        let tw = round(Double(oh) * Double(w) / Double(h * 2)) * 2, th = round(Double(ow) * Double(h) / Double(w * 2)) * 2
        ow = min(tw, ow); oh = min(th, oh)
        return (ow / 2 * 2, oh / 2 * 2)
    }
}

/// Where the renderers get a shot's picture and sound, and where the engine host keeps the pieces it is asked to cut.
public struct PieceStore: Sendable {
    public enum Resolved {
        /// A real media file (a golden's cut piece, or a source).
        case media(URL)
        /// A virtual piece: read `descriptor.source` as it says. `at`: the descriptor file (nil for a direct shot).
        case virtual(PieceDescriptor, at: URL?)

        public var descriptor: PieceDescriptor? { if case .virtual(let d, _) = self { return d }; return nil }
    }

    public var media: any MediaProbing
    public init(media: any MediaProbing = AppleMediaProbe()) { self.media = media }

    /// A piece path: its descriptor if the file is one, else the media file itself.
    public func resolve(_ path: String) throws -> Resolved {
        let url = URL(fileURLWithPath: path)
        guard let h = try? FileHandle(forReadingFrom: url) else { throw ReelError.failed("no piece at \(path)") }
        defer { try? h.close() }
        // No media file starts with "{" (mp4/mov: a box size, JPEG FF D8, PNG 89 50, WAV RIFF, HEIC a box size).
        guard (try? h.read(upToCount: 1))?.first == UInt8(ascii: "{") else { return .media(url) }
        if let d = try? ReelJSON.decoder().decode(PieceDescriptor.self, from: Data(contentsOf: url)), d.piece == PieceDescriptor.tag { return .virtual(d, at: url) }
        return .media(url)
    }

    public func write(_ d: PieceDescriptor, to path: String) throws {
        let url = URL(fileURLWithPath: path)
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try ReelJSON.write(d, to: url)
    }

    /// RushesHost.rename (censor.mjs moves its -censored / -quiet copy onto the piece).
    public func rename(_ from: String, to: String) throws {
        let fm = FileManager.default
        if fm.fileExists(atPath: to) { try fm.removeItem(atPath: to) }
        try fm.moveItem(atPath: from, toPath: to)
    }

    /// ffprobe's answer for a piece (from its descriptor) or any media file (MediaProbing).
    public func probe(_ path: String) async throws -> ProbeResult {
        switch try resolve(path) {
        case .virtual(let d, _): return d.probeAnswer
        case .media(let u): return try await media.probe(u)
        }
    }

    /// A shot's picture: a direct shot's window of its source (render.mjs inputOf/headOf: `-ss start -t take -i src` then the cut's
    /// filters), its piece (descriptor or file), or nil for a card.
    public func source(for s: Shot) throws -> Resolved? {
        if let d = s.direct, let src = s.src {
            var p = PieceDescriptor(kind: "video", source: src, start: s.start ?? 0, take: d.take, width: s.w ?? 0, height: s.h ?? 0, audio: s.hasAudio ?? false)
            p.direct = true; p.fps = Reel.fps; p.fpsFirst = d.rate > Double(Reel.fps); p.frames = PieceDescriptor.frames(take: d.take)
            return .virtual(p, at: nil)
        }
        if let piece = s.piece { return try resolve(piece) }
        return nil
    }
}
