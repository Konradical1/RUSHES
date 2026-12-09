import Foundation
import ReelCore

// THE CHAIN: every writer on the device answers the engine through this. The engine's skeleton flow (lib/skeleton.mjs) sends a pick
// (code answers it: choices, not words), three identical line requests at once (one is written, the other two share its answer), and a
// patch when its lint found broken words. Each line goes to the chosen drafter, is checked here (Checks: the engine's word rules, the
// kind's form, nothing the facts do not have), is retried with what it broke fed back, and after `retries` falls back to the bank for
// that line only. A refusal falls back at once. Everything that happened is in `log` for the report.

/// Writes one line for one job. AppleWriter, LlamaWriter and BankWriter.
public protocol LineDrafting {
    /// "apple" | "llama" | "bank".
    var name: String { get }
    var variant: String { get }
    func draft(_ job: LineJob, _ context: DraftContext) async throws -> Draft
}

public struct DraftContext {
    /// 0 for the first try.
    public var attempt: Int
    /// What the last try broke, in the engine's words.
    public var feedback: [String]
    /// The reel's lines so far, in beat order.
    public var earlier: [(job: LineJob, text: String)]
    public var brief: RollBrief
    public init(attempt: Int = 0, feedback: [String] = [], earlier: [(job: LineJob, text: String)] = [], brief: RollBrief = RollBrief()) {
        self.attempt = attempt; self.feedback = feedback; self.earlier = earlier; self.brief = brief
    }
}

public struct Draft: Sendable {
    public var text: String
    public var inTokens: Int
    public var outTokens: Int
    public var seconds: Double
    public init(text: String, inTokens: Int = 0, outTokens: Int = 0, seconds: Double = 0) {
        self.text = text; self.inTokens = inTokens; self.outTokens = outTokens; self.seconds = seconds
    }
}

/// A model declined to write (Apple's guardrails). Never retried with other words: the chain falls back.
public struct WriterRefusal: Error, CustomStringConvertible { public var why: String; public var description: String { "refused: \(why)" } }

/// The engine's own lint over a whole plan (RushesEngine.checkPlan), when the host has the engine: the chain checks a patch with it.
/// ponytail: a protocol here because ReelCore's EngineLogic has no checkPlan; promote it there (EngineJS implements it) and drop this.
public protocol PlanChecking {
    /// `plan`: the draft with the new lines in. Returns lint's breaks (strings), [] when clean.
    func checkPlan(_ plan: JSONValue) async throws -> [String]
}

/// What the chain did, numbers and kinds only (never the words: the report must not hold them).
public struct ChainEvent: Codable, Sendable, Equatable {
    /// "line" | "retry" | "fallback" | "refusal" | "whole" (code laid out the whole plan) | "backup" | "choose" (the model picked a candidate) | "bankpick" (the line came from the bank's share of the pool) | "error" | "patch" | "pick" | "shared"
    public var kind: String
    public var n: Int?
    public var line: String?
    public var why: String?
    public var seconds: Double?
    public var inTokens: Int?
    public var outTokens: Int?
}

public final class WriterChain: LineWriting, NotesMaking {
    public let drafter: LineDrafting
    /// Where a line goes when the drafter refuses it (Apple's guardrails): Gemma, then the bank. nil: straight to the bank.
    public var backup: LineDrafting?
    public let bank: BankWriter
    public let retries: Int
    /// Drafts asked for per line (a model drafter); the clean ones are scored by code and the drafter picks among the best.
    public var candidates: Int
    public var checker: PlanChecking?
    /// Notes for `notes(for:)`: the drafter's own when it makes notes, else LabelNotes.
    public var notesMaker: NotesMaking
    public var name: String { drafter.name }
    public var variant: String { drafter.variant }

    private let lock = NSLock()
    private var events: [ChainEvent] = []
    private var inflight: [UInt64: Task<WriterAnswer, Error>] = [:]
    private var jobs: [Int: LineJob] = [:]

    public init(drafter: LineDrafting, backup: LineDrafting? = nil, bank: BankWriter = BankWriter(), retries: Int = 2, candidates: Int = 3,
                checker: PlanChecking? = nil, notes: NotesMaking? = nil) {
        self.drafter = drafter; self.backup = backup; self.bank = bank; self.retries = retries; self.candidates = candidates; self.checker = checker
        self.notesMaker = notes ?? (drafter as? NotesMaking) ?? LabelNotes()
    }

