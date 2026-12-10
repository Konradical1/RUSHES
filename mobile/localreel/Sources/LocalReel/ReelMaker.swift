import AVFoundation
import Foundation
import ImageIO
import ReelAudio
import ReelCore
import ReelEngineJS
import ReelSenses
import ReelSprites
import ReelVideo
import ReelVoice
import ReelWriters

/// What a make is asked for. Everything has a default; `root` is the packed engine root when it exists, else the engine checkout.
public struct MakeOptions: Sendable {
    public var genre: Genre = .recap
    /// "bank" | "apple" (Foundation Models) | "llama" (the bundled GGUF through llama.cpp).
    public var writer = "bank"
    /// "labels" (Vision scene labels, faces, sounds, words: no model) | "apple" (labels + Apple's grounded rephrasing; its own eyes on
    /// iOS/macOS 27) | "llama" (labels + the GGUF's grounded rephrasing).
    public var notes = "labels"
    /// "fish" (Fish Audio with `fishKey`, the only network call) | "relay" (Fish through our server, `relay`; never the stand-in: a line it
    /// cannot get fails the make) | "standin" (AVSpeechSynthesizer, offline) | "none" (no narration). Recap never speaks.
    public var voice = "standin"
    /// The day's seed (payoff rotation, wordings).
    public var seed = 0
    public var owner = ""
    /// The make's name: seeds the music, effects and transitions (the engine's make name). nil: "localreel-<genre>".
    public var name: String?
    /// The GGUF for "llama" (writer or notes).
    public var model: URL?
    public var fishKey: String?
    public var root: EngineRoot = MakeOptions.defaultRoot
    /// Fish lines by the engine's cache keys (`<key>.mp3`). nil: the workspace's cache/tts.
    public var ttsCache: URL?
    /// The default set-up the fields were filled from (fillDefaults), for the report.
    public var setUp: SetUp?
    /// "words" | "phone" when the app makes the reel (makeReel); nil for the CLI and the Lab. words: `story` writes it.
    public var way: String?
    /// words: gets the words request (Words.swift), answers {"plan": ...} or nil; nil, a throw or a plan that does not fit: the bank writes.
    public var story: (@Sendable (Data) async throws -> Data?)?
    /// Our server's voice (voice "relay"). Set: NetGuard lets that host through and nothing else.
    public var relay: VoiceRelay?
    public init() {}

    public static var defaultRoot: EngineRoot {
        FileManager.default.fileExists(atPath: EngineRoot.packed().stackLevels.path) ? .packed() : .checkout()
    }
}

/// A stage starting (`timing` nil), moving (`progress`), or done (`timing`).
public struct StageEvent: Sendable {
    public var stage: String
    public var timing: StageTiming?
    public var progress: Double?
}
public typealias StageCallback = @Sendable (StageEvent) -> Void

/// "Make a reel from these media files": the server engine's make, on the device. sense (ingest: roll(), duplicates, places) -> notes ->
/// finishNotes -> story (the engine's skeleton flow, its lint/repair/fallback, every model call to the chosen writer) -> voice -> prepare ->
/// timeline -> renderPlan (every sprite frame as a draw list) -> mix -> render (sprites drawn by ReelSprites as the frames go). Every
/// stage is timed with its peak memory; the report lists every fallback. Cancel the task to stop between (and inside most) stages.
public final class ReelMaker: @unchecked Sendable {
    public let options: MakeOptions
    public let net: NetGuard
    public init(_ options: MakeOptions) {
        self.options = options
        // the one host a make may talk to: the relay's, else Fish's when a key is given, else none
        net = NetGuard(allowedHosts: options.relay.map { Set([$0.url.host].compactMap { $0 }) } ?? ((options.fishKey ?? "").isEmpty ? [] : NetGuard.defaultHosts))
    }

    var genre: Genre { options.genre }
    var name: String { options.name ?? "localreel-\(options.genre.rawValue)" }

