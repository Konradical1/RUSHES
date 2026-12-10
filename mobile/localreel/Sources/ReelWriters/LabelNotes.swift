import Foundation
import NaturalLanguage
import ReelCore

// NOTES WITHOUT A PICTURE MODEL: Desc v7 notes from what the phone's senses know (scene labels, faces, sounds, words heard, text read),
// honest about the rest ("cannot tell"). Then, when a text model is at hand, one grounded pass turns the facts into short "what happens"
// phrases: the model may only rephrase the given facts, every noun and verb of its phrase is checked against them, and a phrase with
// anything else is dropped (the label phrase stays).

/// A text model a grounded pass can use (AppleWriter, LlamaWriter).
public protocol PhraseModel {
    func complete(system: String, examples: [(String, String)], user: String, maxTokens: Int, seed: UInt64) async throws -> Draft
}

public struct LabelNotes: NotesMaking {
    public var name: String { phrasing == nil ? "labels" : "labels+phrasing" }
    public var phrasing: PhraseModel?
    public init(phrasing: PhraseModel? = nil) { self.phrasing = phrasing }

    public func notes(for item: SensedItem, workspace: Workspace) async throws -> Notes {
        var n = Self.facts(item)
        if let phrasing { n = await Self.phrase(n, item: item, with: phrasing) }
        return n
    }

    // Labels that say nothing about what the shot is of.
    static let vague: Set<String> = Set("""
    people adult child baby teen person structure material textile clothing indoor outdoor interior_room room wall ceiling floor wood \
    furniture light lighting dark night sky document screenshot text printed_page paper machine equipment electronics consumer_electronics \
    portrait selfie face headgear hat jacket shirt shoe footwear jeans sunglasses eyeglasses hair blue red green black white color pattern \
    art illustration graphics cartoon blurry decoration \
    music musical_instrument string_instrument wind_instrument keyboard_instrument percussion_instrument animal mammal feline canine \
    adult_cat adult_dog wood_processed housewares \
    land land_vehicle vehicle conveyance recreation sport sports cloudy sky_clear cloud fog haze sunset_sunrise blue_sky natural_light \
    plant foliage grass_land outdoor_vegetation shrub ground road_other path sign banner polka_dots stripes plaid tartan liquid \
    tableware utensil container consumer_good kitchenware cookware appliance device gadget accessory jewelry \
    entertainment performance game toy kitchen_counter \
    door window ballgames games building raw_glass wood_natural cord tool office_supplies interior_shop water water_body
    """.split(whereSeparator: { $0 == " " || $0 == "\n" }).map(String.init))
    // Verbs a phrase may use for what a label or a sound shows (nothing else is "known").
    static let verbsFor: [String: [String]] = [
        "drum": ["play", "hit", "drum"], "cymbal": ["play", "hit"], "guitar": ["play", "strum"], "piano": ["play"], "keyboard": ["play"],
        "musical_instrument": ["play"], "microphone": ["sing", "hold"], "ball": ["throw", "hold", "bounce"], "basketball": ["throw", "shoot", "bounce"],
        "soccer": ["kick"], "food": ["eat", "hold"], "cake": ["eat", "cut"], "dessert": ["eat"], "cup": ["drink", "hold"], "drink": ["drink"],
        "car": ["drive", "sit", "ride"], "steering_wheel": ["drive"], "dog": ["pet", "hold"], "cat": ["pet", "hold"], "book": ["read", "hold"],
        "computer": ["type", "use"], "laptop": ["type", "use"], "bicycle": ["ride"], "skateboard": ["ride"], "swimming_pool": ["swim"],
        "laughter": ["laugh"], "speech": ["talk", "say"], "singing": ["sing"], "cheering": ["cheer"], "applause": ["clap"], "dancing": ["dance"],
    ]
    static let anyVerbs: Set<String> = ["be", "is", "are", "sit", "stand", "hold", "have", "has", "wait"]

    static func labels(_ item: SensedItem) -> [SceneLabel] { (item.labels ?? []).filter { $0.conf >= 0.3 } }

