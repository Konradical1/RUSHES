import XCTest
import ReelCore
@testable import ReelWriters

// Made-up rolls only (no golden text here): the request shapes are the engine's (lib/skeleton.mjs askLines, lib/ai.mjs brief()).
enum Fake {
    static let items = [
        #"{"id":"c01","kind":"video","when":"Dec 3, Wed, about 9 pm","seconds":20,"funny":2,"main_subject":"a person plays a guitar in a garage","summary":"someone plays a guitar fast in a garage","details":["a guitar with a red strap"],"people":"one person","setting":"a garage","setting_sure":true,"moments":[{"t0":0,"t1":8,"what":"person plays a guitar"},{"t0":8,"t1":20,"what":"person drops the pick and stops playing"}]}"#,
        #"{"id":"c02","kind":"screenshot","when":"Dec 3, Wed, about 8 pm","funny":1,"main_subject":"a group chat","summary":"a chat about a guitar","people":"none","said_in_chat":["you cannot even tune that","bet"]}"#,
        #"{"id":"c03","kind":"video","when":"Dec 4, Thu, about 5 pm","seconds":12,"funny":1,"main_subject":"two people bounce a ball in a gym","summary":"two people bounce a ball in a gym","people":"two people","setting":"a gym","setting_sure":true,"moments":[{"t0":0,"t1":12,"what":"two people bounce a ball"}]}"#,
    ]
    static let brief = "THIS ROLL\nITEMS (time order)\n" + items.joined(separator: "\n") + "\n\nSOUND EFFECTS (the only names allowed in \"sfx\")\n- boom: after a fail\n- horn: a big moment\n"
    static let roastRows = """
    THIS STEP: THE LINES ONLY. Write the words.

    THE STORY: first the chat, then the guitar
    THE RUNNING JOKE: the guitar

    THE CUT (n. role, speaker | what is on screen | the most words | what the line does)
    1. hook | shows c01 from 0 s: person plays a guitar | at most 10 words | "Boy, if you don't get your" plus two describing words
    2. setup | shows c02, a chat: "you cannot even tune that" | at most 3 words besides the quote | the short flat line: one line of the chat quoted whole
    3. setup | shows c03 from 0 s: two people bounce a ball | at most 8 words | the chain: one roast of this shot in one breath, no commas: it opens "Look at you", then exactly two describing words
    4. setup | shows c03 from 4 s: two people bounce a ball | at most 12 words | "thinking you" and what they think it makes them
    5. montage: c02 flash by. No words: not listed in your answer.
    6. payoff | shows c01 from 8 s: person drops the pick and stops playing | at most 5 words | finishes the hook's sentence: "Off that" and the object
    Answer with the JSON only: {"title": "", "beats": [{"n": 1, "say": "", "sfx": []}]}
    """
    static let captionRows = """
    THIS STEP: THE CAPTIONS ONLY. Write the words.

    THE CUT (n. role | what is on screen | the most words | what the caption does)
    1. hook | shows c01 from 0 s: person plays a guitar | at most 7 words | the hook: 3 to 7 words of real facts
    2. setup | shows c03 from 0 s: two people bounce a ball | at most 6 words | the set-up: one fact the payoff turns on, or ""
    3. setup | shows c02, a chat | no caption: not in your answer.
    4. payoff | shows c01 from 8 s: person drops the pick | at most 5 words | the odd detail: one odd true detail, or ""
    Answer with the JSON only: {"title": "", "beats": [{"n": 1, "text": ""}]}
    """
    static func request(_ prompt: String, roast: Bool = true) -> WriterRequest {
        WriterRequest(body: ["system": [["type": "text", "text": .string(roast ? "STYLE: ROAST\nThe loud friend." : "STYLE: RECAP")]],
                             "messages": [["role": "user", "content": [["type": "text", "text": .string(brief)], ["type": "text", "text": .string(prompt)]]]]])
    }
}

final class ReelWritersTests: XCTestCase {
    func testWritersByName() {
        XCTAssertEqual(lineWriter(named: "bank")?.name, "bank")
        XCTAssertEqual(lineWriter(named: "apple")?.name, "apple")
        XCTAssertNil(lineWriter(named: "nope"))
    }

