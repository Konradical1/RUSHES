import Foundation

// The seams between the modules. Each module implements its protocol; LocalReel wires them together. Nothing here does work.

public enum ReelError: Error, CustomStringConvertible, Equatable {
    /// A stub a module builder has not filled yet.
    case notImplemented(String)
    /// NetGuard refused a host that is not on the allowlist.
    case networkRefused(String)
    /// A model or tool is not available on this device ("Apple Intelligence is off", "no llama weights").
    case unavailable(String)
    case failed(String)

    public var description: String {
        switch self {
        case .notImplemented(let s): return "not implemented yet: \(s)"
        case .networkRefused(let s): return "network refused: \(s)"
        case .unavailable(let s): return "unavailable: \(s)"
        case .failed(let s): return s
        }
    }
}

// MARK: - Senses

/// Picked media -> what the engine's ingest makes of each file (no `desc`). Frames the describer sees go under `workspace.dir("frames")`.
public protocol MediaSensing {
    /// One file. `id` is given by the caller (`c01`... in time order: probe every file first with `probe`, sort by epoch).
    func sense(_ file: URL, id: String, workspace: Workspace) async throws -> SensedItem
    /// Cheap pass: kind, epoch, taken, dur, hash. Enough to order the roll and give ids.
    func probe(_ file: URL) async throws -> SensedItem
}

// MARK: - Writers

/// Turns one sensed item (its frames, faces, sounds, words) into the describer's notes (Desc v7). Text-only models get the senses as text.
public protocol NotesMaking {
    /// "apple" | "llama" | "bank".
    var name: String { get }
    func notes(for item: SensedItem, workspace: Workspace) async throws -> Notes
}

/// Answers the requests the engine's story() sends through its `send` hook (lib/ai.mjs ask(); lib/skeleton.mjs askPick/askLines;
/// how engine/test.mjs fakes send). The JS host builds a `WriterRequest` from the Anthropic-style body and hands the answer back as
/// `{model, stop_reason, usage, content: [{type: "text", text}]}` (`WriterAnswer.response`).
public protocol LineWriting {
    /// "apple" | "llama" | "bank".
    var name: String { get }
    /// The model variant actually used (for the report), e.g. "SystemLanguageModel.default", "granite-4.0-1b-Q4_K_M".
    var variant: String { get }
    func answer(_ request: WriterRequest) async throws -> WriterAnswer
}

public struct WriterRequest: Sendable {
    /// Told apart by the last text block, exactly as engine/test.mjs does.
    public enum Kind: String, Codable, Sendable {
        /// "THIS STEP: THE STORY ONLY" -> `PickAnswer` JSON.
        case pick
        /// "THIS STEP: THE LINES ONLY" / "THE CAPTIONS ONLY" -> `LinesAnswer` JSON.
        case lines
        /// "YOUR DRAFT..." -> `{beats: [{n, say, text}], title, end_card}`.
        case patch
        /// Anything else: the whole-plan writer (planSchema). The bank cannot answer this; the skeleton path avoids it.
        case draft
    }
    public var kind: Kind
    /// The system texts (the shared WRITER rules, then the genre's outline).
    public var system: [String]
    /// The last text block: this step's ask, ending in the JSON shape to answer with.
    public var prompt: String
    /// The text blocks before it (the brief, "Picture of c03:" labels). Images are left out: the writers are text-only.
    public var context: [String]
    public var maxTokens: Int?
    /// The whole body the engine built (model, output_config, thinking...), for anything not lifted out above.
    public var body: JSONValue

    public init(body: JSONValue) {
        self.body = body
        let content = body["messages"]?[0]?["content"]?.array ?? []
        let texts = content.filter { $0["type"]?.string == "text" }.compactMap { $0["text"]?.string }
        prompt = texts.last ?? ""
        context = Array(texts.dropLast())
        if let s = body["system"]?.string { system = [s] } else { system = body["system"]?.array?.compactMap { $0["text"]?.string } ?? [] }
        maxTokens = body["max_tokens"]?.int
        kind = WriterRequest.kind(of: prompt)
    }

    public static func kind(of prompt: String) -> Kind {
        if prompt.hasPrefix("THIS STEP: THE STORY") { return .pick }
        if prompt.hasPrefix("THIS STEP: THE LINES") || prompt.hasPrefix("THIS STEP: THE CAPTIONS") { return .lines }
        if prompt.hasPrefix("YOUR DRAFT") { return .patch }
        return .draft
    }
}

