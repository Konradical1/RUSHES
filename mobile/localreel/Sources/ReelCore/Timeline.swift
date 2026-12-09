import Foundation

// The timeline contract (docs/tl-schema.md): what the engine's render() consumes. Property names are the JSON keys, exactly.
// Times in seconds from the reel's first frame; 1080 x 1920 at 30 fps. Section numbers below are tl-schema.md's.

public typealias Timeline = Open<TimelineFields>
public typealias Shot = Open<ShotFields>
public typealias Caption = Open<CaptionFields>
public typealias VoiceLine = Open<VoiceLineFields>
public typealias Fx = Open<FxFields>
public typealias GainWindow = Open<GainWindowFields>
public typealias Riser = Open<RiserFields>
public typealias Beat = Open<BeatFields>
public typealias BeatShot = Open<BeatShotFields>
public typealias CutTransition = Open<CutTransitionFields>
public typealias ShotEdge = Open<ShotEdgeFields>
public typealias Leak = Open<LeakFields>
public typealias Effect = Open<EffectFields>
public typealias Card = Open<CardFields>
public typealias Grade = Open<GradeFields>
public typealias Layer = Open<LayerFields>
public typealias Speaker = Open<SpeakerFields>

/// Reel constants (render.mjs line 18).
public enum Reel {
    public static let width = 1080, height = 1920, fps = 30
    /// JS Math.round for t >= 0.
    public static func frame(_ t: Double) -> Int { Int((t * Double(fps)).rounded(.toNearestOrAwayFromZero)) }
    /// `frameCount(t0, dur)` (render.mjs line 26): counted from the reel's start so rounding never accumulates.
    public static func frameCount(t0: Double, dur: Double) -> Int { frame(t0 + dur) - frame(t0) }
}

/// Section 1. `tl.json` holds `{stage, nonserial, tl}`: see `TimelineDump`.
public struct TimelineFields: Codable, Equatable, Sendable {
    public var total: Double
    public var shots: [Shot]
    public var texts: [Caption]
    public var vos: [VoiceLine]
    public var fx: [Fx]
    /// Speakers (cast genres); `[]` for recap and roast.
    public var faces: [Speaker]?
    public var music: [GainWindow]
    public var talk: [GainWindow]
    public var riser: Riser?
    public var musicLed: Bool
    public var beats: [Beat]
    public var talkMax: Double?
    /// Folder of cut pieces (after the cut). Not needed by Swift.
    public var pieces: String?
    /// Report only: what is drawn is `shots[].edges`.
    public var transitions: [CutTransition]?
    /// Dress layers and tints (section 6.2, 6.4). Absent for recap/roast.
    public var layers: [Layer]?
    /// Render output (`{shots, texts}`); loose.
    public var placed: JSONValue?

    public init(total: Double, shots: [Shot] = [], texts: [Caption] = [], vos: [VoiceLine] = [], fx: [Fx] = [], faces: [Speaker]? = [],
                music: [GainWindow] = [], talk: [GainWindow] = [], riser: Riser? = nil, musicLed: Bool, beats: [Beat] = [], talkMax: Double? = nil,
                pieces: String? = nil, transitions: [CutTransition]? = nil, layers: [Layer]? = nil, placed: JSONValue? = nil) {
        self.total = total; self.shots = shots; self.texts = texts; self.vos = vos; self.fx = fx; self.faces = faces
        self.music = music; self.talk = talk; self.riser = riser; self.musicLed = musicLed; self.beats = beats; self.talkMax = talkMax
        self.pieces = pieces; self.transitions = transitions; self.layers = layers; self.placed = placed
    }
}

/// The `tl.json` file of a golden make: the timeline as render() was given it (the levelFx stage).
public struct TimelineDump: Codable, Equatable, Sendable {
    public var stage: String
    public var nonserial: [String]
    public var tl: Timeline
}

/// A face box or a blur rect. `boxes`/`blur`: 0..1 of the upright picture; `faces` (after the cut): reel pixels. `t`: clip second.
public struct Box: Codable, Equatable, Hashable, Sendable {
    public var x: Double, y: Double, w: Double, h: Double
    public var t: Double?
    public init(x: Double, y: Double, w: Double, h: Double, t: Double? = nil) { self.x = x; self.y = y; self.w = w; self.h = h; self.t = t }
}

/// `{t0, t1}`: when someone talks in a shot (`said`), reel seconds.
public struct Span: Codable, Equatable, Hashable, Sendable {
    public var t0: Double, t1: Double
    public init(t0: Double, t1: Double) { self.t0 = t0; self.t1 = t1 }
}

