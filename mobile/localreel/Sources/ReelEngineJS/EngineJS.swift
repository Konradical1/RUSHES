import Foundation
import ImageIO
@preconcurrency import JavaScriptCore
import ReelCore

/// A JS exception (or rejected promise) from the engine bundle, with the JS stack.
public struct EngineJSError: Error, CustomStringConvertible {
    public let call: String
    public let message: String
    public let stack: String
    public var description: String { "RushesEngine.\(call): \(message)\(stack.isEmpty ? "" : "\n\(stack)")" }
}

/// What RushesEngine.timeline gives back: the timeline (tl.json), the plan as cut, the bed with its arrangement (renderPlan's `bed`),
/// the transitions knob, the pacing report, dress drawings, and with `stages` the timeline after every step (stages.json).
public struct TimelineOutput: Codable, Sendable {
    public var tl: Timeline
    public var plan: Plan
    public var bed: JSONValue?
    public var arrange: JSONValue?
    public var knob: JSONValue?
    public var pace: JSONValue?
    public var drawings: JSONValue?
    public var stages: JSONValue?
}

/// Hosts the engine's bundled JavaScript (Resources/engine.bundle.js, js/README.md) in one JSContext and calls its decision logic.
/// Every JS touch runs on one serial queue; calls are async and cancellable (cancelling stops the host work in flight: probes, writer calls).
/// RushesHost: measureText (Core Text), readFile/exists/list/imageSize (the files themselves: paths are absolute under the engine root),
/// exec/rename (`EngineHost`, `NativeHost` by default), send/cancel (the `LineWriting` of the current story call), timers, now.
/// Nothing here needs a JIT (iOS gives an app none): the bundle runs in JSC's interpreter.
public final class EngineJS: EngineLogic, @unchecked Sendable {
    public let script: URL?
    public let root: EngineRoot
    public let measure: TextMeasuring
    public let loudness: LoudnessMeasuring?
    public let host: EngineHost
    /// Where the timeline's pieces and leak sounds go (`<work>/pieces`, `<work>/leaks`) when `timelineOutput` is not given one.
    public var work: URL
    /// RUSHES_* switches set in the context before any call (the skeleton story by default, as the device always writes).
    public let env: [String: String]
    /// Milliseconds the bundle took to load (nil until the first call).
    public private(set) var loadMs: Double?

    let queue = DispatchQueue(label: "rushes.engine.js", qos: .userInitiated)
    // queue-only state
    private var ctx: JSContext?
    private var calls: [Int: CheckedContinuation<String, Error>] = [:]
    private var cancelled: Set<Int> = []
    private var tasks: [Int: Task<Void, Never>] = [:]
    private var sends: [Int32: Int] = [:]
    private var timers: [Int: JSValue] = [:]
    private var counter = 0
    private var failure: Error?
    private var thrown: JSValue?
    // any thread
    private let lock = NSLock()
    private var nextCall = 0
    private var writer: LineWriting?

    /// `measure`: nil measures with Core Text from `fonts` (default: the root's assets/fonts; on the phone ReelSprites' font folder).
    /// `host`: nil answers exec natively (`NativeHost` over `root` and `loudness`).
    public init(script: URL? = EngineJS.bundledScript, measure: TextMeasuring? = nil, loudness: LoudnessMeasuring? = nil, root: EngineRoot = .checkout(),
                fonts: URL? = nil, host: EngineHost? = nil, work: URL? = nil, env: [String: String] = ["RUSHES_STORY_SKELETON": "1"]) {
        self.script = script
        self.root = root
        self.measure = measure ?? CoreTextMeasure(fonts: fonts ?? root.url("assets/fonts"))
        self.loudness = loudness
        self.host = host ?? NativeHost(root: root, loudness: loudness)
        self.work = work ?? FileManager.default.temporaryDirectory.appendingPathComponent("localreel-engine", isDirectory: true)
        self.env = env
    }

    public static var bundledScript: URL? {
        Bundle.module.url(forResource: "engine.bundle", withExtension: "js")
    }

    /// The engine's git sha scripts/build-bundle.sh stamped on the bundle's first line (`// rushes engine <sha>`; "-dirty" when engine/lib
    /// had changes not committed), nil for a bundle built without the script.
    public static let engineVersion: String? = {
        guard let url = bundledScript, let h = try? FileHandle(forReadingFrom: url), let head = try? h.read(upToCount: 200) else { return nil }
        try? h.close()
        let line = String(decoding: head, as: UTF8.self).split(separator: "\n").first ?? ""
        return line.hasPrefix("// rushes engine ") ? String(line.dropFirst("// rushes engine ".count)).trimmingCharacters(in: .whitespaces) : nil
    }()