public struct WriterAnswer: Sendable {
    /// The JSON text (the engine takes from the first "{" to the last "}").
    public var text: String
    public var model: String
    public var inputTokens: Int
    public var outputTokens: Int
    public init(text: String, model: String, inputTokens: Int = 0, outputTokens: Int = 0) {
        self.text = text; self.model = model; self.inputTokens = inputTokens; self.outputTokens = outputTokens
    }
    /// What `send` resolves to in the JS engine.
    public var response: JSONValue {
        ["model": .string(model), "stop_reason": "end_turn",
         "usage": ["input_tokens": .number(Double(inputTokens)), "output_tokens": .number(Double(outputTokens))],
         "content": [["type": "text", "text": .string(text)]]]
    }
}

/// The pick answer (skeleton.mjs pickSchema).
public struct PickAnswer: Codable, Equatable, Sendable {
    public struct Payoff: Codable, Equatable, Sendable { public var item: String; public var start: Double
        public init(item: String, start: Double) { self.item = item; self.start = start } }
    public var payoff: Payoff
    public var premise: String
    public var angle: String
    public var spine: [String]
    public var montage: [String]
    public init(payoff: Payoff, premise: String, angle: String, spine: [String], montage: [String] = []) {
        self.payoff = payoff; self.premise = premise; self.angle = angle; self.spine = spine; self.montage = montage
    }
}

/// The lines answer (skeleton.mjs linesSchema); also the patch answer's shape plus `end_card`.
public struct LinesAnswer: Codable, Equatable, Sendable {
    public struct Line: Codable, Equatable, Sendable {
        public var n: Int
        public var say: String?
        public var text: String?
        public var label: String?
        public var sfx: [String]?
        public init(n: Int, say: String? = nil, text: String? = nil, label: String? = nil, sfx: [String]? = nil) {
            self.n = n; self.say = say; self.text = text; self.label = label; self.sfx = sfx
        }
    }
    public var title: String
    public var beats: [Line]
    public var end_card: String?
    public init(title: String, beats: [Line], end_card: String? = nil) { self.title = title; self.beats = beats; self.end_card = end_card }
}

// MARK: - Voice

/// Speaks a narrator line into a trimmed WAV under `dir` (leading/trailing silence removed at -42 dB, voice.mjs 167-177).
/// `voice`: the Fish reference id (roast: the genre's). Returns `{file, rate, age: 1, dur, text}`.
public protocol VoiceSpeaking {
    /// "fish" | "standin".
    var name: String { get }
    func speak(_ text: String, voice: String, into dir: URL) async throws -> VoiceLine
}

// MARK: - Engine logic (JavaScriptCore)

/// The engine's pure decision logic, run unchanged from the bundled JS. JSON in, JSON out.
public protocol EngineLogic {
    /// score.mjs finishNotes: bleeps heard, clip_music, funny scores. Returns the items with notes finished and the muted clips.
    func finishNotes(_ items: [SensedItem]) async throws -> FinishedNotes
    /// ai.mjs story() on the skeleton path; every model call goes to `writer`.
    func story(_ request: StoryRequest, writer: LineWriting) async throws -> Plan
    /// rushes.mjs make() between the voice and timeline(): the genre's look, the bed (seeded music pick) and its arrangement, the seeds,
    /// timeline() options, the transitions knob. Gives what `inputs.json` holds.
    func prepare(_ request: PrepareRequest) async throws -> EngineInputs
    /// timeline() and every step after it up to levelFx (what `tl.json` holds), from what `inputs.json` holds.
    func timeline(_ inputs: EngineInputs) async throws -> Timeline
    /// RushesEngine.renderPlan: what render() decides before ffmpeg (captions, sprites as draw lists, pictures, overlay order, the mix).
    func renderPlan(_ request: RenderPlanRequest) async throws -> RenderPlan
}

public extension EngineLogic {
    func renderPlan(_ request: RenderPlanRequest) async throws -> RenderPlan { throw ReelError.notImplemented("EngineLogic.renderPlan") }
}

