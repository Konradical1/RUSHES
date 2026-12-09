import Foundation

// What render() decides before it runs ffmpeg: RushesEngine.renderPlan's output (js/entry.mjs), `renderplan.json` in a golden folder
// (js/dump-renderplan.mjs). The renderers execute it and never decide again. Property names are the JSON keys. Also `mix.json` and
// `overlays.json` of a golden make (lib/dump.mjs): the engine's own render of the same plan.

public typealias RenderPlan = Open<RenderPlanFields>
public typealias PlannedCaption = Open<PlannedCaptionFields>
public typealias PlannedLayer = Open<PlannedLayerFields>
public typealias PlannedSpeaker = Open<PlannedSpeakerFields>
public typealias PlannedCard = Open<PlannedCardFields>
public typealias SpriteMeta = Open<SpriteMetaFields>
public typealias DrawList = Open<DrawListFields>
public typealias DrawCanvas = Open<DrawCanvasFields>
public typealias DrawOp = Open<DrawOpFields>
public typealias Picture = Open<PictureFields>
public typealias MixPlan = Open<MixPlanFields>
public typealias MixSource = Open<MixSourceFields>
public typealias GoldenOverlay = Open<GoldenOverlayFields>
public typealias ReelFrames = Open<ReelFramesFields>

public struct RenderPlanFields: Codable, Equatable, Sendable {
    /// The timeline as rendered: each shot's `grade` set and a grade's effects added to `effects`.
    public var tl: Timeline
    /// One per shot (null: none). Same as `tl.shots[i].grade`.
    public var grades: [Grade?]
    public var captions: [PlannedCaption]
    /// A chat card's bubbles and labels, then the genre's dress layers (lib/dress.mjs), each with its sprite.
    public var layers: [PlannedLayer]
    /// One sprite per speaker picture file (cast genres; `[]` for recap/roast).
    public var speakers: [PlannedSpeaker]
    /// Card shots: the ground under each and its own drawing.
    public var cards: [PlannedCard]
    /// Full-screen tints (section 6.4), drawn on the joined picture under every layer.
    public var tints: [Layer]
    /// Every overlay in draw order: layers under, speakers, captions, layers over. Ids "layer:i", "speaker:k", "caption:i".
    public var order: [OverlayPlacement]
    /// Each shot's picture, one per shot.
    public var pictures: [Picture]
    public var reel: ReelFrames
    public var placed: JSONValue?
    public var breaks: JSONValue?
    public var mix: MixPlan
    /// With `graph: true`: the engine's own ffmpeg picture graph for this plan (`{ffmpeg: {inputs, graph, last}}`), for reference only.
    public var picture: JSONValue?
}

/// Sizes of a sprite and how its frames play (text.mjs captionSprite / layerSprite / faceSprite). Frame k of `drawn` (or of the PNG
/// pattern) is `intro` moving frames, then the frame at rest, then `exit` frames; `cycle` > 0 loops the first `cycle` frames.
public struct SpriteMetaFields: Codable, Equatable, Sendable {
    /// The picture at rest (a caption's card box), px.
    public var w: Int
    public var h: Int
    /// Room around it for the pop's overshoot / an entrance: every frame (draw list root, PNG) is (w + 2 padX) x (h + 2 padY).
    public var padX: Int
    public var padY: Int
    /// Captions: the frame's canvas size (= w + 2 padX, h + 2 padY).
    public var cw: Int?
    public var ch: Int?
    public var intro: Int
    public var exit: Int
    public var cycle: Int?
    public var frames: Int
    /// With `frames: true`: each frame's drawing.
    public var drawn: [DrawList]?
    /// overlays.json only: the engine's PNG frames, `..._%02d.png`.
    public var pattern: String?
}

/// A recorded canvas drawing (js/shims/canvas.mjs drawList): `root` names the canvas to show; ops draw other canvases by
/// `{canvas: id}`; an id "file:<path>" is a picture file (a speaker's PNG). Draw with Core Graphics, top-left origin, px.
public struct DrawListFields: Codable, Equatable, Sendable {
    public var root: JSONValue
    public var canvases: [String: DrawCanvas]
}

public struct DrawCanvasFields: Codable, Equatable, Sendable {
    public var w: Int
    public var h: Int
    public var says: JSONValue?
    public var ops: [DrawOp]
}

