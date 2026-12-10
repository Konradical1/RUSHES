import Foundation
import ReelCore
#if canImport(FoundationModels)
import FoundationModels
#endif

/// Apple's on-device model (Foundation Models). Lines: plain text, one short call per line, the permissive content-transformations
/// guardrails (the lines tease a friend; nothing beyond that setting is tried): a refusal goes to the bank for that line (WriterChain).
/// Notes: AppleNotes.
public final class AppleWriter: LineDrafting, PhraseModel, NotesMaking {
    public let name = "apple"
    public var variant: String { "SystemLanguageModel(general, permissiveContentTransformations)" }
    public init() {}

    /// Whether the model can run here (Apple Intelligence on, model downloaded), and why not.
    public static var availability: String {
        #if canImport(FoundationModels)
        guard #available(iOS 26, macOS 26, *) else { return "unavailable: needs iOS 26" }
        switch SystemLanguageModel.default.availability {
        case .available: return "available"
        case .unavailable(let why): return "unavailable: \(why)"
        }
        #else
        return "unavailable: no FoundationModels in this SDK"
        #endif
    }

    public func draft(_ job: LineJob, _ context: DraftContext) async throws -> Draft {
        try await complete(system: Prompts.system(job.kind), examples: Prompts.examples(job.kind), user: Prompts.user(job, feedback: context.feedback),
                           maxTokens: 40, seed: fnv("\(context.brief.seed)|\(job.n)|\(context.attempt)"))
    }

    public func complete(system: String, examples: [(String, String)], user: String, maxTokens: Int, seed: UInt64) async throws -> Draft {
        #if canImport(FoundationModels)
        guard #available(iOS 26, macOS 26, *) else { throw ReelError.unavailable("Apple's model: needs iOS 26") }
        let model = SystemLanguageModel(useCase: .general, guardrails: .permissiveContentTransformations)
        guard case .available = model.availability else { throw ReelError.unavailable("Apple's model: \(Self.availability)") }
        // the examples as earlier turns of the conversation
        var entries: [Transcript.Entry] = [.instructions(.init(segments: [.text(.init(content: system))], toolDefinitions: []))]
        for (u, a) in examples {
            entries.append(.prompt(.init(segments: [.text(.init(content: u))])))
            entries.append(.response(.init(assetIDs: [], segments: [.text(.init(content: a))])))
        }
        let session = LanguageModelSession(model: model, transcript: Transcript(entries: entries))
        var inTokens = 0
        if #available(iOS 26.4, macOS 26.4, *) {
            inTokens = ((try? await model.tokenCount(for: entries)) ?? 0) + ((try? await model.tokenCount(for: user)) ?? 0)
            // well inside the 4,096-token window (it holds the answer too)
            if inTokens > model.contextSize - maxTokens - 200 { throw ReelError.failed("the prompt is \(inTokens) tokens") }
        }
        // a seed past UInt32 fails every call (ModelManagerError 1032 on macOS 26.6)
        let options = GenerationOptions(samplingMode: .random(top: 40, seed: seed & 0x7fff_ffff), temperature: 0.8, maximumResponseTokens: maxTokens)
        let t0 = Date()
        do {
            let r = try await session.respond(to: user, options: options)
            let text = r.content
            if Self.refuses(text) { throw WriterRefusal(why: "said: \(Text.capped(text, 8))") }
            var out = 0
            if #available(iOS 26.4, macOS 26.4, *) { out = (try? await model.tokenCount(for: text)) ?? 0 }
            return Draft(text: text, inTokens: inTokens, outTokens: out, seconds: Date().timeIntervalSince(t0))
        } catch let e as LanguageModelSession.GenerationError {
            switch e {
            case .guardrailViolation: throw WriterRefusal(why: "guardrail")
            case .refusal: throw WriterRefusal(why: "refusal")
            default: throw e
            }
        }
        #else
        throw ReelError.unavailable("no FoundationModels in this SDK")
        #endif
    }

    /// A model's way of declining in words rather than an error.
    static func refuses(_ s: String) -> Bool {
        Rx.test(#"^(?:i(?:'m| am) (?:sorry|unable|not able)|i can(?:'|no)t (?:help|assist|create|write|do)|sorry, (?:but )?i|as an ai)"#, s.trimmingCharacters(in: .whitespaces))
    }

    public func notes(for item: SensedItem, workspace: Workspace) async throws -> Notes {
        try await AppleNotes(phrasing: self).notes(for: item, workspace: workspace)
    }
}

/// Notes with Apple's model. Where the model takes pictures (iOS/macOS 27 and the model says .vision), 2 or 3 of the item's frames go
/// with a few small questions that need eyes; code fills the rest from the senses (LabelNotes). Elsewhere (this Mac on macOS 26.6):
/// LabelNotes with the grounded text pass.
public struct AppleNotes: NotesMaking {
    public let name = "apple"
    let phrasing: AppleWriter
    public init(phrasing: AppleWriter = AppleWriter()) { self.phrasing = phrasing }