    /// GemmaEyes on this chain's GGUF (one model in memory for the notes and the lines), or why not.
    public func eyes() -> (NotesMaking?, String) {
        #if canImport(llama)
        guard let w = drafter as? LlamaWriter else { return (nil, "the \(drafter.name) writer has no eyes") }
        let e = GemmaEyes(model: w)
        return e.availability == "available" ? (e, "") : (nil, e.availability)
        #else
        return (nil, "llama.cpp is not compiled into this build")
        #endif
    }
    /// Frees the picture projector (llama), until the next look.
    public func closeEyes() async {
        #if canImport(llama)
        await (drafter as? LlamaWriter)?.closeEyes()
        #endif
    }
    /// Frees the drafter's model (llama), until the next call loads it again.
    public func unload() async {
        #if canImport(llama)
        await (drafter as? LlamaWriter)?.unload()
        if let b = backup as? LlamaWriter { await b.unload() }
        #endif
    }

    public var log: [ChainEvent] { lock.withLock { events } }
    public func clearLog() { lock.withLock { events = []; jobs = [:] } }
    func record(_ e: ChainEvent) { lock.withLock { events.append(e) } }

    /// One line in words for the report: "beat 3 (chain) fell back to the bank: ..." (no line text).
    public var fallbacks: [String] {
        log.filter { ["fallback", "refusal"].contains($0.kind) }.map { "beat \($0.n ?? 0) (\($0.line ?? "")) \($0.kind == "refusal" ? "refused, bank used" : "fell back to the bank"): \($0.why ?? "")" }
    }

    public func notes(for item: SensedItem, workspace: Workspace) async throws -> Notes {
        try await notesMaker.notes(for: item, workspace: workspace)
    }

    public func answer(_ request: WriterRequest) async throws -> WriterAnswer {
        // story() asks for the lines three times at once: one is written, the copies share it
        let key = fnv(request.prompt + request.context.joined())
        let (task, shared): (Task<WriterAnswer, Error>, Bool) = lock.withLock {
            if let t = inflight[key] { return (t, true) }
            let t = Task { try await self.fresh(request) }
            inflight[key] = t
            return (t, false)
        }
        if shared { record(ChainEvent(kind: "shared")) }
        defer { if !shared { lock.withLock { inflight[key] = nil } } }
        return try await task.value
    }

    private func fresh(_ request: WriterRequest) async throws -> WriterAnswer {
        let brief = RollBrief(request)
        switch request.kind {
        case .pick:
            record(ChainEvent(kind: "pick"))
            return WriterAnswer(text: Answer.json(Pick.answer(request, brief: brief)), model: "code")
        case .lines:
            let ask = LinesAsk(request, brief: brief)
            lock.withLock { jobs = Dictionary(ask.jobs.map { ($0.n, $0) }, uniquingKeysWith: { $1 }) }
            var done: [(job: LineJob, text: String)] = []
            var tin = 0, tout = 0
            for job in ask.jobs {
                let (text, i, o) = await write(job, earlier: done, brief: brief)
                done.append((job, text)); tin += i; tout += o
            }
            let lines = done.map { d in LinesAnswer.Line(n: d.job.n, say: ask.silent ? nil : d.text, text: ask.silent ? d.text : nil,
                                                         sfx: ask.wantsSfx ? bank.sfx(for: d.job, brief: brief, all: done.map(\.job)) : nil) }
            let title = bank.title(done.map(\.job), brief: brief)
            return WriterAnswer(text: Answer.json(LinesAnswer(title: title, beats: lines)), model: drafter.variant, inputTokens: tin, outputTokens: tout)
        case .patch:
            guard let ask = PatchAsk(request) else { throw ReelError.failed("the patch request has no draft") }
            return try await patch(ask, brief: brief)
        case .draft:
            // The whole-plan writer: only when the skeleton could not lay the reel out. No small model writes a whole plan well, so code
            // lays it out (WholePlan) and the drafter writes its lines.
            return try await wholePlan(request, brief: brief)
        }
    }

