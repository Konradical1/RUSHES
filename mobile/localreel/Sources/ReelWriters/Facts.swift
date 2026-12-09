import Foundation
import NaturalLanguage
import ReelCore

// The grounded facts of one shot, the only things a line may be built from: what they do (a verb and its object, from the notes'
// own sentences with NaturalLanguage's tagger), the kind of place (only a place word the notes say), the real day and hour, how many
// people. Clothes, poses, faces and the camera are never facts here: the engine's lint sends every one of them back.

public struct BeatFacts: Codable, Sendable, Equatable {
    /// "playing a keyboard"
    public var activity: String?
    /// "playing"
    public var verbing: String?
    /// "keyboard", "drum kit"
    public var object: String?
    /// A second thing in the shot ("cup"), and whether `object` is plural ("swings").
    public var object2: String?
    public var plural: Bool = false
    /// "gym", "car": a place word the notes say.
    public var place: String?
    /// "Monday", "10 pm", "night".
    public var weekday: String?
    public var hour: String?
    public var part: String?
    public var people: Int
    public var chat: [String]
    /// A short line someone says (not sung), word for word.
    public var heard: String?
    /// Short words in the picture, as the notes quote them.
    public var visible: String?
    /// A sound label ("laughter").
    public var sound: String?
    /// What the notes say is funny about it (funny_why), when that is not a face, a pose or the camera ("calm beat, sudden flailing finish").
    public var detail: String?
    /// The shot as the engine describes it on the row.
    public var sentence: String
    /// Stems of every word of the item's notes.
    public var vocabulary: Set<String>

    public init(activity: String? = nil, verbing: String? = nil, object: String? = nil, place: String? = nil, weekday: String? = nil, hour: String? = nil,
                part: String? = nil, people: Int = 0, chat: [String] = [], heard: String? = nil, visible: String? = nil, sound: String? = nil,
                sentence: String, vocabulary: Set<String> = []) {
        self.activity = activity; self.verbing = verbing; self.object = object; self.place = place; self.weekday = weekday; self.hour = hour
        self.part = part; self.people = people; self.chat = chat; self.heard = heard; self.visible = visible; self.sound = sound
        self.sentence = sentence; self.vocabulary = vocabulary
    }

