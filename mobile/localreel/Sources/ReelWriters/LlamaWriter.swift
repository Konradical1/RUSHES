// The bundled open model (Gemma 4 E2B, GGUF) through llama.cpp b12977, lifted from spikes/llama-spike. Compiled only when the
// manifest finds vendor-local/b12977-arm64/llama.xcframework (Package.swift `hasLlama`). Weights live in models-local/ (gitignored);
// the app or CLI injects the path. One loaded model, reused across calls, on its own actor (llama.cpp contexts are not thread-safe).
//
// From the spike: weights are memory-mapped (never use_mlock on iOS); on this Mac with Metal gemma-4-E2B-it-Q4_0 (2.84 GB) peaked at a
// 0.32 GB footprint, on the CPU at 1.9 GB. The simulator runs on the CPU (gpuLayers 0). The app wants the increased-memory-limit
// entitlement (and probably extended-virtual-addressing for the 2.8 GB mapping).
//
// EYES (spikes/gemma-eyes): the same model reads pictures through llama.cpp's mtmd (in the same xcframework) and the model's projector
// file, mmproj-gemma-4-E2B-it-Q8_0.gguf (557 MB, next to the model). It is loaded on the first `look` only, and adds about 0.6 GB.
#if canImport(llama)
import Foundation
import llama
import ReelCore

public final class LlamaWriter: LineDrafting, PhraseModel, NotesMaking {
    public let name = "llama"
    public let model: URL
    /// The picture projector (mmproj GGUF) for `look`; nil: this model has no eyes here.
    public let projector: URL?
    public let gpuLayers: Int32?
    public var variant: String { model.deletingPathExtension().lastPathComponent }
    private let engine: LlamaActor

    /// `projector` nil: the `mmproj-<model family>-*.gguf` next to the model, if there is one.
    public init(model: URL, projector: URL? = nil, gpuLayers: Int32? = nil) {
        self.model = model; self.gpuLayers = gpuLayers
        self.projector = projector ?? Self.projector(near: model)
        engine = LlamaActor(path: model.path, projector: self.projector?.path, gpuLayers: gpuLayers)
    }