    func engine(_ ws: Workspace) -> EngineJS {
        EngineJS(loudness: LoudnessMeter(), root: options.root, fonts: Fonts.files.first?.deletingLastPathComponent(), work: ws.root)
    }

    // MARK: - a fresh make

    public func make(files: [URL], workspace ws: Workspace, output: URL, onStage: StageCallback? = nil) async throws -> MakeResult {
        let run = Run(self, ws: ws, onStage: onStage)
        do {
            let engine = engine(ws)
            let roll = try await run.stage("sense") { try await AppleSenses().roll(files, workspace: ws) }
            guard !roll.items.isEmpty else { throw ReelError.failed("nothing in this roll could be read (\(roll.skipped.map { "\($0.name): \($0.why)" }.joined(separator: "; ")))") }
            run.report.extra["skipped"] = .array(roll.skipped.map { .string("\($0.name): \($0.why)") })
            run.report.extra["items"] = .number(Double(roll.items.count))

            let notes = notesMaker(run)
            run.report.notesMaker = notes.name
            let described = try await run.stage("notes") {
                try await roll.items.asyncMap { var it = $0; it.desc = try await notes.notes(for: it, workspace: ws); return it }
            }
            await closeEyes()
            let finished = try await run.stage("finishNotes") { try await engine.finishNotes(described) }
            let plan = try await run.stage("story") {
                if options.way == "words", let p = try await wordsStory(engine, items: finished.items, files: files, run: run) { return p }
                return try await story(engine, items: finished.items, run: run)
            }
            await unloadModels() // nothing asks a model after the story: its memory goes back before the mix and the render
            run.report.lines = plan.beats.enumerated().map { ReportLine(beat: $0 + 1, item: $1.shots.first?.item, say: $1.say, text: $1.text) }
            run.report.title = plan.title

            let vo = try await run.stage("voice") { try await speak(plan, ws: ws, run: run) }
            let inputs = try await run.stage("prepare") {
                try await engine.prepare(PrepareRequest(name: name, owner: options.owner, genre: genre, plan: plan, items: finished.items, vo: vo,
                                                        muted: finished.muted, assets: AssetFolders()))
            }
            return try await tail(engine, inputs: inputs, plan: plan, run: run, output: output)
        } catch {
            throw MakeFailure(error: error, report: run.finish(error))
        }
    }

    // MARK: - a golden's replay

    /// The golden's own items, notes and plan, and its voice lines from the engine's cache (RUSHES_TTS_CACHE_ONLY), through this package's
    /// prepare -> timeline -> renderPlan -> sprites -> mix -> render: what differs from the golden's reel.mp4 is ours. `sense`: the media
    /// sensed again by ReelSenses first (the golden notes kept on each item), to see how far our senses move the reel.
    public func replay(golden dir: URL, sense: Bool, workspace ws: Workspace, output: URL, onStage: StageCallback? = nil) async throws -> MakeResult {
        let run = Run(self, ws: ws, onStage: onStage)
        run.report.writer = "golden"; run.report.notesMaker = "golden"
        do {
            let engine = engine(ws)
            let golden = try ReelJSON.read(EngineInputs.self, from: dir.appendingPathComponent("inputs.json"))
            guard let genre = Genre(rawValue: golden.genre), genre == options.genre else { throw ReelError.failed("the golden is a \(golden.genre), not a \(options.genre)") }
            var items = golden.items
            if sense {
                let roll = try await run.stage("sense") { try await AppleSenses().roll(golden.items.map { URL(fileURLWithPath: $0.file) }, workspace: ws) }
                items = try golden.items.map { g in
                    guard var it = roll.items.first(where: { $0.file == g.file }) else { throw ReelError.failed("\(g.id) (\(g.name)) was not sensed again: \(roll.skipped)") }
                    if it.id != g.id { run.report.fallbacks.append("sense: \(g.name) is \(it.id) here, \(g.id) in the golden (the golden's id kept)") }
                    it.id = g.id
                    it.desc = g.desc
                    return it
                }
            }
            let plan = golden.plan
            run.report.lines = plan.beats.enumerated().map { ReportLine(beat: $0 + 1, item: $1.shots.first?.item, say: $1.say, text: $1.text) }
            run.report.title = plan.title
            let vo: [VoiceLine?] = try await run.stage("voice") {
                guard genre.isVoiced else { return plan.beats.map { _ in nil } }
                let preset = FishPreset.byGenre[genre] ?? .roast
                let fish = FishVoice(apiKey: "", guardian: net, preset: preset, cache: options.ttsCache, cacheOnly: true)
                let spoken = try await fish.speak(lines: plan.beats.map(\.say), voice: preset.id, into: try ws.dir("vo"))
                run.report.voice = spoken.use.by + " (cache only)"
                return spoken.vo
            }
            // the roll's seed is "<make name>|<items>|<last hash>": the make name the golden was made under
            let made = golden.seeds["roll"]?.split(separator: "|").dropLast(2).joined(separator: "|") ?? name
            let inputs = try await run.stage("prepare") {
                try await engine.prepare(PrepareRequest(name: made, owner: golden.owner, genre: genre, plan: plan, items: items, vo: vo, muted: golden.muted, assets: AssetFolders()))
            }
            return try await tail(engine, inputs: inputs, plan: plan, run: run, output: output)
        } catch {
            throw MakeFailure(error: error, report: run.finish(error))
        }
    }