    /// One line: the drafter, checked, retried with what it broke, else the bank. A refusal goes to the backup drafter, then the bank.
    func write(_ job: LineJob, earlier: [(job: LineJob, text: String)], brief: RollBrief, feedback first: [String] = []) async -> (String, Int, Int) {
        // The payoff's words are fixed ("Off that" and the running joke): a model adds nothing but ways to break them.
        if job.kind == .payoff && !(drafter is BankWriter), let b = try? await bank.draft(job, DraftContext(earlier: earlier, brief: brief)).text,
           Checks.line(b, job: job, earlier: earlier, brief: brief).isEmpty {
            record(ChainEvent(kind: "line", n: job.n, line: job.kind.rawValue, why: "bank: the payoff's words are fixed"))
            return (b, 0, 0)
        }
        var (text, tin, tout, refused) = await attempts(drafter, job, earlier: earlier, brief: brief, feedback: first)
        if refused, let backup, text == nil {
            record(ChainEvent(kind: "backup", n: job.n, line: job.kind.rawValue, why: "\(drafter.name) refused: \(backup.name) writes it"))
            let b = await attempts(backup, job, earlier: earlier, brief: brief, feedback: first)
            text = b.0; tin += b.1; tout += b.2
        }
        if let text { return (text, tin, tout) }
        let b = (try? await bank.draft(job, DraftContext(earlier: earlier, brief: brief)).text) ?? ""
        record(ChainEvent(kind: "fallback", n: job.n, line: job.kind.rawValue, why: refused ? "refused" : lastWhy(job.n)))
        return (b, tin, tout)
    }

    private func lastWhy(_ n: Int) -> String? { log.last { $0.n == n && ["retry", "error"].contains($0.kind) }?.why }

    /// Up to `retries + 1` rounds of `candidates` drafts each; the first round with a clean draft gives the line (the best of its clean
    /// drafts by code score, then the drafter's own pick among the top three). nil: none came out clean, or the drafter refused.
    private func attempts(_ d: LineDrafting, _ job: LineJob, earlier: [(job: LineJob, text: String)], brief: RollBrief, feedback first: [String]) async -> (String?, Int, Int, Bool) {
        var tin = 0, tout = 0
        let isBank = d is BankWriter
        // the words the reel's middle lines already used (Checks: nothing said twice), told up front instead of found out on a retry
        let used = Checks.usedWords(job, earlier: earlier)
        let withUsed = { (f: [String]) in used.isEmpty || isBank ? f : [Prompts.saidTag + used.joined(separator: ", ")] + f }
        var feedback = first
        for attempt in 0 ... (isBank ? 0 : retries) {
            var clean: [String] = []
            // a few drafts the first time; a retry is one draft with what the last one broke (a second round of k costs k calls more)
            let k = isBank ? 1 : attempt == 0 ? max(1, candidates) : 1
            for c in 0 ..< k {
                do {
                    let r = try await d.draft(job, DraftContext(attempt: attempt * 8 + c, feedback: withUsed(feedback), earlier: earlier, brief: brief))
                    tin += r.inTokens; tout += r.outTokens
                    let text = Self.tidy(r.text, job)
                    let issues = Checks.line(text, job: job, earlier: earlier, brief: brief)
                    record(ChainEvent(kind: issues.isEmpty ? "line" : "retry", n: job.n, line: job.kind.rawValue, why: issues.first, seconds: r.seconds, inTokens: r.inTokens, outTokens: r.outTokens))
                    if issues.isEmpty || isBank { if !clean.contains(text) { clean.append(text) } } else { feedback = issues }
                } catch let r as WriterRefusal {
                    record(ChainEvent(kind: "refusal", n: job.n, line: job.kind.rawValue, why: r.why))
                    if clean.isEmpty { return (nil, tin, tout, true) }
                    break
                } catch {
                    record(ChainEvent(kind: "error", n: job.n, line: job.kind.rawValue, why: "\(error)"))
                }
            }
            if !clean.isEmpty {
                let (best, i, o) = await choose(clean, isBank ? [] : bankPicks(job, earlier: earlier, brief: brief), job, earlier: earlier, drafter: d)
                return (best, tin + i, tout + o, false)
            }
        }
        return (nil, tin, tout, false)
    }

    /// The best of the clean drafts: code scores them; with two or more close to the top, the drafter picks (one number back).
    /// The bank's two best clean lines for this job: in the pool beside the model's drafts, so a model line has to beat the floor.
    private func bankPicks(_ job: LineJob, earlier: [(job: LineJob, text: String)], brief: RollBrief) -> [String] {
        var out: [String] = []
        for c in bank.candidates(job, brief: brief, earlier: earlier.map(\.text)) {
            let t = Self.tidy(c, job)
            if !out.contains(t) && Checks.line(t, job: job, earlier: earlier, brief: brief).isEmpty { out.append(t) }
            if out.count == 2 { break }
        }
        return out
    }