    /// The names of the sound effects a genre can use with this root (what rushes.mjs offers the writer): the words request's `sfx`.
    public func effects(_ genre: Genre) async throws -> [String] {
        try await call("effects", [["genre": genre.rawValue]])
    }

    // MARK: - EngineLogic

    public func finishNotes(_ items: [SensedItem]) async throws -> FinishedNotes {
        try await call("notes", [items])
    }

    /// ai.mjs story() through writeStory (the skeleton unless `env` says otherwise), every model call answered by `writer`, then
    /// bleepNames. The plan carries `path` (which way it was made and why), `calls` and `issues` (the lint left).
    public func story(_ request: StoryRequest, writer: LineWriting) async throws -> Plan {
        var o = request.options
        o["items"] = try JSONValue(encoding: request.items)
        o["genre"] = .string(request.genre.rawValue)
        o["owner"] = .string(request.owner)
        o["seed"] = .number(Double(request.seed))
        o["sub"] = .string(request.sub)
        let out: JSONValue = try await withWriter(writer) { try await self.call("story", [o]) }
        return try EngineJS.plan(out["plan"])
    }

    /// The plan the engine returned (fallbackPlan writes no spine, role or link: Plan has them optional, so nothing is filled in).
    static func plan(_ v: JSONValue?) throws -> Plan {
        guard let p = v else { throw ReelError.failed("the engine returned no plan") }
        return try p.decode()
    }

    /// `body` with RushesHost.send answered by `writer`.
    func withWriter<T>(_ writer: LineWriting, _ body: () async throws -> T) async rethrows -> T {
        lock.withLock { self.writer = writer }
        defer { lock.withLock { self.writer = nil } }
        return try await body()
    }

    public func prepare(_ r: PrepareRequest) async throws -> EngineInputs {
        let o: [String: JSONValue] = ["name": .string(r.name), "owner": .string(r.owner), "genre": .string(r.genre.rawValue), "plan": try JSONValue(encoding: r.plan),
                                      "items": try JSONValue(encoding: r.items), "vo": try JSONValue(encoding: r.vo), "muted": try JSONValue(encoding: r.muted)]
        return try await call("prepare", [o])
    }

    public func timeline(_ inputs: EngineInputs) async throws -> Timeline {
        try await timelineOutput(inputs).tl
    }

    /// timeline() with everything it gives (renderPlan needs `bed`). `work`: this make's folder (pieces are written under it).
    public func timelineOutput(_ inputs: EngineInputs, work: URL? = nil, stages: Bool = false) async throws -> TimelineOutput {
        let o: [String: JSONValue] = ["inputs": try JSONValue(encoding: inputs), "work": .string((work ?? self.work).standardizedFileURL.path), "stages": .bool(stages)]
        return try await call("timeline", [o])
    }

    /// RushesEngine.renderPlan. Without `lift`, each voice line is measured (`loudness`) and lifted as render.mjs levelsOf does.
    public func renderPlan(_ request: RenderPlanRequest) async throws -> RenderPlan {
        var r = request
        if r.lift == nil, let loudness, !r.tl.vos.isEmpty {
            var lift: [Double] = []
            for v in r.tl.vos { lift.append(try await call("voiceLift", [try await loudness.loudness(of: URL(fileURLWithPath: v.file)).meanDB])) }
            r.lift = lift
        }
        return try await call("renderPlan", [r])
    }

    // MARK: - the story's own checks (lib/ai.mjs), for the pipeline's lint, repair and fallbacks