    // MARK: - stages

    /// prepare's inputs -> reel.mp4: timeline, renderPlan with every sprite frame, the mix (AAC, so the master measures what is muxed), render.
    func tail(_ engine: EngineJS, inputs: EngineInputs, plan: Plan, run: Run, output: URL) async throws -> MakeResult {
        let ws = run.ws
        let cut = try await run.stage("timeline") { try await engine.timelineOutput(inputs, work: ws.root) }
        let rp = try await run.stage("renderPlan") {
            try await engine.renderPlan(RenderPlanRequest(genre: genre, tl: cut.tl, bed: cut.bed, frames: true, owner: inputs.owner, plan: cut.plan))
        }
        // the engine's own checks of the finished cut, as rushes.mjs reports them: pace() (T1 to T10) and onFaces() (T11) in pace_breaks
        let breaks = (cut.pace?["breaks"]?.array ?? []) + (rp.breaks?.array ?? [])
        run.report.extra["pace_breaks"] = .array(breaks)
        run.report.extra["talk_share"] = cut.pace?["talk"] ?? .null
        let sprites = SpriteFrames(plan: rp)
        var job = RenderJob(timeline: rp.tl, plan: rp, look: inputs.look, root: options.root, overlays: sprites, output: output, workspace: ws,
                            options: RenderOptions(progress: run.progress("render")))
        let mixed = try await run.stage("mix") { try await ReelMixer(progress: run.progress("mix")).mix(job, to: ws.root.appendingPathComponent("mix.m4a")) }
        job.audio = mixed.file
        run.report.extra["loudness"] = try mixed.loudness.map { try JSONValue(encoding: $0) } ?? .null
        let poster = output.deletingPathExtension().appendingPathExtension("jpg")
        let reel = try await run.stage("render") {
            let r = try await ReelRenderer().render(job)
            try await Self.poster(r, to: poster)
            return r
        }
        run.report.output = reel.path
        let facts = await Self.facts(reel)
        run.report.extra["reel"] = facts
        run.report.seconds = facts["seconds"]?.double
        run.report.musicCredit = cut.bed?["credit"]?.string
        run.report.extra["spritesHeldMB"] = .number((Double(sprites.heldBytes) / 1_048_576 * 10).rounded() / 10)
        run.report.extra["shots"] = .number(Double(rp.tl.shots.count))
        return MakeResult(reel: reel, poster: poster, report: run.finish(nil), plan: plan, renderPlan: rp, inputs: inputs)
    }