/// `direct`: the shot is read straight from `src` at `start` for `take` s. `rate` = the source's average fps.
public struct Direct: Codable, Equatable, Hashable, Sendable {
    public var take: Double, rate: Double
    public init(take: Double, rate: Double) { self.take = take; self.rate = rate }
}

/// Section 2. `kind`: "video" | "photo" | "card".
public struct ShotFields: Codable, Equatable, Sendable {
    public var kind: String
    /// Item id (`c01`...). nil (JSON null) on a plain card.
    public var item: String?
    public var t0: Double
    public var dur: Double
    public var b: Int
    public var hook: Bool
    public var payoff: Bool
    public var src: String?
    public var clip: Double?
    public var start: Double?
    public var asked: Double?
    public var hdr: Bool?
    public var matrix: String?
    public var still: String?
    public var boxes: [Box]?
    public var blur: [Box]?
    public var vol: Double?
    public var said: [Span]?
    public var loudAt: Double?
    public var rolls: Bool?
    public var stops: Bool?
    public var held: Double?
    public var short: Bool?
    public var jump: Bool?
    public var quote: Bool?
    public var slowed: Bool?
    public var effects: [Effect]?
    public var card: Card?
    public var edges: [ShotEdge]?
    // the cut adds
    public var w: Int?
    public var h: Int?
    public var len: Double?
    public var hasAudio: Bool?
    public var faces: [Box]?
    public var direct: Direct?
    public var piece: String?
    public var bytes: Int?
    // the render adds
    public var grade: Grade?
    public var comp: String?
    /// The card's ground: a Shot object, or `false`. Loose to avoid a recursive value type: `try under.decode(as: Shot.self)`.
    public var under: JSONValue?

    public init(kind: String, item: String? = nil, t0: Double, dur: Double, b: Int, hook: Bool = false, payoff: Bool = false) {
        self.kind = kind; self.item = item; self.t0 = t0; self.dur = dur; self.b = b; self.hook = hook; self.payoff = payoff
    }
}

/// Section 3. `role`: "hook" | "caption" | "end".
public struct CaptionFields: Codable, Equatable, Sendable {
    public var role: String
    public var text: String
    public var t0: Double
    public var t1: Double
    public var line: Int?
    public var spoken: Bool?
    public var color: String?
    public init(role: String, text: String, t0: Double, t1: Double, line: Int? = nil) {
        self.role = role; self.text = text; self.t0 = t0; self.t1 = t1; self.line = line
    }
}

/// A narrator line. In `tl.vos` it has `t0`, `b`, `who`; in `inputs.json` `vo` (one per beat, null for a silent beat) it does not.
/// `file`: the trimmed WAV; `rate`: Hz of the file; `age`: 1 = as recorded, < 1 lowers and slows; `dur`: seconds after age.
public struct VoiceLineFields: Codable, Equatable, Sendable {
    public var file: String
    public var rate: Double
    public var age: Double
    public var dur: Double
    public var text: String
    public var t0: Double?
    public var b: Int?
    public var who: String?
    public init(file: String, rate: Double, age: Double = 1, dur: Double, text: String) {
        self.file = file; self.rate = rate; self.age = age; self.dur = dur; self.text = text
    }
}

/// Section 8.2. `vol`: gain, final after levelFx. `duckAt`: s after `t`. `dur`: cut to this with a 15 ms fade.
public struct FxFields: Codable, Equatable, Sendable {
    public var name: String
    public var file: String?
    public var t: Double
    public var vol: Double?
    public var duckAt: Double?
    public var dur: Double?
    public var when: String?
    public var pin: Bool?
    public init(name: String, file: String? = nil, t: Double, vol: Double? = nil) { self.name = name; self.file = file; self.t = t; self.vol = vol }
}

/// `music[]` / `talk[]` (section 8.4): the bed's gain inside `t0..t1`; with `fade` it glides from 1 to `gain` over `fade` s.
public struct GainWindowFields: Codable, Equatable, Sendable {
    public var t0: Double
    public var t1: Double
    public var gain: Double
    public var fade: Double?
    public init(t0: Double, t1: Double, gain: Double, fade: Double? = nil) { self.t0 = t0; self.t1 = t1; self.gain = gain; self.fade = fade }
}

/// Section 8.5.
public struct RiserFields: Codable, Equatable, Sendable {
    public var t1: Double
    public var dur: Double
    public var skip: Double
    public var file: String
    public var vol: Double?
}

