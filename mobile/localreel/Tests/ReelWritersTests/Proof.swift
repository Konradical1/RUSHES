#if os(macOS)
import Foundation
import Vision
import ReelCore
@testable import ReelWriters

// THE PROOF: the engine's own story() (skeleton path) and lint, in node (tools/story-lint.mjs), on the golden rolls, with every model
// call answered on this Mac by a ReelWriters writer. Runs only with LOCALREEL_GOLDEN (the goldens folder) and LOCALREEL_WRITERS_PROOF
// ("bank,apple,llama"); LOCALREEL_PROOF_NOTES "golden,labels" (labels: the goldens' notes thrown away and made again by LabelNotes from
// Vision scene labels of the frames, faces, sounds and words: what a phone without a picture model knows); LOCALREEL_PROOF_GOLDENS to
// pick rolls; LOCALREEL_PROOF_TRACE to print every request and answer. Results (private: the lines are about the owner's media) go to
// LOCALREEL_PROOF_OUT, default <this package>/.build-reelwriters/proof (gitignored).
/// The proof run (ProofTests calls it; a plain executable can too).
enum Proof {

    /// false: the env does not ask for it.
    @discardableResult static func run(here: URL) async throws -> Bool {
        let env = ProcessInfo.processInfo.environment
        guard let golden = env["LOCALREEL_GOLDEN"], let which = env["LOCALREEL_WRITERS_PROOF"] else { return false }
        let pkg = here.deletingLastPathComponent().deletingLastPathComponent()
        let outDir = URL(fileURLWithPath: env["LOCALREEL_PROOF_OUT"] ?? pkg.appendingPathComponent(".build-reelwriters/proof").path)
        try FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)
        let model = URL(fileURLWithPath: env["LOCALREEL_LLAMA_MODEL"] ?? pkg.appendingPathComponent("models-local/gemma-4-E2B-it-Q4_0.gguf").path)
        let notesKinds = (env["LOCALREEL_PROOF_NOTES"] ?? "golden").split(separator: ",").map(String.init)
        // every golden folder with an inputs.json (names are the owner's, so none is written here)
        let found = ((try? FileManager.default.contentsOfDirectory(atPath: golden)) ?? []).filter { FileManager.default.fileExists(atPath: "\(golden)/\($0)/inputs.json") }.sorted()
        let only = env["LOCALREEL_PROOF_GOLDENS"].map { $0.split(separator: ",").map(String.init) } ?? found
        let node = Harness(tool: here.appendingPathComponent("tools/story-lint.mjs"), golden: golden)
        try await node.start()
        defer { node.stop() }