    /// lint + the genre's own rules; `limits` default to the brief's for this roll.
    public func checkPlan(_ plan: Plan, items: [SensedItem], genre: Genre, owner: String = "", tags: JSONValue? = nil, limits: JSONValue? = nil) async throws -> [String] {
        try await call("checkPlan", [JSONValue.object(["plan": try JSONValue(encoding: plan), "items": try JSONValue(encoding: items), "genre": .string(genre.rawValue),
                                                       "owner": .string(owner), "tags": tags ?? .null, "limits": limits ?? .null])])
    }
    public func repairPlan(_ plan: Plan, items: [SensedItem], limits: JSONValue? = nil) async throws -> Plan {
        try await call("repairPlan", [JSONValue.object(["plan": try JSONValue(encoding: plan), "items": try JSONValue(encoding: items), "limits": limits ?? [:]])])
    }
    public func fixPlan(_ plan: Plan) async throws -> Plan { try await call("fixPlan", [plan]) }
    /// ai.mjs fallbackPlan: the best items in time order, no words.
    public func planWithoutWriter(items: [SensedItem], genre: Genre) async throws -> Plan {
        try EngineJS.plan(try await call("planWithoutWriter", [JSONValue.object(["items": try JSONValue(encoding: items), "genre": .string(genre.rawValue)])]))
    }
    public func bleepPlan(_ plan: Plan, items: [SensedItem], genre: Genre, owner: String = "", tags: JSONValue? = nil) async throws -> Plan {
        try await call("bleepPlan", [JSONValue.object(["plan": try JSONValue(encoding: plan), "items": try JSONValue(encoding: items), "genre": .string(genre.rawValue),
                                                       "owner": .string(owner), "tags": tags ?? .null])])
    }

    // MARK: - calls

    /// This host's glue (prepare, timeline: inputs.json in, story) or RushesEngine.<fn>, JSON-encoded arguments, decoded as T.
    public func call<T: Decodable>(_ fn: String, _ args: [any Encodable]) async throws -> T {
        let enc = ReelJSON.encoder()
        let json = "[" + (try args.map { String(decoding: try enc.encode($0), as: UTF8.self) }).joined(separator: ",") + "]"
        let out = try await call(fn, json: json)
        return try ReelJSON.decoder().decode(T.self, from: Data(out.utf8))
    }

