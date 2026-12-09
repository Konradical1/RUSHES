import Foundation
import ReelCore

/// The writer named on the command line / in the app: "apple" | "llama" | "bank", wrapped in the chain (checks, retries, bank fallback).
/// `model`: the GGUF file for "llama" (the app or CLI passes it; nil = models-local/gemma-4-E2B-it-Q4_0.gguf under the working folder).
/// nil for an unknown name, or "llama" in a build without llama.cpp.
/// "apple" with a model file here gets Gemma as its backup for the lines Apple's guardrails refuse (loaded only if one is refused).
public func lineWriter(named name: String, model: URL? = nil) -> LineWriting? {
    let gguf = model ?? URL(fileURLWithPath: "models-local/gemma-4-E2B-it-Q4_0.gguf")
    switch name {
    case "bank": return WriterChain(drafter: BankWriter())
    case "apple":
        var backup: LineDrafting?
        #if canImport(llama)
        if FileManager.default.fileExists(atPath: gguf.path) { backup = LlamaWriter(model: gguf) }
        #endif
        // two drafts a line: Apple's model takes about 1.5 s a call
        return WriterChain(drafter: AppleWriter(), backup: backup, candidates: 2)
    #if canImport(llama)
    case "llama": return WriterChain(drafter: LlamaWriter(model: gguf))
    #endif
    default: return nil
    }
}

/// The fallback that always answers: pre-written lines (BankLines.swift) with slots filled from the shot's facts, picked in an order
/// seeded by the roll (the request's texts carry the day's seed: the outline's wordings and the brief), so a reel is reproducible and two
/// rolls get different lines.
public final class BankWriter: LineDrafting, LineWriting, NotesMaking {
    public let name = "bank"
    public var variant: String { "bank-v1 (\(count) templates)" }
    public let seed: UInt64?
    let templates: [String: [String: [String]]]
    let roles: [(keys: [String], roles: [String])]
    let titles: [String]
    /// A line of the kind's form with no facts in it, when nothing else fills (better than no line: lint would end the skeleton).
    let last: [String: [String]]
    public var count: Int { templates.values.flatMap(\.values).map(\.count).reduce(0, +) }

    /// `seed` nil: from the roll. `json`: another bank (BankLines.swift's shape).
    public init(seed: UInt64? = nil, json: String = bankJSON) {
        self.seed = seed
        let o = (try? JSONDecoder().decode(JSONValue.self, from: Data(json.utf8))) ?? [:]
        var t: [String: [String: [String]]] = [:]
        for g in ["roast", "recap"] {
            t[g] = (o[g]?.object ?? [:]).mapValues { $0.array?.compactMap(\.string) ?? [] }
        }
        templates = t
        roles = (o["roles"]?.array ?? []).map { (keys: $0[0]?.array?.compactMap(\.string) ?? [], roles: $0[1]?.array?.compactMap(\.string) ?? []) }
        titles = o["titles"]?.array?.compactMap(\.string) ?? []
        last = (o["last"]?.object ?? [:]).mapValues { $0.array?.compactMap(\.string) ?? [] }
    }

    public func answer(_ request: WriterRequest) async throws -> WriterAnswer { try await WriterChain(drafter: self).answer(request) }
    public func notes(for item: SensedItem, workspace: Workspace) async throws -> Notes { try await LabelNotes().notes(for: item, workspace: workspace) }

