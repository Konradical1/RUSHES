import AVFoundation
import Foundation
import ImageIO

// What the engine's JavaScript asks the platform for (RushesHost, js/README.md) besides fonts and the writer: media jobs it would hand to
// ffmpeg and ffprobe (RushesHost.exec), and the folder it treats as engine/ (EngineRoot). README.md "Contracts" lists who answers what.

// MARK: - exec

/// One `RushesHost.exec(cmd, args)` call, classified. The same rules as js/dump-renderplan.mjs execKind (ReelCoreTests checks they agree
/// on every recorded call and every ff.log line). `args` exclude the `-hide_banner -loglevel error -nostdin -y` ff.mjs puts first.
public struct HostExec: Equatable, Sendable {
    public enum Kind: String, Codable, CaseIterable, Sendable {
        // Asked by the bundled logic (timeline, story) on the phone:
        /// ffprobe JSON of a file: `MediaProbing` (a source), `PieceStore.probe` (a piece).
        case probe
        /// A clip's piece (render.mjs cutShot): `PieceDescriptor(cut:)`, written with `PieceStore.write`.
        case cutVideo
        /// A photo's piece (cutShot), or a writer's small picture (ai.mjs story, min(640)): `PieceDescriptor(still:)` / a real JPEG.
        case still
        /// A raised finger pixelated on a piece (censor.mjs censorPieces): add `mosaic` to the descriptor, write it at the output path.
        case censorMosaic
        /// A name muted in a piece's sound (censor.mjs muteNames): add `silence` spans, write it at the output path.
        case muteSpans
        /// The 1 kHz bleep (censor.mjs bleepFile): packed in the engine root as cache/bleep-3.wav, so never asked there.
        case bleepTone
        /// A light leak's own sound (transitions.mjs place): a real 48 kHz stereo WAV, faded, written with AVFoundation.
        case leakSound
        /// An effect's level (sounds.mjs fxLevels) when cache/sfx-levels.json lacks it: `LoudnessMeasuring`, answered as stderr " M:" / "Peak:".
        case fxLevel
        // Made by steps outside the bundle (rushes.mjs, voice.mjs, render()), listed so every ff.log line has a kind and an owner:
        /// A genre's synth sound (rushes.mjs, recipes in lib/genres): pre-rendered into the engine root by scripts/pack-engine-root.sh.
        case synthSound
        /// A voice line's mean level, `volumedetect` (render.mjs levelsOf): LoudnessMeasuring.meanDB -> RushesEngine.voiceLift.
        case meanVolume
        /// Integrated loudness / true peak (render.mjs master/meter): ReelAudio.
        case loudness
        /// A stem stack's loudness (sounds.mjs stemBed): pre-measured into cache/stack-levels.json, else LoudnessMeasuring.
        case stackLevel
        /// A voice line's silence trimmed (voice.mjs): ReelVoice.
        case trimSilence
        /// A voice line with "[bleep]": the spoken parts joined with 1 kHz tones (censor.mjs speakWithBleeps): ReelVoice.
        case bleepVoice
        /// A photo laid out at 2160 x 3840 before the zoom (render.mjs drawAndRun): ReelVideo.
        case renderStill
        /// The sound mixed (render.mjs mixAudio): ReelAudio. `master`: its gain and limiter, encoded: ReelAudio.
        case mixAudio, master
        /// The picture (pictureGraph): ReelVideo. `mux`: the parts joined with the sound: ReelVideo.
        case renderPicture, mux
        case unknown
    }

    public var cmd: String
    public var args: [String]
    public var kind: Kind

    public init(cmd: String, args: [String]) {
        self.cmd = cmd
        self.args = HostExec.strip(args)
        kind = HostExec.kind(cmd: cmd, args: self.args)
    }

    /// The value after the first `flag` (nil when absent).
    public func value(_ flag: String) -> String? { HostExec.value(flag, in: args) }
    /// Every `-i` input, in order.
    public var inputs: [String] { args.indices.filter { args[$0] == "-i" && $0 + 1 < args.count }.map { args[$0 + 1] } }
    /// The output file (the last argument), nil for `-f null -`.
    public var output: String? { args.last == "-" ? nil : args.last }
    public var vf: String? { value("-vf") }
    public var af: String? { value("-af") }
    public var filterComplex: String? { value("-filter_complex") }
    /// `-ss` / `-t` before the first input, seconds.
    public var seek: Double? { value("-ss").flatMap(Double.init) }
    public var take: Double? { value("-t").flatMap(Double.init) }

    static func value(_ flag: String, in a: [String]) -> String? {
        guard let i = a.firstIndex(of: flag), i + 1 < a.count else { return nil }
        return a[i + 1]
    }