    /// The raw call: `args` a JSON array, the answer JSON. Objects keep their key order both ways (typed Swift values sort keys).
    public func call(_ fn: String, json args: String) async throws -> String {
        let id = lock.withLock { nextCall += 1; return nextCall }
        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { (c: CheckedContinuation<String, Error>) in
                queue.async { self.start(id, fn, args, c) }
            }
        } onCancel: {
            queue.async {
                self.finish(id, .failure(CancellationError()))
                for t in self.tasks.values { t.cancel() } // ponytail: every host job in flight; per-call once calls overlap
            }
        }
    }

    private func start(_ id: Int, _ fn: String, _ args: String, _ c: CheckedContinuation<String, Error>) {
        if cancelled.remove(id) != nil { c.resume(throwing: CancellationError()); return }
        do {
            let ctx = try context()
            calls[id] = c
            failure = nil // ponytail: one failure slot; per call once calls overlap
            ctx.objectForKeyedSubscript("__rushesCall").call(withArguments: [fn, args, id])
        } catch { c.resume(throwing: error) }
    }

    private func finish(_ id: Int, _ r: Result<String, Error>) {
        guard let c = calls.removeValue(forKey: id) else {
            if case .failure(let e) = r, e is CancellationError { cancelled.insert(id) }
            return
        }
        // an exec no host answers fails the call as itself, whether the JS caught it (and fell back) or threw its own error over it
        var cancel = false
        if case .failure(let e) = r { cancel = e is CancellationError }
        if let f = failure, !cancel { failure = nil; c.resume(throwing: f); return }
        c.resume(with: r)
    }

    // MARK: - the context

    private func context() throws -> JSContext {
        if let ctx { return ctx }
        guard let script, let source = try? String(contentsOf: script, encoding: .utf8) else {
            throw ReelError.unavailable("engine bundle (scripts/build-bundle.sh copies js/dist/engine.bundle.js into Sources/ReelEngineJS/Resources)")
        }
        let t0 = DispatchTime.now().uptimeNanoseconds
        guard let ctx = JSContext() else { throw ReelError.unavailable("JavaScriptCore") }
        ctx.name = "RushesEngine"
        ctx.exceptionHandler = { [weak self] _, e in self?.thrown = e; Log.error("JS: \(EngineJS.describe(e).message)") }
        let console = JSValue(newObjectIn: ctx)!
        for k in ["log", "info", "debug", "warn", "error"] {
            let f: @convention(block) () -> Void = {
                let s = ((JSContext.currentArguments() as? [JSValue]) ?? []).map { $0.toString() ?? "" }.joined(separator: " ")
                if k == "warn" || k == "error" { Log.warn("engine: \(s)") } else { Log.info("engine: \(s)") }
            }
            console.setObject(f, forKeyedSubscript: k as NSString)
        }
        ctx.setObject(console, forKeyedSubscript: "console" as NSString)
        ctx.setObject(root.path, forKeyedSubscript: "RUSHES_ROOT" as NSString)
        ctx.setObject(hostObject(ctx), forKeyedSubscript: "RushesHost" as NSString)
        thrown = nil
        ctx.evaluateScript(source, withSourceURL: URL(string: "file:///engine.bundle.js"))
        ctx.evaluateScript(EngineJS.glue, withSourceURL: URL(string: "file:///localreel-glue.js"))
        if let e = thrown { let d = EngineJS.describe(e); throw EngineJSError(call: "load", message: d.message, stack: d.stack) }
        ctx.objectForKeyedSubscript("RushesEngine").invokeMethod("setEnv", withArguments: [env])
        loadMs = Double(DispatchTime.now().uptimeNanoseconds - t0) / 1e6
        self.ctx = ctx
        return ctx
    }

    static func describe(_ e: JSValue?) -> (message: String, stack: String) {
        guard let e else { return ("unknown JS error", "") }
        let stack = e.isObject ? (e.objectForKeyedSubscript("stack").toString() ?? "") : ""
        return (e.toString() ?? "unknown JS error", stack == "undefined" ? "" : stack)
    }

    /// A JS promise settled from Swift: `work` runs as a Task, its value or error comes back on the queue.
    private func promise(_ c: JSContext, send: Int32? = nil, _ work: @escaping () async throws -> Any) -> JSValue {
        JSValue(newPromiseIn: c) { [weak self] resolve, reject in
            guard let self else { return } // the Task below holds self until the host work ends: no callback outlives it
            counter += 1
            let tid = counter
            if let send { sends[send] = tid }
            tasks[tid] = Task {
                let r: Result<Any, Error>
                do { r = .success(try await work()) } catch { r = .failure(error) }
                self.queue.async {
                    self.tasks[tid] = nil
                    if let send { self.sends[send] = nil }
                    switch r {
                    case .success(let v): resolve?.call(withArguments: [v])
                    case .failure(let e): reject?.call(withArguments: [JSValue(newErrorFromMessage: "\(e)", in: c) as Any])
                    }
                }
            }
        }
    }

    private func hostObject(_ ctx: JSContext) -> JSValue {
        let h = JSValue(newObjectIn: ctx)!
        func set(_ name: String, _ block: Any) { h.setObject(block, forKeyedSubscript: name as NSString) }
        let measureText: @convention(block) (String, Double, Double, String, JSValue, JSValue, JSValue) -> [String: Double] = { [weak self] fam, size, sp, text, w, it, file in
            guard let self else { return [:] }
            let weight = w.isString || w.isNumber ? w.toString()! : "400", f = file.isString ? file.toString() : nil
            let m = (self.measure as? CoreTextMeasure)?.measure(text, family: fam, size: size, letterSpacing: sp, weight: weight, italic: it.toBool(), file: f)
                ?? self.measure.measure(text, family: fam, size: size, letterSpacing: sp, weight: weight, italic: it.toBool())
            return ["width": m.width, "ascent": m.ascent, "descent": m.descent, "left": m.left, "right": m.right]
        }
        set("measureText", measureText)
        let readFile: @convention(block) (String, Bool) -> JSValue = { path, asText in
            let c = JSContext.current()!
            guard let data = FileManager.default.contents(atPath: path) else { return JSValue(nullIn: c) }
            if asText { return JSValue(object: String(decoding: data, as: UTF8.self), in: c) }
            let n = data.count, bytes = UnsafeMutableRawPointer.allocate(byteCount: max(1, n), alignment: 8)
            data.copyBytes(to: bytes.assumingMemoryBound(to: UInt8.self), count: n)
            let arr = JSObjectMakeTypedArrayWithBytesNoCopy(c.jsGlobalContextRef, kJSTypedArrayTypeUint8Array, bytes, n, { p, _ in p?.deallocate() }, nil, nil)
            return JSValue(jsValueRef: arr, in: c)
        }
        set("readFile", readFile)
        let exists: @convention(block) (String) -> Bool = { FileManager.default.fileExists(atPath: $0) }
        set("exists", exists)
        let list: @convention(block) (String) -> JSValue = { dir in
            let c = JSContext.current()!
            guard let names = try? FileManager.default.contentsOfDirectory(atPath: dir) else { return JSValue(nullIn: c) }
            return JSValue(object: names.sorted(), in: c)
        }
        set("list", list)
        let imageSize: @convention(block) (String) -> JSValue = { path in
            let c = JSContext.current()!
            guard let (w, h) = try? NativeHost.uprightSize(path) else { return JSValue(nullIn: c) }
            return JSValue(object: ["width": w, "height": h], in: c)
        }
        set("imageSize", imageSize)
        let exec: @convention(block) (String, JSValue) -> JSValue = { [weak self] cmd, a in
            guard let self else { return JSValue(undefinedIn: JSContext.current()) }
            let args = (a.toArray() ?? []).map { "\($0)" }, host = self.host
            return self.promise(JSContext.current()) {
                do {
                    let r = try await host.exec(cmd, args)
                    var out: [String: String] = [:]
                    out["stdout"] = r.stdout; out["stderr"] = r.stderr; out["error"] = r.error
                    return out
                } catch {
                    if error is UnsupportedExec { self.queue.async { self.failure = self.failure ?? error } }
                    Log.warn("engine host: \(error)")
                    return ["error": "\(error)", "stderr": "\(error)"]
                }
            }
        }
        set("exec", exec)
        let rename: @convention(block) (String, String) -> Void = { [weak self] from, to in
            do { try self?.host.rename(from, to: to) } catch { JSContext.current().exception = JSValue(newErrorFromMessage: "\(error)", in: JSContext.current()) }
        }
        set("rename", rename)
        let send: @convention(block) (JSValue, JSValue) -> JSValue = { [weak self] req, opts in
            let c = JSContext.current()!
            guard let self else { return JSValue(undefinedIn: c) }
            let body = c.objectForKeyedSubscript("JSON").invokeMethod("stringify", withArguments: [req]).toString() ?? "{}"
            let writer = self.lock.withLock { self.writer }
            return self.promise(c, send: opts.forProperty("id").toInt32()) {
                guard let writer else { throw ReelError.unavailable("no LineWriting: RushesHost.send outside story()") }
                let a = try await writer.answer(WriterRequest(body: try ReelJSON.decoder().decode(JSONValue.self, from: Data(body.utf8))))
                return String(decoding: try ReelJSON.encoder().encode(a.response), as: UTF8.self)
            }
        }
        set("send", send)
        let cancel: @convention(block) (Int32) -> Void = { [weak self] id in if let self, let t = self.sends[id] { self.tasks[t]?.cancel() } }
        set("cancel", cancel)
        let setTimeout: @convention(block) (JSValue, Double) -> Int = { [weak self] fn, ms in
            guard let self else { return 0 }
            self.counter += 1
            let id = self.counter
            self.timers[id] = fn
            self.queue.asyncAfter(deadline: .now() + max(0, ms.isFinite ? ms : 0) / 1000) { [weak self] in self?.timers.removeValue(forKey: id)?.call(withArguments: []) }
            return id
        }
        set("setTimeout", setTimeout)
        let clearTimeout: @convention(block) (Int) -> Void = { [weak self] id in self?.timers[id] = nil }
        set("clearTimeout", clearTimeout)
        let now: @convention(block) () -> Double = { Double(DispatchTime.now().uptimeNanoseconds) / 1e6 }
        set("now", now)
        let done: @convention(block) (Int, String) -> Void = { [weak self] id, json in self?.finish(id, .success(json)) }
        set("__done", done)
        let fail: @convention(block) (Int, String, String, String) -> Void = { [weak self] id, fn, message, stack in
            self?.finish(id, .failure(EngineJSError(call: fn, message: message, stack: stack)))
        }
        set("__fail", fail)
        return h
    }

    // MARK: - glue (rushes.mjs steps around the bundle's calls, in JS so objects keep their key order)

    static let glue = #"""
    (function (g) {
      const E = () => g.RushesEngine, H = () => g.RushesHost, root = () => String(g.RUSHES_ROOT).replace(/\/+$/, '');
      const read = p => { const t = H().readFile(p, true); return t == null ? null : JSON.parse(t); };
      // An object's keys in the order `keys` gives (the effects deck is drawn by position: render.mjs cuePicker), the rest after.
      const order = (got, keys) => got && Object.fromEntries([...keys.filter(k => k in got), ...Object.keys(got).filter(k => !keys.includes(k))].map(k => [k, got[k]]));
      const sounds = genre => E().soundsFor({ genre, catalog: read(`${root()}/assets/sfx-local/sfx.json`) ?? {} });
      const glue = {
        // rushes.mjs between the voice and timeline() (lines 69-105, 121-129, 196-199, 316-319): what inputs.json holds, before the timeline.
        prepare({ name, owner = '', genre, plan, items, vo = [], muted = [] }) {
          const e = E(), h = H(), r = root(), st = e.genres().find(x => x.id === genre);
          if (!st) throw new Error(`no genre "${genre}"`);
          const s = sounds(genre), roll = `${name}|${items.length}|${items.at(-1)?.hash}`;
          const beds = read(`${r}/assets/music/beds.json`) ?? {}, bedAt = b => (b.stems ? `${r}/assets/music-local/${b.stems}` : `${r}/assets/music/${b.file}`);
          let bed = st.bed ? e.chooseBed({ beds: beds[st.bed], roll, have: [beds[st.bed] ?? []].flat().flatMap((b, i) => (h.exists(bedAt(b)) ? [i] : [])) }) : null;
          if (bed) bed = { ...bed, file: bedAt(bed) };
          if (bed?.stems) { // sounds.mjs stemBed; the stack's level from cache/stack-levels.json (scripts/pack-engine-root.sh), not measured here
            const dir = bed.file, stems = (h.list(dir) ?? []).filter(f => /\.wav$/i.test(f)).sort().map(f => ({ role: f.slice(0, -4).toLowerCase(), file: `${dir}/${f}` }));
            if (!stems.length) throw new Error(`no stems (.wav) in ${dir}`);
            const lv = read(`${r}/cache/stack-levels.json`)?.[bed.stems];
            if (!lv) console.warn(`no level for the ${bed.stems} stems in cache/stack-levels.json: played at gain 1`);
            bed = { ...bed, file: dir, stack: bed.stems, stems, gain: lv?.gain ?? 1 };
          }
          const muteIds = new Set(muted.map(m => m.item));
          for (const it of items) if (muteIds.has(it.id)) it.hasAudio = false;
          const opts = { cast: s.cast, sfx: s.sfx, overload: st.sfx === 'overload', riser: s.riser, seed: `${roll}|sfx` };
          const env = Object.fromEntries(Object.entries(e.setEnv({})).filter(([k]) => k.startsWith('RUSHES_')));
          return { genre, name: st.name, sub: plan.sub, owner, plan, items, vo: vo.map((v, i) => v && { ...v, text: plan.beats[i]?.say ?? v.text }), look: st.look,
            look_functions: st.look_functions, style_functions: st.functions, bed, timeline_opts: opts, muted,
            seeds: { roll, sfx: opts.seed, arrange: `${roll}|arrange`, transitions: items.map(i => i.hash).join('|') }, env };
        },
        // inputs.json -> RushesEngine.timeline, as js/check/run.js feeds it; effects and cast keep soundsFor's order.
        timeline({ inputs: I, work, stages = false }) {
          const e = E(), o = I.timeline_opts ?? {};
          e.setEnv(Object.fromEntries(Object.entries(I.env ?? {}).filter(([k]) => !['RUSHES_DUMP', 'RUSHES_FF_LOG'].includes(k))));
          const s = sounds(I.genre);
          return e.timeline({ genre: I.genre, plan: I.plan, items: I.items, vo: (I.vo ?? []).map(v => v && Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'text'))),
            bed: I.bed ?? null, roll: I.seeds.roll, muted: I.muted ?? [], work, owner: I.owner ?? '', sfx: order(o.sfx ?? s.sfx, Object.keys(s.sfx)),
            cast: order(o.cast ?? s.cast, Object.keys(s.cast)), riser: o.riser ?? s.riser, own: s.own, stages });
        },
        // The effects this root has for a genre, by name (the words request tells the server's writer only these).
        effects({ genre }) { return Object.keys(sounds(genre).sfx); },
        // writeStory with the genre's effects offered to the writer (rushes.mjs 260: every effect that says when it fits).
        story(o) { return E().writeStory({ ...o, sfx: o.sfx ?? Object.entries(sounds(o.genre).sfx).map(([name, x]) => ({ name, when: x.when ?? '' })) }); },
      };
      g.__rushesCall = (fn, args, id) => {
        const f = glue[fn] ?? E()[fn]; // the glue's timeline (inputs.json in) stands in front of RushesEngine.timeline
        const fail = x => H().__fail(id, fn, String(x && x.message !== undefined ? `${x.name ?? 'Error'}: ${x.message}` : x), String(x?.stack ?? ''));
        try {
          if (!f) throw new Error(`no function "${fn}" in RushesEngine`);
          Promise.resolve(f(...JSON.parse(args))).then(v => H().__done(id, v === undefined ? 'null' : JSON.stringify(v)), fail);
        } catch (x) { fail(x); }
      };
    })(globalThis);
    """#
}