/// One canvas call. `m`: the transform [a, b, c, d, e, f] when it was made; state keys (font, fillStyle, globalAlpha, letterSpacing,
/// strokeStyle, lineWidth, lineJoin, textAlign, textBaseline, shadow*, imageSmoothingQuality) only when not the default. `blurred`:
/// a motion-blurred frame, the average of `copies` (each a list of ops) drawn at `at`.
public struct DrawOpFields: Codable, Equatable, Sendable {
    public var op: String
    public var args: [JSONValue]?
    public var m: [Double]?
    public var globalAlpha: Double?
    public var font: String?
    public var fillStyle: JSONValue?
    public var copies: [[DrawOp]]?
    public var at: [Double]?
}

public struct PlannedCaptionFields: Codable, Equatable, Sendable {
    public var role: String
    public var text: String
    public var line: Int?
    public var spoken: Bool
    public var t0: Double
    public var t1: Double
    public var style: CaptionStyle
    /// text.mjs POP, null for a card up on the first frame.
    public var pop: JSONValue?
    /// The card on screen, px.
    public var box: OverlayBox
    /// The sprite's top left (box minus the pads).
    public var at: OverlayPoint
    /// Seconds it fades out over before t1 (0: swapped on the same frame, or up to the last frame).
    public var fadeOut: Double
    public var sprite: SpriteMeta
}

public struct PlannedLayerFields: Codable, Equatable, Sendable {
    public var t0: Double
    public var t1: Double
    public var x: Double?
    public var y: Double?
    public var over: Bool
    /// The picture at rest `{w, h, says?}` (its drawing is the sprite's).
    public var image: JSONValue?
    /// How many frames the genre drew itself (0: an `image` with an entrance).
    public var ownFrames: Int?
    public var name: String?
    public var sprite: SpriteMeta
    public var at: OverlayWindow
}

public struct PlannedSpeakerFields: Codable, Equatable, Sendable {
    public var file: String
    public var side: Int
    public var sprite: SpriteMeta
}

public struct PlannedCardFields: Codable, Equatable, Sendable {
    public var shot: Int
    public var kind: String
    /// The shot whose footage is the ground (slowed, blurred, darkened: `pictures[shot].under`), null for none.
    public var under: Int?
    /// The card's own W x H drawing, null when a chat lies straight on its ground.
    public var comp: DrawList?
}

public struct OverlayPoint: Codable, Equatable, Hashable, Sendable {
    public var x: Double, y: Double
    public init(x: Double, y: Double) { self.x = x; self.y = y }
}

public struct OverlayBox: Codable, Equatable, Hashable, Sendable {
    public var x: Double, y: Double, w: Double, h: Double
    public init(x: Double, y: Double, w: Double, h: Double) { self.x = x; self.y = y; self.w = w; self.h = h }
}

/// Where a sprite goes (its frame's top left, px) and when: reel seconds, moved to whole frames by `OverlayTiming`.
public struct OverlayWindow: Codable, Equatable, Hashable, Sendable {
    public var x: Double, y: Double, t0: Double, t1: Double
    public var fadeOut: Double?
    public init(x: Double, y: Double, t0: Double, t1: Double, fadeOut: Double? = nil) { self.x = x; self.y = y; self.t0 = t0; self.t1 = t1; self.fadeOut = fadeOut }
}

public struct OverlayPlacement: Codable, Equatable, Hashable, Sendable {
    /// "layer:i" | "speaker:k" | "caption:i".
    public var id: String
    public var at: OverlayWindow
    public init(id: String, at: OverlayWindow) { self.id = id; self.at = at }
}

/// One shot's picture (js/entry.mjs pictureOf; render.mjs pictureGraph and finish()). Times `at` are seconds from the shot's start.
public struct PictureFields: Codable, Equatable, Sendable {
    public var shot: Int
    public var kind: String
    /// Whole frames the shot gets (render.mjs frameCount).
    public var frames: Int
    /// How the piece fills the frame: video at 1080 x 1920, a photo laid out once at 2160 x 3840 then zoomed.
    public var layout: PictureLayout?
    /// Photo slow zoom: zoom(n) = from + (to - from) * n / frames, n = 0..<frames, centred (ffmpeg zoompan).
    public var zoom: PictureZoom?
    /// Card ground: that shot's footage, a clip `slow` times slower (setpts), then the blur ground (render.mjs BLUR).
    public var under: PictureUnder?
    /// Freeze or slowmo from `a` for `hold` s (render.mjs warpOf): piece time T -> T < a ? T : (freeze: T + hold, slowmo: a + 2 (T - a)).
    public var warp: PictureWarp?
    /// Punch-ins and shakes as one zoom (finish()).
    public var motion: PictureMotion?
    /// Flash starts (finish(): brightness 0.85 e, saturation 1 - e, e = min(1, sum clip(1 - (t - at) / 0.3)^2)).
    public var flashes: [Double]?
    /// A freeze's grey: saturation 0 from..to (shot seconds).
    public var freezeGrey: PictureSpan?
    /// Grey effects: saturation 1 - amount * ease-out-quart over `frames` from `at` (finish(), ramp()).
    public var grey: [PictureGrey]?
    /// Card grain (ffmpeg noise alls=grain:allf=t).
    public var grain: Double?
}