    /// The notes maker asked for, or the labels alone when its model is not here (said in the report).
    func notesMaker(_ run: Run) -> NotesMaking {
        switch options.notes {
        case "apple":
            if AppleWriter.availability == "available" { return AppleNotes() }
            run.report.fallbacks.append("notes apple: \(AppleWriter.availability): labels only")
        case "llama":
            if let w = llama() { return w.notesMaker }
            run.report.fallbacks.append("notes llama: \(llamaWhy): labels only")
        case "gemma":
            if let w = llama() {
                let (eyes, why) = w.eyes()
                if let eyes { return eyes }
                run.report.fallbacks.append("notes gemma: \(why): labels only")
            } else { run.report.fallbacks.append("notes gemma: \(llamaWhy): labels only") }
        case "labels": break
        default: run.report.fallbacks.append("notes \(options.notes): unknown, labels only")
        }
        return LabelNotes()
    }

    var llamaWhy: String {
        guard let m = options.model else { return "no model file given (--model)" }
        return FileManager.default.fileExists(atPath: m.path) ? "llama.cpp is not compiled into this build" : "no model file at \(m.path)"
    }
    private var llamaChain: WriterChain?
    /// One LlamaWriter for the notes and the lines (one model in memory).
    func llama() -> WriterChain? {
        if let llamaChain { return llamaChain }
        guard let m = options.model, FileManager.default.fileExists(atPath: m.path), let c = lineWriter(named: "llama", model: m) as? WriterChain else { return nil }
        llamaChain = c
        return c
    }

    /// The picture projector's memory (about 0.6 GB) once the notes are made.
    func closeEyes() async { await llamaChain?.closeEyes() }
    /// The GGUF's memory (2 GB and more on a phone) once the story is told; the chain is dropped so nothing loads it again.
    func unloadModels() async {
        await llamaChain?.unload()
        llamaChain = nil
    }

    /// The writer asked for, or the bank when its model is not here.
    func writer(_ run: Run) -> WriterChain {
        switch options.writer {
        case "apple":
            // the model file too: Gemma writes a line Apple's guardrails refuse (on the phone it is not at the Mac's relative path)
            if AppleWriter.availability == "available", let c = lineWriter(named: "apple", model: options.model) as? WriterChain { return c }
            run.report.fallbacks.append("writer apple: \(AppleWriter.availability): bank lines")
        case "llama":
            if let c = llama() { return c }
            run.report.fallbacks.append("writer llama: \(llamaWhy): bank lines")
        case "bank": break
        default: run.report.fallbacks.append("writer \(options.writer): unknown, bank lines")
        }
        return WriterChain(drafter: BankWriter())
    }

    /// ai.mjs story() exactly (skeleton, lint, repair, patch, the plain cut when it all fails) with every model call to the writer. A writer
    /// that leaves the reel without words (the plain cut, or an engine error) is replaced by the bank and the story told again.
    func story(_ engine: EngineJS, items: [SensedItem], run: Run) async throws -> Plan {
        let request = StoryRequest(items: items, genre: genre, owner: options.owner, seed: options.seed)
        let check = EngineCheck(engine: engine, items: items, genre: genre, owner: options.owner)
        var chain = writer(run)
        chain.checker = check
        var plan: Plan?
        do { plan = try await engine.story(request, writer: chain) } catch is CancellationError { throw CancellationError() } catch {
            guard chain.drafter.name != "bank" else { throw error }
            run.report.fallbacks.append("writer \(chain.drafter.name): the story failed (\(String("\(error)".prefix(200)))): bank lines")
        }
        if let p = plan, p.extra["fallback"] == .bool(true), chain.drafter.name != "bank" {
            run.report.fallbacks.append("writer \(chain.drafter.name): the engine fell back to the plain cut (\(p.path?.why ?? "no reason given")): bank lines")
            plan = nil
        }
        run.note(chain)
        if plan == nil {
            await chain.unload()
            chain = WriterChain(drafter: BankWriter(), checker: check)
            plan = try await engine.story(request, writer: chain)
            run.note(chain)
        }
        await chain.unload() // the apple writer's Gemma backup too
        run.report.writer = chain.drafter.name
        run.report.modelVariant = chain.variant
        let p = plan!
        if p.extra["fallback"] == .bool(true) { run.report.fallbacks.append("story: the engine's plain cut, no words (\(p.path?.why ?? "no reason given"))") }
        if p.path?.used != "skeleton" { run.report.fallbacks.append("story: the skeleton was not used (\(p.path?.why ?? "-"))") }
        if let left = p.issues, !left.isEmpty { run.report.extra["lintLeft"] = .array(left.map { .string($0) }) }
        return p
    }

