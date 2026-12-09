// NOTES WITH EYES: Gemma 4 E2B looks at 2 or 3 of the frames ReelSenses picked for an item (1 for a photo) and answers small questions,
// one per call, each held to a grammar or checked word by word; code fills everything the senses already know (LabelNotes.facts) and
// what no question here settles. The fields the describer (lib/ai.mjs DESCRIBE, Desc v7) needs eyes for: what happens and when (moments,
// one per picture), the summary and main subject, how many people, the setting, the kind of picture (a camera photo, a screenshot, a meme,
// a document), what a face does (faces), a face filter, music made in the scene, a few things in view (details), and the funny rubric's
// face, action, staged and text lines against the engine's own anchors. Text on screen stays the senses' OCR (a 2B model reading words
// at 512 px invents them). Not asked (left as LabelNotes has them): sensitive, censor, redact, mirrored.
//
// A video's pictures are each shown alone for "what happens" and the face (with three in view a 2B model mixed them up: drums next to a
// guitar on the wall became "plays a guitar"), then all together once for the rest; each set is encoded once and its questions reuse it
// (LlamaModel.look). Measured on this Mac (M5 Pro, Metal, 768 px, 5 golden rolls): 2.7 s a video (16 calls), 1.6 s a photo (12 calls),
// about 1.1 GB footprint with the projector; CPU only 12 s a video, 3.6 s a photo, 2.5 GB. Compiled with llama.cpp only.
#if canImport(llama)
import Foundation
import CoreGraphics
import ImageIO
import ReelCore

public struct GemmaEyes: NotesMaking {
    public let name = "gemma"
    public let model: LlamaWriter
    /// Long side of each picture, px. 768 (432x768: 144 tokens) reads a drum kit as drums where 512 (84 tokens) saw a guitar.
    public var side = 768
    /// Pictures per video.
    public var frames = 3
    /// Keep every raw answer in the notes' `eyes` (for the proof).
    public var keepAnswers = false
    public init(model: LlamaWriter) { self.model = model }

    /// "available", or why not.
    public var availability: String {
        guard FileManager.default.fileExists(atPath: model.model.path) else { return "no model file at \(model.model.path)" }
        guard let p = model.projector, FileManager.default.fileExists(atPath: p.path) else { return "no picture projector (mmproj-*.gguf) next to \(model.model.lastPathComponent)" }
        return "available"
    }