    /// The templates for a job, filled, in the seeded order (unfillable ones left out). `earlier`: the reel's lines so far (a chat line
    /// one of them already quotes is not quoted again).
    public func candidates(_ job: LineJob, brief: RollBrief, salt: Int = 0, earlier: [String] = []) -> [String] {
        let genre = job.kind.isCaption ? "recap" : "roast"
        var list = templates[genre]?[job.kind.rawValue] ?? []
        // nothing clashes, or every chat line is quoted already: what they do and what they think it makes them
        if job.kind == .clash || job.kind == .chat { list += (templates["roast"]?["think"] ?? []) }
        let base = seed ?? brief.seed
        let order = list.indices.sorted { fnv("\(base)|\(job.item)|\(job.n)|\(salt)|\($0)") < fnv("\(base)|\(job.item)|\(job.n)|\(salt)|\($1)") }
        // the clash's own first, the think fallback after; within each, the templates that use more of the shot's facts first
        let own = templates[genre]?[job.kind.rawValue]?.count ?? 0
        // what a filled slot is worth: the shot's own doing and things over its hour (a line built on the clock alone is any shot's)
        // the roast hook's first word is the day or the hour (the outline); a recap hook may lead with it
        let clock: Double = job.kind == .hook ? 2 : job.kind == .capHook ? 1 : 0.5
        let weight: [String: Double] = ["day": clock, "part": clock, "hour": clock, "hourh": clock, "latepart": clock, "activity": 3, "chat": 3, "texted": 3, "heard": 3, "visible": 3, "object": 2, "objects": 2, "verbing": 1.5, "objh": 2, "obj2": 1.5,
                                        "obj2h": 1.5, "place": 1.5, "count": 1, "sound": 1, "role": 0.5]
        let slots = { (i: Int) in Set(Rx.matches(#"\{(\w+)\}"#, in: list[i]).compactMap { $0[1]?.lowercased() }).subtracting(["opener", "joke"]).reduce(0.0) { $0 + (weight[$1] ?? 0.5) } }
        // stable sort: the seeded order holds within one count. The payoff the other way: "Off that" and the joke, plain.
        let rich = { (a: [Int]) in a.sorted { job.kind == .payoff ? slots($0) < slots($1) : slots($0) > slots($1) } }
        let ranked = rich(order.filter { $0 < own }) + rich(order.filter { $0 >= own })
        return ranked.compactMap { fill(list[$0], job, brief: brief, salt: base, earlier: earlier) }
    }

    public func draft(_ job: LineJob, _ context: DraftContext) async throws -> Draft {
        let t0 = Date()
        let all = candidates(job, brief: context.brief, salt: context.attempt, earlier: context.earlier.map(\.text))
        var best: (String, Int)?
        for c in all {
            let tidy = WriterChain.tidy(c, job)
            let n = Checks.line(tidy, job: job, earlier: context.earlier, brief: context.brief).count
            if n == 0 { return Draft(text: tidy, seconds: Date().timeIntervalSince(t0)) }
            if best == nil || n < best!.1 { best = (tidy, n) }
        }
        // a caption that may be "" is better left off than wrong; a spoken line is never left empty
        if job.kind.mayBeEmpty { return Draft(text: "", seconds: Date().timeIntervalSince(t0)) }
        let fallback = (last[job.kind.rawValue] ?? []).compactMap { fill($0, job, brief: context.brief, salt: 0) }.first.map { WriterChain.tidy($0, job) }
        return Draft(text: best?.0 ?? fallback ?? "", seconds: Date().timeIntervalSince(t0))
    }

    // MARK: - slots

    func slots(_ job: LineJob, brief: RollBrief, salt: UInt64, earlier: [String] = []) -> [String: String] {
        let f = job.facts
        var s: [String: String] = [:]
        s["activity"] = f.activity; s["verbing"] = f.verbing; s["object"] = f.object; s["place"] = f.place
        s["objh"] = f.object.map { $0.replacingOccurrences(of: " ", with: "-") }
        s["obj2"] = f.object2; s["obj2h"] = f.object2.map { $0.replacingOccurrences(of: " ", with: "-") }
        s["objects"] = f.plural ? f.object : nil
        s["day"] = f.weekday; s["part"] = f.part; s["hour"] = f.hour
        s["hourh"] = f.hour?.replacingOccurrences(of: " ", with: "")
        s["latepart"] = f.part.map { ["night": "late-night", "morning": "early-morning", "afternoon": "mid-afternoon", "evening": "early-evening"][$0] ?? $0 }
        s["thispart"] = f.part.map { $0 == "night" ? "tonight" : "this \($0)" }
        s["count"] = f.people >= 2 ? Self.word(f.people) : nil
        s["texted"] = f.chat.isEmpty ? nil : "a text came in" // a chat shot: what it was, never what it says (Claude: "7 am. a text came in")
        s["few"] = (2 ... 4).contains(f.people) ? Self.word(f.people) : nil // "two of you holding a cup": all of them doing it, so a few at most
        // a quote (what was heard, what the picture says) the reel already has is not quoted again
        let unquoted = { (q: String?) in q.flatMap { q in earlier.contains { $0.localizedCaseInsensitiveContains(q) } ? nil : q } }
        s["sound"] = f.sound; s["heard"] = unquoted(f.heard); s["visible"] = unquoted(f.visible)
        // a chat line that says something (3 to 10 words), else any short one
        let short = f.chat.filter { Text.wordsOf($0) <= 10 && !$0.contains("\"") }, chats = short.filter { Text.wordsOf($0) >= 3 }.nilIfEmpty ?? short
        // a chat line the reel already quotes is not quoted twice (two beats on one chat: its two lines, or the second one says something else)
        let fresh = chats.filter { unquoted($0) != nil }
        if !fresh.isEmpty { s["chat"] = fresh[Int(fnv("\(salt)|\(job.item)|chat") % UInt64(fresh.count))] }
        s["opener"] = job.opener ?? "Look at you"
        let joke = job.joke.replacingOccurrences(of: #"^(?:the|a|an|that|this|their)\s+"#, with: "", options: [.regularExpression, .caseInsensitive])
            .trimmingCharacters(in: CharacterSet(charactersIn: " .,"))
        s["joke"] = joke.isEmpty || Text.wordsOf(joke) > 3 ? f.object : joke.lowercased()
        let keys = Set(Text.stems([f.activity, f.object, f.place, f.sentence].compactMap { $0 }.joined(separator: " ")) + [f.object ?? "", f.place ?? ""])
        let pool = roles.first { r in r.keys.contains { k in keys.contains(k) || keys.contains(Text.stems(k).first ?? k) } }?.roles ?? roles.last?.roles ?? ["somebody"]
        s["role"] = pool[Int(fnv("\(salt)|\(job.item)|\(job.n)|role") % UInt64(max(1, pool.count)))]
        return s
    }

    static func word(_ n: Int) -> String { n >= 2 && n <= 10 ? ["two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"][n - 2] : "\(n)" }

    func fill(_ template: String, _ job: LineJob, brief: RollBrief, salt: UInt64, earlier: [String] = []) -> String? {
        let s = slots(job, brief: brief, salt: salt, earlier: earlier)
        // "a {object}" of swings or grass: no article ("a swings", "a grass"); "that {object}" of swings: "them". On the template, so a
        // role that happens to hold the same word ("a food critic") keeps its own.
        let mass = { (x: String) in Rx.test(#"(?:^|\s)(?:grass|food|water|meat|laundry|music|sand|snow|rain|paper|dessert|corn|rice|bread|ice|juice|coffee|tea|soda|candy|gravel|mud|turf|traffic|homework)$"#, x) }
        var t = template
        for (slot, v) in [("object", job.facts.plural || s["object"].map(mass) == true ? s["object"] : nil),
                          ("obj2", s["obj2"].flatMap { Rx.test(#"[^s]s$"#, $0) || mass($0) ? $0 : nil })] {
            guard let v else { continue }
            t = t.replacingOccurrences(of: #"\b(?:[Aa]n?|[Oo]ne) (?=\{"# + slot + #"\})"#, with: "", options: .regularExpression)
            if !mass(v) { t = t.replacingOccurrences(of: #"\bthat (?=\{"# + slot + #"\})"#, with: "them ", options: .regularExpression) }
        }
        var out = t
        for m in Rx.matches(#"\{(\w+)\}"#, in: t) {
            let key = m[1] ?? "", low = key.prefix(1).lowercased() + key.dropFirst()
            guard let v = s[low], !v.isEmpty else { return nil }
            out = out.replacingOccurrences(of: "{\(key)}", with: key == low ? v : v.prefix(1).uppercased() + v.dropFirst())
        }
        out = out.replacingOccurrences(of: #"\ba ([aeiou])"#, with: "an $1", options: [.regularExpression, .caseInsensitive])
        if !job.kind.isCaption, let c = out.first { out = c.uppercased() + out.dropFirst() }
        return out
    }

    /// Two or three plain words, from the payoff's facts.
    public func title(_ jobs: [LineJob], brief: RollBrief, salt: Int = 0) -> String {
        guard let pay = jobs.last else { return "The Day" }
        let base = seed ?? brief.seed
        let order = titles.indices.sorted { fnv("\(base)|title|\(salt)|\($0)") < fnv("\(base)|title|\(salt)|\($1)") }
        let s = slots(pay, brief: brief, salt: base).mapValues { $0.split(separator: " ").map { $0.prefix(1).uppercased() + $0.dropFirst() }.joined(separator: " ") }
        for i in order {
            var t = titles[i], ok = true
            for m in Rx.matches(#"\{(\w+)\}"#, in: t) {
                let key = (m[1] ?? "").lowercased()
                guard let v = s[key] else { ok = false; break }
                t = t.replacingOccurrences(of: "{\(m[1] ?? "")}", with: v)
            }
            if ok && Text.wordsOf(t) <= 3 && !t.contains("-") { return t }
        }
        return "The Day"
    }

    /// Roast: at most two effects a reel, different, after the chain's last "ass" or the plain fact, never on the payoff (the outline).
    public func sfx(for job: LineJob, brief: RollBrief, all: [LineJob]) -> [String] {
        guard !brief.sfx.isEmpty, job.kind == .chain || job.kind == .fact else { return [] }
        let names = brief.sfx.map(\.name)
        let mine = all.filter { $0.kind == .chain || $0.kind == .fact }.prefix(2)
        guard let k = mine.firstIndex(where: { $0.n == job.n }) else { return [] }
        let first = Int(fnv("\(seed ?? brief.seed)|sfx") % UInt64(names.count))
        return [names[(first + k) % names.count]]
    }
}