        var all: [JSONValue] = []
        for name in which.split(separator: ",").map(String.init) {
            guard let w = lineWriter(named: name, model: model) as? WriterChain else { print("PROOF no writer \(name)"); continue }
            w.checker = node
            if name == "llama" { _ = try? await (w.drafter as? PhraseLoading)?.warm() }
            for notes in notesKinds {
                for g in only {
                    w.clearLog()
                    var items: JSONValue? = nil
                    var notesSeconds = 0.0
                    if notes == "labels" {
                        let t0 = Date()
                        items = try await Self.labelItems(golden: URL(fileURLWithPath: golden).appendingPathComponent(g), phrasing: name == "bank" ? nil : w.drafter as? PhraseModel)
                        notesSeconds = Date().timeIntervalSince(t0)
                    }
                    let done = try await node.run(golden: g, items: items, writer: w)
                    let log = w.log
                    let lineEvents = log.filter { $0.kind == "line" || $0.kind == "retry" || $0.kind == "choose" }
                    let secs = lineEvents.compactMap(\.seconds).reduce(0, +), outT = lineEvents.compactMap(\.outTokens).reduce(0, +)
                    let beats = done["plan"]?["beats"]?.array ?? []
                    let lines: [JSONValue] = beats.compactMap { b in
                        let t = (b["say"]?.string).flatMap { $0.isEmpty ? nil : $0 } ?? (b["text"]?.string).flatMap { $0.isEmpty ? nil : $0 }
                        return t.map { ["role": b["role"] ?? "", "item": b["shots"]?[0]?["item"] ?? "", "start": b["shots"]?[0]?["start"] ?? 0, "line": .string($0)] }
                    }
                    let words = lines.compactMap { $0["line"]?.string }.map(Text.wordsOf)
                    let row: JSONValue = [
                        "writer": .string(name), "notes": .string(notes), "golden": .string(g),
                        "path": done["path"] ?? nil, "error": done["error"] ?? nil, "seconds": .number((done["ms"]?.double ?? 0) / 1000), "notes_seconds": .number(notesSeconds),
                        "sends": done["sends"] ?? 0, "payoff": done["payoff"] ?? nil, "golden_payoff": done["golden_payoff"] ?? nil,
                        "story_issues": done["issues"] ?? [], "lint_left": done["check"] ?? [],
                        "refusals": .number(Double(log.filter { $0.kind == "refusal" }.count)), "fallbacks": .number(Double(log.filter { $0.kind == "fallback" }.count)),
                        "retries": .number(Double(log.filter { $0.kind == "retry" }.count)),
                        "backups": .number(Double(log.filter { $0.kind == "backup" }.count)), "chooses": .number(Double(log.filter { $0.kind == "choose" }.count)),
                        "bank_picks": .number(Double(log.filter { $0.kind == "bankpick" }.count)),
                        "softened": .number(Double(log.filter { $0.kind == "retry" && ($0.why ?? "").contains("praises") }.count)),
                        "model_calls": .number(Double(log.filter { ["line", "retry", "choose"].contains($0.kind) && ($0.seconds ?? 0) > 0 }.count)), "errors": .array(log.filter { $0.kind == "error" }.compactMap { $0.why.map(JSONValue.string) }),
                        "fallback_why": .array(w.fallbacks.map(JSONValue.string)), "patch_checks": .number(Double(log.filter { $0.kind == "patch" }.count)),
                        "model_seconds": .number(secs), "out_tokens": .number(Double(outT)), "tokens_per_second": .number(secs > 0 ? Double(outT) / secs : 0),
                        "words_mean": .number(words.isEmpty ? 0 : Double(words.reduce(0, +)) / Double(words.count)), "words_max": .number(Double(words.max() ?? 0)),
                        "peak_mb": .number(Self.peakMB()), "lines": .array(lines),
                    ]
                    all.append(row)
                    print("PROOF \(name) \(notes) \(g): \(done["path"]?["used"]?.string ?? "-") lint_left=\((done["check"]?.array ?? []).count) refusals=\(row["refusals"]!.int!) fallbacks=\(row["fallbacks"]!.int!) s=\(String(format: "%.1f", row["seconds"]!.double!)) peak=\(Int(Self.peakMB())) MB")
                    for l in lines { print("   \(l["role"]?.string ?? "") \(l["item"]?.string ?? ""): \(l["line"]?.string ?? "")") }
                    for i in done["check"]?.array ?? [] { print("   LINT \(i.string ?? "")") }
                    let e = JSONEncoder(); e.outputFormatting = [.prettyPrinted, .sortedKeys]
                    try e.encode(JSONValue.array(all)).write(to: outDir.appendingPathComponent("results.json"))
                }
            }
        }
        return true
    }

    /// The golden's items with their notes made again from what a phone knows: Vision scene labels of the frames, faces, sounds, words.
    static func labelItems(golden: URL, phrasing: PhraseModel?) async throws -> JSONValue {
        let inputs = try JSONDecoder().decode(JSONValue.self, from: Data(contentsOf: golden.appendingPathComponent("inputs.json")))
        var out: [JSONValue] = []
        for raw in inputs["items"]?.array ?? [] {
            var item = try JSONDecoder().decode(SensedItem.self, from: JSONEncoder().encode(raw))
            if item.desc?.sensitive == true { out.append(raw); continue } // kept out by the engine either way
            item.desc = nil
            var labels: [SceneLabel] = []
            for f in item.frames {
                let req = VNClassifyImageRequest()
                let h = VNImageRequestHandler(url: URL(fileURLWithPath: f.small ?? f.file))
                try? h.perform([req])
                for o in (req.results ?? []).filter({ $0.confidence >= 0.3 }).prefix(8) { labels.append(SceneLabel(t: f.t, label: o.identifier, conf: Double(o.confidence))) }
            }
            item.labels = labels
            let ws = Workspace(root: FileManager.default.temporaryDirectory, cache: FileManager.default.temporaryDirectory)
            item.desc = try await LabelNotes(phrasing: phrasing).notes(for: item, workspace: ws)
            out.append(try JSONValue(encoding: item))
        }
        return .array(out)
    }

    static func peakMB() -> Double {
        var info = task_vm_info_data_t()
        var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<natural_t>.size)
        let kr = withUnsafeMutablePointer(to: &info) { $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count) } }
        return kr == KERN_SUCCESS ? Double(info.ledger_phys_footprint_peak) / 1_048_576 : 0
    }
}