    public func notes(for item: SensedItem, workspace: Workspace) async throws -> Notes {
        var n = LabelNotes.facts(item)
        let picked = Self.pick(item, frames)
        let video = item.kind == "video"
        let pictures = picked.enumerated().compactMap { i, f in
            Self.picture(f.file, side: side, label: video ? "Picture \(i + 1), at \(String(format: "%.1f", f.t)) s:" : "The picture:")
        }
        guard !pictures.isEmpty else { return n }
        let faces = (item.faces ?? []).contains { !$0.boxes.isEmpty }
        let music = (item.sounds ?? []).contains { $0.label == "music" }
        let ocr = (item.text ?? []).map(\.s).filter { Text.wordsOf($0) >= 1 }
        let lead = Self.lead(item)
        let t0 = Date()
        var a: [String: String] = [:], got: [LlamaGeneration] = []
        var doingRaw: [String?] = [], faceRaw: [String?] = []
        if video {
            // each picture alone: with three in view a 2B model mixes them up (a drum kit next to a guitar became "plays a guitar")
            for p in pictures {
                let asks = [Self.doing] + (faces ? [Self.face] : [])
                let g = try await model.look([p], system: Self.system, lead: lead, asks: asks.map(\.ask))
                got += g
                doingRaw.append(g.first?.text); faceRaw.append(faces ? g.last?.text : nil)
            }
        }
        let asks = Self.asks(video: video, faces: faces, music: music, text: !ocr.isEmpty)
        let g = try await model.look(pictures, system: Self.system, lead: lead, asks: asks.map(\.ask))
        got += g
        for (k, x) in zip(asks.map(\.key), g) { a[k] = x.text }
        if !video { doingRaw = [a["doing"]] }
        let seconds = Date().timeIntervalSince(t0)

        // the kind of picture
        if !video, let k = a["kind"] {
            let kind = ["camera photo": "photo", "screenshot": "screenshot", "meme": "meme", "document": "document"][k] ?? "photo"
            if n.kind != "screenshot" || kind != "photo" { n.kind = kind } // the senses' screenshot (mostly words, no face) stands
        }
        let screen = n.kind == "screenshot"
        if screen {
            n.filming = "screen_capture"
            n.said_in_chat = ocr.filter { Text.wordsOf($0) >= 3 && !Rx.test(#"^\d{1,2}:\d{2}"#, $0) }
        } else {
            n.said_in_chat = []
            if n.filming == "screen_capture" { n.filming = "cannot_tell" }
        }
        // people
        let seen = Int(a["people"] ?? "") ?? 0
        let count = screen ? 0 : max(seen, Int(n.people_count ?? 0))
        n.people_count = Double(count)
        let doing = doingRaw.map { $0.flatMap { Self.clean(Self.unframe(Self.firstDone($0)), words: 14) }.map(Self.lowerFirst) }
        n.people = count == 0 ? "none" : "\(count == 1 ? "one person" : "\(BankWriter.word(count)) people")" + (doing.compactMap { $0 }.first.map { ": \($0)" } ?? "")
        // what happens and when: one moment per picture, merged when two pictures say the same
        let dur = max(item.dur, 0.1)
        if video {
            var ms: [MomentFields] = []
            for (f, what) in zip(picked, doing) {
                guard let what else { continue }
                if let last = ms.last, last.what == what { ms[ms.count - 1].t1 = min(dur, f.t + 1); continue }
                ms.append(MomentFields(t0: Self.r1(max(0, f.t - 1)), t1: Self.r1(min(dur, f.t + 1)), what: what))
            }
            if !ms.isEmpty { n.moments = ms.map { Moment($0) } }
        }
        // words read off a screen stay the OCR's (visible_text, said_in_chat): a sentence quoting them is dropped (names, misreadings)
        if let s = a["summary"].flatMap({ Self.clean(Self.unquote(Self.unframe($0)), words: 40) }) { n.summary = s }
        if let s = a["subject"].flatMap({ Self.clean(Self.unquote(Self.unframe($0)), words: 20) }) { n.main_subject = s }
        else if let s = n.summary, n.main_subject == "cannot tell" { n.main_subject = s }
        if let s = a["setting"].flatMap({ Self.clean($0, words: 12) }), !Rx.test(#"cannot tell|can't tell|not sure|unknown"#, s) {
            n.setting = s; n.setting_evidence = "seen in the pictures"; n.setting_sure = false
        }
        // things in view: not people, not clothes (the writer is told never to build a line on clothes)
        let things = (a["things"] ?? "").split(separator: ",").map { $0.trimmingCharacters(in: .whitespacesAndNewlines.union(.punctuationCharacters)) }
            .filter { !$0.isEmpty && Text.wordsOf($0) <= 5 && !Rx.test(#"^(?:none|nothing|cannot)|\b(?:person|people|someone|they|phone|camera|picture|text)\b"#, $0)
                && !Rx.test(Checks.clothes, $0) && !Rx.test("^" + Checks.body + "$", $0) }
            .compactMap { Self.clean($0, words: 5) }.map(Self.lowerFirst).reduce(into: [String]()) { if !$0.contains($1) { $0.append($1) } }.prefix(3)
        if !things.isEmpty { n.details = things.map { Rx.test(#"^(?:a|an|the|two|three|some)\b"#, $0) ? $0 : "a \($0)" } }
        // funny: the four lines eyes settle; sound stays the senses' own
        let score = { (k: String) in Double(Int(a[k] ?? "") ?? 0) }
        let text = ocr.isEmpty && !screen ? 0 : score("text")
        n.funny = FunnyRubric(FunnyRubricFields(face: score("face"), action: score("action"), staged: score("staged"), text: text, sound: n.funny?.sound ?? 0))
        if let w = a["why"].flatMap({ Self.clean($0, words: 5) }), !Rx.test(#"^nothing"#, w) { n.funny_why = w } else { n.funny_why = "nothing much" }
        // a face doing something, at the picture it is seen in
        if video, faces {
            let peak = item.marks?.peak
            n.faces = zip(picked, faceRaw).compactMap { f, line in
                guard let w = line.flatMap({ Self.clean($0, words: 10) }), !Rx.test(#"^(?:nothing|none|no face|cannot|not visible|n/a)"#, w) else { return nil }
                let near = peak.map { abs($0 - f.t) < 1 } ?? false
                return Moment(MomentFields(t0: Self.r1(max(0, f.t - 0.5)), t1: Self.r1(min(dur, f.t + 0.5)), what: w, funny: max(1, ((n.funny?.face ?? 0) + (near ? 1 : 0)))))
            }
        }
        if faces { n.filter = a["filter"] == "yes" }
        if music, n.clip_music != "none" {
            // the engine: "when you cannot tell live from soundtrack, write live": an instrument or singing named in any answer counts
            let named = Rx.test(#"\b(?:play\w*|sing\w*|drum\w*|guitar|piano|keyboard|violin|bass|band|speaker|concert|microphone)\b"#, ([n.main_subject, n.summary] + doing + (n.details ?? [])).compactMap { $0 }.joined(separator: " "))
            let live = a["live"] == "yes" || named
            n.clip_music = live ? "live" : "soundtrack"
            n.clip_music_why = live ? "someone plays or sings in the pictures" : "music heard, nobody plays it in the pictures"
        }
        n.best_start = video ? (n.faces?.max { ($0.funny ?? 0) < ($1.funny ?? 0) }?.t0 ?? n.moments?.first?.t0 ?? 0) : 0
        n.cannot_tell = ["what happens between the pictures", "why anyone does what they do", "who took it"]
        n.extra["made_by"] = "GemmaEyes"
        n.extra["eyes"] = ["seconds": .number((seconds * 100).rounded() / 100), "pictures": .number(Double(pictures.count)), "calls": .number(Double(got.count)),
                           "tokens_in": .number(Double(got.map(\.promptTokens).reduce(0, +))), "tokens_out": .number(Double(got.map(\.tokens).reduce(0, +)))]
        if keepAnswers { n.extra["eyes"]?["answers"] = .object(a.mapValues(JSONValue.string)) }
        return n
    }

    // MARK: - the questions

    static let system = """
    You are the eyes of a video editor. You see one item from a phone's camera roll: a photo, or pictures from a video in time order, each \
    labelled with its second. Answer the question about these pictures only, in plain words. Say only what you can see in them; if the \
    pictures do not show it, say "cannot tell". Never describe how anyone looks: no hair, face shape, skin, body, age or gender. Say \
    "a person" or "they", never he, she, man, woman, boy or girl. Never write "you".
    """

    struct Ask { var key: String; var ask: LlamaAsk }

    static func ask(_ key: String, _ q: String, grammar: String? = nil, max: Int) -> Ask {
        var o = LlamaOptions()
        o.temperature = 0; o.maxTokens = max; o.grammar = grammar
        return Ask(key: key, ask: LlamaAsk(question: q, options: o))
    }

    static let yesNo = #"root ::= "yes" | "no""#

    /// The engine's FUNNY anchors (lib/ai.mjs DESCRIBE), one line each.
    static let anchors: [(String, String)] = [
        ("face", "how much a person's FACE is the event. 0 no face, or one that only looks, talks or smiles as usual. 1 a small grin, a raised brow, a face pulled half-heartedly. 2 a clear pulled face, a tongue out, a face screwed up with effort, a stare into the lens with eyes wide open. 3 the face alone would make a viewer laugh (a frozen grimace mid-effort, a wild face right in the lens)."),
        ("action", "how much something HAPPENS. 0 nothing happens (a still of a room, a person sitting or standing). 1 something ordinary done the ordinary way (walking, eating, playing an instrument steadily). 2 something lively, skilful or slightly off (a fast drum fill, a jump, a pet climbing on someone, a shove, a wild dance). 3 a fail, a stunt, a crash, a miss or bad timing caught on camera."),
        ("staged", "how much someone PERFORMS for the camera. 0 nobody is. 1 an ordinary posed photo or a smile for the lens. 2 hamming it up (a pose held on purpose, a silly gesture at the lens, playing to a filter). 3 a whole act for the camera: a skit, a speech, a dramatic bit."),
        ("text", "how funny the WORDS in the picture are. 0 no words, or plain ones (a shop sign, a label). 1 words that set something up. 2 words that are funny next to the picture, or a chat line that is a joke. 3 the words are the whole joke."),
    ]

    /// Asked of each picture of a video alone, and of a photo with the rest.
    static let doing = ask("doing", "Say who or what is in this picture and what they do, in under twelve plain words: what their body or hands do, and the thing they use if you can see it. If nobody is in it, say what is shown.", max: 24)
    static let face = ask("face", "Does a person's face clearly do something unusual here: a pulled face, a wide grin, a tongue out, eyes squeezed shut, a gasp, a blank stare into the lens? If so, say what in under eight words, as something they do. If not, write \"nothing\".", max: 14)

    static let digit = "root ::= [0-3]"

    static func asks(video: Bool, faces: Bool, music: Bool, text: Bool) -> [Ask] {
        var out: [Ask] = []
        if !video { out.append(doing) }
        if !video { out.append(ask("kind", "Is this picture a camera photo, a screenshot of a phone or computer screen, a meme (made by someone else, with a caption or watermark), or a photo of a document or receipt? Answer with one of: camera photo, screenshot, meme, document.", grammar: #"root ::= "camera photo" | "screenshot" | "meme" | "document""#, max: 6)) }
        out.append(ask("summary", "In one sentence of under 25 words: who or what is in \(video ? "these pictures" : "this picture"), where, and doing what?", max: 40))
        out.append(ask("subject", "In one short sentence, what is this \(video ? "clip" : "picture") of: who or what the camera is pointed at\(video ? ", and the one thing that happens" : "")?", max: 36))
        out.append(ask("people", "How many different people can you see\(video ? " across all the pictures" : "")? Count everyone whose body or face shows, also in the background. A hand alone at the edge is not a person, and a reflection is not another person. Answer with one number.", grammar: #"root ::= [0-9] | "1" [0-9]"#, max: 3))
        out.append(ask("setting", "What kind of place is this, in under eight words? Name it only as specifically as the things you can see in it prove, or say \"cannot tell\".", max: 16))
        out.append(ask("things", "Name up to three objects the main person holds, uses or plays, or that the picture is mainly of, separated by commas. Only objects you can clearly see, not clothes. Or \"none\".", max: 20))
        for (k, a) in anchors where k != "text" || text {
            out.append(ask(k, "Score from 0 to 3 \(a) Most items are 0 or 1. Answer with one digit.", grammar: digit, max: 2))
        }
        out.append(ask("why", "In at most five words, what is funny here? Or \"nothing much\".", max: 16))
        if faces { out.append(ask("filter", "Is a face filter or lens effect on a face (features stretched or added, cartoon eyes, animal ears, stickers on a face)? A colour tint or a caption is not a face filter. Answer yes or no.", grammar: yesNo, max: 2)) }
        if music { out.append(ask("live", "Is anyone in the pictures playing a musical instrument or singing, or is a band, a speaker or a TV playing? Answer yes or no.", grammar: yesNo, max: 2)) }
        return out
    }

    /// What the phone's senses found, as the engine's describer is told it (lib/ai.mjs fileFacts, senseLines), short.
    static func lead(_ item: SensedItem) -> String {
        var s = item.kind == "video" ? "A video, \(String(format: "%.1f", item.dur)) s long" : item.origin == "screenshot" ? "A screen capture" : "A photo"
        s += item.lens == "front" ? ", taken with the front (selfie) camera." : item.lens == "back" ? ", taken with the back camera." : "."
        if item.kind == "video" {
            if let so = item.sounds, !so.isEmpty { s += " Sounds heard: " + so.prefix(6).map { "\($0.label) \(String(format: "%.0f", $0.t0))-\(String(format: "%.0f", $0.t1)) s" }.joined(separator: ", ") + "." }
            if let h = item.heard, !h.isEmpty { s += " Someone says: " + h.prefix(3).map { "\"\($0.text)\"" }.joined(separator: " ") + "." }
        }
        return s
    }

    // MARK: - pictures

    /// 2 or 3 frames spread over the clip, with the one nearest the biggest face change in the middle (the describer is shown that one too).
    static func pick(_ item: SensedItem, _ k: Int) -> [Frame] {
        let all = item.frames
        guard all.count > k, k >= 2 else { return Array(all.prefix(max(1, k))) }
        var out = (0 ..< k).map { all[$0 * (all.count - 1) / (k - 1)] }
        if k >= 3, let p = item.marks?.peak, p > 0, let near = all.min(by: { abs($0.t - p) < abs($1.t - p) }), !out.contains(where: { $0.t == near.t }) {
            out[k / 2] = near
            out.sort { $0.t < $1.t }
        }
        return out
    }

    /// RGB bytes with the long side `side` px.
    static func picture(_ path: String, side: Int, label: String) -> LlamaPicture? {
        guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil),
              let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else { return nil }
        let s = min(1, Double(side) / Double(max(img.width, img.height)))
        let w = max(1, Int((Double(img.width) * s).rounded())), h = max(1, Int((Double(img.height) * s).rounded()))
        var rgba = [UInt8](repeating: 0, count: w * h * 4)
        let drawn = rgba.withUnsafeMutableBytes { buf -> Bool in
            guard let ctx = CGContext(data: buf.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                      bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return false }
            ctx.interpolationQuality = .high
            ctx.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h))
            return true
        }
        guard drawn else { return nil }
        var rgb = [UInt8](repeating: 0, count: w * h * 3)
        for i in 0 ..< w * h { rgb[i * 3] = rgba[i * 4]; rgb[i * 3 + 1] = rgba[i * 4 + 1]; rgb[i * 3 + 2] = rgba[i * 4 + 2] }
        return LlamaPicture(label: label, w: w, h: h, rgb: rgb)
    }

    // MARK: - checking the answers

    static func r1(_ x: Double) -> Double { (x * 10).rounded() / 10 }

    /// "The clip shows a person..." -> "A person..."
    static func unframe(_ s: String) -> String {
        let t = s.replacingOccurrences(of: #"^\s*(?:the|this|these) (?:clips?|videos?|pictures?|images?|photos?|frames?)(?: (?:shows?|is of|are of|features?|depicts?|captures?))?:?\s*"#, with: "", options: [.regularExpression, .caseInsensitive])
        return t.prefix(1).uppercased() + t.dropFirst()
    }

    /// "A cat" -> "a cat"; "TV" stays.
    static func lowerFirst(_ s: String) -> String {
        let first = s.split(separator: " ").first.map(String.init) ?? s
        return first.count > 1 && first == first.uppercased() ? s : s.prefix(1).lowercased() + s.dropFirst()
    }

    /// The first sentence, unless it only says someone is there or what they wear ("a person is visible wearing a black hoodie"): "".
    static func firstDone(_ s: String) -> String {
        let first = s.components(separatedBy: Rx.re(#"(?<=[.;!?])\s+"#)).first ?? s
        return Rx.test(#"(?i)\bwearing\b|^(?:a|one) person is (?:visible|shown)(?: in the picture)?\.?$"#, first) ? "" : first
    }

    /// Sentences with a quote in them dropped (read off a screen: the OCR has the words).
    static func unquote(_ s: String) -> String {
        s.components(separatedBy: Rx.re(#"(?<=[.;!?])\s+"#)).filter { !$0.contains("\"") && !$0.contains("“") }.joined(separator: " ")
    }

    // lib/ai.mjs enforce(): gendered words made neutral, then any sentence that still says how someone looks, or "you", is dropped.
    static let neutral: [(String, String)] = [
        (#"\b(?:he|she)\b"#, "they"), (#"\bhim\b"#, "them"), (#"\b(?:his|hers)\b"#, "their"), (#"\bher\b"#, "their"), (#"\b(?:himself|herself)\b"#, "themself"),
        (#"\b(?:men|women|guys|girls|boys|ladies|dudes)\b"#, "people"), (#"\b(?:man|woman|guy|girl|boy|lady|dude|male|female)\b"#, "person"),
    ]
    static let appearance = #"\b(?:hair(?:ed|s|y|cut|style|do|line)?|\w+-haired|blond\w*|brunette|redhead\w*|bald\w*|beard\w*|m(?:o)?ustache\w*|ponytail\w*|pigtail\w*|braid\w*|curls|curly|spiky|shaggy|freckl\w*|complexion|skinny|chubby|muscular|stocky|slender|heavyset|overweight|teen\w*|young|youth\w*|elderly|middle-aged|toddler\w*|kids?|child|children|infants?|years?[- ]old|\w+-skinned|skin(?:ned)?|tanned|obese|petite|lanky|caucasian|ethnicity)\b"#
    static let owner = #"\b(?:you|your|yours|yourself|owner|owner's|the user)\b"#

    /// One answer made safe and plain: bullets, quotes and refusals gone, gendered words neutral, sentences about looks dropped, at most
    /// `words` words. nil when nothing is left.
    static func clean(_ raw: String, words: Int) -> String? {
        var s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: #"^(?:[-*•]|\d+[.)])\s*"#, with: "", options: .regularExpression)
            .trimmingCharacters(in: CharacterSet(charactersIn: "\"“”' "))
        guard !s.isEmpty, !Rx.test(#"^(?:cannot tell|can't tell|i (?:cannot|can't|am unable)|sorry|unknown|n/a)\b"#, s) else { return nil }
        for (p, to) in neutral {
            s = Rx.re(p, .caseInsensitive).stringByReplacingMatches(in: s, range: NSRange(s.startIndex..., in: s), withTemplate: to)
        }
        let bad = { (x: String) in Rx.test(appearance, x) || Rx.test(Checks.looks, x) || Rx.test(owner, x) }
        var kept = s.components(separatedBy: Rx.re(#"(?<=[.;!?])\s+"#)).filter { !bad($0) }
        if kept.count > 1, let last = kept.last, !Rx.test(#"[.!?]$"#, last) { kept.removeLast() } // cut off by the token cap
        s = kept.joined(separator: " ")
        if bad(s) { s = s.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !bad($0) }.joined(separator: ", ") }
        s = s.replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression).trimmingCharacters(in: .whitespaces)
        guard Text.wordsOf(s) >= 1 else { return nil }
        if Text.wordsOf(s) > words { s = Text.capped(s, words) }
        return s
    }
}

private extension String {
    func components(separatedBy re: NSRegularExpression) -> [String] {
        var out: [String] = [], last = startIndex
        for m in re.matches(in: self, range: NSRange(startIndex..., in: self)) {
            guard let r = Range(m.range, in: self) else { continue }
            out.append(String(self[last ..< r.lowerBound])); last = r.upperBound
        }
        out.append(String(self[last...]))
        return out
    }
}
#endif