    /// mmproj-gemma-4-E2B-it-Q8_0.gguf for gemma-4-E2B-it-Q4_0.gguf (Q8_0 first: the smallest).
    public static func projector(near model: URL) -> URL? {
        let family = model.deletingPathExtension().lastPathComponent.replacingOccurrences(of: #"-(?:Q\d\w*|IQ\d\w*|BF16|F16|F32)$"#, with: "", options: .regularExpression)
        let dir = model.deletingLastPathComponent()
        let names = ((try? FileManager.default.contentsOfDirectory(atPath: dir.path)) ?? []).filter { $0.hasPrefix("mmproj-\(family)-") && $0.hasSuffix(".gguf") }
        return names.sorted { ($0.contains("Q8_0") ? 0 : 1, $0) < ($1.contains("Q8_0") ? 0 : 1, $1) }.first.map { dir.appendingPathComponent($0) }
    }

    /// Load now (else the first line pays it). Seconds it took.
    @discardableResult public func load() async throws -> Double { try await engine.load() }

    public func draft(_ job: LineJob, _ context: DraftContext) async throws -> Draft {
        try await complete(system: Prompts.system(job.kind), examples: Prompts.examples(job.kind), user: Prompts.user(job, feedback: context.feedback),
                           maxTokens: 40, seed: UInt64(truncatingIfNeeded: fnv("\(context.brief.seed)|\(job.n)|\(context.attempt)")))
    }

    public func complete(system: String, examples: [(String, String)], user: String, maxTokens: Int, seed: UInt64) async throws -> Draft {
        var msgs = [LlamaChat(.system, system)]
        for (u, a) in examples { msgs += [LlamaChat(.user, u), LlamaChat(.assistant, a)] }
        msgs.append(LlamaChat(.user, user))
        var o = LlamaOptions()
        o.maxTokens = maxTokens; o.seed = UInt32(truncatingIfNeeded: seed)
        let g = try await engine.generate(msgs, o)
        return Draft(text: g.text, inTokens: g.promptTokens, outTokens: g.tokens, seconds: g.promptSeconds + g.seconds)
    }

    /// The pictures once, then each question on top of them: one answer per ask, greedy, held to its grammar when it has one.
    func look(_ pictures: [LlamaPicture], system: String, lead: String, asks: [LlamaAsk]) async throws -> [LlamaGeneration] {
        try await engine.look(pictures, system: system, lead: lead, asks: asks)
    }

    /// Frees the projector (about 0.6 GB) until the next `look`.
    public func closeEyes() async { await engine.closeEyes() }
    /// Frees the model (and its eyes) until the next call loads it again: after the story nothing asks it.
    public func unload() async { await engine.unload() }

    public func notes(for item: SensedItem, workspace: Workspace) async throws -> Notes {
        try await LabelNotes(phrasing: self).notes(for: item, workspace: workspace)
    }
}

actor LlamaActor {
    let path: String
    let projector: String?
    let gpuLayers: Int32?
    private var model: LlamaModel?
    init(path: String, projector: String?, gpuLayers: Int32?) { self.path = path; self.projector = projector; self.gpuLayers = gpuLayers }

    func load() throws -> Double {
        if let model { return model.loadSeconds }
        guard FileManager.default.fileExists(atPath: path) else { throw ReelError.unavailable("no model file at \(path)") }
        let m = try LlamaModel(modelPath: path, gpuLayers: gpuLayers)
        model = m
        return m.loadSeconds
    }

    func generate(_ messages: [LlamaChat], _ options: LlamaOptions) throws -> LlamaGeneration {
        _ = try load()
        return try model!.generate(messages, options: options)
    }

    func look(_ pictures: [LlamaPicture], system: String, lead: String, asks: [LlamaAsk]) throws -> [LlamaGeneration] {
        _ = try load()
        guard let projector, FileManager.default.fileExists(atPath: projector) else { throw ReelError.unavailable("no picture projector (mmproj) next to \(path)") }
        try model!.openEyes(projector: projector)
        return try model!.look(pictures, system: system, lead: lead, asks: asks)
    }

    func closeEyes() { model?.closeEyes() }
    func unload() { model = nil }
}

struct LlamaChat: Sendable {
    enum Role: String, Sendable { case system, user, assistant }
    var role: Role
    var content: String
    init(_ role: Role, _ content: String) { self.role = role; self.content = content }
}

struct LlamaOptions: Sendable {
    var maxTokens = 40
    var temperature: Float = 0.8 // 0: greedy
    var topK: Int32 = 40
    var topP: Float = 0.95
    var minP: Float = 0.05
    var seed: UInt32 = 0
    var stopAtNewline = true // one line: stop at the first line break
    /// GBNF the answer must match (root rule "root").
    var grammar: String?
}

/// RGB bytes, `w` x `h`.
struct LlamaPicture: Sendable {
    var label: String
    var w: Int, h: Int
    var rgb: [UInt8]
}

struct LlamaAsk: Sendable {
    var question: String
    var options: LlamaOptions
}

struct LlamaGeneration: Sendable {
    let text: String
    let promptTokens: Int
    let tokens: Int
    let promptSeconds: Double
    let seconds: Double
}

enum LlamaError: Error { case load(String), context, template, tokenize, decode(Int32), grammar, eyes(Int32) }

/// The spike's LlamaWriter, unchanged but for names. Not thread-safe: only LlamaActor touches it.
final class LlamaModel {
    private let model: OpaquePointer
    private let ctx: OpaquePointer
    private let vocab: OpaquePointer
    private let gpu: Bool
    private var eyes: OpaquePointer? // mtmd_context
    let loadSeconds: Double

