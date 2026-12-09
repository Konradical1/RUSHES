import Foundation

// The plan (`.plan.json`), the look, the bed, and `inputs.json`: everything timeline() and the steps after it take in
// (lib/dump.mjs inputs). Property names are the JSON keys.

public typealias Plan = Open<PlanFields>
public typealias PlanCall = Open<PlanCallFields>
public typealias PlanPath = Open<PlanPathFields>
public typealias Look = Open<LookFields>
public typealias CaptionStyle = Open<CaptionStyleFields>
public typealias Bed = Open<BedFields>
public typealias Stem = Open<StemFields>
public typealias Arrange = Open<ArrangeFields>
public typealias Muted = Open<MutedFields>
public typealias TimelineOptions = Open<TimelineOptionsFields>
public typealias SfxChoice = Open<SfxChoiceFields>
public typealias RiserChoice = Open<RiserChoiceFields>
public typealias EngineInputs = Open<EngineInputsFields>

/// planSchema (lib/ai.mjs 437) plus what story() writes beside it for the report.
public struct PlanFields: Codable, Equatable, Sendable {
    public var premise: String
    /// The writer's beat order; nil when the engine's plain cut (fallbackPlan) made the plan.
    public var spine: [String]?
    public var sub: String
    public var title: String
    public var beats: [Beat]
    public var end_card: String
    // story()'s report fields
    public var calls: [PlanCall]?
    public var path: PlanPath?
    public var issues: [String]?
    public var firstIssues: [String]?
    public var drafts: Int?
    public var effort: String?
    /// item id -> item hash.
    public var items: [String: String]?
    /// What a rejected rewrite broke (null when none).
    public var rewrite: JSONValue?
    public var thought: Bool?
    public init(premise: String = "", spine: [String]? = [], sub: String = "", title: String = "", beats: [Beat], end_card: String = "") {
        self.premise = premise; self.spine = spine; self.sub = sub; self.title = title; self.beats = beats; self.end_card = end_card
    }
}

/// One writer call, numbers only. `kind`: skeleton-pick | skeleton-lines | skeleton-patch | draft | rewrite | patch | aborted.
public struct PlanCallFields: Codable, Equatable, Sendable {
    public var kind: String
    public var ms: Double?
    public var first_token_ms: Double?
    public var out_tokens: Double?
    public var thinking_tokens: Double?
    public var hedged: Bool?
}

/// Which way the plan was made. `used`: "skeleton" | "writer".
public struct PlanPathFields: Codable, Equatable, Sendable {
    public var used: String
    public var why: String?
    public var ms: Double?
    public var notes: [String]?
    public var lines: Int?
}

/// A genre's look (lib/looks.mjs MUSIC_LED / VOICED, plus the genre's own). Loose keys are JSONValue; `look.cardUnder === null`
/// (no ground under cards) shows as `extra["cardUnder"] == .null`. Functions (`gradeOf`) are never here: inputs.json lists them.
public struct LookFields: Codable, Equatable, Sendable {
    public var lead: Double?
    public var gap: Double?
    public var tail: Double?
    public var outro: Double?
    public var titleFor: Double?
    public var hookFor: Double?
    /// Last 0.6 s to black (false in recap/roast).
    public var fade: JSONValue?
    /// Photo slow zoom (2.3).
    public var zoom: Double?
    public var clipVol: Double?
    public var bedVol: Double?
    public var voVol: Double?
    public var fxVol: Double?
    public var bedFade: Double?
    public var textLead: Double?
    public var textFade: Double?
    public var musicStop: Bool?
    /// "chunks": spoken subtitles.
    public var subtitles: String?
    public var title: CaptionStyle?
    public var hook: CaptionStyle?
    public var caption: CaptionStyle?
    public var end: CaptionStyle?
    /// Pace punch-in every `still` s (default 3.2).
    public var still: Double?
    public var punch: JSONValue?
    public var freeze: JSONValue?
    public var cardUnder: JSONValue?
    public var cardGrain: Double?
    public var chat: JSONValue?
    public var face: JSONValue?
    public var grade: Grade?
    public var wpsMax: Double?
    public var overlap: JSONValue?
    public var talkMax: Double?
    public var labelRead: JSONValue?
    public init() {}
}

/// A caption style (tl-schema 3.1). Defaults are textCanvas's (text.mjs 152). `weight` is "700" (a string) in the looks.
public struct CaptionStyleFields: Codable, Equatable, Sendable {
    public var font: String?
    public var size: Double?
    public var weight: JSONValue?
    public var stroke: Double?
    public var shadow: Double?
    public var y: Double?
    public var maxWidth: Double?
    public var color: String?
    public var strokeColor: String?
    public var shadowColor: String?
    public var lineHeight: Double?
    public var maxLines: Int?
    public var upper: Bool?
    public var italic: Bool?
    public var spacing: Double?
    public var plate: String?
    public var pad: Double?
    public var align: String?
    public var drop: JSONValue?
    public var anchor: String?
    public init() {}
}

/// The music bed: a stem stack (`stems`, each looped from its `arrange.entries` second, summed, times `gain` to -16 LUFS) or a plain
/// track (`file` from `start`).
public struct BedFields: Codable, Equatable, Sendable {
    public var file: String?
    public var stack: String?
    public var stems: [Stem]?
    public var bpm: Double?
    public var gain: Double?
    public var start: Double?
    public var credit: String?
    public init() {}
}

/// `role`: drums | bass | keys | others...
public struct StemFields: Codable, Equatable, Sendable {
    public var role: String
    public var file: String
}

/// When each stem comes in (s), by role.
public struct ArrangeFields: Codable, Equatable, Sendable {
    public var stack: String
    public var arrangement: String
    public var entries: [String: Double]
}

/// A clip whose music is muted (a song laid over it). `item`: the item id in inputs.json.
public struct MutedFields: Codable, Equatable, Sendable {
    public var item: String
    public var why: String
}

/// timeline()'s options (inputs.json `timeline_opts`).
public struct TimelineOptionsFields: Codable, Equatable, Sendable {
    public var cast: JSONValue?
    public var sfx: [String: SfxChoice]?
    public var overload: Bool?
    public var riser: [RiserChoice]?
    public var seed: String?
    public var more: Double?
}

public struct SfxChoiceFields: Codable, Equatable, Sendable {
    public var file: String
    public var pin: Bool?
    public var when: String?
    public var vol: Double?
}

public struct RiserChoiceFields: Codable, Equatable, Sendable {
    public var file: String
    public var dur: Double
    public var vol: Double?
}

/// `inputs.json`: what timeline() and the steps after it took in. The input of `EngineLogic.timeline`.
public struct EngineInputsFields: Codable, Equatable, Sendable {
    public var name: String
    public var owner: String
    public var genre: String
    public var sub: String
    public var plan: Plan
    public var items: [SensedItem]
    /// One per plan beat; null for a beat with no line.
    public var vo: [VoiceLine?]
    public var look: Look
    public var bed: Bed?
    public var arrange: Arrange?
    /// roll, sfx, arrange, transitions seeds (strings hashed with sha1 by the engine).
    public var seeds: [String: String]
    public var timeline_opts: TimelineOptions
    /// `{share}`.
    public var transitions_knob: JSONValue?
    public var muted: [Muted]
    /// Names of genre JavaScript functions in the look / style (empty for recap and roast).
    public var look_functions: [String]
    public var style_functions: [String]
    /// The RUSHES_* switches of the make.
    public var env: [String: String]
}