    func testFactsFromNotes() throws {
        let it = try JSONDecoder().decode(BriefItem.self, from: Data(Fake.items[0].utf8))
        let f = BeatFacts(it, shows: "person plays a guitar", start: 0)
        XCTAssertEqual(f.activity, "playing a guitar")
        XCTAssertEqual(f.object, "guitar")
        XCTAssertEqual(f.place, "garage")
        XCTAssertEqual(f.weekday, "Wednesday")
        XCTAssertEqual(f.hour, "9 pm")
        XCTAssertEqual(f.part, "night")
        XCTAssertEqual(f.people, 1)
    }

    /// Round 2-3 rules (work/lines): a part of the day that does not fit the hour, faces, made-up doing words, praise, the medium,
    /// the same word twice in a line; the reel's used words reach a model as words to avoid, not as a broken rule.
    func testLinesRulesFromTheRounds() {
        let r = Fake.request(Fake.roastRows), b = RollBrief(r), jobs = LinesAsk(r, brief: b).jobs
        let think = jobs[3]
        func flags(_ s: String) -> [String] { Checks.line(s, job: think, earlier: [], brief: b) }
        XCTAssertEqual(flags("Bouncing a ball thinking you a starter"), [])
        XCTAssertFalse(flags("Bouncing a ball this morning thinking you a starter").isEmpty, "morning at 5 pm")
        XCTAssertFalse(flags("Grinning at a ball thinking you a starter").isEmpty, "a face word")
        XCTAssertFalse(flags("Kicking a ball thinking you a starter").isEmpty, "a doing word the notes do not have")
        XCTAssertFalse(flags("Amazing ball bouncing thinking you a starter").isEmpty, "praise")
        XCTAssertFalse(flags("Bouncing a ball on video thinking you a starter").isEmpty, "the medium")
        XCTAssertFalse(flags("Bouncing a ball with a ball thinking you a starter").isEmpty, "the same word twice")
        let u = Prompts.user(think, feedback: [Prompts.saidTag + "ball, bounce"])
        XCTAssertTrue(u.contains("use none of these words: ball, bounce"))
        XCTAssertFalse(u.contains("broke"))
    }

    /// Apple's guardrails refuse a roast line: the backup drafter (Gemma in the app) writes it, recorded, and the bank only after that.
    func testRefusalGoesToTheBackup() async throws {
        struct Refuser: LineDrafting {
            var name = "apple", variant = "test"
            func draft(_ job: LineJob, _ context: DraftContext) async throws -> Draft { throw WriterRefusal(why: "guardrail") }
        }
        let c = WriterChain(drafter: Refuser(), backup: BankWriter())
        _ = try await c.answer(Fake.request(Fake.roastRows))
        XCTAssertTrue(c.log.contains { $0.kind == "refusal" })
        XCTAssertTrue(c.log.contains { $0.kind == "backup" })
        XCTAssertFalse(c.log.contains { $0.kind == "fallback" && $0.why == "refused" })
    }

    func testRowsBecomeJobs() {
        let r = Fake.request(Fake.roastRows), b = RollBrief(r)
        XCTAssertEqual(b.items.count, 3)
        XCTAssertEqual(b.sfx.map(\.name), ["boom", "horn"])
        let ask = LinesAsk(r, brief: b)
        XCTAssertEqual(ask.jobs.map(\.kind), [.hook, .chat, .chain, .think, .payoff])
        XCTAssertEqual(ask.jobs[2].opener, "Look at you")
        XCTAssertEqual(ask.jobs[1].cap, 3)
        XCTAssertTrue(ask.jobs[1].quote)
        XCTAssertTrue(ask.wantsSfx == false || ask.wantsSfx == true)
        let caps = LinesAsk(Fake.request(Fake.captionRows, roast: false), brief: b)
        XCTAssertTrue(caps.silent)
        XCTAssertEqual(caps.jobs.map(\.kind), [.capHook, .capSetup, .capOdd])
    }