    /// words: the notes as words (WordsRequest: an allowlist, never a path, a picture or a box) to `options.story`, once; the plan it answers
    /// is used as it comes (the server ran the engine's checks on it). nil when there is none to use (no answer, an error, not a plan, a plan
    /// naming an item this roll does not have, or out of `bounded`): the bank writes it, and the report says why (`storyError`).
    func wordsStory(_ engine: EngineJS, items: [SensedItem], files: [URL], run: Run) async throws -> Plan? {
        let request = try WordsRequest.build(items: items, files: files, engine: EngineJS.engineVersion ?? "unknown", seed: options.seed,
                                             owner: options.owner, sfx: try await engine.effects(genre))
        run.report.extra["wordsBytes"] = .number(Double(request.count))
        func fail(_ why: String) -> Plan? {
            run.report.storyError = why
            run.report.fallbacks.append("writer words: \(why): bank lines")
            return nil
        }
        guard let ask = options.story else { return fail("no story service given") }
        let answer: Data?
        do { answer = try await ask(request) } catch is CancellationError { throw CancellationError() } catch { return fail(String("\(error)".prefix(200))) }
        try Task.checkCancellation()
        guard let answer else { return fail("no story came back") }
        guard let story = try? ReelJSON.decoder().decode(JSONValue.self, from: answer), let p = story["plan"], let plan: Plan = try? p.decode() else {
            return fail("the answer was not a plan")
        }
        let ids = Set(items.map(\.id)), unknown = Set(plan.beats.flatMap(\.shots).map(\.item)).subtracting(ids)
        guard !plan.beats.isEmpty, unknown.isEmpty else { return fail(plan.beats.isEmpty ? "the plan has no beats" : "the plan names items this roll does not have (\(unknown.sorted().joined(separator: ", ")))") }
        guard Self.bounded(plan) else { return fail("the plan is out of bounds (over 40 beats, a hold outside 0 to 10 s or a line over 300 characters)") }
        run.report.writer = story["writer"]?.string.map { "words (\($0))" } ?? "words"
        if let e = story["engine"]?.string { run.report.extra["storyEngine"] = .string(e) }
        if let usd = story["usd"]?.double { run.report.extra["storyUSD"] = .number(usd) }
        return plan
    }

    /// The narrator, one reel at a time (bleeps joined, Fish 5 lines at once). Fish with a key (the CLI, the Lab): the stand-in for every
    /// line if any Fish line fails. The relay (the app): never the stand-in; a line that cannot be had fails the make in plain words.
    func speak(_ plan: Plan, ws: Workspace, run: Run) async throws -> [VoiceLine?] {
        let none = plan.beats.map { _ in VoiceLine?.none }
        guard genre.isVoiced else { return none }
        var asked = options.voice
        if asked == "fish", (options.fishKey ?? "").isEmpty { run.report.fallbacks.append("voice fish: no FISH_API_KEY: the stand-in"); asked = "standin" }
        if asked == "relay", options.relay == nil { throw ReelError.failed(Self.signIn) }
        let preset = FishPreset.byGenre[genre] ?? .roast
        let voice: VoiceSpeaking
        switch asked {
        case "fish": voice = FishVoice(apiKey: options.fishKey!, guardian: net, preset: preset, cache: try options.ttsCache ?? ws.cacheDir("tts"))
        case "relay":
            var fish = FishVoice(apiKey: "", guardian: net, preset: preset, cache: try options.ttsCache ?? ws.cacheDir("tts"))
            fish.relay = options.relay
            fish.relay?.genre = genre.rawValue
            voice = fish
        case "standin": voice = StandInVoice()
        default:
            run.report.fallbacks.append("voice \(asked): no narration")
            run.report.voice = "none"
            return none
        }
        let spoken: SpokenLines
        do {
            spoken = try await voice.speak(lines: plan.beats.map(\.say), voice: preset.id, into: try ws.dir("vo"), fallback: asked == "fish" ? StandInVoice() : nil)
        } catch let e where asked == "relay" && !(e is CancellationError) {
            Log.error("voice relay: \(e)")
            throw ReelError.failed(Self.relayWords(e))
        }
        run.report.voice = spoken.use.by
        run.report.extra["voiceUse"] = try JSONValue(encoding: spoken.use)
        if let fell = spoken.use.fell { run.report.fallbacks.append("voice \(asked): \(fell): the stand-in for every line") }
        return spoken.vo
    }