public struct PictureLayout: Codable, Equatable, Hashable, Sendable {
    /// "fill": scale to cover `out` and crop the middle. "wide" (w/h >= 1.2): blurred ground, the picture `widen` times the frame's width,
    /// cropped to it, centred. "whole": blurred ground, the picture fitted inside, centred. Ground: scale to cover `bg`, crop, gaussian
    /// blur sigma 5, scale to `out`, brightness -0.1 (render.mjs layout()).
    public var fit: String
    public var out: [Int]
    public var widen: Double?
    public var bg: [Int]?
}

public struct PictureZoom: Codable, Equatable, Hashable, Sendable { public var from: Double, to: Double, by: Double }
public struct PictureUnder: Codable, Equatable, Hashable, Sendable { public var shot: Int; public var slow: Double? }
public struct PictureWarp: Codable, Equatable, Hashable, Sendable { public var kind: String; public var a: Double, hold: Double }
public struct PictureSpan: Codable, Equatable, Hashable, Sendable { public var from: Double, to: Double }
public struct PictureGrey: Codable, Equatable, Hashable, Sendable { public var at: Double, amount: Double, frames: Double }

/// finish(): zoom z(t) = 1 + sum(zoom_k * ease_k(t)) + sum(0.06 * env_k(t)); ease = hard ? step(t >= at) : 1 - (1 - clip((t - at) / 0.16))^3;
/// env = clip(1 - (t - at) / 0.45) * step(t >= at); toward `aim` (0..1 of the frame) by pull = min(1, sum ease), shaken by
/// 0.022 W sin(71 t) and 0.012 H cos(53 t) times sum env. t: seconds into the shot.
public struct PictureMotion: Codable, Equatable, Sendable {
    public var aim: [Double]
    public var punches: [Punch]
    public var shakes: [Double]
    public struct Punch: Codable, Equatable, Hashable, Sendable { public var at: Double, zoom: Double; public var hard: Bool }
}

public struct ReelFramesFields: Codable, Equatable, Sendable {
    public var total: Double
    public var frames: Int
    /// look.fade: the last `dur` s to black.
    public var fadeOut: FadeOut?
    public struct FadeOut: Codable, Equatable, Hashable, Sendable { public var at: Double, dur: Double }
}

/// Every sound in the mix (renderPlan.mix, and `mix.json` of a golden make with its `master` and `measured`).
public struct MixPlanFields: Codable, Equatable, Sendable {
    public var total: Double
    public var sources: [MixSource]
    /// The final limiter's ceiling, linear (0.84 = -1.5 dBFS).
    public var limiter: Double
    /// The engine's own ffmpeg graph `{inputs, graph}`, for reference.
    public var ffmpeg: JSONValue?
}

/// `kind`: clip | voice | bed | riser | fx (tl-schema section 8, render.mjs soundOf/clipSound). Files are absolute paths: resolve them with
/// `RenderJob.url(_:)`; a clip's `file` may be a piece (resolve with `PieceStore`).
public struct MixSourceFields: Codable, Equatable, Sendable {
    public var kind: String
    public var file: String?
    public var shot: Int?
    /// Clip: seconds into `file` its sound starts.
    public var from: Double?
    public var t0: Double?
    public var dur: Double?
    public var gain: Double?
    public var fadeIn: Double?
    /// A number (clip: seconds of fade at its end) or `{at, dur}` (bed).
    public var fadeOut: JSONValue?
    public var gainRamp: JSONValue?
    public var warp: JSONValue?
    public var rate: Double?
    public var highpass: Double?
    public var lift: Double?
    public var name: String?
    public var duckAt: Double?
    public var fadeOutAt: Double?
    public var skip: Double?
    public var peak: Double?
    public var stems: [JSONValue]?
    public var stackGain: Double?
    public var windows: [GainWindow]?
    public var talk: [GainWindow]?
    public var talkRamp: Double?
    public var sidechain: JSONValue?
    /// fx: true when it steps back with the bed under the narrator (a dress layer's sting: render.mjs mixGraph `stung`). nil = false.
    public var ducked: Bool?
}

