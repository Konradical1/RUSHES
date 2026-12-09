import Foundation
import LocalReel
import ReelCore
import ReelEngineJS
import ReelSprites
import ReelVoice
import ReelWriters

// THE ADAPTER: the only file in the app that calls the LocalReel package. When a package signature changes, fix it here.
// (The RushesLabStub target builds LabStub.swift instead, with no package.)
//
// Package calls: MakeOptions (+ fillDefaults), DeviceProbe.now, ReelMaker.init + make(files:workspace:output:onStage:), StageEvent, MakeResult, MakeFailure, Workspace.init,
// EngineRoot.init, Genre, EngineJS.bundledScript, Fonts.files, AppleWriter.availability, ReelJSON.encoder, Log.sink, FishVoice.noCredit.

enum Lab {
    static let linked = "LocalReel"

    /// Package-side facts for the Device screen.
    static func facts() -> [(String, String)] {
        var llama = "not compiled in (no vendor-local llama.xcframework at build time)"
        #if canImport(llama)
        llama = "compiled in"
        #endif
        return [
            ("Package", linked),
            ("Engine bundle", EngineJS.bundledScript.map { "\($0.lastPathComponent), \(Store.bytes(Store.size($0)))" } ?? "missing: run scripts/build-bundle.sh"),
            ("llama.cpp", llama),
            ("Engine fonts", "\(Fonts.files.count) bundled"),
            ("Apple writer (package)", AppleWriter.availability),
        ]
    }

    /// One short llama answer with the bundled model, its exact error if any (the make's fallbacks do not say why a line failed).
    static func llamaAnswer() async -> String {
        guard let m = Store.model else { return "not asked (no model)" }
        let t0 = Date()
        do {
            let d = try await LlamaWriter(model: m).complete(system: "Answer in one word.", examples: [], user: "The colour of a ripe banana?", maxTokens: 8, seed: 0)
            return String(format: "%.1f s (load included): ", Date().timeIntervalSince(t0)) + d.text.prefix(40)
        } catch {
            let head = (try? FileHandle(forReadingFrom: m).read(upToCount: 4)).map { String(decoding: $0, as: UTF8.self) } ?? "unreadable"
            return String(format: "failed after %.1f s: ", Date().timeIntervalSince(t0)) + "\(error)".prefix(600) + " (first bytes: \(head))"
        }
    }

    static func make(_ job: LabJob, events: LabEvents) async -> LabRun {
        let s = job.settings
        guard let genre = Genre(rawValue: s.genre), genre.isSupported else { return .failed("genre \(s.genre) is not made on the device") }
        guard let rootURL = job.engineRoot else { return .failed("no engine root in this build: run scripts/pack-engine-root.sh, then App/build.sh") }
        if s.writer == "llama" || s.notes == "llama" || s.notes == "gemma", job.model == nil {
            return .failed("llama: no model file (Documents/models/*.gguf or the bundle)")
        }
        Log.sink = { level, line in events.log("[\(level.rawValue)] \(line)") }
        defer { Log.sink = nil }
        var o = MakeOptions()
        o.genre = genre
        o.model = job.model
        o.fishKey = job.fishKey.isEmpty ? nil : job.fishKey
        // "auto": the package's default set-up for this device (LocalReel SetUp.swift), the same rule as the Mac's CLI. The package falls
        // back to the stand-in itself (and says so in the report) when Fish fails.
        let device = await DeviceProbe.now(model: job.model, fishKey: o.fishKey)
        _ = o.fillDefaults(on: device, notes: s.notes, writer: s.writer, voice: s.voice == "offline" ? "standin" : s.voice)
        // Launch arguments `-name <make name> -owner <Name>` (the seeds of music, effects, transitions) match a Mac make of the same roll.
        let d = UserDefaults.standard
        o.name = d.string(forKey: "name") ?? genre.rawValue.capitalized
        o.owner = d.string(forKey: "owner") ?? ""
        FishVoice.noCredit = true // ponytail: the free Fish model only (the account has no credit); drop when it has

        o.root = EngineRoot(rootURL)
        do {
            let fm = FileManager.default
            let ws = Workspace(root: job.folder.appendingPathComponent("work", isDirectory: true), cache: job.cache)
            try fm.createDirectory(at: ws.root, withIntermediateDirectories: true)
            try fm.createDirectory(at: ws.cache, withIntermediateDirectories: true)
            let (notesUsed, writerUsed) = (o.notes, o.writer)
            let onStage: StageCallback = { e in
                if let t = e.timing {
                    if ["notes", "story"].contains(e.stage) { events.call(WriterCall(kind: "\(e.stage) (\(e.stage == "notes" ? notesUsed : writerUsed))", seconds: t.seconds)) }
                } else if let p = e.progress {
                    if e.stage == "render" { events.progress(p) }
                } else {
                    events.stage(e.stage)
                }
            }
            do {
                let result = try await ReelMaker(o).make(files: job.files, workspace: ws, output: job.folder.appendingPathComponent("reel.mp4"), onStage: onStage)
                var run = LabRun(reel: result.reel, engineReport: try? ReelJSON.encoder(pretty: true).encode(result.report))
                run.title = result.plan.title
                run.endCard = result.plan.end_card
                run.lines = result.plan.beats.enumerated().map { i, b in
                    let parts = [b.say.isEmpty ? nil : "say: \(b.say)", b.text.isEmpty ? nil : "text: \(b.text)"].compactMap { $0 }
                    return "\(i + 1). " + (parts.isEmpty ? "(no line)" : parts.joined(separator: "  "))
                }
                return run
            } catch let f as MakeFailure {
                return LabRun(engineReport: try? ReelJSON.encoder(pretty: true).encode(f.report), error: "\(f.error)")
            }
        } catch {
            return .failed("\(error)")
        }
    }
}