    static let signIn = "Sign in again, then try again."
    /// A relay voice that failed, in the words the app shows as they are: the day's cap, signed out, or anything else.
    static func relayWords(_ error: Error) -> String {
        let e = error as? FishError
        if e?.isCap == true { return "Today's voice is used up. Try again tomorrow." }
        if e?.status == 401 { return signIn }
        return "The voice couldn't be reached. Check your connection and try again."
    }

    /// A plan from the server the phone will render: at most 40 beats, each held 0 to 10 s, no line over 300 UTF-16 units (as the voice relay counts them).
    static func bounded(_ plan: Plan) -> Bool {
        plan.beats.count <= 40 && plan.beats.allSatisfy { (0...10).contains($0.hold) && $0.say.utf16.count <= 300 && $0.text.utf16.count <= 300 }
    }

    /// The reel's poster, as the server makes it (worker lib.mjs: ffmpeg -ss 1 -frames:v 1): the frame at 1 s (a shorter reel: its middle), JPEG.
    static func poster(_ reel: URL, to jpg: URL) async throws {
        let a = AVURLAsset(url: reel)
        let g = AVAssetImageGenerator(asset: a)
        g.appliesPreferredTrackTransform = true
        g.requestedTimeToleranceBefore = .zero
        g.requestedTimeToleranceAfter = .zero
        let at = min(1, (try await a.load(.duration).seconds) / 2)
        let image = try await g.image(at: CMTime(seconds: at, preferredTimescale: 600)).image
        try? FileManager.default.removeItem(at: jpg)
        guard let out = CGImageDestinationCreateWithURL(jpg as CFURL, "public.jpeg" as CFString, 1, nil) else { throw ReelError.failed("poster: cannot write \(jpg.lastPathComponent)") }
        CGImageDestinationAddImage(out, image, [kCGImageDestinationLossyCompressionQuality: 0.85] as CFDictionary)
        guard CGImageDestinationFinalize(out) else { throw ReelError.failed("poster: the JPEG was not written") }
    }

    /// What the reel file is: ffprobe's facts from AVFoundation.
    static func facts(_ url: URL) async -> JSONValue {
        let a = AVURLAsset(url: url)
        var o: [String: JSONValue] = ["bytes": .number(Double((try? FileManager.default.attributesOfItem(atPath: url.path)[.size] as? Int) ?? 0))]
        if let d = try? await a.load(.duration) { o["seconds"] = .number((d.seconds * 1000).rounded() / 1000) }
        if let v = try? await a.loadTracks(withMediaType: .video).first, let (size, fps) = try? await v.load(.naturalSize, .nominalFrameRate) {
            o["width"] = .number(Double(size.width)); o["height"] = .number(Double(size.height)); o["fps"] = .number((Double(fps) * 100).rounded() / 100)
        }
        o["audio"] = .bool(((try? await a.loadTracks(withMediaType: .audio)) ?? []).isEmpty == false)
        return .object(o)
    }

