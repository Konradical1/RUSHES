#if os(macOS) && canImport(llama)
import XCTest
import Foundation
import ReelCore
@testable import ReelWriters

// GemmaEyes (picture notes from Gemma 4 E2B) on this Mac.
// - testAnswerChecks: no model, always runs.
// - testEyesProof: LOCALREEL_GOLDEN and LOCALREEL_EYES_PROOF=1. Label notes and Gemma notes for every golden item (sensitive ones kept
//   as the golden has them, as Proof.labelItems does), written to LOCALREEL_EYES_OUT (default <package>/work/eyes/out, gitignored:
//   the notes are about the owner's and friends' media), then THE DECISIVE TEST (work/eyes/decisive.mjs): golden, label and Gemma notes
//   each through the engine's story() (bank writer) and timeline, against the golden reel's clips. LOCALREEL_PROOF_GOLDENS picks rolls.
final class GemmaEyesTests: XCTestCase {
    func testAnswerChecks() {
        XCTAssertEqual(GemmaEyes.clean("A young man plays the piano.", words: 20), nil) // looks: the only sentence goes
        XCTAssertEqual(GemmaEyes.clean("He plays the piano. He has curly hair.", words: 20), "they plays the piano.")
        XCTAssertEqual(GemmaEyes.clean("Cannot tell", words: 5), nil)
        XCTAssertEqual(GemmaEyes.clean("\"a drum kit\"", words: 5), "a drum kit")
        XCTAssertEqual(GemmaEyes.unframe("The clip shows a person playing drums."), "A person playing drums.")
        XCTAssertEqual(GemmaEyes.unquote("A chat. It reads \"hi Sam\". Two lines."), "A chat. Two lines.")
        XCTAssertEqual(GemmaEyes.firstDone("A person plays drums. They are wearing a"), "A person plays drums.")
        XCTAssertEqual(GemmaEyes.firstDone("a person is visible wearing a white hooded sweatshirt."), "")
        XCTAssertEqual(GemmaEyes.firstDone("a person is visible in the picture."), "")
        XCTAssertEqual(GemmaEyes.clean("A person stands outdoors. They are wearing a", words: 40), "A person stands outdoors.")
        XCTAssertEqual(GemmaEyes.lowerFirst("A cat"), "a cat")
        XCTAssertEqual(GemmaEyes.lowerFirst("TV stand"), "TV stand")
        let it = SensedItem(SensedItemFields(id: "c01", name: "a", file: "/a", kind: "video", hash: "0", epoch: 0, dur: 10, hasAudio: true,
                                             frames: (0 ..< 10).map { Frame(FrameFields(file: "/f\($0)", t: Double($0))) }, aspect: 1))
        XCTAssertEqual(GemmaEyes.pick(it, 3).map(\.t), [0, 4, 9])
    }

    static var root: URL {
        var u = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        while u.path != "/" && !FileManager.default.fileExists(atPath: u.appendingPathComponent("models-local").path) { u.deleteLastPathComponent() }
        return u
    }