/// Loads a model before the first timed line.
protocol PhraseLoading { func warm() async throws }
#if canImport(llama)
extension LlamaWriter: PhraseLoading { func warm() async throws { try await load() } }
#endif

/// node tools/story-lint.mjs over stdio JSON lines.
final class Harness: PlanChecking, @unchecked Sendable {
    let tool: URL, golden: String
    let proc = Process(), inPipe = Pipe(), outPipe = Pipe()
    private let lock = NSLock()
    private var waiting: [String: CheckedContinuation<JSONValue, Error>] = [:]
    private var ready: CheckedContinuation<Void, Never>?
    private var writer: LineWriting?
    private var n = 0

    init(tool: URL, golden: String) { self.tool = tool; self.golden = golden }

    func start() async throws {
        proc.executableURL = URL(fileURLWithPath: "/usr/bin/env")
        proc.arguments = ["node", tool.path]
        var env = ProcessInfo.processInfo.environment
        env["LOCALREEL_GOLDEN"] = golden
        proc.environment = env
        proc.standardInput = inPipe; proc.standardOutput = outPipe
        try proc.run()
        Thread.detachNewThread { [self] in
            var buf = Data()
            while true {
                let d = outPipe.fileHandleForReading.availableData
                if d.isEmpty { break }
                buf += d
                while let nl = buf.firstIndex(of: 0x0A) {
                    let line = buf[buf.startIndex ..< nl]; buf = Data(buf[(nl + 1)...])
                    if let m = try? JSONDecoder().decode(JSONValue.self, from: line) { handle(m) }
                }
            }
        }
        await withCheckedContinuation { c in lock.withLock { ready = c } }
    }

    func stop() { write(["type": "quit"]); proc.waitUntilExit() }

    private func write(_ m: JSONValue) {
        guard let d = try? JSONEncoder().encode(m) else { return }
        lock.withLock { inPipe.fileHandleForWriting.write(d + Data([0x0A])) }
    }

    private func handle(_ m: JSONValue) {
        switch m["type"]?.string {
        case "ready": lock.withLock { ready?.resume(); ready = nil }
        case "send":
            let id = m["id"] ?? "", body = m["body"] ?? [:]
            let w = lock.withLock { writer }
            Task {
                do {
                    guard let w else { throw ReelError.failed("no writer") }
                    let r = WriterRequest(body: body), a = try await w.answer(r)
                    if ProcessInfo.processInfo.environment["LOCALREEL_PROOF_TRACE"] != nil {
                        print("TRACE \(r.kind)\n\(r.prompt.prefix(2500))\n-> \(a.text)")
                        if r.kind == .lines { for j in LinesAsk(r, brief: RollBrief(r)).jobs { print("FACTS \(j.n) \(j.kind) \(j.item): \(j.facts.list) obj2=\(j.facts.object2 ?? "-") | \(j.facts.sentence)") } }
                    }
                    write(["type": "answer", "id": id, "response": a.response])
                } catch { write(["type": "answer", "id": id, "error": .string("\(error)")]) }
            }
        case "checked", "done":
            let id = m["id"]?.string ?? ""
            lock.withLock { waiting.removeValue(forKey: id) }?.resume(returning: m["type"]?.string == "checked" ? m["issues"] ?? [] : m)
        default: break
        }
    }

    private func ask(_ m: JSONValue) async throws -> JSONValue {
        let id = lock.withLock { n += 1; return "q\(n)" }
        var m = m; m["id"] = .string(id)
        return try await withCheckedThrowingContinuation { c in
            lock.withLock { waiting[id] = c }
            write(m)
        }
    }

    func run(golden g: String, items: JSONValue?, writer: LineWriting) async throws -> JSONValue {
        lock.withLock { self.writer = writer }
        return try await ask(["type": "run", "golden": .string(g), "items": items ?? nil])
    }

    func checkPlan(_ plan: JSONValue) async throws -> [String] {
        (try await ask(["type": "check", "plan": plan])).array?.compactMap(\.string) ?? []
    }
}
#endif
