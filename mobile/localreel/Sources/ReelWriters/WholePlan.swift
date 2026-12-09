import Foundation
import ReelCore

// THE WHOLE PLAN, for when the engine's skeleton cannot lay the reel out (lib/ai.mjs story(): "the layout cannot meet the counts", e.g. a
// roll of one clip or one photo, or a payoff that replays the hook's footage) and asks the writer for the whole plan instead. Claude writes
// it on the server; on the phone code lays out the plainest reel the counts allow, the skeleton's way (lib/skeleton.mjs): the hook, the
// other items in time order, a wind-up on the payoff's clip, the payoff. Each line is a LineJob written by the chain's drafter like any
// skeleton line. The engine then repairs, lints and patches the plan as it does any draft, so a break left here is the engine's to report.
enum WholePlan {
    struct Beat {
        var item: String
        var start: Double
        var role: String
        var kind: LineKind?
        var cap = 0
        var quote = false
        var hold = 2.0
    }

    /// seconds a line of `w` words needs (skeleton.mjs need(): lib/pace.mjs P6/P7)
    static func need(_ w: Int) -> Double { max(1.6, 0.6 + Double(w) / 2.5) }

    /// The layout, or nil for a style this package has no lines for.
    static func layout(_ request: WriterRequest, brief: RollBrief) -> (beats: [Beat], sub: String)? {
        let text = (request.context + [request.prompt]).last { $0.contains("\nITEMS (time order)\n") } ?? ""
        let silent = text.contains("Captions go only on spine items")
        let roast = request.system.contains { $0.contains("STYLE: ROAST") }
        let items = brief.order.compactMap { brief.items[$0] }
        guard silent || roast, !items.isEmpty else { return nil }
        let range = Rx.first(#"- (\d+) to (\d+) (?:beats|lines)\."#, in: text)
        let minB = Int(range?[1] ?? "") ?? 3, maxB = max(minB, Int(range?[2] ?? "") ?? 5)
        let budget = Int(Rx.first(#"at most (\d+) words across all beats"#, in: text)?[1] ?? "") ?? 40
        let sub = Rx.first(#"Write the "([^"]+)" variant"#, in: text)?[1] ?? ""
        let clip = { (it: BriefItem) in it.seconds != nil }, chat = { (it: BriefItem) in !(it.said_in_chat ?? []).isEmpty }
        // the payoff: the funniest clip (a clip plays with its own sound), else the funniest item (skeleton.mjs payoffOf)
        let pool = items.filter(clip).isEmpty ? items : items.filter(clip)
        let P = pool.max { ($0.funny ?? 0) < ($1.funny ?? 0) }!
        let pay = clip(P) ? Pick.windup(P) : 0
        let hookCap = silent ? 7 : 10, payCap = silent ? 0 : 5
        let payDur = 0.5 + 0.6 + Double(payCap) / 2.5 + 1.2
        // the hook: the payoff's clip from 5 s or more before the payoff when it has the seconds (P7), else the liveliest other clip with
        // a person, else any other clip, else the payoff's item from its start
        var hook: Beat
        let room = clip(P) ? min(pay, (P.seconds ?? 0) - payDur) : 0
        let others = items.filter { $0.id != P.id }
        if clip(P), pay >= 5, room >= need(hookCap) {
            let t = (P.moments ?? []).compactMap(\.t0).filter { $0 <= pay - 5 }.max() ?? 0
            hook = Beat(item: P.id, start: t, role: "hook")
        } else if let alt = others.filter(clip).sorted(by: { (($0.people ?? "").hasPrefix("none") ? 0 : 1, $0.funny ?? 0) > (($1.people ?? "").hasPrefix("none") ? 0 : 1, $1.funny ?? 0) }).first {
            hook = Beat(item: alt.id, start: Pick.best(alt) ?? 0, role: "hook")
        } else { hook = Beat(item: P.id, start: 0, role: "hook") }
        hook.kind = silent ? .capHook : .hook; hook.cap = hookCap; hook.hold = 1.5
        // the middle: every other item in time order, as many as the beats allow
        var middle = others.filter { $0.id != hook.item }.prefix(max(0, maxB - 3)).map { it in
            Beat(item: it.id, start: clip(it) ? Pick.best(it) ?? 0 : 0, role: "setup",
                 hold: silent ? (clip(it) ? 2 : chat(it) ? 2 : 0.7) : 2)
        }
        // the wind-up on the payoff's item, right before the payoff (the only middle beat it may have): when the beats need it and a clip
        // has the seconds before its payoff start for its line (P6), or the payoff is a still (a second line on it)
        let windCap = 6
        if 2 + middle.count < minB, !clip(P) || pay >= need(windCap) + 1 {
            middle.append(Beat(item: P.id, start: clip(P) ? max(0, ((pay - need(windCap) - 1) * 10).rounded() / 10) : 0, role: "setup"))
        }
        var beats = [hook] + middle + [Beat(item: P.id, start: pay, role: "payoff", hold: silent ? 4 : 2)]
        for i in beats.indices.dropFirst().dropLast() { beats[i].role = i <= beats.count / 2 ? "setup" : "turn" }
        let mids = beats.indices.dropFirst().dropLast()
        if silent {
            // captions: the hook's, the set-up on the beat before the payoff and one odd detail (recapCut)
            if let last = mids.last { beats[last].kind = .capSetup; beats[last].cap = 6 }
            if let odd = mids.dropLast().max(by: { (brief.items[beats[$0].item]?.funny ?? 0) < (brief.items[beats[$1].item]?.funny ?? 0) }) {
                beats[odd].kind = .capOdd; beats[odd].cap = 5
            }
        } else {
            let lines = mids.count, midCap = max(4, min(13, (Int(Double(budget) * 0.85) - payCap - hookCap) / max(1, lines)))
            for (k, i) in mids.enumerated() {
                if let it = brief.items[beats[i].item], chat(it) { beats[i].kind = .chat; beats[i].cap = 3; beats[i].quote = true; continue }
                beats[i].kind = k == 1 ? .chain : [LineKind.think, .clash, .fact][(k > 1 ? k - 1 : k) % 3]
                beats[i].cap = beats[i].item == P.id ? min(midCap, windCap) : midCap
            }
            beats[beats.count - 1].kind = .payoff; beats[beats.count - 1].cap = payCap
        }
        return (beats, sub)
    }

    /// The job for one beat, as LinesAsk would read it from the skeleton's row.
    static func job(_ b: Beat, n: Int, brief: RollBrief, story: String, joke: String) -> LineJob? {
        guard let kind = b.kind, let it = brief.items[b.item] else { return nil }
        let opener = kind == .chain ? ["Out here", "Talking about", "Look at you"][(Int(b.item.unicodeScalars.last?.value ?? 0) + Int(b.start.rounded())) % 3] : nil
        return LineJob(n: n, role: b.role, kind: kind, item: b.item, start: b.start, cap: b.cap, quote: b.quote, opener: opener, story: story,
                       joke: joke, facts: BeatFacts(it, shows: nil, start: b.start))
    }
}

extension WriterChain {
    /// The whole plan (WholePlan), its lines from this chain: the plan in the writer's own form (planSchema), as JSON.
    func wholePlan(_ request: WriterRequest, brief: RollBrief) async throws -> WriterAnswer {
        // the rewrite ("YOUR FIRST DRAFT ... IT BROKE THESE RULES") would lay out the same reel: story() keeps the first draft
        guard !request.prompt.contains("YOUR FIRST DRAFT"), let (beats, sub) = WholePlan.layout(request, brief: brief) else {
            throw ReelError.unavailable("the \(drafter.name) writer writes a whole plan only for a roast or a recap, once")
        }
        let silent = beats.contains { $0.kind?.isCaption == true }
        let P = brief.items[beats.last!.item].map { BeatFacts($0, shows: nil, start: beats.last!.start) }
        let joke = P?.object ?? P?.verbing ?? P?.place ?? "that"
        let story = Text.capped("First \(beats.first.flatMap { brief.items[$0.item] }.map { BeatFacts($0, shows: nil, start: 0) }?.activity ?? "a quiet start"), then \(P?.activity ?? "it all goes off")", 16)
        record(ChainEvent(kind: "whole", n: beats.count, why: "the skeleton could not lay the reel out: code laid out \(beats.count) beats"))
        var done: [(job: LineJob, text: String)] = []
        var said: [Int: String] = [:]
        for (i, b) in beats.enumerated() {
            guard let job = WholePlan.job(b, n: i + 1, brief: brief, story: story, joke: joke) else { continue }
            let (text, _, _) = await write(job, earlier: done, brief: brief)
            done.append((job, text)); said[i] = text
        }
        let spine = beats.filter { $0.kind != nil }.map(\.item).reduce(into: [String]()) { if !$0.contains($1) { $0.append($1) } }
        let out: [JSONValue] = beats.enumerated().map { i, b in
            let link = i < 2 ? "" : b.role == "turn" ? "but" : "therefore"
            return ["role": .string(b.role), "link": .string(link), "who": "", "sfx": .array([]),
                    "say": .string(silent ? "" : said[i] ?? ""), "text": .string(silent ? said[i] ?? "" : ""), "hold": .number(b.hold),
                    "shots": .array([["item": .string(b.item), "start": .number(b.start)]])]
        }
        let plan: JSONValue = ["premise": .string(story), "spine": .array(spine.map { .string($0) }), "sub": .string(sub),
                               "title": .string(bank.title(done.map(\.job), brief: brief)), "beats": .array(out), "end_card": ""]
        return WriterAnswer(text: Answer.json(plan), model: drafter.variant)
    }
}
