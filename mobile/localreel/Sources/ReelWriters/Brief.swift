import Foundation
import ReelCore

// What the engine's skeleton flow asks (lib/skeleton.mjs askPick/askLines, lib/ai.mjs patchAsk), read back out of a WriterRequest:
// the roll as the brief lists it (lib/ai.mjs brief(): one JSON line per item under "ITEMS (time order)"), each row of THE CUT as a
// LineJob, and the patch's draft and breaks. Every writer answers from these, never from the raw text.

/// One item as the brief shows it to the writer (brief() `lines`): the notes the engine passes on, nothing else.
public struct BriefItem: Codable, Sendable, Equatable {
    public struct Moment: Codable, Sendable, Equatable { public var t0: Double?; public var t1: Double?; public var what: String; public var funny: Double? }
    public struct Heard: Codable, Sendable, Equatable { public var t0: Double?; public var t1: Double?; public var text: String; public var sung: Bool? }
    public var id: String
    public var kind: String?
    public var origin: String?
    /// "Dec 1, Tue, about 7 pm" or "time unknown".
    public var when: String?
    public var place: String?
    public var seconds: Double?
    public var moments: [Moment]?
    public var funny: Double?
    public var funny_why: String?
    public var main_subject: String?
    public var summary: String?
    public var details: [String]?
    public var people: String?
    public var filming: String?
    public var setting: String?
    public var setting_sure: Bool?
    public var cannot_tell: [String]?
    public var visible_text: String?
    public var heard: [Heard]?
    public var sounds: [String]?
    public var faces: [Moment]?
    public var said_in_chat: [String]?

    /// Every word the notes give about this item (what a line may be built from).
    public var noteText: String {
        ([main_subject, summary, setting, people, funny_why, visible_text].compactMap { $0 } + (details ?? []) + (moments ?? []).map(\.what)
            + (faces ?? []).map(\.what) + (heard ?? []).map(\.text) + (said_in_chat ?? []) + (sounds ?? [])).joined(separator: " ")
    }
}

/// The roll as the brief gives it, plus the request's own texts.
public struct RollBrief: Sendable {
    public var items: [String: BriefItem] = [:]
    public var order: [String] = []
    /// SOUND EFFECTS: name -> when to use it.
    public var sfx: [(name: String, when: String)] = []
    /// The style's example lines (lib/ai.mjs examplesOf over the system texts): never said word for word.
    public var examples: [String] = []
    /// The roll's seed for the bank: the request's texts hashed (the outline's wordings and the brief already carry the day's seed).
    public var seed: UInt64 = 0

    public init() {}

    public init(_ request: WriterRequest) {
        let brief = (request.context + [request.prompt]).last { $0.contains("\nITEMS (time order)\n") } ?? "" // the whole-plan draft: the brief is its last block
        if let r = brief.range(of: "\nITEMS (time order)\n") {
            for line in brief[r.upperBound...].split(separator: "\n") where line.hasPrefix("{") {
                if let it = try? JSONDecoder().decode(BriefItem.self, from: Data(line.utf8)) { items[it.id] = it; order.append(it.id) }
            }
        }
        if let r = brief.range(of: "SOUND EFFECTS (the only names allowed in \"sfx\")\n") {
            for line in brief[r.upperBound...].split(separator: "\n", omittingEmptySubsequences: false) {
                guard line.hasPrefix("- ") else { break }
                let body = line.dropFirst(2), colon = body.firstIndex(of: ":") ?? body.endIndex
                sfx.append((String(body[..<colon]), String(body[colon...].dropFirst()).trimmingCharacters(in: .whitespaces)))
            }
        }
        examples = RollBrief.examplesOf(request.system.joined(separator: "\n\n"))
        seed = fnv(request.system.joined() + brief)
    }

