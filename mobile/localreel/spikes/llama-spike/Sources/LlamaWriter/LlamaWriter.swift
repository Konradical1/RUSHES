// LlamaWriter: one short line from a bundled GGUF model through llama.cpp (C API of release b12977 = v1.1.1).
// Same code on macOS, the iOS Simulator (CPU) and an iPhone (Metal).
//
// iOS notes (from the llama.cpp API and the Mac runs; the phone itself is not tested yet):
// - Memory: the weights are memory-mapped (use_mmap, the default), so they are clean file-backed pages. On this Mac with Metal,
//   gemma-4-E2B-it-Q4_0 (2.84 GB file) peaked at a 0.32 GB footprint; on the CPU at 1.9 GB (ggml repacks the weights into its own
//   memory). Whether iOS counts the Metal-wrapped mapping the same way is untested. Give the app the
//   com.apple.developer.kernel.increased-memory-limit entitlement (it decodes video at the same time) and probably
//   com.apple.developer.kernel.extended-virtual-addressing for a 2.8 GB mapping; keep the model in the bundle or in Application Support
//   excluded from backup. Never set use_mlock on iOS.
// - Metal: gpuLayers 99 (all layers) on a device. The simulator runs on the CPU (gpuLayers 0): its Metal is reported to lack what
//   ggml-metal needs (not tried here).
// - Threads: generation on Metal barely uses the CPU; on the CPU (the simulator) use the performance cores only.
// - Not thread-safe: one LlamaWriter per model, used from one task or actor at a time.
import Foundation
import llama

public struct ChatMessage: Sendable {
    public enum Role: String, Sendable { case system, user, assistant }
    public var role: Role
    public var content: String
    public init(_ role: Role, _ content: String) { self.role = role; self.content = content }
}

public struct GenerationOptions: Sendable {
    public var maxTokens = 40
    public var temperature: Float = 0.8
    public var topK: Int32 = 40
    public var topP: Float = 0.95
    public var minP: Float = 0.05
    public var seed: UInt32 = UInt32.random(in: 0 ... .max)
    public var stopAtNewline = true // one line: stop at the first line break
    public init() {}
}

public struct Generation: Sendable {
    public let text: String
    public let promptTokens: Int
    public let tokens: Int
    public let promptSeconds: Double
    public let seconds: Double
    public var tokensPerSecond: Double { seconds > 0 ? Double(tokens) / seconds : 0 }
}

public enum LlamaError: Error { case load(String), context, template, tokenize, decode(Int32) }

public final class LlamaWriter {
    private let model: OpaquePointer
    private let ctx: OpaquePointer
    private let vocab: OpaquePointer
    public let loadSeconds: Double

    private static let backend: Void = {
        llama_log_set({ _, _, _ in }, nil) // quiet: llama.cpp logs every tensor at load
        llama_backend_init()
    }()

    #if targetEnvironment(simulator)
    public static let defaultGPULayers: Int32 = 0
    #else
    public static let defaultGPULayers: Int32 = 99
    #endif

    /// - gpuLayers: layers on Metal; nil = all on a Mac or a phone, none in the simulator.
    public init(modelPath: String, gpuLayers: Int32? = nil, contextLength: UInt32 = 2048) throws {
        _ = Self.backend
        let t0 = Date()
        var mp = llama_model_default_params()
        mp.n_gpu_layers = gpuLayers ?? Self.defaultGPULayers
        guard let model = llama_model_load_from_file(modelPath, mp) else { throw LlamaError.load(modelPath) }
        var cp = llama_context_default_params()
        cp.n_ctx = contextLength
        cp.n_batch = 512
        let threads = Self.performanceCores
        cp.n_threads = threads
        cp.n_threads_batch = threads
        guard let ctx = llama_init_from_model(model, cp) else { llama_model_free(model); throw LlamaError.context }
        self.model = model
        self.ctx = ctx
        self.vocab = llama_model_get_vocab(model)
        loadSeconds = Date().timeIntervalSince(t0)
    }

    /// llama.cpp's build features (NEON, DOTPROD, Metal...), for logs.
    public static var systemInfo: String { _ = backend; return String(cString: llama_print_system_info()) }

    deinit {
        llama_free(ctx)
        llama_model_free(model)
    }

    /// One reply to the conversation, in the model's own chat format. Each call starts from an empty context.
    public func generate(_ messages: [ChatMessage], options: GenerationOptions = .init()) throws -> Generation {
        let prompt = try render(messages)
        let tokens = try tokenize(prompt)
        guard tokens.count + options.maxTokens <= Int(llama_n_ctx(ctx)) else { throw LlamaError.tokenize }
        llama_memory_clear(llama_get_memory(ctx), true)

        let sampler = llama_sampler_chain_init(llama_sampler_chain_default_params())!
        defer { llama_sampler_free(sampler) }
        llama_sampler_chain_add(sampler, llama_sampler_init_top_k(options.topK))
        llama_sampler_chain_add(sampler, llama_sampler_init_top_p(options.topP, 1))
        llama_sampler_chain_add(sampler, llama_sampler_init_min_p(options.minP, 1))
        llama_sampler_chain_add(sampler, llama_sampler_init_temp(options.temperature))
        llama_sampler_chain_add(sampler, llama_sampler_init_dist(options.seed))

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
        for start in stride(from: 0, to: tokens.count, by: step) {
            try decode(tokens[start ..< min(start + step, tokens.count)], at: Int32(start))
        }
        let t1 = Date()

        var bytes: [UInt8] = [], n = 0, pos = Int32(tokens.count)
        while n < options.maxTokens {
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
        return Generation(text: text, promptTokens: tokens.count, tokens: n,
                          promptSeconds: t1.timeIntervalSince(t0), seconds: Date().timeIntervalSince(t1))
    }

    // MARK: - chat format

    private func render(_ messages: [ChatMessage]) throws -> String {
        let tmpl = llama_model_chat_template(model, nil).map { String(cString: $0) }
        // Gemma 4 (<|turn>role ... <turn|>) is not among llama_chat_apply_template's built-in formats in b12977, which does no Jinja.
        // The same text llama-server renders from the model's own Jinja template.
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

    private func tokenize(_ text: String) throws -> [llama_token] {
        let utf8Count = Int32(text.utf8.count)
        var toks = [llama_token](repeating: 0, count: Int(utf8Count) + 8)
        let n = llama_tokenize(vocab, text, utf8Count, &toks, Int32(toks.count), true, true) // add BOS, parse <|turn> etc.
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