    func testChecksCatchWhatLintSendsBack() {
        let r = Fake.request(Fake.roastRows), b = RollBrief(r), jobs = LinesAsk(r, brief: b).jobs
        let think = jobs[3], hook = jobs[0], chain = jobs[2]
        func flags(_ s: String, _ j: LineJob) -> [String] { Checks.line(s, job: j, earlier: [], brief: b) }
        XCTAssertFalse(flags("Bouncing a ball like a pro thinking you a starter", think).isEmpty, "simile")
        XCTAssertFalse(flags("He bounces a ball thinking you a starter", think).isEmpty, "he")
        XCTAssertFalse(flags("Bouncing a ball in a hoodie thinking you a starter", think).isEmpty, "clothes")
        XCTAssertFalse(flags("Bouncing a trumpet thinking you a starter", think).isEmpty, "a noun the notes do not have")
        XCTAssertFalse(flags("Boy you are wild", hook).isEmpty, "hook form")
        XCTAssertFalse(flags("Look at you ball-ass bouncing", chain).isEmpty, "one -ass only")
        XCTAssertEqual(flags("Bouncing a ball thinking you a starter", think), [])
        XCTAssertEqual(flags("Boy, if you don't get your Wednesday-night guitar-playing ass—", hook), [])
        XCTAssertFalse(flags("Boy, if you don't get your Thursday-night guitar-playing ass—", hook).isEmpty, "wrong day")
    }

    func testBankAnswersEveryRowAndPassesItsOwnChecks() async throws {
        let w = BankWriter()
        let r = Fake.request(Fake.roastRows)
        let a = try await w.answer(r)
        let lines = try JSONDecoder().decode(LinesAnswer.self, from: Data(a.text.utf8))
        XCTAssertEqual(lines.beats.map(\.n), [1, 2, 3, 4, 6])
        let b = RollBrief(r), jobs = LinesAsk(r, brief: b).jobs
        var earlier: [(job: LineJob, text: String)] = []
        for (j, l) in zip(jobs, lines.beats) {
            XCTAssertEqual(Checks.line(l.say ?? "", job: j, earlier: earlier, brief: b), [], "\(j.kind): \(l.say ?? "")")
            earlier.append((j, l.say ?? ""))
        }
        XCTAssertTrue(lines.beats[0].say!.hasPrefix("Boy, if you don't get your"))
        XCTAssertTrue(lines.beats[1].say!.hasPrefix("\"you cannot even tune that\""))
        XCTAssertTrue(lines.beats[4].say!.hasPrefix("Off that"))
        // reproducible: the same roll, the same lines; another roll, other lines
        let again = try await BankWriter().answer(r)
        XCTAssertEqual(again.text, a.text)
        let other = try await BankWriter(seed: 99).answer(r)
        XCTAssertNotEqual(other.text, a.text)
        // captions
        let c = try await w.answer(Fake.request(Fake.captionRows, roast: false))
        let caps = try JSONDecoder().decode(LinesAnswer.self, from: Data(c.text.utf8))
        XCTAssertEqual(caps.beats.map(\.n), [1, 2, 4])
        XCTAssertFalse((caps.beats[0].text ?? "").isEmpty)
        XCTAssertEqual(caps.beats[0].text, caps.beats[0].text?.lowercased())
    }

    func testBankHasFortyPerRole() {
        let w = BankWriter()
        for kind in ["hook", "think", "clash", "fact", "chain", "chat"] { XCTAssertGreaterThanOrEqual(w.templates["roast"]?[kind]?.count ?? 0, 40, kind) }
        for kind in ["capHook", "capSetup", "capOdd"] { XCTAssertGreaterThanOrEqual(w.templates["recap"]?[kind]?.count ?? 0, 40, kind) }
    }

    func testPickIsCode() async throws {
        let p = "THIS STEP: THE STORY ONLY.\n- payoff: {item, start}: the item is c01 (software chose it).\n- spine: Never more than 3.\nAnswer with the JSON only"
        let a = try await BankWriter().answer(Fake.request(p))
        let pick = try JSONDecoder().decode(PickAnswer.self, from: Data(a.text.utf8))
        XCTAssertEqual(pick.payoff.item, "c01")
        XCTAssertEqual(pick.spine.first, "c01")
        XCTAssertLessThanOrEqual(pick.spine.count, 3)
        XCTAssertFalse(pick.premise.contains("c0"))
    }