    private func choose(_ clean: [String], _ banked: [String], _ job: LineJob, earlier: [(job: LineJob, text: String)], drafter d: LineDrafting) async -> (String, Int, Int) {
        let pool = clean + banked.filter { !clean.contains($0) }
        // ties go to the model's own draft (stable sort, its drafts first)
        let ranked = pool.map { ($0, Self.score($0, job, earlier: earlier)) }.sorted { $0.1 > $1.1 }
        let top = ranked.filter { $0.1 >= ranked[0].1 - 1.0 }.prefix(3).map(\.0)
        let fromBank = { (x: String) in !clean.contains(x) }
        guard top.count >= 2, let m = d as? PhraseModel,
              let r = try? await m.complete(system: Prompts.pickSystem, examples: [], user: Prompts.pickUser(job, top), maxTokens: 4, seed: fnv(top.joined()))
        else {
            if fromBank(ranked[0].0) { record(ChainEvent(kind: "bankpick", n: job.n, line: job.kind.rawValue, why: "the bank's line scored best")) }
            return (ranked[0].0, 0, 0)
        }
        let n = Int(Rx.first(#"\d"#, in: r.text)?[0] ?? "") ?? 0
        let pick = n >= 1 && n <= top.count ? top[n - 1] : top[0]
        record(ChainEvent(kind: "choose", n: job.n, line: job.kind.rawValue, why: "\(top.count) close, model took \(n)", seconds: r.seconds, inTokens: r.inTokens, outTokens: r.outTokens))
        if fromBank(pick) { record(ChainEvent(kind: "bankpick", n: job.n, line: job.kind.rawValue, why: "the model picked the bank's line")) }
        return (pick, r.inTokens, r.outTokens)
    }

    /// The cheap code score: the shot's own facts named (specific), nothing generic, a length that fits, no words the reel already said.
    static func score(_ s: String, _ job: LineJob, earlier: [(job: LineJob, text: String)]) -> Double {
        let f = job.facts, low = " " + Text.plain(s) + " "
        var x = 0.0
        for fact in [f.object, f.object2, f.place, f.verbing, f.heard, f.visible, f.sound].compactMap({ $0 }) where low.contains(" " + Text.plain(fact) + " ") { x += 1 }
        if let o = f.object, low.contains(" " + Text.plain(o).replacingOccurrences(of: " ", with: "") + " ") || s.lowercased().contains(o.replacingOccurrences(of: " ", with: "-")) { x += 0.5 }
        if Rx.test(#"\b(?:something|somebody|stuff|things?|doing all that|right there|out here out|whatever)\b"#, s) { x -= 1 }
        let n = Double(Text.wordsOf(s)), target = job.kind.isCaption ? 4.5 : Double(job.cap) * 0.7
        x -= abs(n - target) / max(4, Double(job.cap))
        let said = Set(earlier.flatMap { Text.stems($0.text) }.filter { $0.count > 3 })
        x -= Double(Text.stems(s).filter { $0.count > 3 && said.contains($0) }.count) * 0.3
        return x
    }

    /// The patch: the beats the breaks name, written again with the breaks fed back; checked by the engine's lint when there is one.
    private func patch(_ ask: PatchAsk, brief: RollBrief) async throws -> WriterAnswer {
        var plan = ask.plan
        let beats = plan["beats"]?.array ?? [], count = beats.count
        let known = lock.withLock { jobs }
        let silent = beats.allSatisfy { ($0["say"]?.string ?? "").isEmpty } && beats.contains { !($0["text"]?.string ?? "").isEmpty }
        func job(_ n: Int) -> LineJob {
            let b = beats[n - 1], item = b["shots"]?[0]?["item"]?.string ?? "", start = b["shots"]?[0]?["start"]?.double ?? 0
            if let j = known[n], j.item == item { return j }
            // not from this chain's lines: inferred from the draft (a style we know, else the engine's words)
            let said = b[silent ? "text" : "say"]?.string ?? ""
            let kind: LineKind = silent ? (n == 1 ? .capHook : .capOdd) : n == 1 ? .hook : n == count ? .payoff
                : Checks.chains(said) >= 2 ? .chain : said.contains("\"") ? .chat : Rx.test(#"thinking you"#, said) ? .think : Checks.clockWord(said) ? .fact : .clash
            let facts = brief.items[item].map { BeatFacts($0, shows: nil, start: start) } ?? BeatFacts(sentence: "")
            return LineJob(n: n, role: b["role"]?.string ?? "", kind: kind, item: item, start: start, cap: silent ? 6 : max(5, Text.wordsOf(said)), facts: facts)
        }
        let field = silent ? "text" : "say"
        var lines: [Int: String] = [:]
        func current() -> [(job: LineJob, text: String)] { (1 ... max(1, count)).filter { $0 <= count }.map { (job($0), lines[$0] ?? beats[$0 - 1][field]?.string ?? "") } }
        var issues = ask.issues
        for round in 0 ... (checker == nil ? 0 : 1) {
            let targets = round == 0 ? ask.targets : Self.targets(of: issues, count: count)
            if targets.isEmpty { break }
            for n in targets where n >= 1 && n <= count {
                let j = job(n), before = current().filter { $0.job.n != n }
                let mine = issues.filter { Self.names($0, n, count) }
                let (text, _, _) = await write(j, earlier: before.filter { $0.job.n < n }, brief: brief, feedback: mine.isEmpty ? issues : mine)
                lines[n] = text
            }
            guard let checker else { break }
            var b = beats
            for (n, t) in lines { b[n - 1][field] = .string(t) }
            plan["beats"] = .array(b)
            issues = (try? await checker.checkPlan(plan)) ?? []
            record(ChainEvent(kind: "patch", n: issues.count, why: issues.first))
            if issues.isEmpty { break }
        }
        let answer = lines.keys.sorted().map { n in
            ["n": JSONValue.number(Double(n)), "say": .string(silent ? "" : lines[n]!), "text": .string(silent ? lines[n]! : beats[n - 1]["text"]?.string ?? "")] as JSONValue
        }
        let retitle = ask.issues.contains { $0.hasPrefix("the title") }
        let body: JSONValue = ["beats": .array(answer), "title": .string(retitle ? bank.title(current().map(\.job), brief: brief, salt: 1) : ""), "end_card": ""]
        return WriterAnswer(text: Answer.json(body), model: drafter.variant)
    }

    static func names(_ issue: String, _ n: Int, _ count: Int) -> Bool {
        (n == 1 && issue.hasPrefix("the hook")) || (n == count && issue.hasPrefix("the payoff")) || issue.hasPrefix("beat \(n):") || issue.hasPrefix("beat \(n) ")
    }
    static func targets(of issues: [String], count: Int) -> [Int] {
        Set(issues.compactMap { x -> Int? in
            x.hasPrefix("the hook") ? 1 : x.hasPrefix("the payoff") ? count : Int(Rx.first(#"^beat (\d+)\b"#, in: x)?[1] ?? "")
        }).sorted()
    }

    /// A model's answer as a line: one line, no wrapping quotes or labels, the kind's own frame mended where that is only punctuation.
    static func tidy(_ raw: String, _ job: LineJob) -> String {
        var s = raw.components(separatedBy: "\n").map { $0.trimmingCharacters(in: .whitespaces) }.first { !$0.isEmpty } ?? ""
        s = s.replacingOccurrences(of: #"^(?:line|caption|answer|say|text)\s*:\s*"#, with: "", options: [.regularExpression, .caseInsensitive])
        if s.count > 1, s.hasPrefix("\""), s.hasSuffix("\""), s.dropFirst().dropLast().contains("\"") == false { s = String(s.dropFirst().dropLast()) }
        s = s.replacingOccurrences(of: "*", with: "").replacingOccurrences(of: "  ", with: " ").trimmingCharacters(in: .whitespaces)
        switch job.kind {
        case .hook: // lib/ai.mjs roastHook(): "ass" and a dash, nothing after
            if let r = s.range(of: #"(?i)\bass\b"#, options: .regularExpression) { s = String(s[..<r.upperBound]) + "—" }
        case .payoff: // "Off that" and the object, nothing after it
            let joke = job.joke.replacingOccurrences(of: #"^(?:the|a|an|that|this)\s+"#, with: "", options: [.regularExpression, .caseInsensitive])
            if !joke.isEmpty, s.lowercased().hasPrefix("off that"), let r = s.range(of: joke, options: .caseInsensitive) { s = String(s[..<r.upperBound]) + "." }
        case .capHook, .capSetup, .capOdd:
            s = s.lowercased().trimmingCharacters(in: CharacterSet(charactersIn: ".!"))
            if ["none", "\"\"", "n/a", "nothing"].contains(s) { s = "" }
        default: break
        }
        return s
    }
}