    /// lib/ai.mjs examplesOf: quoted lines inside brackets, or in a paragraph that says "never reuse" / "from other rolls".
    public static func examplesOf(_ text: String) -> [String] {
        var out: [String] = []
        let terms = Set("a an the one two three four five six seven eight nine ten eleven twelve of them in at on few moments minutes hours days weeks week later next morning evening night afternoon tonight noon midnight am pm sunday monday tuesday wednesday thursday friday saturday someone friend says yells filming this that other back front left right middle".split(separator: " ").map(String.init))
        for para in text.components(separatedBy: "\n\n") {
            let all = para.range(of: #"never reuse|from other rolls|from another roll|from other people"#, options: [.regularExpression, .caseInsensitive]) != nil
            for m in Rx.matches(#""([^"\n]*)"|“([^”\n]*)”"#, in: para) {
                let q = (m[1] ?? m[2] ?? "").trimmingCharacters(in: .whitespaces)
                let before = para[..<m.range.lowerBound]
                let bracketed = before.filter { $0 == "(" }.count > before.filter { $0 == ")" }.count
                let words = Text.plain(q).split(separator: " ").map(String.init)
                let isLine = (words.count >= 4 || (words.count == 3 && q.range(of: #"[.!?,]$"#, options: .regularExpression) != nil))
                    && words.contains { !terms.contains($0) && $0.range(of: #"^\d+(?:[ap]m)?$"#, options: .regularExpression) == nil }
                    && q.range(of: #"\p{Lu}\p{Ll}+['’]s\b|<|(\.\.\.|…)$"#, options: .regularExpression) == nil
                if (all || bracketed) && isLine && !out.contains(q) { out.append(q) }
            }
        }
        return out
    }
}

/// The kind of line a row asks for, read from the engine's own job text (lib/skeleton.mjs LAYOUTS[...].job).
public enum LineKind: String, Codable, Sendable, CaseIterable {
    // roast
    case hook, think, clash, fact, chain, chat, payoff
    // recap captions
    case capHook, capSetup, capOdd
    /// A row of a style this package has no bank for: the model gets the engine's job text as it is.
    case other

    public var isCaption: Bool { self == .capHook || self == .capSetup || self == .capOdd }
    /// A recap's set-up and odd detail may be "" (the job says so).
    public var mayBeEmpty: Bool { self == .capSetup || self == .capOdd }
}

/// One line to write: a row of THE CUT with the facts of its shot.
public struct LineJob: Codable, Sendable, Equatable {
    public var n: Int
    public var role: String
    public var kind: LineKind
    public var item: String
    public var start: Double
    /// At most this many words (a quote not counted when `quote`).
    public var cap: Int
    public var quote: Bool
    /// The engine's own words for what the line does, and for what is on screen.
    public var task: String
    public var shows: String
    /// The chain's opening words ("Look at you").
    public var opener: String?
    public var story: String
    /// THE RUNNING JOKE: what the payoff names.
    public var joke: String
    public var facts: BeatFacts
    public init(n: Int, role: String, kind: LineKind, item: String, start: Double, cap: Int, quote: Bool = false, task: String = "", shows: String = "",
                opener: String? = nil, story: String = "", joke: String = "", facts: BeatFacts) {
        self.n = n; self.role = role; self.kind = kind; self.item = item; self.start = start; self.cap = cap; self.quote = quote; self.task = task
        self.shows = shows; self.opener = opener; self.story = story; self.joke = joke; self.facts = facts
    }
}

/// THE LINES / THE CAPTIONS, read back into jobs.
public struct LinesAsk: Sendable {
    /// Captions (`text`), not spoken lines (`say`).
    public var silent: Bool
    public var jobs: [LineJob]
    /// The rows ask for sfx names.
    public var wantsSfx: Bool

    public init(_ request: WriterRequest, brief: RollBrief) {
        let p = request.prompt
        silent = p.hasPrefix("THIS STEP: THE CAPTIONS")
        wantsSfx = p.contains("sfx (")
        let story = LinesAsk.field("THE STORY: ", in: p), joke = LinesAsk.field("THE RUNNING JOKE: ", in: p)
        let genre = silent ? "recap" : (request.system.contains { $0.contains("STYLE: ROAST") } ? "roast" : "other")
        var jobs: [LineJob] = []
        for m in Rx.matches(#"(?m)^(\d+)\. (.+)$"#, in: p) {
            guard let n = Int(m[1] ?? ""), let row = m[2], !row.hasPrefix("montage:") else { continue }
            let parts = row.components(separatedBy: " | ")
            guard parts.count >= 3, parts[2].hasPrefix("at most") else { continue } // "no caption", or software says it
            let role = parts[0].components(separatedBy: ",")[0].trimmingCharacters(in: .whitespaces)
            let shows = parts[1], task = parts.count > 3 ? parts[3] : ""
            let sm = Rx.first(#"^shows (c\d+)(?: from ([\d.]+) s)?"#, in: shows)
            let item = sm?[1] ?? "", start = Double(sm?[2] ?? "") ?? 0
            let cap = Int(Rx.first(#"at most (\d+) words"#, in: parts[2])?[1] ?? "") ?? 8
            let what = Rx.first(#"^shows c\d+(?: from [\d.]+ s)?: (.*?)(?: \(taken [^)]*\))?$"#, in: shows)?[1]
            let kind = LinesAsk.kind(of: task, role: role, genre: genre)
            let opener = Rx.first(#"it opens "([^"]+)""#, in: task)?[1]
            let facts = brief.items[item].map { BeatFacts($0, shows: what, start: start) } ?? BeatFacts(sentence: what ?? "")
            jobs.append(LineJob(n: n, role: role, kind: kind, item: item, start: start, cap: cap, quote: parts[2].contains("besides the quote"),
                                task: task, shows: shows, opener: opener, story: story, joke: joke, facts: facts))
        }
        self.jobs = jobs
    }

    static func field(_ name: String, in p: String) -> String {
        guard let r = p.range(of: name) else { return "" }
        return String(p[r.upperBound...].prefix { $0 != "\n" })
    }

    static func kind(of task: String, role: String, genre: String) -> LineKind {
        if genre == "recap" {
            return role == "hook" ? .capHook : task.hasPrefix("the set-up") ? .capSetup : .capOdd
        }
        guard genre == "roast" else { return .other }
        if role == "hook" { return .hook }
        if role == "payoff" { return .payoff }
        if task.hasPrefix("the short flat line") { return .chat }
        if task.hasPrefix("the chain") { return .chain }
        if task.hasPrefix("\"thinking you\"") { return .think }
        if task.hasPrefix("the clash") { return .clash }
        if task.hasPrefix("the plain fact") { return .fact }
        return .other
    }
}

/// YOUR DRAFT ... IT BROKE THESE RULES: the draft plan and its breaks (lib/ai.mjs patchAsk).
public struct PatchAsk: Sendable {
    public var plan: JSONValue
    public var issues: [String]
    /// The beats (n, 1-based) the breaks name, plus the later one of a pair a whole-plan break names.
    public var targets: [Int]
    public var count: Int { plan["beats"]?.array?.count ?? 0 }

    public init?(_ request: WriterRequest) {
        let lines = request.prompt.components(separatedBy: "\n")
        guard lines.count > 1, let plan = try? JSONDecoder().decode(JSONValue.self, from: Data(lines[1].utf8)) else { return nil }
        self.plan = plan
        var issues: [String] = [], on = false
        for l in lines {
            if l.hasPrefix("IT BROKE THESE RULES") { on = true; continue }
            if on { if l.hasPrefix("- ") { issues.append(String(l.dropFirst(2))) } else if !issues.isEmpty { break } }
        }
        self.issues = issues
        let beats = plan["beats"]?.array ?? [], n = beats.count
        var at = Set<Int>()
        for x in issues {
            if x.hasPrefix("the hook") { at.insert(1) }
            else if x.hasPrefix("the payoff") { at.insert(n) }
            else if let k = Int(Rx.first(#"^beat (\d+)\b"#, in: x)?[1] ?? "") { at.insert(k) }
            else if let w = Rx.first(#"^two captions start with "([^"]+)""#, in: x)?[1] {
                // the later caption that starts with the word
                if let k = beats.indices.filter({ (beats[$0]["text"]?.string ?? "").split(separator: " ").first.map(String.init) == w }).dropFirst().first { at.insert(k + 1) }
            } else if x.range(of: #"^\d+ lines say a day or an hour"#, options: .regularExpression) != nil {
                let stamped = beats.indices.filter { Checks.clockWord(beats[$0]["say"]?.string ?? "") }
                stamped.dropFirst(2).forEach { at.insert($0 + 1) }
            } else if x.range(of: #"^the narration is \d+ words"#, options: .regularExpression) != nil {
                // the longest middle line
                if let k = beats.indices.dropFirst().dropLast().max(by: { Text.wordsOf(beats[$0]["say"]?.string ?? "") < Text.wordsOf(beats[$1]["say"]?.string ?? "") }) { at.insert(k + 1) }
            }
        }
        targets = at.sorted()
    }
}

// MARK: - Answers

enum Answer {
    static func json<T: Encodable>(_ v: T) -> String {
        let e = JSONEncoder()
        e.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
        return String(decoding: (try? e.encode(v)) ?? Data("{}".utf8), as: UTF8.self)
    }
}

/// The pick is the story's choices, not words: code makes them from the brief for every writer (the payoff is the engine's already).
/// Spine: the payoff, then the funniest other items (clips first on a tie), at most the count asked; montage: two or three items off it.
enum Pick {
    /// looks.mjs ASK: words that dare, doubt or claim.
    static let ask = #"\b(never|no way|can'?t|cannot|won'?t|bet|dare|have to|has to|need to|needs to|gotta|got to|must|why would)\b"#
    static func answer(_ request: WriterRequest, brief: RollBrief) -> PickAnswer {
        let p = request.prompt
        let payoff = Rx.first(#"the item is (c\d+)"#, in: p)?[1] ?? brief.order.first ?? "c01"
        let most = Int(Rx.first(#"Never more than (\d+)\."#, in: p)?[1] ?? "") ?? 3
        let montageOK = !p.contains("[] (this style has none)")
        // what a line can be built from counts with the funny score: something done, words to quote, a funny detail that is not a face.
        // A chat that doubts or dares (WRITER: "the best set-up a roll can have") always goes in.
        let worth = { (id: String) -> Double in
            guard let it = brief.items[id] else { return 0 }
            let f = BeatFacts(it, shows: nil, start: 0)
            let faceOnly = it.funny_why.map { Facts.detail($0) == nil && !Rx.test(#"^(?:nothing much|cannot tell)"#, $0) } ?? false
            return (it.funny ?? 0) + (f.activity != nil ? 3 : 0) + (f.visible != nil || f.heard != nil ? 2 : 0) + (f.detail != nil ? 2 : 0) - (faceOnly ? 2 : 0)
        }
        let doubts = { (id: String) in brief.items[id].map { it in (it.said_in_chat ?? []).contains { !Facts.unsayable($0) && Rx.test(Pick.ask, $0) } } ?? false }
        let rest = brief.order.filter { $0 != payoff }.sorted { a, b in
            let x = brief.items[a], y = brief.items[b]
            return (doubts(a) ? 1 : 0, worth(a), x?.kind == "video" ? 1 : 0) > (doubts(b) ? 1 : 0, worth(b), y?.kind == "video" ? 1 : 0)
        }
        let spine = [payoff] + rest.prefix(max(1, most - 1))
        let montage = montageOK ? Array(rest.dropFirst(max(1, most - 1)).filter { brief.items[$0]?.said_in_chat?.isEmpty ?? true }.prefix(3)) : []
        let f = brief.items[payoff].map { BeatFacts($0, shows: nil, start: 0) } ?? BeatFacts(sentence: "")
        let first = spine.dropFirst().first.flatMap { brief.items[$0] }.map { BeatFacts($0, shows: nil, start: 0) }
        let joke = f.object ?? f.verbing ?? f.place ?? "that" // never a sound label: "Off that music." over a drum kit named nothing on screen
        // never shown or spoken (lint only records its breaks); no ids in it
        let premise = Text.capped("First \(first?.activity ?? "a quiet start"), but then \(f.activity ?? "it all goes off") \(f.place.map { "in a \($0)" } ?? "")", 16)
        return PickAnswer(payoff: .init(item: payoff, start: Pick.windup(brief.items[payoff])), premise: premise, angle: joke, spine: spine, montage: montage.count >= 2 ? montage : [])
    }

    /// The second the payoff's wind-up starts: a second before its best moment (the moment, else the face, the notes mark funniest), as the
    /// engine's own default is best_start - 1 (skeleton.mjs). No mark: its first moment. A clip's opening second (the phone still in the
    /// hand) made a flat ending of every reel.
    static func windup(_ it: BriefItem?) -> Double {
        guard let b = best(it) else { return (it?.moments ?? []).compactMap(\.t0).first ?? 0 }
        return max(0, (b - 1) * 10).rounded() / 10
    }
    /// The t0 of the moment (else the face) the notes mark funniest, the earliest of equals; nil: nothing is marked.
    static func best(_ it: BriefItem?) -> Double? {
        let marked = ((it?.moments ?? []) + (it?.faces ?? [])).filter { ($0.funny ?? 0) > 0 && $0.t0 != nil }
        return marked.max(by: { ($0.funny ?? 0, -($0.t0 ?? 0)) < ($1.funny ?? 0, -($1.t0 ?? 0)) })?.t0
    }
}