    private static let backend: Void = {
        llama_log_set({ _, _, _ in }, nil) // quiet: llama.cpp logs every tensor at load
        mtmd_helper_log_set({ _, _, _ in }, nil)
        llama_backend_init()
    }()

    #if targetEnvironment(simulator)
    static let defaultGPULayers: Int32 = 0
    #else
    static let defaultGPULayers: Int32 = 99
    #endif

    init(modelPath: String, gpuLayers: Int32? = nil, contextLength: UInt32 = 2048) throws {
        _ = Self.backend
        let t0 = Date()
        var mp = llama_model_default_params()
        mp.n_gpu_layers = gpuLayers ?? Self.defaultGPULayers
        gpu = mp.n_gpu_layers > 0
        guard let model = llama_model_load_from_file(modelPath, mp) else { throw LlamaError.load(modelPath) }
        var cp = llama_context_default_params()
        cp.n_ctx = contextLength
        cp.n_batch = 512 // a picture's tokens (84 to about 140 at 512 px) go in one batch: its attention is not causal
        cp.swa_full = true // `look` drops each question from the cache and keeps the pictures: no sliding-window cells may be lost meanwhile
        let threads = Self.performanceCores
        cp.n_threads = threads
        cp.n_threads_batch = threads
        guard let ctx = llama_init_from_model(model, cp) else { llama_model_free(model); throw LlamaError.context }
        self.model = model
        self.ctx = ctx
        self.vocab = llama_model_get_vocab(model)
        loadSeconds = Date().timeIntervalSince(t0)
    }

    deinit {
        closeEyes()
        llama_free(ctx)
        llama_model_free(model)
    }

    /// One reply to the conversation, in the model's own chat format. Each call starts from an empty context.
    func generate(_ messages: [LlamaChat], options: LlamaOptions) throws -> LlamaGeneration {
        let prompt = try render(messages)
        let tokens = try tokenize(prompt)
        guard tokens.count + options.maxTokens <= Int(llama_n_ctx(ctx)) else { throw LlamaError.tokenize }
        llama_memory_clear(llama_get_memory(ctx), true)
        return try reply(tokens, at: 0, options: options)
    }