    public func notes(for item: SensedItem, workspace: Workspace) async throws -> Notes {
        #if canImport(FoundationModels)
        if #available(iOS 27, macOS 27, *), SystemLanguageModel.default.capabilities.contains(.vision) {
            if let n = try? await seen(item) { return n }
        }
        #endif
        return try await LabelNotes(phrasing: phrasing).notes(for: item, workspace: workspace)
    }

    #if canImport(FoundationModels)
    @available(iOS 27, macOS 27, *)
    func seen(_ item: SensedItem) async throws -> Notes {
        var n = LabelNotes.facts(item)
        let frames = Self.pick(item.frames, 3)
        guard !frames.isEmpty else { return n }
        let model = SystemLanguageModel.default
        let session = LanguageModelSession(model: model, instructions: Self.instructions)
        let sense = Self.senses(item, n)
        let prompt = Prompt {
            sense
            for f in frames {
                "Frame at \(String(format: "%.1f", f.t)) s:"
                Attachment(imageURL: URL(fileURLWithPath: f.small ?? f.file))
            }
        }
        let ask = Prompt { "What happens in these frames?"; prompt }
        if let used = try? await model.tokenCount(for: ask), used > model.contextSize - 900 { throw ReelError.failed("the notes prompt is \(used) tokens") }
        let r = try await session.respond(to: ask, generating: SeenShot.self, options: GenerationOptions(temperature: 0.2, maximumResponseTokens: 700))
        let s = r.content
        n.main_subject = s.mainSubject
        n.summary = s.summary
        n.people_count = Double(max(s.peopleCount, Int(n.people_count ?? 0)))
        if s.setting.lowercased() != "cannot tell" { n.setting = s.setting; n.setting_sure = false }
        n.moments = item.kind == "video" ? s.moments.map { Moment(MomentFields(t0: $0.t0, t1: $0.t1, what: $0.what)) } : []
        if !s.visibleText.isEmpty { n.visible_text = s.visibleText }
        n.filter = s.filter
        n.funny = FunnyRubric(FunnyRubricFields(face: Double(s.funny.face), action: Double(s.funny.action), staged: Double(s.funny.staged),
                                                text: Double(s.funny.text), sound: n.funny?.sound ?? 0)) // sound: the senses' own
        n.funny_why = s.funnyWhy
        n.cannot_tell = s.cannotTell.isEmpty ? n.cannot_tell : s.cannotTell
        n.extra["made_by"] = "AppleNotes+vision"
        return n
    }

    static let instructions = """
    You look at a few frames of one phone video or photo and say plainly what happens. Never describe how anyone or their face, body or \
    clothes look; say what they do. Never write "you" or "the owner". Only what you would bet on; say "cannot tell" otherwise.
    """

    static func senses(_ item: SensedItem, _ n: Notes) -> String {
        var s = "A \(item.kind), \(String(format: "%.1f", item.dur)) s. People seen by face detection: \(Int(n.people_count ?? 0))."
        if let h = item.heard, !h.isEmpty { s += " Heard: " + h.prefix(4).map { "\"\($0.text)\"" }.joined(separator: " ") + "." }
        if let so = item.sounds, !so.isEmpty { s += " Sounds: " + Set(so.map(\.label)).sorted().joined(separator: ", ") + "." }
        return s
    }

    static func pick(_ frames: [Frame], _ k: Int) -> [Frame] {
        guard frames.count > k else { return frames }
        return (0 ..< k).map { frames[$0 * (frames.count - 1) / max(1, k - 1)] }
    }
    #endif
}

#if canImport(FoundationModels)
// What only eyes can say (Desc v7 fields), small enough for one call well inside 4,096 tokens.
@available(iOS 26, macOS 26, *)
@Generable struct SeenShot {
    @Guide(description: "What happens, in order: a few moments, each with its start and end second and one short plain sentence of what someone does")
    var moments: [SeenMoment]
    @Guide(description: "One or two sentences: who or what, where, doing what")
    var summary: String
    @Guide(description: "One sentence: the main subject")
    var mainSubject: String
    @Guide(description: "How many people are visible", .range(0 ... 20))
    var peopleCount: Int
    @Guide(description: "The kind of place in a few words, or cannot tell")
    var setting: String
    var funny: SeenFunny
    @Guide(description: "At most five words on what makes it funny, or nothing much")
    var funnyWhy: String
    @Guide(description: "Words written in the picture, quoted letter for letter, or empty")
    var visibleText: String
    @Guide(description: "true when a face filter or lens effect is on a face")
    var filter: Bool
    @Guide(description: "1 to 4 things the frames do not settle")
    var cannotTell: [String]
}

@available(iOS 26, macOS 26, *)
@Generable struct SeenMoment {
    var t0: Double
    var t1: Double
    @Guide(description: "What someone does, one short plain sentence")
    var what: String
}

// The engine's FUNNY anchors (lib/ai.mjs), 0 to 3 each; most items 0 or 1.
@available(iOS 26, macOS 26, *)
@Generable struct SeenFunny {
    @Guide(description: "0 no face or an ordinary one; 1 a small grin; 2 a clear pulled face or a face screwed up with effort; 3 the face alone would make a viewer laugh", .range(0 ... 3))
    var face: Int
    @Guide(description: "0 nothing happens; 1 something ordinary; 2 something lively, skilful or slightly off; 3 a fail, a stunt, a crash or a miss", .range(0 ... 3))
    var action: Int
    @Guide(description: "0 nobody performs for the camera; 1 an ordinary posed photo; 2 hamming it up; 3 a whole act for the camera", .range(0 ... 3))
    var staged: Int
    @Guide(description: "0 no words or plain ones; 1 words that set something up; 2 words funny next to the picture; 3 the words are the whole joke", .range(0 ... 3))
    var text: Int
}
#endif