    public init(_ it: BriefItem, shows: String?, start: Double) {
        let what = shows ?? it.moments?.first(where: { start >= ($0.t0 ?? 0) - 1.5 && start <= ($0.t1 ?? 0) })?.what ?? it.main_subject ?? ""
        self.init(sentence: Text.unclothe(what))
        let firsts = [what], rest = [it.main_subject, it.summary].compactMap { $0 } + (it.moments ?? []).map(\.what) + (it.details ?? [])
        // what this shot shows first, then the item's other notes
        // a screenshot shows a screen, never anything anyone did
        let screen = it.kind == "screenshot" || Rx.test(#"\bscreen ?shot\b"#, it.main_subject ?? "")
        let pick = screen ? nil : Facts.action(in: firsts, withObject: true) ?? Facts.action(in: rest, withObject: true) ?? Facts.action(in: firsts, withObject: false)
            ?? Facts.action(in: firsts, withObject: false, weak: true) ?? Facts.action(in: rest, withObject: false)
        activity = pick?.activity; verbing = pick?.verbing
        object = pick?.object ?? Facts.thing(in: [what] + rest)
        object2 = Facts.thing(in: [it.main_subject, it.summary].compactMap { $0 } + [what] + rest, not: object)
        plural = object.flatMap { Facts.tokens($0).last }.map { $0.word.lowercased() != $0.lemma } ?? false
        // a kind of place: the setting when the notes are sure of it, else one the notes put someone in ("in a car", "on a turf field")
        place = (it.setting_sure == true ? it.setting.flatMap { Facts.place(in: $0, anywhere: true) } : nil)
            ?? Facts.place(in: [it.main_subject, it.summary].compactMap { $0 }.joined(separator: ". "), anywhere: false)
        if let w = it.when, let m = Rx.first(#", (\w{3}), about (.+)$"#, in: w) {
            weekday = Facts.days[m[1] ?? ""]; hour = m[2]; part = hour.flatMap(Facts.part)
        }
        people = Facts.count(it.people, it.main_subject)
        chat = (it.said_in_chat ?? []).filter { !Facts.unsayable($0) }
        heard = it.heard?.first { $0.sung != true && Text.wordsOf($0.text) <= 8 && Text.wordsOf($0.text) >= 2 && !$0.text.contains("[bleep]") && !Facts.unsayable($0.text) }?.text
        visible = it.visible_text.flatMap { v in Rx.matches(#""([^"]{2,40})""#, in: v).compactMap { $0[1] }.first { Facts.readable($0) } }
        sound = it.sounds?.compactMap { Rx.first(#"^[\d.]+-[\d.]+ s (.+)$"#, in: $0)?[1] }.first { !["speech", "music", "silence"].contains($0) }
        detail = it.funny_why.flatMap(Facts.detail)
        vocabulary = Set(Text.stems(it.noteText + " " + (it.when ?? "")))
    }

    /// The facts a line may name, as a list for a model prompt.
    public var list: [String] {
        [activity.map { "what they do: \($0)" }, object.map { "the thing: \($0)" }, object2.map { "also there: \($0)" }, place.map { "the place: a \($0)" },
         weekday.map { "the day: \($0)" }, hour.map { "the hour: \($0)" }, part.map { "part of the day: \($0)" }, people > 1 ? "people in it: \(people)" : nil,
         detail.map { "what is funny: \($0)" }, sound.map { "a sound: \($0)" }, heard.map { "someone says: \"\($0)\"" }, visible.map { "words in the picture: \"\($0)\"" }].compactMap { $0 }
    }
}

enum Facts {
    static let days = ["Sun": "Sunday", "Mon": "Monday", "Tue": "Tuesday", "Wed": "Wednesday", "Thu": "Thursday", "Fri": "Friday", "Sat": "Saturday"]

    // Verbs that are a pose, a look or the camera (lint POSE, "a line about the camera"), or say nothing.
    static let badVerbs: Set<String> = Set("""
    look stare gaze glance watch pose smile grin film record tip tilt turn lean raise lift press pull stick puff purse open close shut swing move keep \
    start be have wear seem appear show face frame cover reach bring hang go get come do make take blur shake point squint scrunch frown pout wink \
    nod blink tuck rest fill follow pan zoom cut end begin continue stay remain let use see hear say talk speak happen occur try want need \
    like love feel think know become include contain seem sound ask tell give put set place lay hang lie stroke rub lick suck blow spank \
    touch grab squeeze kiss hump bend spread will would can could shall should may might must leave wedge crop bow
    """.split(whereSeparator: { $0 == " " || $0 == "\n" }).map(String.init))
    // Plain doing words used only when nothing better is there.
    static let weakVerbs: Set<String> = ["sit", "stand", "walk", "lie", "wait", "ride", "hold"]
    // Never the thing a line is about: the camera, a body, clothes, people, parts of the picture.
    static let badNouns: Set<String> = Set("""
    camera lens phone selfie face head eye mouth lip cheek hand arm finger fist tongue chin nose ear body hair shoulder leg foot feet knee teeth \
    person people someone friend view picture frame shot clip edge side top bottom front back moment expression look way time thing one other bit \
    background light glow haze effect graphic caption text label screen image photo video gesture sign stud earring backpack strap \
    hoodie hood jacket coat shirt t-shirt top pant trouser jean short sock shoe hat cap beanie sleeve clothe outfit dress skirt sweater fleece \
    film footage recording video room area spot place angle close-up closeup view something nothing anything everything stuff \
    chest neck stomach belly back shoulder knee elbow wrist thumb lap mirror reflection caption gesture pose \
    pink red blue green black white grey gray yellow orange purple brown dark sweatshirt jumper vest glove scarf uniform apron \
    ceiling wall floor ground sky row line space foreground middle distance edge corner brim quarter half rest lot number shape \
    blur swing sweep tilt pan zoom glance stare grin smile deadpan expression lit capture case drawstring window door logo print letter \
    graphic filter sticker handle username slide screenshot chat message app post status bar counter bubble pattern design right left \
    s second minute end start run stride lunge motion movement speed mid music sound noise speech humming silence turn kind sort \
    self lip lips tongue wave hood bonnet earring chain pendant necklace mask glasses sunglasses headphone close gold silver colour color \
    shorts pants jeans trousers sweatpants sandal sandals slide slides sock socks shoe shoes sneaker sneakers boot boots waistband garment \
    clothing tee tshirt sleeve centre center script media figure figures gap item items object objects dot dots pom word words text part forearm forward
    """.split(whereSeparator: { $0 == " " || $0 == "\n" }).map(String.init))
    // Doing words the tagger often reads as nouns ("shoots", "sleeps", "hops"): a verb when a person word comes right before it.
    static let doing: Set<String> = Set("""
    play shoot catch throw kick bounce dribble dunk eat drink sip sing dance hop jump run walk ride drive cook stir bake sleep nap read \
    write draw paint swim skate climb laugh hug carry push lift hit strum type study chase fall slide spin skip race practise practice \
    tap clap cheer yell shout scream sweep mop wash clean fold build stack pour cut chop slice open lick bite chew sniff pet feed
    """.split(whereSeparator: { $0 == " " || $0 == "\n" }).map(String.init))
    /// "shoots" -> "shoot", "catches" -> "catch", "hops" -> "hop".
    static func base(_ w: String) -> String {
        let w = w.lowercased()
        if w.hasSuffix("ies") && w.count > 4 { return String(w.dropLast(3)) + "y" }
        for s in ["ches", "shes", "sses", "xes", "zes"] where w.hasSuffix(s) { return String(w.dropLast(2)) }
        if w.hasSuffix("s") && !w.hasSuffix("ss") && w.count > 3 { return String(w.dropLast()) }
        return w
    }
    /// The notes' words without what no line may use or a tagger trips on: seconds ("at 8.3 s"), brackets, "lit-up", clothes.
    static func clean(_ s: String) -> String {
        var t = Text.unclothe(s).replacingOccurrences(of: #"\b(?:cannot|can't) tell\b[^.;,]*"#, with: "", options: [.regularExpression, .caseInsensitive])
        t = t.replacingOccurrences(of: #"\([^)]*\)|"[^"]*"|“[^”]*”"#, with: "", options: .regularExpression)
        t = t.replacingOccurrences(of: #"\b(?:at|around|from|until|by|after|before|in)?\s*(?:about\s+)?\d+(?:\.\d+)?\s*(?:-\s*\d+(?:\.\d+)?\s*)?s\b"#, with: "", options: .regularExpression)
        t = t.replacingOccurrences(of: #"\b([\w]+)-(?:up|style|looking|covered|filled|shaped|sized|coloured|colored|print|patterned|topped)\b"#, with: "$1", options: [.regularExpression, .caseInsensitive])
        return t.replacingOccurrences(of: #"\s{2,}"#, with: " ", options: .regularExpression)
    }
    static func swears(_ s: String) -> Bool {
        Rx.test(#"\b(?:shit\w*|fuck\w*|bitch\w*|nigg\w*|cunt|dick\w*|puss\w*|whore|slut\w*|fag\w*|retard\w*|hoe|hoes|tf|wtf|stfu)\b"#, s)
    }
    /// Words a line may never quote: a swear, a slur, a name.
    static func unsayable(_ s: String) -> Bool {
        swears(s) || Rx.matches(#"(?<![.!?]\s)(?<!^)\b\p{Lu}\p{Ll}+\b"#, in: s).contains { m in !Rx.test(#"^(?:I|I'm|I'll|I've|OK|Okay)$"#, m[0] ?? "", []) }
    }
    /// Words in a picture worth quoting: a phrase in plain words (not a brand, a team, a clock or a cut-off).
    static func readable(_ s: String) -> Bool {
        let words = Text.plain(s).split(separator: " ").map(String.init)
        guard !words.isEmpty, !swears(s), !Rx.test(#"\.\.\.|…|#|\d:\d|@|\b(?:school|college|university|state|high|club|inc|ltd)\b"#, s),
              !Rx.test(#"\b(?:send a chat|type a message|reply|follow|subscribe|posts|likes|comments|swipe|tap to)\b"#, s),
              !["the", "of", "to", "a", "an", "and", "for", "at"].contains(words.last!) else { return false }
        return words.contains { Checks.everyday.contains($0) || ["uh", "uhh", "uhhh", "ok", "happy", "birthday", "bday", "how", "why", "what", "no", "yes", "you", "me", "my", "we", "lol", "omg", "bro", "is", "the", "a"].contains($0) }
    }
    /// funny_why as a detail a line may use: not when it is about a face, a pose, the camera or nothing.
    static func detail(_ why: String) -> String? {
        let w = why.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !w.isEmpty, !Rx.test(#"^(?:nothing much|cannot tell|none|n/a)"#, w),
              !Rx.test(#"\b(?:face|faces|faced|deadpan|stare|staring|grin|grinning|smile|smiling|lips?|mouth|tongue|cheeks?|eyes?|head|pose[sd]?|posing|selfie|camera|lens|filter|angle|close-up|blur\w*|look\w*|coy|scrunch\w*)\b"#, w),
              Rx.first(Checks.looks, in: w, [.caseInsensitive]) == nil else { return nil }
        return w
    }
    // Kinds of place a line may name (only when the notes say the word).
    static let places = """
    gym,court,field,park,car,bus,train,plane,kitchen,bathroom,bedroom,living room,garage,classroom,school,office,store,shop,restaurant,cafe,\
    bar,beach,pool,street,road,parking lot,driveway,yard,garden,backyard,basement,attic,hallway,library,church,studio,stage,arena,stadium,mall,\
    cinema,theater,hotel,airport,station,forest,woods,lake,river,mountain,trail,track,rink,alley,porch,balcony,rooftop,roof,dorm,locker room,\
    bakery,diner,van,truck,barn,farm,campsite,tent,bridge,subway,elevator,stairs,stairwell,lobby,hospital,skatepark,playground,church
    """.split(separator: ",").map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }

    struct Action { var activity: String; var verbing: String; var object: String? }
    static let people: Set<String> = Set("person people someone somebody they them who friend friends man men woman women boy boys girl girls kid kids child children guy guys teen teens player players one group crowd everyone person's themselves themself".split(separator: " ").map(String.init))

    /// Prepositions an activity may keep ("sitting in a car", "eating from cups" is left out: "from" reads badly).
    static let preps: Set<String> = ["on", "onto", "at", "with", "into", "across", "over", "around", "through", "in", "under"]

    /// Whether the noun or pronoun at `k` is the one doing what comes after it: not inside "on the court", "with a spoon".
    static func subject(_ toks: [Token], before i: Int) -> Token? {
        var k = i - 1
        while k >= 0 {
            let t = toks[k]
            if t.tag == .noun || t.tag == .pronoun {
                var j = k - 1
                while j >= 0, [.determiner, .adjective, .noun, .number].contains(toks[j].tag) { j -= 1 }
                if j >= 0, toks[j].tag == .preposition {
                    if k == i - 1 && toks[j].word.lowercased() == "with" { return t } // "with music playing": the music plays
                    k = j - 1; continue
                }
                return t
            }
            k -= 1
        }
        return nil
    }
    /// A word the tagger called a noun that is a doing word ("shakes", "stands", "talks", "walking") or has a digit in it.
    static func verbish(_ t: Token) -> Bool {
        let w = t.word.lowercased(), verbs = doing.union(badVerbs).union(weakVerbs)
        if w.rangeOfCharacter(from: .decimalDigits) != nil { return true }
        if w.hasSuffix("s") && !w.hasSuffix("ss") && verbs.contains(base(w)) && !doing.contains(w) { return !["drums", "keys", "cards", "weights", "games", "swings"].contains(w) }
        if w.hasSuffix("ing"), w.count > 5 { let stem = String(w.dropLast(3)); return verbs.contains(stem) || verbs.contains(stem + "e") || (stem.count > 3 && stem.last == stem.dropLast().last && verbs.contains(String(stem.dropLast()))) }
        return false
    }
    static func isPerson(_ t: Token) -> Bool { people.contains(t.lemma) || people.contains(t.word.lowercased()) }

    /// The first verb (not a pose, look or camera verb) with the noun it acts on, in the order the texts are given.
    static func action(in texts: [String], withObject: Bool, weak: Bool = false) -> Action? {
        for raw in texts {
            let toks = tokens(clean(raw))
            for (i, t) in toks.enumerated() where t.word.count >= 3 {
                // a verb, or a doing word the tagger took for a noun right after a person ("person sleeps", "and shoots")
                let lemma: String, low = t.word.lowercased()
                if t.tag == .verb { lemma = t.lemma }
                else if t.tag == .noun, doing.contains(base(low)), low.hasSuffix("s"), i > 0, isPerson(toks[i - 1])
                            || ["and", "then", "who", "they"].contains(toks[i - 1].word.lowercased()) || (toks[i - 1].tag == .noun && subject(toks, before: i).map(isPerson) == true) { lemma = base(low) }
                else { continue }
                // what they do now: "folded", "wedged" describe a thing; "caught leaning" is someone else's doing
                if badVerbs.contains(lemma) || (low.hasSuffix("ed") && t.tag == .verb) || (i + 1 < toks.count && toks[i + 1].tag == .verb && toks[i + 1].word.lowercased().hasSuffix("ing")) { continue }
                if withObject && weakVerbs.contains(lemma) && lemma != "hold" { continue }
                // the person does it: the subject before the verb is a person, or there is none
                if let subj = subject(toks, before: i), !isPerson(subj) { continue }
                var j = i + 1, det: String?, prep: String?
                while j < toks.count, [.particle, .adverb].contains(toks[j].tag) { j += 1 }
                if j < toks.count, toks[j].tag == .preposition, preps.contains(toks[j].word.lowercased()) { prep = toks[j].word.lowercased(); j += 1 }
                if j < toks.count, toks[j].tag == .determiner || toks[j].tag == .number || ["their", "his", "her"].contains(toks[j].word.lowercased()) { det = toks[j].word.lowercased(); j += 1 }
                while j < toks.count, toks[j].tag == .adjective { j += 1 }
                var nouns: [Token] = []
                while j < toks.count, toks[j].tag == .noun, !verbish(toks[j]) { nouns.append(toks[j]); j += 1 }
                // "a straw close to the lens": the run ends on its last good noun
                while let l = nouns.last, badNouns.contains(l.lemma) || badNouns.contains(l.word.lowercased()) || isPerson(l) || l.word.count < 3 { nouns.removeLast(); if nouns.isEmpty { break } }
                let good = !nouns.isEmpty
                let gerund = Text.gerund(lemma)
                if good {
                    let obj = nouns.suffix(2).filter { !badNouns.contains($0.lemma) }.map { $0.word.lowercased() }.joined(separator: " ")
                    let plural = nouns.last!.word.lowercased() != nouns.last!.lemma
                    let d = ["a", "an", "the"].contains(det ?? "") ? det! + " " : (plural ? "" : "the ")
                    return Action(activity: "\(gerund) \(prep.map { $0 + " " } ?? "")\(d)\(obj)", verbing: gerund, object: obj)
                }
                // nothing it acts on, or only a word no line uses after "with" or "toward": the doing word alone ("singing")
                if !withObject && (j == i + 1 || prep != nil || !toks[i + 1 ..< min(j, toks.count)].contains { $0.tag == .noun }) && (weak || !weakVerbs.contains(lemma)) {
                    let particle = i + 1 < toks.count && ["around", "about", "up", "out", "off", "away", "along"].contains(toks[i + 1].word.lowercased()) ? " " + toks[i + 1].word.lowercased() : ""
                    return Action(activity: gerund + particle, verbing: gerund, object: nil)
                }
            }
        }
        return nil
    }

    /// The first good noun of the texts (the thing the shot is of), for a shot with no verb on it.
    static func thing(in texts: [String], not other: String? = nil) -> String? {
        // a noun with a determiner, a number, a possessive or an adjective before its run first (the tagger calls "leans" a noun)
        thing(in: texts, not: other, marked: true) ?? thing(in: texts, not: other, marked: false)
    }
    static func thing(in texts: [String], not other: String?, marked: Bool) -> String? {
        let skip = Set((other ?? "").lowercased().split(separator: " ").map(String.init))
        let ok = { (t: Token) in t.tag == .noun && t.word.count >= 3 && !verbish(t) && !badNouns.contains(t.lemma) && !badNouns.contains(t.word.lowercased()) && !places.contains(t.lemma)
            && !isPerson(t) && !skip.contains(t.word.lowercased()) && !skip.contains(t.lemma) }
        for raw in texts {
            let toks = tokens(clean(raw))
            for (i, t) in toks.enumerated() where ok(t) {
                if i > 0 && isPerson(toks[i - 1]) { continue } // "person sleeps": a verb
                if i > 0, t.word.first?.isUppercase == true { continue } // a name or a brand
                if i + 1 < toks.count && toks[i + 1].tag == .noun { continue } // the head of a compound is its last noun
                let prev = i > 0 && toks[i - 1].tag == .noun && ok(toks[i - 1]) ? toks[i - 1].word.lowercased() + " " : ""
                if marked {
                    var j = i - 1
                    while j >= 0 && toks[j].tag == .noun { j -= 1 }
                    guard j >= 0, [.determiner, .number, .adjective, .pronoun].contains(toks[j].tag) else { continue }
                }
                return prev + t.word.lowercased()
            }
        }
        return nil
    }

    /// A kind of place the text names: `anywhere` (a setting), else only where someone is ("in a car", "on a turf field", "at the gym").
    static func place(in text: String, anywhere: Bool = true) -> String? {
        let low = text.lowercased()
        let spans: [String] = anywhere ? [low] : Rx.matches(#"\b(?:in|at|on|inside|into|onto|across|outside|by|around)\s+((?:[\w-]+\s+){0,3}[\w-]+)"#, in: low).compactMap { $0[1] }
        for span in spans {
            // the head of the phrase: the place word that ends last ("a high school gym" is a gym)
            let hits = places.compactMap { p in span.range(of: "\\b\(p)s?\\b", options: .regularExpression).map { (p, $0.upperBound) } }
            if let best = hits.max(by: { $0.1 < $1.1 || ($0.1 == $1.1 && $0.0.count < $1.0.count) }) { return best.0 }
        }
        return nil
    }

    static func part(_ hour: String) -> String? {
        if hour == "midnight" { return "night" }
        if hour == "noon" { return "afternoon" }
        guard let m = Rx.first(#"^(\d{1,2}) ([ap])m$"#, in: hour), let h12 = Int(m[1] ?? "") else { return nil }
        let h = h12 % 12 + (m[2] == "p" ? 12 : 0)
        return h >= 5 && h < 12 ? "morning" : h < 17 && h >= 12 ? "afternoon" : h < 21 && h >= 17 ? "evening" : "night"
    }

    static let numbers = ["one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10, "a few": 3, "several": 4]
    static func count(_ people: String?, _ subject: String?) -> Int {
        let p = (people ?? "").lowercased()
        if p.hasPrefix("none") { return 0 }
        if let d = Int(Rx.first(#"^(?:about |around )?(\d+)\b"#, in: p)?[1] ?? "") ?? Int(Rx.first(#"\b(\d+) (?:people|persons|friends|kids|players)\b"#, in: p + " " + (subject ?? "").lowercased())?[1] ?? "") { return d }
        for s in [p, (subject ?? "").lowercased()] {
            for (w, n) in numbers where s.range(of: "\\b\(w) (people|persons|friends)\\b", options: .regularExpression) != nil { return n }
        }
        return (subject ?? "").lowercased().range(of: #"\bperson\b|\bsomeone\b|\bthey\b"#, options: .regularExpression) != nil ? 1 : 0
    }

    struct Token { var word: String; var tag: NLTag?; var lemma: String }
    static func tokens(_ s: String) -> [Token] {
        let t = NLTagger(tagSchemes: [.lexicalClass, .lemma])
        t.string = s
        var out: [Token] = []
        t.enumerateTags(in: s.startIndex ..< s.endIndex, unit: .word, scheme: .lexicalClass, options: [.omitWhitespace, .omitPunctuation]) { tag, r in
            let word = String(s[r])
            out.append(Token(word: word, tag: tag, lemma: (t.tag(at: r.lowerBound, unit: .word, scheme: .lemma).0?.rawValue ?? word).lowercased()))
            return true
        }
        return out
    }

    /// The nouns of a line (for the grounding check).
    static func nouns(_ s: String) -> [Token] { tokens(s).filter { $0.tag == .noun } }
}

// MARK: - Text helpers (the engine's own: lib/ai.mjs plain, stems, wordsOf)

public enum Text {
    /// lib/ai.mjs plain(): lowercase, no apostrophes, only letters and digits.
    public static func plain(_ s: String) -> String {
        s.lowercased().replacingOccurrences(of: "[’']", with: "", options: .regularExpression)
            .replacingOccurrences(of: #"[^\p{L}\p{N}]+"#, with: " ", options: .regularExpression).trimmingCharacters(in: .whitespaces)
    }
    /// lib/ai.mjs stems(): "declares" and "declaring" meet.
    public static func stems(_ s: String) -> [String] {
        plain(s).split(separator: " ").map { w in w.count > 4 ? String(w).replacingOccurrences(of: "(ing|ed|es|s)$", with: "", options: .regularExpression) : String(w) }
    }
    /// lib/ai.mjs wordsOf(): a lone dash or colon is not a word.
    public static func wordsOf(_ s: String) -> Int { s.split(separator: " ").filter { $0.range(of: #"[\p{L}\p{N}]"#, options: .regularExpression) != nil }.count }
    public static func capped(_ s: String, _ n: Int) -> String {
        s.split(separator: " ").prefix(n).joined(separator: " ").trimmingCharacters(in: CharacterSet(charactersIn: " ,;"))
    }
    /// Clothes out of a sentence ("a person in a grey hoodie plays" -> "a person plays"): lint sends back anything worn.
    static func unclothe(_ s: String) -> String {
        s.replacingOccurrences(of: #"\b(?:in|wearing|with)\s+(?:an?|the|their|some)?\s*(?:[\w-]+\s+){0,3}?(?:hoodies?|hood|jackets?|coats?|shirts?|t-shirts?|sweatshirts?|sweatpants|tops?|pants|trousers|jeans|shorts|sweaters?|jumpers?|fleece|hats?|caps?|beanies?|bonnets?|dress|skirts?|outfits?|clothes|sandals|sneakers|shoes)\b(?:\s+with\s+[^,.]+)?"#,
                                 with: "", options: [.regularExpression, .caseInsensitive])
            .replacingOccurrences(of: "  +", with: " ", options: .regularExpression)
    }
    /// "play" -> "playing", "make" -> "making", "tie" -> "tying", "stir" -> "stirring".
    static func gerund(_ v: String) -> String {
        if v.hasSuffix("ie") { return String(v.dropLast(2)) + "ying" }
        if v.hasSuffix("e") && !v.hasSuffix("ee") && !v.hasSuffix("ye") && !v.hasSuffix("oe") && v.count > 2 { return String(v.dropLast()) + "ing" }
        let vowels = "aeiou", c = Array(v)
        let groups = v.split(whereSeparator: { !vowels.contains($0) }).count
        if c.count >= 3, groups == 1, !vowels.contains(c[c.count - 1]), vowels.contains(c[c.count - 2]), !vowels.contains(c[c.count - 3]), !"wxy".contains(c[c.count - 1]) {
            return v + String(c[c.count - 1]) + "ing"
        }
        return v + "ing"
    }
}

/// FNV-1a, 64 bit: the bank's seeded picks (stable across runs and devices, unlike Hasher).
func fnv(_ s: String) -> UInt64 {
    var h: UInt64 = 0xcbf29ce484222325
    for b in s.utf8 { h = (h ^ UInt64(b)) &* 0x100000001b3 }
    return h
}

/// Regex in one line: capture groups of each match (nil for a group that did not take part).
enum Rx {
    struct Match { var range: Range<String.Index>; var groups: [String?]; subscript(i: Int) -> String? { i < groups.count ? groups[i] : nil } }
    private static var cache: [String: NSRegularExpression] = [:]
    private static let lock = NSLock()
    static func re(_ p: String, _ opts: NSRegularExpression.Options = []) -> NSRegularExpression {
        lock.lock(); defer { lock.unlock() }
        let key = "\(opts.rawValue)|\(p)"
        if let r = cache[key] { return r }
        let r = try! NSRegularExpression(pattern: p, options: opts)
        cache[key] = r
        return r
    }
    static func matches(_ p: String, in s: String, _ opts: NSRegularExpression.Options = []) -> [Match] {
        re(p, opts).matches(in: s, range: NSRange(s.startIndex..., in: s)).compactMap { m in
            guard let r = Range(m.range, in: s) else { return nil }
            return Match(range: r, groups: (0 ..< m.numberOfRanges).map { Range(m.range(at: $0), in: s).map { String(s[$0]) } })
        }
    }
    static func first(_ p: String, in s: String, _ opts: NSRegularExpression.Options = []) -> Match? { matches(p, in: s, opts).first }
    static func test(_ p: String, _ s: String, _ opts: NSRegularExpression.Options = [.caseInsensitive]) -> Bool {
        re(p, opts).firstMatch(in: s, range: NSRange(s.startIndex..., in: s)) != nil
    }
}
