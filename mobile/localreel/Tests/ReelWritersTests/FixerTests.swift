import XCTest
import ReelCore
@testable import ReelWriters

/// The fixer's round (2026-12-09): the label notes' best second, face moments and people count; the whole plan for a one-clip roll.
final class FixerTests: XCTestCase {
    /// A 20 s clip, loud from 14 s, a face peak at 15 s; marks.peak is a score (7.7), not a time.
    func clip() -> SensedItem {
        var loud = [Double](repeating: -30, count: 80)
        for i in 56 ..< 64 { loud[i] = -12 }
        var f = SensedItemFields(id: "c01", name: "a.mov", file: "/a.mov", kind: "video", hash: "0", epoch: 0, dur: 20, hasAudio: true, aspect: 1)
        f.marks = Marks(.init(loud: [14.2], faces: [2, 15], peak: 7.7))
        f.curve = Curve(.init(step: 0.25, motion: [Double](repeating: 0.01, count: 80), loud: loud))
        f.faces = (0 ..< 8).map { FaceSample(.init(t: Double($0) * 2.5, boxes: $0 == 3 ? [[0, 0, 0.2, 0.2], [0.5, 0, 0.2, 0.2]] : [[0, 0, 0.2, 0.2]])) }
        f.labels = (0 ..< 8).map { SceneLabel(t: Double($0) * 2.5, label: "drum", conf: 0.9) }
        f.sounds = [try! ReelJSON.decoder().decode(SoundSpan.self, from: Data(#"{"label": "music", "t0": 0, "t1": 20}"#.utf8))]
        return SensedItem(f)
    }

    func testLabelNotesBestSecond() {
        let n = LabelNotes.facts(clip())
        // the loud stretch with the face peak, not marks.peak (7.7) read as a time, nor 0
        XCTAssertEqual(n.best_start ?? -1, 14, accuracy: 0.6)
        XCTAssertEqual(n.faces?.map(\.t0), [1.5, 14.5])
        XCTAssertEqual(n.moments?.first { ($0.funny ?? 0) >= 2 }?.t0, n.best_start)
        XCTAssertEqual(n.people_count, 1, "one frame with a second face is not two people")
        XCTAssertEqual(n.funny?.face, 2)
        XCTAssertEqual(n.funny?.action, 1, "someone playing the drum kit in view while music plays")
        // the pick's payoff start: a second before the marked moment
        let brief = BriefItem(id: "c01", kind: "video", moments: n.moments?.map { .init(t0: $0.t0, t1: $0.t1, what: $0.what, funny: $0.funny) })
        XCTAssertEqual(Pick.windup(brief), (n.best_start ?? 0) - 1, accuracy: 0.01)
        var photo = SensedItemFields(id: "c02", name: "b.jpg", file: "/b.jpg", kind: "photo", hash: "0", epoch: 0, dur: 0, hasAudio: false, aspect: 1)
        photo.text = [try! ReelJSON.decoder().decode(TextLine.self, from: Data(#"{"s": "• Happy Birthday! -", "b": [0, 0, 1, 1], "w": []}"#.utf8))]
        XCTAssertEqual(LabelNotes.facts(SensedItem(photo)).visible_text, "\"Happy Birthday!\"")
    }

    func testWholePlanOneClip() {
        let brief = """
        VARIANTS
        Write the "plain" variant.

        THIS REEL
        - 3 to 4 beats. The software holds each one long enough to watch and read.
        - Narration budget: at most 32 words across all beats together, so most lines are short. Count them.

        ITEMS (time order)
        {"id":"c01","kind":"video","seconds":41,"funny":10,"moments":[{"t0":0,"t1":5,"what":"one person playing a drum kit"},{"t0":34,"t1":36,"what":"one person playing a drum kit","funny":2}],"main_subject":"one person playing a drum kit","people":"one person"}
        """
        let body: JSONValue = ["system": .array([["text": "WRITER"], ["text": "STYLE: ROAST\nA fast voice."]]),
                               "messages": .array([["content": .array([["type": "text", "text": .string(brief)]])]])]
        let request = WriterRequest(body: body)
        XCTAssertEqual(request.kind, .draft)
        let rb = RollBrief(request)
        XCTAssertEqual(rb.order, ["c01"], "the draft's brief is its last block")
        guard let (beats, sub) = WholePlan.layout(request, brief: rb) else { return XCTFail("no layout") }
        XCTAssertEqual(sub, "plain")
        XCTAssertEqual(beats.map(\.role), ["hook", "setup", "payoff"])
        XCTAssertEqual(beats.map(\.kind), [.hook, .think, .payoff])
        XCTAssertEqual(beats.last?.start ?? 0, 33, accuracy: 0.01)
        XCTAssertLessThanOrEqual(beats[0].start, 28, "the hook 5 s or more before the payoff (P7)")
        XCTAssertLessThan(beats[1].start, 33)
    }

    /// Two beats on one chat shot with one sayable chat line: the second does not quote it again.
    func testChatQuotedOnce() {
        let facts = BeatFacts(chat: ["You'll never learn that"], visible: "You'll never learn that", sentence: "a chat")
        let job = { (n: Int) in LineJob(n: n, role: "setup", kind: .chat, item: "c01", start: 0, cap: 8, facts: facts) }
        let bank = BankWriter(seed: 1)
        XCTAssertTrue(bank.candidates(job(2), brief: RollBrief()).first?.contains("You'll never learn that") == true)
        let again = bank.candidates(job(3), brief: RollBrief(), earlier: ["\"You'll never learn that\" And yet."])
        XCTAssertFalse(again.contains { $0.contains("never learn") })
    }
}
