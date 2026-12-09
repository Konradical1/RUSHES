import Foundation
import ReelCore

// The engine's lint (lib/ai.mjs lint, lib/skeleton.mjs slips), the part that judges one line's words, run on the device before a line
// is handed back, so a small model's line is retried or replaced before the engine sees it. The patterns are the engine's own, copied;
// the engine's lint still runs on the whole plan afterwards (story() and its patch). Stricter than lint where it costs nothing: a soft
// rule (once a reel) counts here from the first time, and anything worn is out.
// Plus what lint cannot know: a noun the facts do not have (small models invent them), a name, the kind's own form.

enum Checks {
    // lib/ai.mjs SLOP: [what, pattern, what to do instead]
    static let slop: [(String, String, String)] = [
        ("a simile", #"\b(?<!would |['’]d )like an?\b|\bas (?:if|though)\b"#, "Say the plain fact instead"),
        ("a lazy extreme", #"\b(?:nobody|no one|everyone|everybody)\b"#, "Say who, or cut it"),
        ("a list of what is not there", #"(?:^|[.!?]\s+)no \w+(?: \w+){0,3}(?: either)?[.!?]\s+no \w+(?: \w+){0,3}(?: either)?[.!?]"#, "Say what is there"),
        ("a \"not this, it is that\" contrast", #"\b(?:not|never|\w+n['’]t)\b[^.!?;]{0,30}[.,;]\s*(?:it|this|that|they)(?:['’]s|['’]re| is| was| were| are)\b"#, "Say what it is, once"),
        ("a dash in the middle of a line", #"[—–](?!\s*$)| - "#, "Use a full stop or a comma"),
        ("a thing given a human job", #"\b(?:negotiat\w*|audit(?!ion)\w*|summon\w*|hypnoti\w*|ritual\w*|consult\w*|ceremon\w*|interview\w*|wisdom)\b"#, "Say plainly what the person does"),
        ("a stock line", #"\b(?:no regrets|no notes|no further questions|has seen things|did its best|would do it again|understood the assignment|main character|plot twist|core memory|vibes|iconic|in its natural habitat|the cycle continues|were harmed|bold choice|tensions? rises?|experts? (?:call|say)|little did|in this business|twenty years|seen worse|caught on camera|remains open|about to happen|guest list|audience of one|fully committed|the plot thickens|the \w+ incident|nobody (?:voted|asked|knew|knows|blinks|objects)|[\w-]*hogging)\b"#, "Write something only this picture could carry"),
        ("a claim about how much of the roll it was", #"\b(?:mostly|nothing but|non-?stop|constantly|the whole (?:day|week|night|time)|all (?:day|week|night) long)\b"#, "Say what happens in the pictures"),
        ("a line about the camera", #"\b(?:lens(?:es)?|cameras?(?!\s+roll)|cameraman|selfies?)\b"#, "Say what they are doing in front of it"),
        ("a word for the bleep", #"(?<!\[)\b(?:bleep(?:ed|ing|s)?|censor(?:ed|ing|ship)?)\b"#, "Never say it"),
    ]
    static let list3 = #"\b[\w'-]+(?: [\w'-]+){0,2}, [\w'-]+(?: [\w'-]+){0,2}, (?:and |or )?[\w'-]+"#
    static let days = #"(sun|mon|tues?|wed(nes)?|thu(rs?)?|fri|sat(ur)?)day\b"#
    static let hourWord = "(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|noon|midnight)"
    static let stamped = #"\b(?:"# + days + #",? )?(?:(?:at|about|around) )?(?:\d{1,2}|"# + hourWord + #")\s*[ap]\.?m\b|\b(?:"# + days + #",? )?(?:at|about|around) "# + hourWord + #"\b"#
    static let clock = #"(?<![:\d])\b\d{1,2}\s*[ap]\.?m\b|\b(?:noon|midnight|(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve) (?:o'clock|in the (?:morning|afternoon|evening)|at night))\b|\b"# + days
    static let clothes = #"\b(hoodies?|hood|hooded|garments?|fleece|sweaters?|jackets?|coats?|shirts?|t-shirts?|pants|trousers|jeans|shorts|outfits?|clothes|clothing|onesies?|dress|skirts?|hats?|caps?|beanies?|shoes|socks|sleeves?)\b"#
    static let body = #"(?:faces?|eyes?|eyebrows?|nose|nostrils?|cheeks?|chin|forehead|head|lips?|mouth|teeth|ears?|body|belly|tummy|legs?|arms?|hands?|feet|skin|hoodies?|hoods?|sweatshirts?|shirts?|jackets?|jumpers?|sweaters?|coats?|trousers|jeans|shoes|hats?|clothes|outfits?)"#
    static let size = #"(?:stretched|stretchy|warped|distorted|squished|squashed|bulging|swollen|bloated|melted|melting|enlarged|shrunken|giant|huge|tiny|massive|enormous|gigantic|oversized|baggy|big(?:ger|gest)?|small(?:er|est)?|little|long|fat|round|narrow|crooked|pointy|lopsided)"#
    static let notLooks = #"(?!(?:their|his|her|its|the|a|an|them|out|up|down|over|into|on|in|at|to|and|with)\b)"#
    static let looks = #"\b(?:hair(?:ed|y|cut|s)?|curly|blonde?|bald|beard(?:ed)?|shirtless|topless|naked|skinny|chubby|muscl\w*|freckl\w*|\w+-(?:eyed|faced|headed|nosed|legged|haired|lipped|cheeked|bellied)|"# + size + #"(?:[\s-]+"# + notLooks + #"[\w']+){0,2}?[\s-]+"# + body + #"|"# + body + #"\s+(?:is|are|was|were|gets?|got|goes|go|went|looks?|looked|turns?|turned|becomes?|became)\s+(?:so\s+|very\s+|all\s+|really\s+)?"# + size + #"|obes\w*)\b"#
    static let pose = #"\b(?:(?:both|one|their) )?(?:arms?|hands?|head|eyes|mouth|tongue|fists?|legs?|feet)\s+(?:\w+\s+)?(?:up|back|down|out|open|shut|closed|raised|crossed|wide|tilted|tipped)\b|\b(?:raised|crossed) (?:arms|hands|fists)\b|\b(?:raises?|lifts?|holds? up|throws? up) (?:both |one |an |their |his |her )?(?:arms?|hands?|fists?)\b|\b(?:stares?|staring|looks?|looking|gazes?) (?:straight |right )?(?:down|into|at) (?:the |a )?(?:lens|camera)\b|\bbent over\b|\bleans? (?:in )?close\b|\b(?:pull(?:s|ing|ed)?|mak(?:es?|ing)|made) (?:a |an |some |funny |silly |odd |weird )*faces?\b|\b(?:still |just |keeps? )?posing\b|\bposes? (?:for|in|at|with)\b"#
    static let counted = #"\b(?:\d+|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|a few|several|a couple of|a dozen)\s+(?:clips?|photos?|pictures?|pics?|videos?|items?|shots?|selfies?|screenshots?|takes?)\b"#
    static let clipLength = #"\b(?:\d+|[a-z]+ty(?:[- ][a-z]+)?|ten|eleven|twelve|thirteen|fourteen|fifteen|twenty)[- ]seconds?\b(?! (?:later|after|before|in))"#
    static let small: Set<String> = Set("a an the and or but of to in on at by up for with from their them they it its one two someone is are was were this that then again still just very so no not morning night afternoon evening today tonight day week am pm".split(separator: " ").map(String.init))
    static let builds = #"\b(?:still|again|another|back|same|more|once more|this time|no longer|sadly)\b"#
    static let everyday: Set<String> = {
        let w = "someone something they them their there these those that this with into from then than here have been were will would could what when where while just like over under about after before later first next last night nights morning evening afternoon today tonight days week weeks hour hours minute minutes second seconds time times thing things people person one two three four five six seven eight nine ten eleven twelve says said goes gets going getting comes came make makes made takes took still again another back same more also only even very really every each both some much many most does doing done cannot never always already almost around right left down away onto upon being having across behind between through until whole anyway okay guys what's it's that's there's don't can't won't isn't monday tuesday wednesday thursday friday saturday sunday january february march april june july august september october november december"
        return Set(w.split(separator: " ").flatMap { [String($0)] + Text.stems(String($0)) })
    }()
    /// Nouns any line may say without the notes having them.
    /// Doing words any line may use: they claim nothing about the shot.
    static let freeVerbs: Set<String> = Set("think be do go get have try talk look act make take want need know come keep let put give say tell call show hold sit stand chill post pull love".split(separator: " ").map(String.init))
    static let freeNouns: Set<String> = Set("ass boy bro day night morning evening afternoon hour time week weekend pm am today tonight thing way people someone somebody something nothing everything crew pair group whole life try round bit minute second while lot one sunday monday tuesday wednesday thursday friday saturday okay yeah thinking effort work plan plans goal job session talk word words thought challenge practice part step start record comment detail role reason choice mix idea rush track point center front warm send quote deep go shot shift".split(separator: " ").map(String.init))

    static func clockWord(_ s: String) -> Bool { Rx.test(clock, s.replacingOccurrences(of: #""[^"]*"|“[^”]*”"#, with: "", options: .regularExpression)) }
    static func quoted(_ s: String) -> String { s.replacingOccurrences(of: #""[^"]*"|“[^”]*”"#, with: "\"\"", options: .regularExpression) }
    static func chains(_ s: String) -> Int { Rx.matches(#"-ass\b"#, in: s, [.caseInsensitive]).count }

    /// What is wrong with `line` for `job`, in the engine's words (empty = fine). `earlier`: the reel's lines so far, in beat order.
    static func line(_ line: String, job: LineJob, earlier: [(job: LineJob, text: String)], brief: RollBrief) -> [String] {
        var out: [String] = []
        let s = line.trimmingCharacters(in: .whitespacesAndNewlines)
        let w = job.n == 1 ? "the hook" : job.kind == .payoff || (job.kind.isCaption && job.role == "payoff") ? "the payoff" : "beat \(job.n)"
        if s.isEmpty {
            if !job.kind.mayBeEmpty { out.append("\(w): has no line") }
            return out
        }
        let own = quoted(s)
        let words = job.quote ? Text.wordsOf(own.replacingOccurrences(of: "\"\"", with: "")) : Text.wordsOf(s)
        if words > job.cap { out.append("\(w): the line is \(words) words. \(job.cap) is the limit") }
        for (what, re, instead) in slop {
            if let m = Rx.first(re, in: own, [.caseInsensitive]) { out.append("\(w): \"\(m[0] ?? "")\" is \(what). \(instead)") }
        }
        var listed = own.replacingOccurrences(of: stamped, with: "then", options: [.regularExpression, .caseInsensitive])
        listed = listed.replacingOccurrences(of: #",(?=\s+[\w'-]+-ass\b)|(?<=-ass),"#, with: "", options: [.regularExpression, .caseInsensitive])
        listed = listed.replacingOccurrences(of: #"^(?:(?:yeah|okay|ok|so|well|oh|hey|look|listen|wait|fine|right|no|meanwhile|and|but|then|next),\s*)+"#, with: "", options: [.regularExpression, .caseInsensitive])
        if let m = Rx.first(list3, in: listed, [.caseInsensitive]) { out.append("\(w): \"\(m[0] ?? "")\" is a list of three. Keep the one that matters") }
        if own.split(whereSeparator: { ".!?".contains($0) }).filter({ $0.range(of: #"[\p{L}\p{N}]"#, options: .regularExpression) != nil }).count >= 3 { out.append("\(w): three sentences. Say it in one or two") }
        if let m = Rx.first(clothes, in: own, [.caseInsensitive]) { out.append("\(w): names \"\(m[0] ?? "")\". Never what anyone wears") }
        if let m = Rx.first(looks, in: s, [.caseInsensitive]) { out.append("\(w): mentions how someone looks (\"\(m[0] ?? "")\")") }
        // the same word twice in one line ("marker-loving-ass net-ass holding a marker")
        let mine = Text.stems(own.replacingOccurrences(of: #"-ass\b"#, with: " ", options: [.regularExpression, .caseInsensitive])
            .replacingOccurrences(of: #"(?<=\p{L})-(?=\p{L})"#, with: " ", options: .regularExpression)).filter { $0.count >= 4 && !everyday.contains($0) }
        if let x = mine.enumerated().first(where: { mine.prefix($0.offset).contains($0.element) })?.element { out.append("\(w): says \"\(x)\" twice") }
        if let m = Rx.first(#"\b(?:screen ?shots?|slides?|photos?|pictures?|videos?|clips?|footage|frames?|captions?|(?:the|this|that|in) shot|on camera)\b"#, in: own, [.caseInsensitive]) {
            out.append("\(w): talks about the \"\(m[0] ?? "")\", not what happens in it")
        }
        if let m = Rx.first(#"\b(?:no details?|cannot tell|can't tell|unknown|unclear|not visible|no info\w*|unidentified)\b"#, in: own, [.caseInsensitive]) {
            out.append("\(w): \"\(m[0] ?? "")\" is a note, not a line")
        }
        if let m = Rx.first(pose, in: own, [.caseInsensitive]) { out.append("\(w): describes a pose (\"\(m[0] ?? "")\"). Say what they are up to") }
        else if let m = Rx.first(faceWords, in: own, [.caseInsensitive]) { out.append("\(w): names \"\(m[0] ?? "")\": never a face, a pose or a gesture. Say what they are up to") }
        if Rx.test(#"\b(wait for it|watch (till|until|to) the end|nobody:)|^pov\b"#, s) { out.append("\(w): stock bait") }
        if Rx.test(#"\bc\d{2,}\b"#, s) { out.append("\(w): says an item's id") }
        if let m = Rx.first(#"\b(he|she|he's|she's|him|his|hers?|himself|herself)\b"#, in: own, [.caseInsensitive]) { out.append("\(w): says \"\(m[0] ?? "")\" about someone. Write \"they\"") }
        if job.kind.isCaption, let m = Rx.first(#"\b(you|your|yours|you're|yourself)\b"#, in: own, [.caseInsensitive]) { out.append("\(w): says \"\(m[0] ?? "")\"") }
        if let m = Rx.first(counted, in: own, [.caseInsensitive]) { out.append("\(w): \"\(m[0] ?? "")\" counts the roll's clips or pictures") }
        if Rx.test(#"\b\d[\d,.]*\s*km\b|\bkilomet(?:er|re)s?\b"#, own) { out.append("\(w): a distance in km") }
        if Rx.test(#"\b\d{1,3}(?:,\d{3})+\b|\b(?!(?:19|20)\d\d\b)\d{4,}\b"#, s, []) { out.append("\(w): says a big number digit by digit") }
        if Rx.test(#"\b\d{1,2}:\d{2}\b"#, s, []) { out.append("\(w): a time with a colon") }
        // quotes: real words of the roll only, and a quote row has one
        let real = brief.items.values.flatMap { ($0.heard ?? []).map(\.text) + ($0.said_in_chat ?? []) + [$0.visible_text ?? ""] }.map(Text.plain).joined(separator: " | ")
        let quotes = Rx.matches(#""([^"]{3,})"|“([^”]{3,})”"#, in: s)
        for q in quotes where !real.contains(Text.plain(q[1] ?? q[2] ?? "")) { out.append("\(w): quotes \"\(q[1] ?? q[2] ?? "")\" but nobody in the roll said or wrote that") }
        if job.kind == .chat && quotes.isEmpty { out.append("\(w): the flat line quotes one line of the chat whole, in quotation marks") }
        // names: a capitalised word mid-sentence that is not a day, a month or "I"
        let bare = own.replacingOccurrences(of: #"""\s*"#, with: ". ", options: .regularExpression) // a quote ends a sentence
        for m in Rx.matches(#"(?<![.!?]\s)(?<!^)\b(\p{Lu}[\p{Ll}'’]+)\b"#, in: bare) {
            let n = m[1] ?? ""
            if !Rx.test(#"^(?:I|I'm|I'll|Boy|Boyyy|Off|"# + days + #"|January|February|March|April|May|June|July|August|September|October|November|December)$"#, n) { out.append("\(w): says the name \"\(n)\". No names") }
        }
        out += clockIssues(w, s, job.facts)
        // the style's examples, never word for word
        let said = " \(Text.stems(s).joined(separator: " ")) "
        for e in brief.examples {
            let st = Text.stems(e), runs = st.count <= 7 ? [st] : (0 ... st.count - 7).map { Array(st[$0 ..< $0 + 7]) }
            if runs.contains(where: { said.contains(" \($0.joined(separator: " ")) ") }) { out.append("\(w): copies the style's example \"\(e)\""); break }
        }
        out += kindIssues(w, s, job, brief: brief)
        out += grounding(w, s, job)
        out += reelIssues(w, s, job, earlier: earlier)
        return out
    }

    /// A face, a look, a pose or a gesture as a word (Checks.pose catches the phrases).
    static let faceWords = #"\b(?:[\w]+-looking|looking-ass|faces?|eyes|mouth|tongue|lips|cheeks|grin(?:s|ning)?|smil(?:e|es|ing)|star(?:e|es|ing)|gestures?|pose[sd]?|posing|peace sign|selfies?|filter|deadpan|expression)\b"#
    /// "evening" said of a shot taken at 2 pm.
    static func partIssue(_ w: String, _ s: String, _ f: BeatFacts) -> String? {
        guard let said = Rx.first(#"\b(morning|afternoon|evening|night|tonight|midnight|noon)\b"#, in: quoted(s), [.caseInsensitive])?[1]?.lowercased() else { return nil }
        let h = f.hour.flatMap { h -> Int? in
            if h == "midnight" { return 0 }; if h == "noon" { return 12 }
            guard let m = Rx.first(#"^(\d{1,2}) ([ap])m$"#, in: h), let x = Int(m[1] ?? "") else { return nil }
            return x % 12 + (m[2] == "p" ? 12 : 0)
        }
        guard let h else { return "\(w): says \"\(said)\" but when it was taken is unknown" }
        let fits: [String: ClosedRange<Int>] = ["morning": 5 ... 11, "afternoon": 12 ... 16, "evening": 17 ... 21, "night": 0 ... 4, "tonight": 18 ... 23, "noon": 11 ... 13, "midnight": 0 ... 1]
        let ok = (fits[said]?.contains(h) ?? true) || ((said == "night" || said == "midnight") && h >= 20)
        return ok ? nil : "\(w): says \"\(said)\" but its picture was taken at \(f.hour ?? "")"
    }

    static func clockIssues(_ w: String, _ s: String, _ f: BeatFacts) -> [String] {
        var out: [String] = []
        if let x = partIssue(w, s, f) { out.append(x) }
        for m in Rx.matches(#"\b"# + days, in: s, [.caseInsensitive]) {
            if f.weekday?.prefix(3).lowercased() != (m[0] ?? "").prefix(3).lowercased() { out.append("\(w): says \"\(m[0] ?? "")\" but its picture was taken \(f.weekday ?? "at an unknown time")") }
        }
        let real = f.hour.flatMap { h -> Double? in
            if h == "midnight" { return 0 }; if h == "noon" { return 12 }
            guard let m = Rx.first(#"^(\d{1,2}) ([ap])m$"#, in: h), let x = Double(m[1] ?? "") else { return nil }
            return x.truncatingRemainder(dividingBy: 12) + (m[2] == "p" ? 12 : 0)
        }
        for m in Rx.matches(#"(?<![:\d])\b(\d{1,2})\s*([ap])\.?m\b"#, in: s, [.caseInsensitive]) {
            let said = (Double(m[1] ?? "") ?? 0).truncatingRemainder(dividingBy: 12) + ((m[2] ?? "").lowercased() == "p" ? 12 : 0)
            if real.map({ min(abs($0 - said), 24 - abs($0 - said)) > 1 }) ?? true { out.append("\(w): says \"\(m[0] ?? "")\" but its picture was taken \(f.hour ?? "at an unknown time")") }
        }
        return out
    }

    /// The kind's own form (lib/skeleton.mjs slips and the rows' jobs).
    static func kindIssues(_ w: String, _ s: String, _ job: LineJob, brief: RollBrief) -> [String] {
        var out: [String] = []
        let n = chains(s)
        switch job.kind {
        case .hook:
            if !Rx.test(#"^boy, if you don'?t get your \S+ \S+ ass\s*[—–-]$"#, s) { out.append("the hook is not \"Boy, if you don't get your <word> <word> ass—\"") }
        case .payoff:
            if !Rx.test(#"^off that\b"#, s) || n > 0 { out.append("the payoff is not \"Off that <object>\" with no chain") }
            if Text.wordsOf(s) < 3 { out.append("the payoff names nothing after \"Off that\"") }
        case .chain:
            if n != 2 { out.append("\(w): a chain of \(n): it needs exactly two \"-ass\" words") }
            if let o = job.opener, !s.lowercased().hasPrefix(o.lowercased()) { out.append("\(w): the chain opens \"\(o)\"") }
            if s.contains(",") { out.append("\(w): no commas in the chain") }
            if clockWord(s.replacingOccurrences(of: "-", with: " ")) || Rx.test(#"\b(?:in the|this|at) (?:morning|afternoon|evening|night)\b|\b(?:today|tonight)\b"#, s) { out.append("\(w): the chain never says the day or the hour") }
        case .think, .clash, .fact, .chat, .other:
            // softened: a model that would rather praise than tease (Apple's, mostly)
            if job.kind != .other, let m = Rx.first(#"\b(?:great|amazing|awesome|beautiful|lovely|impressive|talented|proud|nice job|good job|well done|keep it up|wholesome|adorable|cute|so fun|vibing)\b"#, in: s, [.caseInsensitive]) {
                out.append("\(w): \"\(m[0] ?? "")\" praises. Tease what they are doing")
            }
            if n > 0 { out.append("\(w): a chain of \(n): no \"-ass\" in this line") }
            if job.kind != .chat && job.kind != .other && s.contains(",") { out.append("\(w): no commas") }
            if job.kind == .think && !Rx.test(#"\bthinking (you|they)\b"#, s) { out.append("\(w): the line says \"thinking you\" and what they think it makes them") }
            if job.kind == .fact && !clockWord(s) && (job.facts.weekday != nil || job.facts.hour != nil) { out.append("\(w): the plain fact ends on its real day or hour") }
        case .capHook, .capSetup, .capOdd:
            if s != s.lowercased() { out.append("\(w): captions are lowercase") }
            if s.contains("!") { out.append("\(w): no exclamation marks on screen") }
            if Text.wordsOf(s) > 7 { out.append("\(w): the caption is \(Text.wordsOf(s)) words. 7 is the limit") }
            if Rx.test(#"[—–]| - "#, s) { out.append("\(w): no dash") }
            if job.kind != .capHook && clockWord(s) { out.append("\(w): never a day or an hour") }
            if let m = Rx.first(clipLength, in: s, [.caseInsensitive]) { out.append("\(w): the caption describes a clip's length (\"\(m[0] ?? "")\")") }
            if let it = brief.items[job.item], narrates(s, it) { out.append("\(w): the caption \"\(s)\" only says what is on screen. Say what the moment is about") }
        }
        return out
    }

    /// lib/ai.mjs narrates(): most of a caption's words are in its item's notes.
    static func narrates(_ text: String, _ it: BriefItem) -> Bool {
        let sized = { (x: String) in Text.stems(x).map { Rx.test("^(?:big|huge|giant|large|massive|enormous|tall|gigantic)$", $0, []) ? "big" : $0 } }
        let rest = text.replacingOccurrences(of: stamped, with: " ", options: [.regularExpression, .caseInsensitive])
            .replacingOccurrences(of: #"\b"# + days, with: " ", options: [.regularExpression, .caseInsensitive]).replacingOccurrences(of: #"\d[\d,.]*"#, with: " ", options: .regularExpression)
        let words = sized(rest).filter { !small.contains($0) }
        let notes = " " + ([it.main_subject, it.summary, it.funny_why].compactMap { $0 } + (it.details ?? []) + (it.moments ?? []).map(\.what) + (it.faces ?? []).map(\.what))
            .map { sized($0).joined(separator: " ") }.joined(separator: " ") + " "
        return words.count >= 2 && Double(words.filter { notes.contains(" \($0) ") }.count) / Double(words.count) >= 0.6
    }

    /// A noun the facts do not have is made up (the role after "thinking you" is the joke, and allowed).
    static func grounding(_ w: String, _ s: String, _ job: LineJob) -> [String] {
        let own = quoted(s).replacingOccurrences(of: #"\bthinking (?:you|they)(?:['’]re)? (?:(?:a|an|the|on|in|at|some) )?[\w-]+(?: [\w-]+)?"#, with: " ", options: [.regularExpression, .caseInsensitive])
        let known = job.facts.vocabulary.union(Text.stems(job.joke + " " + job.story))
        var out: [String] = []
        for t in Facts.nouns(own.replacingOccurrences(of: "-", with: " ")) {
            let st = Text.stems(t.word).first ?? t.lemma
            if freeNouns.contains(t.lemma) || freeNouns.contains(st) || known.contains(st) || known.contains(t.lemma) || known.contains(Text.stems(t.lemma).first ?? "") { continue }
            out.append("\(w): \"\(t.word)\" is not in this shot's notes. Use only what the facts say")
        }
        // a doing word the notes do not have is a made-up action ("waking up at 10 pm" of a keyboard clip)
        for t in Facts.tokens(own.replacingOccurrences(of: "-", with: " ")) where t.tag == .verb && t.word.lowercased().hasSuffix("ing") {
            let st = Text.stems(t.word).first ?? t.lemma
            if freeVerbs.contains(t.lemma) || freeVerbs.contains(st) || known.contains(st) || known.contains(t.lemma) || known.contains(Text.stems(t.lemma).first ?? "") { continue }
            out.append("\(w): \"\(t.word)\" is not what the notes say they do. Use only what the facts say"); break
        }
        return out
    }

    /// The content words the reel's middle lines said so far (what reelIssues would call a repeat in this line).
    static func usedWords(_ job: LineJob, earlier: [(job: LineJob, text: String)]) -> [String] {
        let middle = { (j: LineJob) in j.n > 1 && j.kind != .payoff && j.role != "payoff" }
        guard middle(job) else { return [] }
        var seen: [String] = []
        for e in earlier where middle(e.job) {
            let t = quoted(e.text).replacingOccurrences(of: #"-ass\b"#, with: " ", options: [.regularExpression, .caseInsensitive])
                .replacingOccurrences(of: #"(?<=\p{L})-(?=\p{L})"#, with: " ", options: .regularExpression)
                .replacingOccurrences(of: stamped, with: " ", options: [.regularExpression, .caseInsensitive])
            for w in Text.plain(t).split(separator: " ").map(String.init) where w.count >= 4 && !everyday.contains(Text.stems(w).first ?? w) && !everyday.contains(w)
                && !["think", "thinking", "look"].contains(w) && w.first?.isNumber == false && !seen.contains(w) { seen.append(w) }
        }
        return seen
    }

    /// What the line does to the reel around it: nothing said twice, two day-or-hour lines at most, one chain, captions start differently.
    static func reelIssues(_ w: String, _ s: String, _ job: LineJob, earlier: [(job: LineJob, text: String)]) -> [String] {
        var out: [String] = []
        let middle = { (j: LineJob) in j.n > 1 && j.kind != .payoff && j.role != "payoff" }
        let wordsIn = { (x: String) -> Set<String> in
            Set(Text.stems(quoted(x).replacingOccurrences(of: #"-ass\b"#, with: " ", options: [.regularExpression, .caseInsensitive])
                .replacingOccurrences(of: #"(?<=\p{L})-(?=\p{L})"#, with: " ", options: .regularExpression)
                .replacingOccurrences(of: stamped, with: " ", options: [.regularExpression, .caseInsensitive]))
                .filter { $0.count >= 4 && !everyday.contains($0) && !["think", "thinking", "look"].contains($0) && $0.first?.isNumber == false })
        }
        if middle(job) && !Rx.test(builds, s) {
            let mine = wordsIn(s)
            for e in earlier where middle(e.job) {
                if let x = mine.first(where: { wordsIn(e.text).contains($0) }) { out.append("\(w): \"\(x)\" comes up 2 times. Nothing is said twice in a reel"); break }
            }
        }
        if middle(job) && chains(s) >= 2 && earlier.contains(where: { middle($0.job) && chains($0.text) >= 2 }) { out.append("\(w): a second \"-ass\" chain in the reel") }
        // the same shape twice: two middle lines that open with the same two words ("Out here ...", "Out here ...")
        let open2 = { (x: String) in Text.plain(quoted(x)).split(separator: " ").prefix(2).joined(separator: " ") }
        if middle(job) && !job.kind.isCaption, Text.wordsOf(s) >= 3, let e = earlier.first(where: { middle($0.job) && open2($0.text) == open2(s) }) { out.append("\(w): opens \"\(open2(s))\" like beat \(e.job.n). Start it another way") }
        if !job.kind.isCaption && clockWord(s) && earlier.filter({ clockWord($0.text) }).count >= 2 { out.append("\(w): a third line that says a day or an hour") }
        if Rx.test(#"^(?:and )?(?:then|next)\b"#, s) && (job.n == 1 || earlier.contains { Rx.test(#"^(?:and )?(?:then|next)\b"#, $0.text) }) { out.append("\(w): starts with \"then\"") }
        if job.kind.isCaption, let first = s.split(separator: " ").first, earlier.contains(where: { $0.text.split(separator: " ").first == first }) { out.append("two captions start with \"\(first)\"") }
        // lib/ai.mjs: "a day or an hour in two lines at most" (looks.mjs: one per caption)
        if job.kind.isCaption && clockWord(s) && earlier.filter({ clockWord($0.text) }).count >= 2 { out.append("a third caption that says a day or an hour") }
        return out
    }
}