    /// Vision's label as a word people say ("automobile" -> "car").
    static let plain: [String: String] = ["automobile": "car", "motor_vehicle": "car", "passenger_car": "car", "sports_car": "car", "suv": "car",
        "drum": "drum kit", "drum_kit": "drum kit", "percussion": "drum kit", "piano": "keyboard", "electric_piano": "keyboard", "synthesizer": "keyboard",
        "sport_ball": "ball", "basketball_ball": "basketball", "soccer_ball": "soccer ball", "athletic_field": "field", "sports_field": "field",
        "beverage": "drink", "hot_drink": "drink", "soft_drink": "drink", "coffee_cup": "cup", "mug": "cup", "dessert_food": "dessert", "baked_goods": "cake"]
    static func word(_ label: String) -> String { plain[label] ?? label.replacingOccurrences(of: "_", with: " ").lowercased() }

    /// The notes code can make: no model.
    public static func facts(_ item: SensedItem) -> Notes {
        var n = NotesFields()
        let labels = labels(item), dur = max(item.dur, 0.1)
        // A saved picture that is mostly words and no faces (a cropped chat, a message) reads as a screenshot, as the describer would say.
        // ponytail: a sign with two lines of words passes too; a picture model tells them apart.
        let lines = (item.text ?? []).map(\.s).filter { Text.wordsOf($0) >= 1 }
        let screen = item.origin == "screenshot" || (item.kind == "photo" && (item.faces ?? []).allSatisfy(\.boxes.isEmpty) && lines.count >= 2
            && lines.map(Text.wordsOf).reduce(0, +) >= 6 && lines.contains { Text.wordsOf($0) >= 3 })
        n.kind = screen ? "screenshot" : item.kind
        n.mirrored = item.mirrored.map { $0 ? "yes" : "no" } ?? "cannot_tell"
        // people: the most faces seen in a quarter of the sampled frames (two at least): one frame's stray face is not a second person
        let faces = Self.peopleCount(item)
        n.people_count = Double(faces)
        n.people = faces == 0 ? "none visible" : faces == 1 ? "one person" : "\(BankWriter.word(faces)) people"
        n.filming = screen ? "screen_capture" : item.lens == "front" && faces > 0 ? "selfie" : "cannot_tell"
        n.filming_evidence = item.lens.map { "\($0) camera" } ?? "cannot tell"
        // objects: the best-scored specific labels
        var best: [String: Double] = [:]
        for l in labels where !vague.contains(l.label) { best[l.label] = max(best[l.label] ?? 0, l.conf) }
        let objects = best.sorted { $0.value > $1.value }.map(\.key)
        let placeLabel = objects.first { Facts.places.contains(word($0)) || Facts.place(in: word($0)) != nil }
        let things = objects.filter { $0 != placeLabel }.prefix(3).map(word)
        let place = placeLabel.flatMap { Facts.place(in: word($0)) }
        n.setting = place.map { "a \($0)" } ?? "cannot tell"
        n.setting_sure = placeLabel.map { (best[$0] ?? 0) >= 0.7 } ?? false
        n.setting_evidence = placeLabel.map { "scene label \(word($0)) (\(String(format: "%.2f", best[$0] ?? 0)))" } ?? "no place label"
        let who = faces == 0 ? "" : faces == 1 ? "one person" : "\(BankWriter.word(faces)) people"
        // an instrument in view while music plays for most of it, with someone there: they play it (the one doing word labels can earn)
        let playing = !who.isEmpty && (item.sounds ?? []).filter { $0.label == "music" }.map { $0.t1 - $0.t0 }.reduce(0, +) >= dur * 0.3
            && (objects.first { $0 != placeLabel }.map { verbsFor[$0]?.contains("play") == true } ?? false)
        let what = things.first.map { playing ? "playing a \($0)" : "a \($0)" }
        n.main_subject = screen ? "a screenshot of a message" : [who.isEmpty ? nil : who, what].compactMap { $0 }.joined(separator: playing ? " " : " with ").nilIfEmpty ?? (place.map { "a \($0)" } ?? "cannot tell")
        let sounds = Array(Set((item.sounds ?? []).map(\.label).filter { !["speech", "silence"].contains($0) })).sorted()
        n.summary = [n.main_subject, place.map { "in a \($0)" }, sounds.isEmpty ? nil : "with \(sounds.prefix(2).joined(separator: " and ")) heard"]
            .compactMap { $0 }.joined(separator: " ")
        n.details = things.dropFirst().map { "a \($0) is in view" }
        // moments: one per stretch with the same things in view
        if item.kind == "video" {
            var moments: [MomentFields] = []
            for t in Set(labels.map(\.t)).sorted() {
                let here = labels.filter { $0.t == t && !vague.contains($0.label) && $0.label != placeLabel }.sorted { $0.conf > $1.conf }.prefix(2).map { word($0.label) }
                let s = (item.sounds ?? []).filter { $0.t0 <= t + 1 && $0.t1 >= t - 1 && $0.label != "speech" }.map(\.label).first
                let text = ([who.isEmpty ? "the picture" : who] + (here.isEmpty ? [] : ["with a \(here.joined(separator: " and a "))"]) + (s.map { ["while \($0) is heard"] } ?? [])).joined(separator: " ")
                if let last = moments.last, last.what == text { moments[moments.count - 1].t1 = min(dur, t + 1); continue }
                moments.append(MomentFields(t0: t, t1: min(dur, t + 1), what: text))
            }
            // the liveliest second starts a moment of its own, marked funny 2: the pick's payoff start (Pick) and the skeleton's lead()
            let best = Self.liveliest(item)
            if let b = best, let i = moments.firstIndex(where: { b >= $0.t0 && b < $0.t1 }) {
                var at = i
                if b - moments[i].t0 >= 0.5 { var m = moments[i]; moments[i].t1 = b; m.t0 = b; moments.insert(m, at: i + 1); at = i + 1 }
                moments[at].funny = 2
            } else if let b = best {
                moments.append(MomentFields(t0: b, t1: min(dur, b + 1), what: moments.last?.what ?? (who.isEmpty ? "the picture" : who), funny: 2))
                moments.sort { $0.t0 < $1.t0 }
            }
            n.moments = moments.map { Moment($0) }
            // marks.faces: when a face changed most (ingest.mjs expressionPeaks); marks.peak is how much, not when
            n.faces = (item.marks?.faces ?? []).map { Moment(MomentFields(t0: max(0, $0 - 0.5), t1: min(dur, $0 + 0.5), what: "the face changes sharply", funny: 1)) }
            n.best_start = best ?? 0
        } else { n.best_start = 0 }
        // words
        // what the picture says, without OCR's decoration at the ends ("• Happy Birthday!" -> "Happy Birthday!")
        let ocr = (item.text ?? []).map { $0.s.replacingOccurrences(of: #"^[^\p{L}\p{N}"']+|[^\p{L}\p{N}"'!?.)]+$"#, with: "", options: .regularExpression) }
            .filter { Text.wordsOf($0) >= 1 }
        // private names, listed as the server's describer lists them: a person's name read in the picture (NLTagger) and a chat line's
        // sender go in redact and out of the notes' own words ("a friend"); a name said in the clip goes in heard_names. The engine then
        // blurs them in a picture, makes a line that says one a hard break, and swaps what is left for "someone" (lib/cast.mjs).
        let senders = screen ? ocr.compactMap { Rx.first(Self.sender, in: $0).flatMap { $0[1] } }.filter { !Self.notSenders.contains($0.lowercased()) } : []
        let redact = Self.unique(senders + ocr.flatMap(Self.personalNames))
        n.visible_text = ocr.isEmpty ? "" : ocr.prefix(6).map { "\"\(Self.hide($0, redact))\"" }.joined(separator: " ")
        n.said_in_chat = screen ? ocr.filter { Text.wordsOf($0) >= 3 && !Rx.test(#"^\d{1,2}:\d{2}"#, $0) }.map { Self.hide(Self.dropSender($0, redact), redact) } : []
        n.heard = item.heard
        n.sounds = item.sounds
        let music = (item.sounds ?? []).filter { $0.label == "music" }.map { $0.t1 - $0.t0 }.reduce(0, +)
        let instrument = objects.contains { verbsFor[$0]?.contains("play") == true }
        n.clip_music = music < dur * 0.3 ? "none" : instrument ? "live" : "soundtrack"
        n.clip_music_why = music < dur * 0.3 ? "no music label for most of it" : instrument ? "music heard and an instrument in view" : "music heard, no instrument in view"
        // funny: only what the senses can see. face: how hard a face changed (ingest.mjs: 3 or more is a peak); action: someone playing
        // the instrument in view, a pet with someone, or a sudden move; sound: laughs, else shouts and cheers
        let laughs = (item.sounds ?? []).contains { $0.label == "laughter" }
        let shouts = (item.sounds ?? []).contains { Rx.test(#"shout|yell|scream|cheer|applause"#, $0.label) }
        let peak = item.marks?.peak ?? 0
        let pet = !who.isEmpty && labels.contains { ["cat", "dog", "kitten", "puppy"].contains($0.label) && $0.conf >= 0.4 }
        n.funny = FunnyRubric(FunnyRubricFields(face: peak >= 6 ? 2 : peak >= 3 ? 1 : 0,
                                                action: playing || pet || (item.curve?.motion.max() ?? 0) > 0.4 ? 1 : 0, staged: 0,
                                                text: ocr.isEmpty ? 0 : 1, sound: laughs ? 2 : shouts ? 1 : 0))
        n.funny_why = laughs ? "laughter heard" : playing ? "playing along to the music" : "cannot tell from labels"
        n.cannot_tell = ["what anyone is doing (scene labels only)", "who is in it", "expressions"]
        n.unreadable_text = ""; n.redact = redact; n.heard_names = Self.unique((item.heard ?? []).flatMap { Self.personalNames($0.text) })
        n.incidental = []; n.comedy = ""
        n.filter = false; n.censor = []; n.sensitive = false; n.sensitive_why = ""
        return Notes(n, extra: ["made_by": "LabelNotes"])
    }

    // MARK: - names

    /// A chat line's sender ("Jake: bro where are you", "Sam Quinn: ok"): one to three capitalised words, a colon, a space.
    static let sender = #"^(\p{Lu}[\p{L}'’.-]*(?: \p{Lu}[\p{L}'’.-]*){0,2})\s*:\s+"#
    /// Words before a colon that are nobody's name.
    static let notSenders: Set<String> = ["me", "you", "re", "fwd", "fw", "to", "from", "cc", "subject", "date", "note", "ps", "today", "yesterday", "mom", "dad", "mum"]

    /// The people's names NLTagger finds in a line. A short line alone (a chat's header, a name on a cake) has no sentence around it for
    /// the tagger, so it is read as a chat line's sender ("<line>: hey, how are you?"): of the frames tried, the one that took no place or
    /// brand for a name. ponytail: the tagger's guess; a name it does not know stays in the notes (only what is listed is caught later).
    static func personalNames(_ line: String) -> [String] {
        let framed = Text.wordsOf(line) <= 3 && line.first?.isUppercase == true
        let s = framed ? line + ": hey, how are you?" : line, end = s.index(s.startIndex, offsetBy: line.count)
        let t = NLTagger(tagSchemes: [.nameType])
        t.string = s
        var out: [String] = []
        t.enumerateTags(in: s.startIndex ..< s.endIndex, unit: .word, scheme: .nameType, options: [.omitWhitespace, .omitPunctuation, .joinNames]) { tag, r in
            if tag == .personalName, r.upperBound <= end { out.append(String(s[r])) }
            return true
        }
        return out
    }

    /// Every name in `s` (whole, any case) as "a friend", as the engine's enforce() does on the server.
    static func hide(_ s: String, _ names: [String]) -> String {
        names.sorted { $0.count > $1.count }.reduce(s) { t, n in
            t.replacingOccurrences(of: #"(?<![\p{L}\p{N}])"# + NSRegularExpression.escapedPattern(for: n) + #"(?![\p{L}\p{N}])"#, with: "a friend",
                                   options: [.regularExpression, .caseInsensitive])
        }
    }

    /// A chat line without its sender when the sender is a name ("Jake: bro where are you" -> "bro where are you"): the phone draws the
    /// lines as a thread from "a friend".
    static func dropSender(_ line: String, _ names: [String]) -> String {
        guard let m = Rx.first(sender, in: line), let who = m[1], names.contains(who) else { return line }
        return String(line[m.range.upperBound...])
    }

    static func unique(_ xs: [String]) -> [String] {
        var seen = Set<String>()
        return xs.filter { seen.insert($0).inserted }
    }

    /// The most faces seen in a quarter of the sampled frames (at least two of them); one frame alone when there is one.
    static func peopleCount(_ item: SensedItem) -> Int {
        let counts = (item.faces ?? []).map(\.boxes.count)
        guard counts.count > 1 else { return counts.first ?? 0 }
        let need = max(2, Int((Double(counts.count) / 4).rounded(.up)))
        return (0 ... (counts.max() ?? 0)).last { k in counts.filter { $0 >= k }.count >= need } ?? 0
    }

    /// A clip's liveliest second, for its best moment: the start of the 2 s window that is loudest over the clip's own middle level, a
    /// face changing sharply in it counting as 8 LU more. Not the first half second (the phone still in the hand). nil: a picture, or a clip
    /// with no sound and no face change.
    static func liveliest(_ item: SensedItem) -> Double? {
        guard item.kind == "video", let c = item.curve, !c.loud.isEmpty, c.step > 0 else { return nil }
        let heard = c.loud.filter { $0 > -70 }.sorted(), mid = heard.isEmpty ? -70 : heard[heard.count / 2]
        let faces = item.marks?.faces ?? []
        let w = max(1, Int((2 / c.step).rounded())), first = Int((0.5 / c.step).rounded(.up))
        guard c.loud.count > first else { return nil }
        let bin = { (i: Int) -> Double in
            let t = (Double(i) + 0.5) * c.step
            return (c.loud[i] > -70 ? min(1.5, max(0, (c.loud[i] - mid) / 8)) : 0) + (faces.contains { abs($0 - t) < 0.4 } ? 1 : 0)
        }
        let scores = c.loud.indices.map(bin)
        let starts = Array(first ... max(first, c.loud.count - w))
        let best = starts.max { a, b in scores[a ..< min(a + w, scores.count)].reduce(0, +) < scores[b ..< min(b + w, scores.count)].reduce(0, +) }!
        guard scores[best ..< min(best + w, scores.count)].reduce(0, +) > 0 else { return nil }
        return (Double(best) * c.step * 10).rounded() / 10
    }

    // MARK: - the grounded pass

    static let phraseSystem = """
    You rewrite a list of facts about a video moment as one short plain sentence about what happens. Use only the facts: no other \
    thing, place, action or feeling. Say "someone" for a person. Never mention clothes, faces, bodies or the camera. Reply with the sentence only.
    """
    static let phraseExamples: [(String, String)] = [
        ("Facts: one person; things in view: a skateboard; sound: none\nVerbs you may use: ride, sit, stand, hold, have", "Someone rides a skateboard."),
        ("Facts: two people; things in view: a cake, a candle; sound: singing\nVerbs you may use: eat, cut, sing, sit, stand, hold, have", "Two people sing next to a cake with a candle."),
        ("Facts: no people seen; things in view: a dog; sound: barking\nVerbs you may use: pet, hold, sit, stand, have", "A dog is there while barking is heard."),
    ]

    /// Each moment and the main subject rephrased, kept only when every noun and verb is in the facts.
    static func phrase(_ notes: Notes, item: SensedItem, with model: PhraseModel) async -> Notes {
        var n = notes
        let labels = labels(item).map(\.label), sounds = (item.sounds ?? []).map(\.label)
        let verbs = Set(anyVerbs).union((labels + sounds).flatMap { verbsFor[$0] ?? [] })
        var allowed = Set(Text.stems((labels.map(word) + sounds + ["someone", "person", "people", "one", "two", "three", "picture", "while"]).joined(separator: " ")))
        allowed.formUnion(Text.stems(n.setting ?? ""))
        func ask(_ text: String, seed: UInt64) async -> String? {
            let user = "Facts: \(text)\nVerbs you may use: \(verbs.sorted().joined(separator: ", "))"
            guard let d = try? await model.complete(system: phraseSystem, examples: phraseExamples, user: user, maxTokens: 30, seed: seed) else { return nil }
            let s = d.text.trimmingCharacters(in: .whitespacesAndNewlines)
            return grounded(s, nouns: allowed, verbs: verbs) ? s : nil
        }
        if let m = n.main_subject, m != "cannot tell", let s = await ask(m + (n.summary.map { "; \($0)" } ?? ""), seed: 1) { n.summary = s }
        if var ms = n.moments {
            for i in ms.indices.prefix(6) { if let s = await ask(ms[i].what, seed: UInt64(i + 2)) { ms[i].what = s } }
            n.moments = ms
        }
        n.extra["made_by"] = "LabelNotes+phrasing"
        return n
    }

    /// Every noun in `allowed` (by stem), every verb in `verbs` (by lemma).
    static func grounded(_ s: String, nouns: Set<String>, verbs: Set<String>) -> Bool {
        guard !s.isEmpty, Text.wordsOf(s) <= 16 else { return false }
        for t in Facts.tokens(s) {
            if t.tag == .noun, !nouns.contains(Text.stems(t.word).first ?? t.lemma), !nouns.contains(t.lemma) { return false }
            if t.tag == .verb, !verbs.contains(t.lemma) { return false }
        }
        return true
    }
}

extension String { var nilIfEmpty: String? { isEmpty ? nil : self } }
extension Array { var nilIfEmpty: [Element]? { isEmpty ? nil : self } }