/// The input of RushesEngine.renderPlan (js/entry.mjs).
public struct RenderPlanRequest: Codable, Equatable, Sendable {
    public var genre: Genre
    /// timeline()'s `tl` and `bed` (bed.arrange and bed.gain set).
    public var tl: Timeline
    public var bed: JSONValue?
    /// One gain per voice line: RushesEngine.voiceLift(LoudnessMeasuring.meanDB of the line). nil: all 1.
    public var lift: [Double]?
    /// true: every sprite frame as a draw list (`sprite.drawn`), what ReelSprites draws.
    public var frames: Bool
    public var owner: String
    /// The finished plan (dress layers read its beats), nil when the genre has none.
    public var plan: Plan?
    /// true: also the engine's own ffmpeg picture graph (`picture.ffmpeg`), for tests.
    public var graph: Bool
    public init(genre: Genre, tl: Timeline, bed: JSONValue? = nil, lift: [Double]? = nil, frames: Bool = true, owner: String = "", plan: Plan? = nil, graph: Bool = false) {
        self.genre = genre; self.tl = tl; self.bed = bed; self.lift = lift; self.frames = frames; self.owner = owner; self.plan = plan; self.graph = graph
    }
}

public struct PrepareRequest: Codable, Equatable, Sendable {
    /// The reel's name (seeds the music, effects and transitions) and whose roll it is.
    public var name: String
    public var owner: String
    public var genre: Genre
    public var plan: Plan
    public var items: [SensedItem]
    /// One per plan beat, nil for a beat with no line.
    public var vo: [VoiceLine?]
    public var muted: [Muted]
    public var assets: AssetFolders
    public init(name: String, owner: String, genre: Genre, plan: Plan, items: [SensedItem], vo: [VoiceLine?], muted: [Muted], assets: AssetFolders) {
        self.name = name; self.owner = owner; self.genre = genre; self.plan = plan; self.items = items; self.vo = vo; self.muted = muted; self.assets = assets
    }
}

/// Where the licensed and bundled sound files are on this device (the engine's assets/music-local, sfx-local, leaks-local layout).
/// Dev builds only carry the licensed ones; nil = not on this device (the engine then falls back as it does without them).
public struct AssetFolders: Codable, Equatable, Sendable {
    public var music: URL?
    public var sfx: URL?
    public var leaks: URL?
    public init(music: URL? = nil, sfx: URL? = nil, leaks: URL? = nil) { self.music = music; self.sfx = sfx; self.leaks = leaks }
}

public struct FinishedNotes: Codable, Equatable, Sendable {
    public var items: [SensedItem]
    public var muted: [Muted]
    public init(items: [SensedItem], muted: [Muted]) { self.items = items; self.muted = muted }
}

public struct StoryRequest: Codable, Equatable, Sendable {
    public var items: [SensedItem]
    public var genre: Genre
    public var owner: String
    /// The day's seed (payoffOf rotation, wording picks).
    public var seed: Int
    /// "auto" or a variant id.
    public var sub: String
    /// Any other story() option, passed through as is.
    public var options: [String: JSONValue]
    public init(items: [SensedItem], genre: Genre, owner: String = "", seed: Int = 0, sub: String = "auto", options: [String: JSONValue] = [:]) {
        self.items = items; self.genre = genre; self.owner = owner; self.seed = seed; self.sub = sub; self.options = options
    }
}

/// What the JS needs from the platform (implemented by ReelSprites / ReelAudio, handed to the engine host by LocalReel).
/// Matches js/shims/canvas.mjs: RushesHost.measureText(family, sizePx, letterSpacingPx, text, weight, italic).
public protocol TextMeasuring {
    func measure(_ text: String, family: String, size: Double, letterSpacing: Double, weight: String, italic: Bool) -> TextMetrics
}

/// canvas TextMetrics, px: `width` (advance), `ascent`/`descent` (actualBoundingBoxAscent/Descent), `left`/`right` (actualBoundingBoxLeft/Right).
public struct TextMetrics: Codable, Equatable, Sendable {
    public var width: Double, ascent: Double, descent: Double, left: Double, right: Double
    public init(width: Double, ascent: Double, descent: Double, left: Double, right: Double) {
        self.width = width; self.ascent = ascent; self.descent = descent; self.left = left; self.right = right
    }
}

public struct Loudness: Codable, Equatable, Sendable {
    /// Integrated LUFS, true peak dBTP, max momentary LUFS, ffmpeg volumedetect-style mean dB.
    public var integrated: Double, truePeak: Double, maxMomentary: Double, meanDB: Double
    public init(integrated: Double, truePeak: Double, maxMomentary: Double, meanDB: Double) {
        self.integrated = integrated; self.truePeak = truePeak; self.maxMomentary = maxMomentary; self.meanDB = meanDB
    }
}

public protocol LoudnessMeasuring {
    func loudness(of file: URL) async throws -> Loudness
}

// MARK: - Sound and picture: Render.swift
