import Foundation

// What the engine's ingest (lib/ingest.mjs) makes of one picked file, and the notes (lib/ai.mjs Desc + lib/score.mjs) on it.
// Property names are the JSON keys. A sensed item has no `desc` until NotesMaking + finishNotes have run.

public typealias SensedItem = Open<SensedItemFields>
public typealias Notes = Open<NotesFields>
public typealias Marks = Open<MarksFields>
public typealias Curve = Open<CurveFields>
public typealias FaceSample = Open<FaceSampleFields>
public typealias SoundSpan = Open<SoundSpanFields>
public typealias Heard = Open<HeardFields>
public typealias TextLine = Open<TextLineFields>
public typealias Frame = Open<FrameFields>
public typealias Moment = Open<MomentFields>
public typealias FunnyRubric = Open<FunnyRubricFields>

public struct SensedItemFields: Codable, Equatable, Sendable {
    /// `c01`, `c02`... in time order (by `epoch`), given after every file is probed.
    public var id: String
    /// File name, and its absolute path.
    public var name: String
    public var file: String
    /// "video" | "photo".
    public var kind: String
    /// Fingerprint of the head bytes and size (16 hex): the notes cache key and the transitions seed.
    public var hash: String
    /// When it was taken, ms since 1970 (file mtime when the metadata has no date).
    public var epoch: Double
    /// Wall-clock "YYYY-MM-DDTHH:MM" when known.
    public var taken: String?
    /// "camera" | "saved" | "screenshot".
    public var origin: String
    /// "place A", "place B (12 mi)"...: which items share a location (labelPlaces).
    public var place: String?
    /// "front" | "back" | "dedicated" | null.
    public var lens: String?
    public var gps: GPS?
    /// Notes key in a per-person notes folder (RUSHES_NOTES only).
    public var key: String?
    public var dur: Double
    public var hasAudio: Bool
    public var hdr: Bool?
    /// Colour matrix ("bt709", "smpte170m"...).
    public var matrix: String?
    /// Video only: cuts / loud peaks / face peaks (s), first speech (s), the biggest face change.
    public var marks: Marks?
    /// Video only: motion and loudness every `step` s.
    public var curve: Curve?
    /// Face boxes per sampled frame: `{t, boxes: [[x, y, w, h]]}` (0..1). null when not sensed.
    public var faces: [FaceSample]?
    /// Sound labels (Sound Analysis). `[]` when the clip has no audio, null when not sensed.
    public var sounds: [SoundSpan]?
    /// Transcript lines (no words). `[]` when nothing was said.
    public var heard: [Heard]?
    /// Every word heard: `[t0, t1, word, line index]`.
    public var words: [[JSONValue]]?
    /// Photo only: text recognised, `{s, b: [x, y, w, h], w: [[word, x, y, w, h]]}`.
    public var text: [TextLine]?
    /// The frames the describer sees: `{file, t, small?, big?}`.
    public var frames: [Frame]
    /// Photo only: a perceptual hash (duplicates).
    public var look: String?
    /// true = flipped left to right, false = reads normally, null = no text to judge by.
    public var mirrored: Bool?
    /// width / height, 3 decimals.
    public var aspect: Double
    /// Scene labels of the describer's frames (Vision VNClassifyImageRequest, confidence >= 0.3, top 8 a frame): what a notes maker
    /// without a picture model knows (LabelNotes). Not in the engine (Claude sees the pictures); the JS passes it through untouched.
    public var labels: [SceneLabel]?
    /// The notes (`describe` + finishNotes).
    public var desc: Notes?
    /// Why it could not be decoded (then it is skipped).
    public var bad: String?

    public init(id: String, name: String, file: String, kind: String, hash: String, epoch: Double, origin: String = "saved",
                dur: Double, hasAudio: Bool, frames: [Frame] = [], aspect: Double) {
        self.id = id; self.name = name; self.file = file; self.kind = kind; self.hash = hash; self.epoch = epoch; self.origin = origin
        self.dur = dur; self.hasAudio = hasAudio; self.frames = frames; self.aspect = aspect
    }
}

/// A scene label at a frame's time: Vision's identifier and its confidence.
public struct SceneLabel: Codable, Equatable, Hashable, Sendable {
    public var t: Double
    public var label: String
    public var conf: Double
    public init(t: Double, label: String, conf: Double) { self.t = t; self.label = label; self.conf = conf }
}

public struct GPS: Codable, Equatable, Hashable, Sendable {
    public var lat: Double, lon: Double
    public init(lat: Double, lon: Double) { self.lat = lat; self.lon = lon }
}

public struct MarksFields: Codable, Equatable, Sendable {
    public var cuts: [Double]
    public var loud: [Double]
    public var faces: [Double]
    public var speech: Double?
    public var peak: Double?
    public init(cuts: [Double] = [], loud: [Double] = [], faces: [Double] = [], speech: Double? = nil, peak: Double? = nil) {
        self.cuts = cuts; self.loud = loud; self.faces = faces; self.speech = speech; self.peak = peak
    }
}