/// `overlays.json` of a golden make (lib/dump.mjs overlays()): the sprites the engine drew, in draw order, with their PNG patterns.
public struct OverlaysDump: Codable, Equatable, Sendable {
    public var order: String
    public var overlays: [GoldenOverlay]
    public var tints: JSONValue?
}

public struct GoldenOverlayFields: Codable, Equatable, Sendable {
    /// "layer" | "speaker" | "caption".
    public var kind: String
    public var t0: Double
    public var t1: Double
    public var over: Bool?
    public var fadeOut: Double?
    public var sprite: SpriteMeta
    /// Layers: `{x, y, t0, t1}`; speakers and captions: `{x, y}` (their window is t0..t1 above).
    public var at: JSONValue
}

// MARK: - When a sprite frame shows

/// Which frame of a sprite shows on reel frame `n`, and how opaque, exactly as render.mjs overlay() lays a PNG sequence over the video:
/// n0 = round(t0 * 30), n1 = max(n0 + 1, round(t1 * 30)); visible for n0 <= n < n1 + exit. j = n - n0:
///   cycle > 0: frame j % cycle (loop filter) while j < n1 - n0;
///   exit > 0:  j <= intro: j; then the frame at rest (intro) until n1; then exit frames: j - hold, hold = max(0, n1 - n0 - intro - 1);
///   else:      min(j, intro) (tpad clones the frame at rest).
/// fadeOut f > 0 (ffmpeg 9 fade=t=out:alpha=1, which counts whole frames): alpha = clip(1 - (n - s) / round(f * 30), 0, 1),
/// s = round(30 * st), st = max(n0, n1 - f * 30) / 30 to 4 decimals.
public enum OverlayTiming {
    public static func frame(_ n: Int, intro: Int, exit: Int, cycle: Int = 0, frames: Int, at w: OverlayWindow) -> (index: Int, alpha: Double)? {
        let fps = Double(Reel.fps)
        let n0 = Reel.frame(w.t0), n1 = max(n0 + 1, Reel.frame(w.t1))
        guard n >= n0, n < n1 + exit, frames > 0 else { return nil }
        let j = n - n0
        var k: Int
        if cycle > 0 { guard j < n1 - n0 else { return nil }; k = j % cycle }
        else if exit > 0 { let hold = max(0, n1 - n0 - intro - 1); k = j <= intro ? j : j < intro + 1 + hold ? intro : j - hold }
        else { k = min(j, intro) }
        k = min(max(0, k), frames - 1)
        var alpha = 1.0
        if let f = w.fadeOut, f > 0 {
            // The engine passes st = (max(n0, n1 - f * 30) / 30).toFixed(4); ffmpeg 9's fade works in whole frames (measured 2026-12-09).
            let st = ((max(Double(n0), Double(n1) - f * fps) / fps) * 10_000).rounded(.toNearestOrAwayFromZero) / 10_000
            let s = Int((st * fps).rounded(.toNearestOrAwayFromZero)), len = max(1, Int((f * fps).rounded(.toNearestOrAwayFromZero)))
            alpha = min(1, max(0, 1 - Double(n - s) / Double(len)))
        }
        return (k, alpha)
    }

    public static func frame(_ n: Int, sprite: SpriteMeta, at w: OverlayWindow) -> (index: Int, alpha: Double)? {
        frame(n, intro: sprite.intro, exit: sprite.exit, cycle: sprite.cycle ?? 0, frames: sprite.frames, at: w)
    }
}

public extension RenderPlan {
    /// The sprite and window of an overlay id from `order` ("layer:i" | "speaker:k" | "caption:i").
    func sprite(_ id: String) -> SpriteMeta? {
        let parts = id.split(separator: ":"), i = parts.count == 2 ? Int(parts[1]) : nil
        guard let i else { return nil }
        switch parts[0] {
        case "layer": return self.layers.indices.contains(i) ? self.layers[i].sprite : nil
        case "speaker": return self.speakers.indices.contains(i) ? self.speakers[i].sprite : nil
        case "caption": return self.captions.indices.contains(i) ? self.captions[i].sprite : nil
        default: return nil
        }
    }
}
