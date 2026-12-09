import CoreGraphics
import Foundation
import ImageIO

// The sound and the picture of a reel, from a RenderPlan. ReelAudio mixes (ReelMixing), ReelVideo renders and muxes (ReelRendering);
// ReelSprites (or GoldenOverlayProvider in tests) draws the overlays the renderer lays on. README.md "Contracts".

// MARK: - Overlays

/// One overlay on one reel frame: the sprite frame and where it goes (px, top-left origin, 1080 x 1920), at `alpha` (fades).
public struct OverlayFrame {
    public var image: CGImage
    public var x: Double
    public var y: Double
    public var alpha: Double
    public init(image: CGImage, x: Double, y: Double, alpha: Double = 1) { self.image = image; self.x = x; self.y = y; self.alpha = alpha }
}

/// Sprite frames by overlay id ("layer:i" | "speaker:k" | "caption:i", RenderPlan.order). ReelSprites implements it from the draw lists;
/// GoldenOverlayProvider from the engine's PNGs. ReelVideo calls `frames(at:in:)` once per output frame.
public protocol OverlayFrameProviding: Sendable {
    /// Frame `index` of the sprite of `id`, at the sprite's frame size (captions cw x ch; layers their draw list's root canvas).
    func image(_ id: String, index: Int) throws -> CGImage?
}

public extension OverlayFrameProviding {
    /// The overlay `id` on reel frame `n` (nil when it is not showing), timed by OverlayTiming.
    func frame(_ id: String, at n: Int, in plan: RenderPlan) throws -> OverlayFrame? {
        guard let place = plan.order.first(where: { $0.id == id }), let sprite = plan.sprite(id),
              let (k, alpha) = OverlayTiming.frame(n, sprite: sprite, at: place.at), alpha > 0,
              let img = try image(id, index: k) else { return nil }
        return OverlayFrame(image: img, x: place.at.x, y: place.at.y, alpha: alpha)
    }

    /// Every overlay showing on reel frame `n`, bottom first.
    func frames(at n: Int, in plan: RenderPlan) throws -> [OverlayFrame] {
        try plan.order.compactMap { try frame($0.id, at: n, in: plan) }
    }
}

/// The engine's own sprite PNGs of a golden make (`overlays.json`, lib/dump.mjs): overlays[i] is plan.order[i] (js/check/run.js
/// overlays:order checks the two lists match). Frames are `pattern` with the index from 0 (text.mjs writeFrames).
public final class GoldenOverlayProvider: OverlayFrameProviding, @unchecked Sendable {
    public let dump: OverlaysDump
    private let patterns: [String: String]
    private var cache: [String: CGImage] = [:]
    private let lock = NSLock()

    public init(overlays url: URL, plan: RenderPlan) throws {
        dump = try ReelJSON.read(OverlaysDump.self, from: url)
        guard dump.overlays.count == plan.order.count else {
            throw ReelError.failed("overlays.json has \(dump.overlays.count) overlays, the plan \(plan.order.count)")
        }
        var p: [String: String] = [:]
        for (o, place) in zip(dump.overlays, plan.order) {
            guard place.id.hasPrefix(o.kind + ":"), let pattern = o.sprite.pattern else { throw ReelError.failed("overlay \(place.id) is a \(o.kind) in overlays.json") }
            p[place.id] = pattern
        }
        patterns = p
    }

    public func path(_ id: String, index: Int) -> String? {
        guard let pattern = patterns[id] else { return nil }
        let digits = pattern.firstMatch(of: #/_%0(\d+)d\.png$/#).flatMap { Int($0.1) } ?? 2
        return pattern.replacingOccurrences(of: "%0\(digits)d", with: String(format: "%0\(digits)d", index))
    }

    public func image(_ id: String, index: Int) throws -> CGImage? {
        guard let file = path(id, index: index) else { return nil }
        lock.lock(); defer { lock.unlock() }
        if let c = cache[file] { return c }
        guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: file) as CFURL, nil), let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else {
            throw ReelError.failed("no sprite frame \(file)")
        }
        cache[file] = img
        return img
    }
}

// MARK: - The job

public struct RenderOptions: Sendable {
    /// VideoToolbox hardware H.264 (false: software, slower, for exact comparisons).
    public var hardwareCodec: Bool
    /// 0...1 over the whole render.
    public var progress: (@Sendable (Double) -> Void)?
    public init(hardwareCodec: Bool = true, progress: (@Sendable (Double) -> Void)? = nil) { self.hardwareCodec = hardwareCodec; self.progress = progress }
}

/// Everything the mix and the render read (tl-schema sections 2-9, 11). The plan decides; nothing here is decided again.
public struct RenderJob: Sendable {
    public var timeline: Timeline
    public var plan: RenderPlan
    public var look: Look
    /// Each shot's picture and sound: `pieces.source(for: shot)` (a piece file, a descriptor, or a direct shot's source window).
    public var pieces: PieceStore
    public var root: EngineRoot
    /// Engine paths that live somewhere else here (voice lines, bed stems, effects, leak sounds); any other path is read where it is.
    public var files: [String: URL]
    /// nil renders with no overlays.
    public var overlays: (any OverlayFrameProviding)?
    /// ReelMixing writes the mixed sound here; ReelRendering muxes it (nil: silent).
    public var audio: URL?
    public var output: URL
    public var workspace: Workspace
    public var options: RenderOptions

    public init(timeline: Timeline, plan: RenderPlan, look: Look, pieces: PieceStore = PieceStore(), root: EngineRoot, files: [String: URL] = [:],
                overlays: (any OverlayFrameProviding)? = nil, audio: URL? = nil, output: URL, workspace: Workspace, options: RenderOptions = RenderOptions()) {
        self.timeline = timeline; self.plan = plan; self.look = look; self.pieces = pieces; self.root = root; self.files = files
        self.overlays = overlays; self.audio = audio; self.output = output; self.workspace = workspace; self.options = options
    }

    /// The file for a path the engine wrote into the plan (a mix source's `file`, a stem's, a speaker's picture).
    public func url(_ path: String) -> URL { files[path] ?? URL(fileURLWithPath: path) }
}

/// The sound of a reel (tl-schema section 8) from `job.plan.mix`: clips, voice, effects, bed with windows and sidechain, riser, master
/// to -14 LUFS / -1 dBTP. Writes the audio file `output` (48 kHz stereo), returns it with its loudness.
public protocol ReelMixing {
    func mix(_ job: RenderJob, to output: URL) async throws -> MixResult
}

public struct MixResult: Codable, Equatable, Sendable {
    public var file: URL
    public var loudness: Loudness?
    public init(file: URL, loudness: Loudness? = nil) { self.file = file; self.loudness = loudness }
}

/// The picture (sections 2-7, 9) from `job.plan` (pictures, cards, tints, order) and `job.overlays`, H.264 1080 x 1920 30 fps BT.709,
/// muxed with `job.audio`. Returns `job.output`. Progress goes to `job.options.progress`.
public protocol ReelRendering {
    func render(_ job: RenderJob) async throws -> URL
}
