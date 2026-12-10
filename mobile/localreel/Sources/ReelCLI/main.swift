// localreel: the Mac command-line tool for the on-device reel maker (README.md "Making a reel").
import AVFoundation
import Foundation
import LocalReel
import ReelAudio
import ReelCore
import ReelEngineJS
import ReelSenses
import ReelSprites
import ReelVideo
import ReelVoice
import ReelWriters

let usage = """
usage: localreel make <folder or files...> --genre recap|roast [--writer auto|bank|apple|llama] [--notes auto|labels|apple|llama|gemma] [--voice auto|fish|standin|none]
                      --out <dir> [--model <gguf>] [--seed N] [--owner Name] [--name makeName] [--root <engine root>] [--cache <dir>]
                      [--fish-free] [--keep] [--words-out <file> | --story <file>]
       localreel make --replay <golden dir> [--sense] --out <dir> [--tts-cache <dir>] [--keep]
       localreel compare <ours.mp4> <golden.mp4>     (macOS: ffmpeg/ffprobe as instruments)
       localreel probe [--model <gguf>]     (what runs here and the default set-up)
       localreel sense <file>
       localreel render <golden dir> [--out reel.mp4] [--work dir]   (the golden's renderplan.json and the engine's own sprite PNGs)
FISH_API_KEY in the environment for --voice fish (only text goes to api.fish.audio; nothing else leaves the machine).
The words way without the app: --words-out <file> writes the words request (what a 'words' make sends up) and stops; --story <file> takes
the server's answer ({"plan": ...}, e.g. from `node rushes.mjs script`) and finishes the reel from that plan (no plan: the bank writes).
"""

/// `--key value` options, `--flag` switches and the plain arguments.
struct Args {
    static let switches: Set<String> = ["sense", "fish-free", "keep"]
    var plain: [String] = []
    var options: [String: String] = [:]
    var flags: Set<String> = []
    init(_ argv: [String]) {
        var i = 0
        while i < argv.count {
            let a = argv[i]
            if a.hasPrefix("--") {
                let k = String(a.dropFirst(2))
                if Args.switches.contains(k) { flags.insert(k); i += 1 }
                else if i + 1 < argv.count { options[k] = argv[i + 1]; i += 2 }
                else { fail("--\(k) needs a value") }
            } else { plain.append(a); i += 1 }
        }
    }
}

func fail(_ s: String) -> Never {
    FileHandle.standardError.write(Data("localreel: \(s)\n".utf8))
    exit(1)
}
func say(_ s: String) { FileHandle.standardError.write(Data("\(s)\n".utf8)) }

func printJSON<T: Encodable>(_ v: T) throws {
    print(String(decoding: try ReelJSON.encoder(pretty: true).encode(v), as: UTF8.self))
}

let argv = Array(CommandLine.arguments.dropFirst())
guard let command = argv.first else { fail(usage) }
let args = Args(Array(argv.dropFirst()))
let cwd = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
func path(_ p: String) -> URL { URL(fileURLWithPath: (p as NSString).expandingTildeInPath, relativeTo: cwd).standardizedFileURL }
let env = ProcessInfo.processInfo.environment