    /// `tokens` decoded from `start`, then the answer sampled. Shared by `generate` and each question of `look`.
    /// `held`: tokens already in the cache (the pictures) counted as this reply's prompt, and how long they took.
    private func reply(_ tokens: [llama_token], at start: Int32, options: LlamaOptions, held: (tokens: Int, seconds: Double) = (0, 0)) throws -> LlamaGeneration {
        let sampler = llama_sampler_chain_init(llama_sampler_chain_default_params())!
        defer { llama_sampler_free(sampler) }
        if let g = options.grammar {
            guard let gs = llama_sampler_init_grammar(vocab, g, "root") else { throw LlamaError.grammar }
            llama_sampler_chain_add(sampler, gs)
        }
        if options.temperature <= 0 {
            llama_sampler_chain_add(sampler, llama_sampler_init_greedy())
        } else {
            llama_sampler_chain_add(sampler, llama_sampler_init_top_k(options.topK))
            llama_sampler_chain_add(sampler, llama_sampler_init_top_p(options.topP, 1))
            llama_sampler_chain_add(sampler, llama_sampler_init_min_p(options.minP, 1))
            llama_sampler_chain_add(sampler, llama_sampler_init_temp(options.temperature))
            llama_sampler_chain_add(sampler, llama_sampler_init_dist(options.seed))
        }

        let batch = llama_batch_ext_init(ctx)!
        defer { llama_batch_ext_free(batch) }
        func decode(_ toks: ArraySlice<llama_token>, at pos: Int32) throws {
            llama_batch_ext_clear(batch)
            for (i, t) in toks.enumerated() {
                let idx = llama_batch_ext_add_token(batch, 0, t)
                var p = pos + Int32(i)
                _ = llama_batch_ext_set_pos(batch, idx, &p)
            }
            _ = llama_batch_ext_set_output_logits(batch, Int32(toks.count - 1), true)
            let rc = llama_process(ctx, LLAMA_PROCESS_TYPE_DECODE, batch)
            if rc != 0 { throw LlamaError.decode(rc) }
        }

        let t0 = Date()
        let step = Int(llama_n_batch(ctx))
        for s in stride(from: 0, to: tokens.count, by: step) {
            try decode(tokens[s ..< min(s + step, tokens.count)], at: start + Int32(s))
        }
        let t1 = Date()

        var bytes: [UInt8] = [], n = 0, pos = start + Int32(tokens.count)
        while n < options.maxTokens, Int(pos) < Int(llama_n_ctx(ctx)) {
            let tok = llama_sampler_sample(sampler, ctx, -1)
            if llama_vocab_is_eog(vocab, tok) { break }
            n += 1
            let piece = self.piece(tok)
            if options.stopAtNewline, let nl = piece.firstIndex(of: 0x0A) {
                bytes += piece[..<nl]
                if !bytes.allSatisfy({ $0 == 0x20 }) { break } // a line break before any text is dropped, and generation goes on
            } else {
                bytes += piece
            }
            try decode([tok], at: pos)
            pos += 1
        }
        let text = String(decoding: bytes, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
        return LlamaGeneration(text: text, promptTokens: held.tokens + tokens.count, tokens: n, promptSeconds: held.seconds + t1.timeIntervalSince(t0), seconds: Date().timeIntervalSince(t1))
    }

    // MARK: - eyes

    func openEyes(projector: String) throws {
        guard eyes == nil else { return }
        var p = mtmd_context_params_default()
        p.use_gpu = gpu
        p.n_threads = Self.performanceCores
        p.print_timings = false
        p.warmup = false
        guard let e = mtmd_init_from_file(projector, model, p) else { throw LlamaError.load(projector) }
        eyes = e
    }

    func closeEyes() {
        if let eyes { mtmd_free(eyes) }
        eyes = nil
    }

    /// Gemma's turns: the system text, then one user turn with `lead` and the pictures; each ask is the end of that turn plus the answer.
    /// The pictures are encoded and decoded once; between asks the cache is cut back to them (`seq_rm`), so each ask costs only its own
    /// tokens. The first answer's promptSeconds includes the pictures.
    func look(_ pictures: [LlamaPicture], system: String, lead: String, asks: [LlamaAsk]) throws -> [LlamaGeneration] {
        guard let eyes else { throw LlamaError.eyes(-1) }
        let marker = String(cString: mtmd_default_marker())
        let prefix = "<|turn>system\n\(system)<turn|>\n<|turn>user\n\(lead)\n" + pictures.map { "\($0.label) \(marker)\n" }.joined()
        let bitmaps: [OpaquePointer?] = pictures.map { p in p.rgb.withUnsafeBufferPointer { mtmd_bitmap_init(UInt32(p.w), UInt32(p.h), $0.baseAddress) } }
        defer { bitmaps.forEach { mtmd_bitmap_free($0) } }
        guard let chunks = mtmd_input_chunks_init() else { throw LlamaError.eyes(-2) }
        defer { mtmd_input_chunks_free(chunks) }
        let rc: Int32 = prefix.withCString { p in
            var text = mtmd_input_text(text: p, text_len: strlen(p), add_special: true, parse_special: true)
            var b = bitmaps
            return b.withUnsafeMutableBufferPointer { mtmd_tokenize(eyes, chunks, &text, $0.baseAddress, $0.count) }
        }
        guard rc == 0 else { throw LlamaError.eyes(rc) }
        let mem = llama_get_memory(ctx)
        llama_memory_clear(mem, true)
        let t0 = Date()
        var past: llama_pos = 0
        let er = mtmd_helper_eval_chunks(eyes, ctx, chunks, 0, 0, Int32(llama_n_batch(ctx)), false, &past)
        guard er == 0 else { throw LlamaError.eyes(er) }
        // the helper's n_past counts a picture by its positions, not its cells: the cache says where the next token goes
        let held = llama_memory_seq_pos_max(mem, 0) + 1
        var first = (tokens: Int(held), seconds: Date().timeIntervalSince(t0))
        var out: [LlamaGeneration] = []
        for ask in asks {
            guard llama_memory_seq_rm(mem, 0, held, -1) else { throw LlamaError.eyes(-3) }
            let q = try tokenize("\(ask.question)<turn|>\n<|turn>model\n", bos: false)
            guard Int(held) + q.count + ask.options.maxTokens <= Int(llama_n_ctx(ctx)) else { throw LlamaError.tokenize }
            out.append(try reply(q, at: held, options: ask.options, held: first))
            first = (0, 0)
        }
        llama_memory_clear(mem, true)
        return out
    }

    private func render(_ messages: [LlamaChat]) throws -> String {
        let tmpl = llama_model_chat_template(model, nil).map { String(cString: $0) }
        // Gemma 4 (<|turn>role ... <turn|>) is not among llama_chat_apply_template's built-in formats in b12977, which does no Jinja.
        if let tmpl, tmpl.contains("<|turn>") {
            return messages.map { "<|turn>\($0.role == .assistant ? "model" : $0.role.rawValue)\n\($0.content)<turn|>\n" }.joined() + "<|turn>model\n"
        }
        let cStrings = messages.map { (strdup($0.role.rawValue)!, strdup($0.content)!) }
        defer { cStrings.forEach { free($0.0); free($0.1) } }
        let chat = cStrings.map { llama_chat_message(role: $0.0, content: $0.1) }
        var buf = [CChar](repeating: 0, count: max(4096, messages.reduce(0) { $0 + $1.content.utf8.count } * 2))
        var len = llama_chat_apply_template(tmpl, chat, chat.count, true, &buf, Int32(buf.count))
        if len > Int32(buf.count) {
            buf = [CChar](repeating: 0, count: Int(len) + 1)
            len = llama_chat_apply_template(tmpl, chat, chat.count, true, &buf, Int32(buf.count))
        }
        guard len >= 0 else { throw LlamaError.template }
        return String(decoding: buf[..<Int(len)].map { UInt8(bitPattern: $0) }, as: UTF8.self)
    }

    private func tokenize(_ text: String, bos: Bool = true) throws -> [llama_token] {
        let utf8Count = Int32(text.utf8.count)
        var toks = [llama_token](repeating: 0, count: Int(utf8Count) + 8)
        let n = llama_tokenize(vocab, text, utf8Count, &toks, Int32(toks.count), bos, true) // BOS, parse <|turn> etc.
        guard n >= 0 else { throw LlamaError.tokenize }
        return Array(toks.prefix(Int(n)))
    }

    private func piece(_ token: llama_token) -> [UInt8] {
        var buf = [CChar](repeating: 0, count: 64)
        var n = llama_token_to_piece(vocab, token, &buf, Int32(buf.count), 0, false)
        if n < 0 {
            buf = [CChar](repeating: 0, count: Int(-n))
            n = llama_token_to_piece(vocab, token, &buf, Int32(buf.count), 0, false)
        }
        return buf.prefix(Int(max(n, 0))).map { UInt8(bitPattern: $0) }
    }

    private static var performanceCores: Int32 {
        var n: Int32 = 0, size = MemoryLayout<Int32>.size
        if sysctlbyname("hw.perflevel0.physicalcpu", &n, &size, nil, 0) == 0, n > 0 { return min(n, 8) }
        return Int32(max(1, ProcessInfo.processInfo.activeProcessorCount / 2))
    }
}
#endif
