// gemma-eyes <model.gguf> <mmproj.gguf> <image.jpg>... [--cpu] [--max-tokens-image N] [--side 512] [--ask "..."] [--grammar file]
// Prints per image: the reply, image tokens, encode seconds, prompt seconds, generation tokens/s; then load times and peak footprint.
import Foundation
import CoreGraphics
import ImageIO
import llama

var args = Array(CommandLine.arguments.dropFirst())
func flag(_ n: String) -> Bool { if let i = args.firstIndex(of: n) { args.remove(at: i); return true }; return false }
func opt(_ n: String) -> String? { if let i = args.firstIndex(of: n), i + 1 < args.count { let v = args[i + 1]; args.removeSubrange(i ... i + 1); return v }; return nil }
let cpu = flag("--cpu"), verbose = flag("--verbose")
let maxImageTokens = Int32(opt("--max-tokens-image") ?? "0") ?? 0
let side = Int(opt("--side") ?? "512") ?? 512
let ask = opt("--ask") ?? "Say in one or two short plain sentences what is in this picture and what is happening. Only what you can see."
let ubatch = UInt32(opt("--ubatch") ?? "512") ?? 512
let grammar = opt("--grammar").flatMap { try? String(contentsOfFile: $0, encoding: .utf8) }
guard args.count >= 3 else { print("usage: gemma-eyes model mmproj image... [--cpu]"); exit(2) }
let (modelPath, mmprojPath, images) = (args[0], args[1], Array(args[2...]))

func peakMB() -> Double {
    var info = task_vm_info_data_t()
    var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<natural_t>.size)
    let kr = withUnsafeMutablePointer(to: &info) { $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count) } }
    return kr == KERN_SUCCESS ? Double(info.ledger_phys_footprint_peak) / 1_048_576 : 0
}
func nowMB() -> Double {
    var info = task_vm_info_data_t()
    var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<natural_t>.size)
    let kr = withUnsafeMutablePointer(to: &info) { $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count) } }
    return kr == KERN_SUCCESS ? Double(info.phys_footprint) / 1_048_576 : 0
}

if !verbose { llama_log_set({ _, _, _ in }, nil); mtmd_helper_log_set({ _, _, _ in }, nil) }
llama_backend_init()

/// RGB bytes of a picture scaled so its long side is `side` px.
func rgb(_ path: String, side: Int) -> (Int, Int, [UInt8])? {
    guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil),
          let img = CGImageSourceCreateImageAtIndex(src, 0, [kCGImageSourceShouldAllowFloat: false] as CFDictionary) else { return nil }
    let s = Double(side) / Double(max(img.width, img.height))
    let w = max(1, Int((Double(img.width) * s).rounded())), h = max(1, Int((Double(img.height) * s).rounded()))
    var rgba = [UInt8](repeating: 0, count: w * h * 4)
    guard let ctx = CGContext(data: &rgba, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                              bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
    ctx.interpolationQuality = .high
    ctx.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h))
    var out = [UInt8](repeating: 0, count: w * h * 3)
    for i in 0 ..< w * h { out[i * 3] = rgba[i * 4]; out[i * 3 + 1] = rgba[i * 4 + 1]; out[i * 3 + 2] = rgba[i * 4 + 2] }
    return (w, h, out)
}

var threads: Int32 = 0
do { var n: Int32 = 0, size = MemoryLayout<Int32>.size; threads = sysctlbyname("hw.perflevel0.physicalcpu", &n, &size, nil, 0) == 0 ? min(n, 8) : 4 }

let t0 = Date()
var mp = llama_model_default_params()
mp.n_gpu_layers = cpu ? 0 : 99
guard let model = llama_model_load_from_file(modelPath, mp) else { print("model load failed"); exit(1) }
var cp = llama_context_default_params()
cp.n_ctx = 4096; cp.n_batch = ubatch; cp.n_ubatch = ubatch
cp.n_threads = threads; cp.n_threads_batch = threads
if cpu { cp.offload_kqv = false }
guard let lctx = llama_init_from_model(model, cp) else { print("context failed"); exit(1) }
let vocab = llama_model_get_vocab(model)
let tModel = Date().timeIntervalSince(t0)
let mbModel = nowMB()

let t1 = Date()
var mparams = mtmd_context_params_default()
mparams.use_gpu = !cpu
mparams.n_threads = threads
mparams.print_timings = false
mparams.warmup = false
if maxImageTokens > 0 { mparams.image_max_tokens = maxImageTokens; mparams.image_min_tokens = min(mparams.image_min_tokens, maxImageTokens) }
guard let mctx = mtmd_init_from_file(mmprojPath, model, mparams) else { print("mmproj load failed"); exit(1) }
let tProj = Date().timeIntervalSince(t1)
print(String(format: "loaded: model %.2f s (%.0f MB now), projector %.2f s (%.0f MB now), vision %@, %@, threads %d", tModel, mbModel, tProj, nowMB(),
             mtmd_support_vision(mctx) ? "yes" : "no", cpu ? "CPU" : "Metal", threads))