/// A plan beat (`.plan.json` and `tl.beats`, planSchema in lib/ai.mjs). `role`: hook | setup | turn | montage | payoff.
/// `role` and `link` are nil on the engine's plain cut (fallbackPlan writes neither).
public struct BeatFields: Codable, Equatable, Sendable {
    public var role: String?
    public var link: String?
    public var who: String
    public var sfx: [String]
    public var say: String
    public var text: String
    public var hold: Double
    public var shots: [BeatShot]
    public var effects: [Effect]?
    public var card: Card?
    public var label: String?
    public var quote: Bool?
    public init(role: String?, link: String? = "", who: String = "", sfx: [String] = [], say: String = "", text: String = "", hold: Double = 2, shots: [BeatShot]) {
        self.role = role; self.link = link; self.who = who; self.sfx = sfx; self.say = say; self.text = text; self.hold = hold; self.shots = shots
    }
}

public struct BeatShotFields: Codable, Equatable, Sendable {
    public var item: String
    public var start: Double
    public init(item: String, start: Double) { self.item = item; self.start = start }
}

/// Section 5, `tl.transitions[]` (report only). `t`: the cut, on a whole frame.
public struct CutTransitionFields: Codable, Equatable, Sendable {
    public var t: Double
    public var kind: String
    public var from: Double
    public var to: Double
    public var dir: String?
    /// The leak's id (transitions.mjs place(): `leak: p.leak.id`); the leak itself rides on the shots' edges.
    public var leak: String?
}

/// Section 5, `shots[].edges[]`: one side of a transition on its own shot. `side`: "out" (last `n` frames) | "in" (first `n`).
/// `kind`: whip | zoomin | zoomout | whipzoom | rgb | glow | flash | leak.
public struct ShotEdgeFields: Codable, Equatable, Sendable {
    public var kind: String
    public var side: String
    public var n: Int
    public var dir: String?
    public var leak: Leak?
    /// Leak: second of the leak video this side starts from.
    public var from: Double?
}

/// A licensed light leak (transitions.mjs leaksIn + pick): `peak` seconds in, `pre`/`post` around the cut.
public struct LeakFields: Codable, Equatable, Sendable {
    public var id: String?
    public var file: String
    public var dur: Double?
    public var peak: Double?
    public var audio: Bool?
    public var pre: Double?
    public var post: Double?
}

/// Section 4. `kind`: punch | shake | flash | freeze | slowmo | grey. `at`: s from the shot's t0.
public struct EffectFields: Codable, Equatable, Sendable {
    public var kind: String
    public var at: Double
    public var hard: Bool?
    public var zoom: Double?
    public var x: Double?
    public var y: Double?
    /// Freeze hold, s. May be +infinity (dumped as "Infinity"; ReelJSON reads it).
    public var hold: Double?
    public var amount: Double?
    /// Grey ramp, frames.
    public var `in`: Double?
    public init(kind: String, at: Double, hard: Bool? = nil) { self.kind = kind; self.at = at; self.hard = hard }
}

/// `{kind, text, lines?}`: `kind` "chat" = a drawn message thread from `lines`; "" or a genre's card kind otherwise.
public struct CardFields: Codable, Equatable, Sendable {
    public var kind: String
    public var text: String
    public var lines: [String]?
    public init(kind: String, text: String, lines: [String]? = nil) { self.kind = kind; self.text = text; self.lines = lines }
}

/// Section 7 (none for recap/roast). `vignette`: true or an angle expression ("PI/5"). `filter`: a raw ffmpeg filter string.
public struct GradeFields: Codable, Equatable, Sendable {
    public var saturation: Double?
    public var contrast: Double?
    public var brightness: Double?
    public var gamma: Double?
    public var vignette: JSONValue?
    public var bars: Double?
    public var filter: String?
    public var blur: JSONValue?
    public var effects: [Effect]?
}

/// Section 6.2 dress layer, or 6.4 tint (`tint` set). None in recap/roast; loose where the code allows several shapes.
/// `image`/`frames` are canvases in JS: dumped as `{$nonserial, w, h}`.
public struct LayerFields: Codable, Equatable, Sendable {
    public var t0: Double
    public var t1: Double
    public var x: Double?
    public var y: Double?
    public var image: JSONValue?
    public var frames: JSONValue?
    public var enter: JSONValue?
    public var exit: JSONValue?
    public var from: JSONValue?
    public var dist: Double?
    public var scale: Double?
    public var loop: Bool?
    public var over: Bool?
    public var blur: JSONValue?
    public var sound: String?
    public var soundAt: Double?
    public var group: JSONValue?
    public var name: String?
    public var said: JSONValue?
    public var tint: String?
    public var amount: Double?
    public var `in`: Double?
    public var out: Double?
    public var color: String?
}

/// Section 6.1, `tl.faces[]`: a speaker picture. `side`: 0 left, 1 right.
public struct SpeakerFields: Codable, Equatable, Sendable {
    public var who: String
    public var file: String
    public var side: Int
    public var t0: Double
    public var t1: Double
}