do {
    switch command {
    case "probe":
        let p = ProcessInfo.processInfo
        let device = await DeviceProbe.now(model: args.options["model"].map(path) ?? (env["LOCALREEL_MODEL"].map(path) ?? path("models-local/gemma-4-E2B-it-Q4_0.gguf")), fishKey: env["FISH_API_KEY"])
        let senses = await AppleSenses.capabilities()
        var llama = "not compiled in (no vendor-local llama.xcframework when this was built)"
        if lineWriter(named: "llama", model: URL(fileURLWithPath: "/dev/null")) != nil { llama = "compiled in" }
        try printJSON([
            "device": JSONValue.string(ReelReport.deviceDescription),
            "memoryGB": .number((Double(p.physicalMemory) / 1_073_741_824 * 10).rounded() / 10),
            "footprintMB": .number((Memory.footprintMB * 10).rounded() / 10),
            "cores": .number(Double(p.activeProcessorCount)),
            "appleModel": .string(AppleWriter.availability),
            "llama": .string(llama),
            "speech": .string(senses.speech),
            "sceneLabels": .string(senses.labels),
            "fonts": .number(Double(Fonts.files.count)),
            "engineBundle": .string(EngineJS.bundledScript?.path ?? "missing (scripts/build-bundle.sh)"),
            "engineRoot": .string(MakeOptions.defaultRoot.path),
            "fishKey": .string((env["FISH_API_KEY"] ?? "").isEmpty ? "not set" : "set"),
            "probe": try JSONValue(encoding: device),
            "defaultSetUp": .object(["recap": try JSONValue(encoding: MakeOptions.defaultSetUp(.recap, on: device)),
                                     "roast": try JSONValue(encoding: MakeOptions.defaultSetUp(.roast, on: device))]),
        ] as [String: JSONValue])

    case "sense":
        guard let p = args.plain.first else { fail(usage) }
        let ws = try Workspace.make(under: path(args.options["work"] ?? "work"), name: "sense")
        try printJSON(try await AppleSenses().roll([path(p)], workspace: ws).items)

    case "render":
        guard let p = args.plain.first else { fail(usage) }
        let dir = path(p)
        let tl = try ReelJSON.read(TimelineDump.self, from: dir.appendingPathComponent("tl.json")).tl
        let inputs = try ReelJSON.read(EngineInputs.self, from: dir.appendingPathComponent("inputs.json"))
        let ws = try Workspace.make(under: path(args.options["work"] ?? "work"), name: "render")
        let out = path(args.options["out"] ?? ws.root.appendingPathComponent("reel.mp4").path)
        let plan = try ReelJSON.read(RenderPlan.self, from: dir.appendingPathComponent("renderplan.json"))
        let overlays = try GoldenOverlayProvider(overlays: dir.appendingPathComponent("overlays.json"), plan: plan)
        var job = RenderJob(timeline: tl, plan: plan, look: inputs.look, root: .checkout(), overlays: overlays, output: out, workspace: ws)
        job.audio = try await ReelMixer().mix(job, to: ws.root.appendingPathComponent("mix.m4a")).file
        print(try await ReelRenderer().render(job).path)

    case "make":
        guard let outArg = args.options["out"] else { fail("make needs --out <dir>\n" + usage) }
        let out = path(outArg)
        try FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
        var o = MakeOptions()
        let replay = args.options["replay"].map(path)
        if let replay {
            let inputs = try ReelJSON.read(EngineInputs.self, from: replay.appendingPathComponent("inputs.json"))
            guard let g = Genre(rawValue: inputs.genre) else { fail("unknown genre in \(replay.path)") }
            o.genre = g
            o.ttsCache = path(args.options["tts-cache"] ?? EngineRoot.checkout().url("cache/tts").path)
        } else {
            guard let g = Genre(rawValue: args.options["genre"] ?? ""), g.isSupported else { fail("--genre recap|roast\n" + usage) }
            o.genre = g
            o.ttsCache = args.options["tts-cache"].map(path)
        }
        o.seed = Int(args.options["seed"] ?? "0") ?? 0
        o.owner = args.options["owner"] ?? ""
        o.name = args.options["name"]
        o.model = args.options["model"].map(path) ?? (env["LOCALREEL_MODEL"].map(path) ?? path("models-local/gemma-4-E2B-it-Q4_0.gguf"))
        o.fishKey = env["FISH_API_KEY"]
        // what is not asked for (or "auto") comes from the default set-up for this Mac (SetUp.swift)
        let device = await DeviceProbe.now(model: o.model, fishKey: o.fishKey)
        let setUp = o.fillDefaults(on: device, notes: args.options["notes"], writer: args.options["writer"], voice: args.options["voice"])
        if replay == nil { say("set-up: notes \(o.notes), writer \(o.writer), voice \(o.voice) (default: \(setUp.notes), \(setUp.writer), \(setUp.voice))") }
        if let r = args.options["root"] { o.root = EngineRoot(path(r)) }
        if args.flags.contains("fish-free") { FishVoice.noCredit = true }
        let wordsOut = args.options["words-out"].map(path)
        if let wordsOut {
            try? FileManager.default.removeItem(at: wordsOut)
            // the make stops right after the request is written: CancellationError is the one error the words step does not fall back on
            o.way = "words"
            o.story = { request in try request.write(to: wordsOut); throw CancellationError() }
        } else if let story = args.options["story"].map(path) {
            o.way = "words"
            o.story = { _ in try Data(contentsOf: story) }
        }
        let ws = Workspace(root: out.appendingPathComponent("work", isDirectory: true), cache: path(args.options["cache"] ?? "work/cache"))
        try? FileManager.default.removeItem(at: ws.root)
        try FileManager.default.createDirectory(at: ws.root, withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: ws.cache, withIntermediateDirectories: true)
        let reel = out.appendingPathComponent("reel.mp4"), reportURL = out.appendingPathComponent("report.json")
        try? FileManager.default.removeItem(at: reel)
        let maker = ReelMaker(o)
        let lastShown = LockedDouble()
        let onStage: StageCallback = { e in
            if let t = e.timing { say("  " + e.stage.padding(toLength: 12, withPad: " ", startingAt: 0) + String(format: "%7.2f s  %6.0f MB", t.seconds, t.peakMB ?? 0)) }
            else if let p = e.progress { if p - lastShown.swap(p) >= 0.25 { say(String(format: "  %@ %3.0f%%", e.stage, p * 100)) } }
            else { lastShown.set(0); say("> \(e.stage)") }
        }
        do {
            let result: MakeResult
            if let replay {
                result = try await maker.replay(golden: replay, sense: args.flags.contains("sense"), workspace: ws, output: reel, onStage: onStage)
            } else {
                var files: [URL] = []
                for p in args.plain {
                    let u = path(p)
                    var dir: ObjCBool = false
                    if FileManager.default.fileExists(atPath: u.path, isDirectory: &dir), dir.boolValue {
                        files += try FileManager.default.contentsOfDirectory(at: u, includingPropertiesForKeys: nil, options: .skipsHiddenFiles).sorted { $0.path < $1.path }
                    } else { files.append(u) }
                }
                guard !files.isEmpty else { fail("no media given\n" + usage) }
                result = try await maker.make(files: files, workspace: ws, output: reel, onStage: onStage)
            }
            try ReelJSON.write(result.report, to: reportURL)
            try ReelJSON.write(result.renderPlan.tl, to: out.appendingPathComponent("tl.json"))
            try ReelJSON.write(result.inputs, to: out.appendingPathComponent("inputs.json"))
            if !args.flags.contains("keep") { try? FileManager.default.removeItem(at: ws.root) }
            say("writer \(result.report.writer) (\(result.report.modelVariant ?? "-")), notes \(result.report.notesMaker ?? "-"), voice \(result.report.voice ?? "-"), \(result.report.totalSeconds) s, peak \(result.report.memoryPeakMB ?? 0) MB")
            for f in result.report.fallbacks { say("  fallback: \(f)") }
            for l in result.report.lines ?? [] { say("  \(l.beat). [\(l.item ?? "-")] \(l.say.isEmpty ? "" : "say: \(l.say)  ")\(l.text.isEmpty ? "" : "text: \(l.text)")") }
            say("music: \(result.report.musicCredit ?? "no credit needed"), engine \(result.report.engine ?? "unstamped"), poster \(result.poster.lastPathComponent)")
            print(reel.path)
        } catch let f as MakeFailure {
            if let wordsOut, f.error is CancellationError, FileManager.default.fileExists(atPath: wordsOut.path) {
                say("words request written (the make stops here): \(wordsOut.path)")
                print(wordsOut.path)
                exit(0)
            }
            try ReelJSON.write(f.report, to: reportURL)
            fail("\(f.error) (report: \(reportURL.path))")
        }

    case "compare":
        #if os(macOS)
        guard args.plain.count == 2 else { fail(usage) }
        try printJSON(try Compare.run(path(args.plain[0]), path(args.plain[1])))
        #else
        fail("compare runs on the Mac only")
        #endif

    default:
        fail(usage)
    }
} catch {
    fail("\(error)")
}

final class LockedDouble: @unchecked Sendable {
    private let lock = NSLock()
    private var v = 0.0
    func set(_ x: Double) { lock.withLock { v = x } }
    /// Sets `x` when it moved on by a quarter, returns the old value.
    func swap(_ x: Double) -> Double { lock.withLock { let old = v; if x - old >= 0.25 { v = x }; return old } }
}