let marker = String(cString: mtmd_default_marker())

for path in images {
    guard let (w, h, bytes) = rgb(path, side: side) else { print("cannot read \(path)"); continue }
    let bmp = bytes.withUnsafeBufferPointer { mtmd_bitmap_init(UInt32(w), UInt32(h), $0.baseAddress) }
    defer { mtmd_bitmap_free(bmp) }
    let prompt = "<|turn>user\n\(marker)\n\(ask)<turn|>\n<|turn>model\n"
    let chunks = mtmd_input_chunks_init()!
    defer { mtmd_input_chunks_free(chunks) }
    let rc: Int32 = prompt.withCString { p in
        var text = mtmd_input_text(text: p, text_len: strlen(p), add_special: true, parse_special: true)
        var b: [OpaquePointer?] = [bmp]
        return b.withUnsafeMutableBufferPointer { mtmd_tokenize(mctx, chunks, &text, $0.baseAddress, 1) }
    }
    guard rc == 0 else { print("tokenize failed \(rc)"); continue }
    llama_memory_clear(llama_get_memory(lctx), true)
    var nPast: llama_pos = 0, imageTokens = 0, encodeS = 0.0
    let tp = Date()
    let n = mtmd_input_chunks_size(chunks)
    for i in 0 ..< n {
        let c = mtmd_input_chunks_get(chunks, i)
        let isImage = mtmd_input_chunk_get_type(c) == MTMD_INPUT_CHUNK_TYPE_IMAGE
        let te = Date()
        var next: llama_pos = 0
        let r = mtmd_helper_eval_chunk_single(mctx, lctx, c, nPast, 0, Int32(cp.n_batch), i == n - 1, &next)
        if r != 0 { print("eval failed \(r)"); exit(1) }
        if isImage { imageTokens = mtmd_input_chunk_get_n_tokens(c); encodeS = Date().timeIntervalSince(te) }
        nPast = next
    }
    let promptS = Date().timeIntervalSince(tp)
    nPast = llama_memory_seq_pos_max(llama_get_memory(lctx), 0) + 1 // the helper's per-chunk n_past is not absolute for this projector
    let promptTokens = Int(nPast)

    let sampler = llama_sampler_chain_init(llama_sampler_chain_default_params())!
    defer { llama_sampler_free(sampler) }
    if let grammar { llama_sampler_chain_add(sampler, llama_sampler_init_grammar(vocab, grammar, "root")) }
    llama_sampler_chain_add(sampler, llama_sampler_init_greedy())
    let batch = llama_batch_ext_init(lctx)!
    defer { llama_batch_ext_free(batch) }
    var out: [UInt8] = [], toks = 0
    let tg = Date()
    while toks < 120 {
        let tok = llama_sampler_sample(sampler, lctx, -1)
        if llama_vocab_is_eog(vocab, tok) { break }
        toks += 1
        var buf = [CChar](repeating: 0, count: 64)
        let k = llama_token_to_piece(vocab, tok, &buf, 64, 0, false)
        out += buf.prefix(Int(max(k, 0))).map { UInt8(bitPattern: $0) }
        llama_batch_ext_clear(batch)
        let idx = llama_batch_ext_add_token(batch, 0, tok)
        var p = nPast
        _ = llama_batch_ext_set_pos(batch, idx, &p)
        _ = llama_batch_ext_set_output_logits(batch, idx, true)
        if llama_process(lctx, LLAMA_PROCESS_TYPE_DECODE, batch) != 0 { print("decode failed"); break }
        nPast += 1
    }
    let genS = Date().timeIntervalSince(tg)
    print("== \(URL(fileURLWithPath: path).lastPathComponent) (\(w)x\(h))")
    print(String(decoding: out, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines))
    print(String(format: "image tokens %d, prompt tokens %d, encode+decode image %.2f s, whole prompt %.2f s, %d tokens out in %.2f s (%.1f tok/s), total %.2f s, peak %.0f MB",
                 imageTokens, promptTokens, encodeS, promptS, toks, genS, Double(toks) / max(genS, 1e-6), promptS + genS, peakMB()))
}
print(String(format: "peak footprint %.0f MB", peakMB()))
mtmd_free(mctx)
llama_free(lctx)
llama_model_free(model)