/// `curveOf` (ingest.mjs 341): per `step` (0.25 s) bin, the most the picture changed (scene score, 3 dp) and momentary LUFS (-70 = none).
public struct CurveFields: Codable, Equatable, Sendable {
    public var step: Double
    public var motion: [Double]
    public var loud: [Double]
    public init(step: Double = 0.25, motion: [Double], loud: [Double]) { self.step = step; self.motion = motion; self.loud = loud }
}

public struct FaceSampleFields: Codable, Equatable, Sendable {
    public var t: Double
    /// `[x, y, w, h]`, 0..1 of the upright frame, top-left origin.
    public var boxes: [[Double]]
    public init(t: Double, boxes: [[Double]]) { self.t = t; self.boxes = boxes }
}

public struct SoundSpanFields: Codable, Equatable, Sendable {
    public var label: String
    public var t0: Double
    public var t1: Double
    public var conf: Double?
    public init(label: String, t0: Double, t1: Double, conf: Double? = nil) { self.label = label; self.t0 = t0; self.t1 = t1; self.conf = conf }
}

/// A transcript line. `bleeped`: a swear in it became [bleep] (score.mjs bleepHeard).
public struct HeardFields: Codable, Equatable, Sendable {
    public var t0: Double
    public var t1: Double
    public var text: String
    public var bleeped: Bool?
    public init(t0: Double, t1: Double, text: String, bleeped: Bool? = nil) { self.t0 = t0; self.t1 = t1; self.text = text; self.bleeped = bleeped }
}

public struct TextLineFields: Codable, Equatable, Sendable {
    public var s: String
    public var b: [Double]
    public var w: [[JSONValue]]
    public init(s: String, b: [Double], w: [[JSONValue]]) { self.s = s; self.b = b; self.w = w }
}

public struct FrameFields: Codable, Equatable, Sendable {
    public var file: String
    public var t: Double
    public var small: String?
    public var big: Bool?
    public init(file: String, t: Double, small: String? = nil, big: Bool? = nil) { self.file = file; self.t = t; self.small = small; self.big = big }
}

/// The describer's notes (Desc v7, lib/ai.mjs 94-126) plus what code adds (`heard`, `sounds` attached; `funny_score`, `funny_raw`,
/// `interest`, `clip_music` rewritten, `heard` bleeped by score.mjs finishNotes). Every field optional: a sensitive item's notes are
/// only `{sensitive, sensitive_why}`. Enumerated strings: kind photo|video|screenshot|meme|document|other; mirrored yes|no|cannot_tell;
/// filming selfie|off_screen|screen_capture|cannot_tell; clip_music none|live|soundtrack.
public struct NotesFields: Codable, Equatable, Sendable {
    public var kind: String?
    public var mirrored: String?
    public var visible_text: String?
    public var unreadable_text: String?
    public var said_in_chat: [String]?
    public var redact: [String]?
    public var heard_names: [String]?
    public var people: String?
    public var people_count: Double?
    public var filming: String?
    public var filming_evidence: String?
    public var setting_evidence: String?
    public var setting: String?
    public var setting_sure: Bool?
    public var moments: [Moment]?
    public var faces: [Moment]?
    public var filter: Bool?
    public var censor: [Moment]?
    public var clip_music: String?
    public var clip_music_why: String?
    public var main_subject: String?
    public var summary: String?
    public var details: [String]?
    public var incidental: [String]?
    public var cannot_tell: [String]?
    public var comedy: String?
    public var funny: FunnyRubric?
    public var funny_why: String?
    public var best_start: Double?
    public var sensitive: Bool?
    public var sensitive_why: String?
    // attached / computed by code
    public var heard: [Heard]?
    public var sounds: [SoundSpan]?
    public var funny_score: Double?
    public var funny_raw: Double?
    public var interest: Double?

    public init() {}
}

/// A moment (`{t0, t1, what}`), a face moment (+ `funny` 0..3) or a censor span (`what: "hand gesture"`).
public struct MomentFields: Codable, Equatable, Sendable {
    public var t0: Double
    public var t1: Double
    public var what: String
    public var funny: Double?
    public init(t0: Double, t1: Double, what: String, funny: Double? = nil) { self.t0 = t0; self.t1 = t1; self.what = what; self.funny = funny }
}

/// The describer's funny rubric, 0..3 each.
public struct FunnyRubricFields: Codable, Equatable, Sendable {
    public var face: Double, action: Double, staged: Double, text: Double, sound: Double
    public init(face: Double = 0, action: Double = 0, staged: Double = 0, text: Double = 0, sound: Double = 0) {
        self.face = face; self.action = action; self.staged = staged; self.text = text; self.sound = sound
    }
}