    func testEyesProof() async throws {
        let env = ProcessInfo.processInfo.environment
        guard let golden = env["LOCALREEL_GOLDEN"], env["LOCALREEL_EYES_PROOF"] == "1" else { throw XCTSkip("set LOCALREEL_GOLDEN and LOCALREEL_EYES_PROOF=1") }
        let root = Self.root
        let outDir = URL(fileURLWithPath: env["LOCALREEL_EYES_OUT"] ?? root.appendingPathComponent("work/eyes/out").path)
        try FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)
        let model = LlamaWriter(model: URL(fileURLWithPath: env["LOCALREEL_LLAMA_MODEL"] ?? root.appendingPathComponent("models-local/gemma-4-E2B-it-Q4_0.gguf").path),
                                gpuLayers: env["LOCALREEL_EYES_CPU"] == "1" ? 0 : nil)
        var eyes = GemmaEyes(model: model)
        eyes.keepAnswers = true
        guard eyes.availability == "available" else { throw XCTSkip(eyes.availability) }
        let load = try await model.load()
        print("EYES model loaded in \(String(format: "%.2f", load)) s, projector \(model.projector?.lastPathComponent ?? "-")")
        let found = ((try? FileManager.default.contentsOfDirectory(atPath: golden)) ?? []).filter { FileManager.default.fileExists(atPath: "\(golden)/\($0)/inputs.json") }.sorted()
        let only = env["LOCALREEL_PROOF_GOLDENS"].map { $0.split(separator: ",").map(String.init) } ?? found
        let ws = Workspace(root: FileManager.default.temporaryDirectory, cache: FileManager.default.temporaryDirectory)
        var byHash: [String: (Notes, Double)] = [:] // two goldens share one roll
        var kinds: [String: [String: JSONValue]] = [:]
        var timing: [JSONValue] = []
        for g in only {
            let labelled = try await Proof.labelItems(golden: URL(fileURLWithPath: golden).appendingPathComponent(g), phrasing: nil)
            var seen: [JSONValue] = []
            for raw in labelled.array ?? [] {
                var item = try JSONDecoder().decode(SensedItem.self, from: JSONEncoder().encode(raw))
                if item.desc?.sensitive == true { seen.append(raw); continue }
                if let (n, s) = byHash[item.hash] { item.desc = n; seen.append(try JSONValue(encoding: item)); timing.append(["golden": .string(g), "id": .string(item.id), "seconds": .number(s), "cached": true]); continue }
                let t0 = Date()
                let n = try await eyes.notes(for: item, workspace: ws)
                let s = Date().timeIntervalSince(t0)
                byHash[item.hash] = (n, s)
                item.desc = n
                seen.append(try JSONValue(encoding: item))
                timing.append(["golden": .string(g), "id": .string(item.id), "kind": .string(item.kind), "seconds": .number(s), "eyes": n.extra["eyes"] ?? nil, "peak_mb": .number(Proof.peakMB())])
                print("EYES \(g) \(item.id) \(item.kind) \(String(format: "%.2f", s)) s, peak \(Int(Proof.peakMB())) MB: \(n.main_subject ?? "-") | \(n.moments?.map(\.what).joined(separator: " / ") ?? "")")
            }
            kinds[g] = ["labels": labelled, "gemma": .array(seen)]
            for (k, v) in kinds[g]! { try ReelJSON.write(v, to: outDir.appendingPathComponent("\(g)-\(k).json")) }
        }
        try ReelJSON.write(JSONValue.array(timing), to: outDir.appendingPathComponent("timing.json"))
        await model.closeEyes()

        // THE DECISIVE TEST
        if env["LOCALREEL_EYES_DECISIVE"] == "0" { return }
        let node = Harness(tool: Self.root.appendingPathComponent("work/eyes/decisive.mjs"), golden: golden)
        try await node.start()
        defer { node.stop() }
        guard let bank = lineWriter(named: "bank") as? WriterChain else { return XCTFail("no bank writer") }
        bank.checker = node
        var results: [JSONValue] = []
        for g in only {
            for k in ["golden", "labels", "gemma"] {
                let done = try await node.run(golden: g, items: k == "golden" ? nil : kinds[g]?[k], writer: bank)
                results.append(done)
                let st = done["story"], gp = done["golden_plan"]
                print("DECISIVE \(g) \(k): story same position \(st?["same_position"] ?? nil)/\(st?["golden_shots"] ?? nil) lcs \(st?["lcs"] ?? nil) items shared \(st?["items_shared"] ?? nil)/\(st?["golden_items"] ?? nil) | ours \(st?["ours"] ?? nil) | golden \(st?["golden"] ?? nil) | golden plan: starts exact \(gp?["starts_exact"] ?? nil) within 1 s \(gp?["starts_within_1s"] ?? nil) | \(done["error"] ?? nil) \(done["story_error"] ?? nil) \(done["golden_plan_error"] ?? nil)")
                try ReelJSON.write(JSONValue.array(results), to: outDir.appendingPathComponent("decisive.json"))
            }
        }
    }
}
#endif