    /// One make's clock, report and callback.
    final class Run: @unchecked Sendable {
        let ws: Workspace
        let clock: StageClock
        var report: ReelReport
        let t0 = Date()
        let net: NetGuard
        let onStage: StageCallback?
        private var events: [ChainEvent] = []

        init(_ maker: ReelMaker, ws: Workspace, onStage: StageCallback?) {
            self.ws = ws; self.net = maker.net; self.onStage = onStage
            clock = StageClock(onStage: { s, t in onStage?(StageEvent(stage: s, timing: t)) })
            report = ReelReport(genre: maker.options.genre.rawValue, writer: maker.options.writer)
            report.notesMaker = maker.options.notes
            report.voice = maker.options.genre.isVoiced ? maker.options.voice : nil
            report.extra["name"] = .string(maker.name)
            report.extra["seed"] = .number(Double(maker.options.seed))
            report.extra["root"] = .string(maker.options.root.path)
            report.way = maker.options.way
            report.engine = EngineJS.engineVersion
            if let s = maker.options.setUp { report.extra["setUp"] = (try? JSONValue(encoding: s)) ?? .null }
        }

        func stage<T>(_ name: String, _ body: () async throws -> T) async throws -> T { try await clock.time(name, body) }
        func progress(_ stage: String) -> @Sendable (Double) -> Void {
            let cb = onStage
            return { cb?(StageEvent(stage: stage, progress: $0)) }
        }

        /// The writer chain's events (kinds and counts only) and its per-line fallbacks.
        func note(_ chain: WriterChain) {
            let log = chain.log
            events += log
            report.fallbacks += chain.fallbacks.map { "\(chain.drafter.name): \($0)" }
            var counts: [String: JSONValue] = [:]
            for e in events { counts[e.kind] = .number((counts[e.kind]?.double ?? 0) + 1) }
            report.extra["writerEvents"] = .object(counts)
            let secs = events.compactMap(\.seconds).reduce(0, +)
            report.extra["writerSeconds"] = .number((secs * 100).rounded() / 100)
        }

        func finish(_ error: Error?) -> ReelReport {
            var r = report
            r.stages = clock.timings
            r.totalSeconds = (Date().timeIntervalSince(t0) * 100).rounded() / 100
            r.memoryPeakMB = (max(clock.peakMB, 0) * 10).rounded() / 10
            r.extra["lifetimePeakMB"] = .number((ReelReport.memoryPeakMB * 10).rounded() / 10)
            r.network = net.log
            r.networkTotals = NetTotal.of(net.log)
            r.error = error.map { "\($0)" }
            return r
        }
    }
}

/// The engine's own lint (RushesEngine.checkPlan) for the writer chain's patch.
struct EngineCheck: PlanChecking {
    let engine: EngineJS, items: [SensedItem], genre: Genre, owner: String
    func checkPlan(_ plan: JSONValue) async throws -> [String] {
        try await engine.call("checkPlan", [JSONValue.object(["plan": plan, "items": try JSONValue(encoding: items), "genre": .string(genre.rawValue),
                                                              "owner": .string(owner), "tags": .null, "limits": .null])])
    }
}

public struct MakeResult {
    public var reel: URL
    /// The poster beside it (`<reel>.jpg`): the frame at 1 s.
    public var poster: URL
    public var report: ReelReport
    /// The finished plan (the writer's words).
    public var plan: Plan
    public var renderPlan: RenderPlan
    /// timeline()'s inputs (the items with their notes, the plan, the voice): the golden's inputs.json for this make.
    public var inputs: EngineInputs
}

/// A make that stopped: the error and the report up to where it stopped.
public struct MakeFailure: Error, CustomStringConvertible {
    public var error: Error
    public var report: ReelReport
    public var description: String { "\(error)" }
}

extension Sequence {
    /// In order, one at a time. ponytail: sequential; run notes concurrently once memory on the phone is measured.
    func asyncMap<T>(_ f: (Element) async throws -> T) async rethrows -> [T] {
        var out: [T] = []
        for x in self { out.append(try await f(x)) }
        return out
    }
}