    /// ff.mjs's fixed head (`-hide_banner -loglevel error -nostdin -y`) taken off; a later `-loglevel info` (a measure) stays.
    static let head = ["-hide_banner", "-loglevel", "error", "-nostdin", "-y"]
    static func strip(_ a: [String]) -> [String] { Array(a.prefix(5)) == head ? Array(a.dropFirst(5)) : a }

    public static func kind(cmd: String, args a: [String]) -> Kind {
        let has = { (x: String) in a.contains(x) }, after = { (x: String) in value(x, in: a) ?? "" }
        let vf = after("-vf"), af = after("-af"), fc = after("-filter_complex"), out = a.last ?? ""
        func m(_ s: String, _ re: String) -> Bool { s.range(of: re, options: .regularExpression) != nil }
        if cmd.hasSuffix("ffprobe") { return .probe }
        if a.count > 1, a[0] == "-f", a[1] == "lavfi" { return after("-i").hasPrefix("sine=") ? .bleepTone : .synthSound }
        if a.count > 1, a[0] == "-f", a[1] == "concat" { return .mux }
        if out == "-", let k = a.lastIndex(of: "-f"), k + 1 < a.count, a[k + 1] == "null" {
            if m(af, "volumedetect") { return .meanVolume }
            if m(af, #"apad=whole_dur=0\.5,ebur128=peak=true"#) { return .fxLevel }
            if m(fc, #"amix=inputs=\d+:normalize=0,ebur128"#) { return .stackLevel }
            if m(af, "ebur128") { return .loudness }
            return .unknown
        }
        if m(af, "silenceremove") { return .trimSilence }
        if has("-frames:v"), m(vf + fc, #"format=gbrap,premultiply=inplace=1"#) { return .still }
        if has("-frames:v"), m(fc, #"\[lays\]"#) { return .renderStill }
        if has("-c:v"), after("-c:v") == "copy", af.hasPrefix("volume=0:enable=") { return .muteSpans }
        if m(vf, #"^split\[c\d*z0\]"#) { return .censorMosaic }
        if has("-ss"), has("-t"), vf.contains("scale='min(1080,iw)'"), out.hasSuffix(".mp4") { return .cutVideo }
        if has("-vn"), m(af, #"^afade=t=in:d=0\.03,afade=t=out"#) { return .leakSound }
        if m(af, "alimiter"), !has("-filter_complex") { return .master }
        if m(fc, #"concat=n=\d+:v=0:a=1\[out\]$"#) { return .bleepVoice }
        if has("-filter_complex"), has("[aout]"), !a.contains(where: { $0 != "[aout]" && m($0, #"^\[(o|lo|fo|cat|v)\d*"#) }) { return .mixAudio }
        if has("-filter_complex") { return .renderPicture }
        return .unknown
    }
}

/// What `RushesHost.exec` returns: `{stdout, stderr}` or `{error}` (js/shims/child_process.mjs). The JS reads only what the engine's own
/// regexes read: probe -> stdout JSON; meanVolume -> "mean_volume: X dB"; loudness/stackLevel -> "I: X LUFS" (+ "Peak: X");
/// fxLevel -> " M: X" lines (it takes the max) and "Peak: X"; every file-making kind -> empty (the file is what counts).
public struct HostExecAnswer: Codable, Equatable, Sendable {
    public var stdout: String?
    public var stderr: String?
    public var error: String?
    public init(stdout: String? = "", stderr: String? = "", error: String? = nil) { self.stdout = stdout; self.stderr = stderr; self.error = error }

    public static let made = HostExecAnswer()
    public static func failed(_ why: String) -> HostExecAnswer { HostExecAnswer(stdout: nil, stderr: why, error: why) }
    public static func probe(_ p: ProbeResult) throws -> HostExecAnswer {
        HostExecAnswer(stdout: String(decoding: try ReelJSON.encoder(pretty: true).encode(p), as: UTF8.self), stderr: "")
    }
    public static func meanVolume(_ db: Double) -> HostExecAnswer { HostExecAnswer(stderr: "[Parsed_volumedetect_0] mean_volume: \(f1(db)) dB\n") }
    public static func loudness(integrated: Double, truePeak: Double? = nil) -> HostExecAnswer {
        HostExecAnswer(stderr: "  Integrated loudness:\n    I:         \(f1(integrated)) LUFS\n" + (truePeak.map { "  True peak:\n    Peak:      \(f1($0)) dBFS\n" } ?? ""))
    }
    public static func fxLevel(maxMomentary: Double, truePeak: Double) -> HostExecAnswer {
        HostExecAnswer(stderr: "[Parsed_ebur128_1] t: 0.4 TARGET:-23 LUFS M: \(f1(maxMomentary)) S:-120.7 I: -70.0 LUFS LRA: 0.0 LU\n  True peak:\n    Peak:      \(f1(truePeak)) dBFS\n")
    }
    static func f1(_ v: Double) -> String { v.isFinite ? String(format: "%.1f", v) : "-inf" }
}

// MARK: - probe

public typealias ProbeStream = Open<ProbeStreamFields>
public typealias ProbeFormat = Open<ProbeFormatFields>

/// ffprobe's `-print_format json -show_format -show_streams` answer, the fields the engine reads typed (render.mjs direct/cutShot, ff.mjs,
/// ingest.mjs), everything else kept. ffprobe writes durations, rates and sizes as strings: so does this.
public struct ProbeResult: Codable, Equatable, Sendable {
    public var streams: [ProbeStream]
    public var format: ProbeFormat
    public init(streams: [ProbeStream], format: ProbeFormat) { self.streams = streams; self.format = format }

    public var video: ProbeStream? { streams.first { $0.codec_type == "video" } }
    public var hasAudio: Bool { streams.contains { $0.codec_type == "audio" } }
    /// The display matrix's rotation, degrees, as ffprobe gives it (-90 for an iPhone portrait clip stored landscape).
    public var rotation: Double {
        guard let v = video else { return 0 }
        if let r = v.side_data_list?.compactMap({ $0["rotation"]?.double }).first { return r }
        return v.tags?["rotate"]?.string.flatMap(Double.init) ?? 0
    }
    /// The picture's size as seen (rotation applied), px.
    public var upright: (w: Int, h: Int)? {
        guard let w = video?.width, let h = video?.height else { return nil }
        return abs(Int(rotation.rounded())) % 180 == 90 ? (h, w) : (w, h)
    }
    /// The video stream's duration, else the container's, seconds.
    public var duration: Double { video?.duration.flatMap(Double.init) ?? format.duration.flatMap(Double.init) ?? 0 }
}

public struct ProbeStreamFields: Codable, Equatable, Sendable {
    public var index: Int?
    public var codec_type: String
    public var codec_name: String?
    public var width: Int?
    public var height: Int?
    public var duration: String?
    /// "30/1", "454800/15161" (frames / duration).
    public var avg_frame_rate: String?
    public var r_frame_rate: String?
    public var sample_aspect_ratio: String?
    public var color_transfer: String?
    public var color_space: String?
    public var color_primaries: String?
    public var sample_rate: String?
    public var channels: Int?
    public var side_data_list: [JSONValue]?
    public var tags: [String: JSONValue]?
    public init(codec_type: String) { self.codec_type = codec_type }
}

public struct ProbeFormatFields: Codable, Equatable, Sendable {
    public var duration: String?
    public var size: String?
    public var format_name: String?
    public var tags: [String: JSONValue]?
    public init(duration: String? = nil, size: String? = nil) { self.duration = duration; self.size = size }
}

/// ffprobe-shaped facts about a media file from Apple's frameworks (the engine host answers `exec('ffprobe', ...)` with it).
public protocol MediaProbing: Sendable {
    func probe(_ file: URL) async throws -> ProbeResult
}

/// AVFoundation for movies and sound, ImageIO for pictures. What it fills: codec_type, width/height (stored, with the rotation in
/// side_data_list as ffprobe gives it), duration, avg_frame_rate (nominal, as "N/1000"), color_transfer (HLG/PQ -> "arib-std-b67" /
/// "smpte2084"), sample_rate, channels, format duration and size. A photo is reported upright (EXIF orientation applied), as ffmpeg reads it.
public struct AppleMediaProbe: MediaProbing {
    public init() {}

    public func probe(_ file: URL) async throws -> ProbeResult {
        let size = (try? FileManager.default.attributesOfItem(atPath: file.path)[.size] as? Int).map { String($0) } ?? nil
        if let src = CGImageSourceCreateWithURL(file as CFURL, nil), let type = CGImageSourceGetType(src) as String?,
           !type.contains("movie"), !type.contains("mpeg-4"), CGImageSourceGetCount(src) > 0,
           let p = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any],
           let w = p[kCGImagePropertyPixelWidth] as? Int, let h = p[kCGImagePropertyPixelHeight] as? Int {
            let o = (p[kCGImagePropertyOrientation] as? Int) ?? 1
            var v = ProbeStream(.init(codec_type: "video"))
            (v.width, v.height) = o >= 5 ? (h, w) : (w, h)
            v.index = 0
            v.codec_name = type.components(separatedBy: ".").last
            v.duration = "0.040000"
            v.avg_frame_rate = "25/1"
            return ProbeResult(streams: [v], format: ProbeFormat(.init(duration: "0.040000", size: size)))
        }
        let asset = AVURLAsset(url: file)
        let duration = try await asset.load(.duration).seconds
        var streams: [ProbeStream] = []
        for t in try await asset.load(.tracks) {
            var s: ProbeStream
            if t.mediaType == .video {
                s = ProbeStream(.init(codec_type: "video"))
                let (size, transform, rate, range) = try await t.load(.naturalSize, .preferredTransform, .nominalFrameRate, .timeRange)
                s.width = Int(size.width.rounded()); s.height = Int(size.height.rounded())
                s.duration = String(format: "%.6f", range.duration.seconds)
                s.avg_frame_rate = "\(Int((Double(rate) * 1000).rounded()))/1000"
                s.r_frame_rate = s.avg_frame_rate
                let degrees = (atan2(Double(transform.b), Double(transform.a)) * 180 / .pi).rounded()
                if degrees != 0 { s.side_data_list = [["side_data_type": "Display Matrix", "rotation": .number(-degrees)]] }
                if let f = try await t.load(.formatDescriptions).first {
                    let ext = CMFormatDescriptionGetExtensions(f) as? [CFString: Any] ?? [:]
                    let tf = ext[kCMFormatDescriptionExtension_TransferFunction] as? String
                    s.color_transfer = tf == (kCMFormatDescriptionTransferFunction_ITU_R_2100_HLG as String) ? "arib-std-b67"
                        : tf == (kCMFormatDescriptionTransferFunction_SMPTE_ST_2084_PQ as String) ? "smpte2084" : tf == nil ? nil : "bt709"
                    s.codec_name = CMFormatDescriptionGetMediaSubType(f) == kCMVideoCodecType_HEVC ? "hevc" : "h264"
                }
            } else if t.mediaType == .audio {
                s = ProbeStream(.init(codec_type: "audio"))
                let range = try await t.load(.timeRange)
                s.duration = String(format: "%.6f", range.duration.seconds)
                if let f = try await t.load(.formatDescriptions).first, let d = CMAudioFormatDescriptionGetStreamBasicDescription(f)?.pointee {
                    s.sample_rate = String(Int(d.mSampleRate)); s.channels = Int(d.mChannelsPerFrame)
                }
            } else { continue }
            s.index = streams.count
            streams.append(s)
        }
        return ProbeResult(streams: streams, format: ProbeFormat(.init(duration: String(format: "%.6f", duration), size: size)))
    }
}

// MARK: - engine root

/// The folder the JS bundle treats as `engine/` (globalThis.RUSHES_ROOT): every path the logic builds starts with `path` (fonts are
/// embedded in the bundle; genres' JSON too). The host maps reads 1:1: `RushesHost.readFile(p)` reads the file at `p`. On the Mac it is
/// engine/ itself; on the phone `assets-local/engine-root` (scripts/pack-engine-root.sh) copied into the app, read-only. Nothing is written
/// under it during a make: pieces and leak sounds go under the make's `work` folder (timeline's `work` input).
public struct EngineRoot: Sendable, Equatable {
    public var url: URL
    public init(_ url: URL) { self.url = url }

    /// What the JS sets as RUSHES_ROOT.
    public var path: String { url.standardizedFileURL.path }
    public func url(_ relative: String) -> URL { url.appendingPathComponent(relative) }
    /// The engine's own path for a file under the root ("assets/sfx-local/x.mp3"), nil when outside it.
    public func relative(_ path: String) -> String? { path.hasPrefix(self.path + "/") ? String(path.dropFirst(self.path.count + 1)) : nil }

    public var beds: URL { url("assets/music/beds.json") }
    public var music: URL { url("assets/music") }
    public var stems: URL { url("assets/music-local") }
    public var sfx: URL { url("assets/sfx-local") }
    public var sfxCatalog: URL { url("assets/sfx-local/sfx.json") }
    public var leaks: URL { url("assets/leaks-local") }
    /// cache/sfx-levels.json (effects' measured levels by sha1 of their bytes), cache/bleep-3.wav, cache/stack-levels.json.
    public var cache: URL { url("cache") }
    /// `{stack: {lufs, gain}}` measured on the Mac (pack-engine-root.sh): bed.gain without measuring on the phone.
    public var stackLevels: URL { url("cache/stack-levels.json") }

    /// The engine checkout this package sits in (mobile/localreel/../../engine), for the Mac.
    public static func checkout(from file: String = #filePath) -> EngineRoot {
        EngineRoot(URL(fileURLWithPath: file).deletingLastPathComponent().appendingPathComponent("../../../../engine").standardizedFileURL)
    }
    /// The packed root for device builds (mobile/localreel/assets-local/engine-root).
    public static func packed(from file: String = #filePath) -> EngineRoot {
        EngineRoot(URL(fileURLWithPath: file).deletingLastPathComponent().appendingPathComponent("../../assets-local/engine-root").standardizedFileURL)
    }
}