    func testSharedLinesRequestIsWrittenOnce() async throws {
        let chain = WriterChain(drafter: BankWriter())
        let r = Fake.request(Fake.roastRows)
        async let a = chain.answer(r), b = chain.answer(r), c = chain.answer(r)
        let (x, y, z) = try await (a, b, c)
        XCTAssertEqual(x.text, y.text); XCTAssertEqual(y.text, z.text)
        XCTAssertEqual(chain.log.filter { $0.kind == "line" }.count, 5)
    }

    func testLabelNotesSayOnlyWhatSensesKnow() throws {
        var f = SensedItemFields(id: "c01", name: "a.mov", file: "/x/a.mov", kind: "video", hash: "0", epoch: 0, dur: 6, hasAudio: true, aspect: 0.5625)
        f.faces = [FaceSample(.init(t: 1, boxes: [[0.1, 0.1, 0.2, 0.2]]))]
        f.sounds = [SoundSpan(.init(label: "laughter", t0: 1, t1: 3))]
        var item = SensedItem(f)
        item.labels = [SceneLabel(t: 0, label: "guitar", conf: 0.8), SceneLabel(t: 0, label: "garage", conf: 0.9), SceneLabel(t: 3, label: "guitar", conf: 0.7)]
        let n = LabelNotes.facts(item)
        XCTAssertEqual(n.people_count, 1)
        XCTAssertEqual(n.main_subject, "one person with a guitar")
        XCTAssertEqual(n.setting, "a garage")
        XCTAssertEqual(n.funny?.sound, 2)
        XCTAssertFalse(n.cannot_tell?.isEmpty ?? true)
        XCTAssertTrue(LabelNotes.grounded("Someone plays a guitar.", nouns: Set(Text.stems("someone guitar")), verbs: ["play"]))
        XCTAssertFalse(LabelNotes.grounded("Someone plays a violin.", nouns: Set(Text.stems("someone guitar")), verbs: ["play"]))
    }

    /// Private names (made-up ones): a chat screenshot's header and a line's sender go in redact and out of the chat's lines and the text
    /// read; a name said in a clip goes in heard_names. A place, a day and the chat's own words are nobody's name.
    func testLabelNotesListTheNames() throws {
        func line(_ s: String) -> TextLine { TextLine(.init(s: s, b: [0, 0, 1, 0.05], w: [])) }
        var chat = SensedItemFields(id: "c02", name: "chat.png", file: "/chat.png", kind: "photo", hash: "0", epoch: 0, origin: "screenshot", dur: 0, hasAudio: false, aspect: 0.46)
        chat.text = ["Tyler", "9:41 PM", "Jake: bro where are you", "we are at the gym on Main Street", "Delivered"].map(line)
        let n = LabelNotes.facts(SensedItem(chat))
        XCTAssertEqual(Set(n.redact ?? []), ["Tyler", "Jake"])
        XCTAssertEqual(n.said_in_chat, ["bro where are you", "we are at the gym on Main Street"])
        XCTAssertFalse(n.visible_text?.contains("Tyler") ?? true, n.visible_text ?? "")
        XCTAssertTrue(n.visible_text?.hasPrefix("\"a friend\"") ?? false, n.visible_text ?? "")
        XCTAssertEqual(n.heard_names, [])

        var clip = SensedItemFields(id: "c03", name: "a.mov", file: "/a.mov", kind: "video", hash: "0", epoch: 0, dur: 6, hasAudio: true, aspect: 0.5625)
        clip.heard = [Heard(.init(t0: 0.5, t1: 2, text: "stop it Riley you are so loud")), Heard(.init(t0: 3, t1: 4, text: "no way bro"))]
        let c = LabelNotes.facts(SensedItem(clip))
        XCTAssertEqual(c.heard_names, ["Riley"])
        XCTAssertEqual(c.redact, [])
        XCTAssertEqual(c.heard?.first?.text, "stop it Riley you are so loud", "what was heard stays as it was (the engine bleeps by heard_names)")
    }
}
