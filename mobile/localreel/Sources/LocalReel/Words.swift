import Foundation
import ReelCore

/// The words request (the three-ways contract, section 3): all a 'words' make sends up for the server's writer. Built key by key from an
/// allowlist, so a field added to SensedItem or the notes later stays on the phone until it is listed here: the notes' text, times, rough
/// place labels, kinds and lengths go; never a path or file name, gps, a hash, frames, face or text boxes, word timings, curves, scene
/// label arrays, pixels or audio. Tests/LocalReelTests/WordsRequestTests fails if anything else gets in.
enum WordsRequest {
    /// Per item. `n` (the file's 1-based place in the picks the app passed) is added beside them.
    static let itemKeys: Set<String> = ["id", "kind", "origin", "taken", "epoch", "place", "dur", "hasAudio", "lens"]
    /// The notes the engine's writer reads (ai.mjs brief(), the story's checks and bleepNames).
    static let descKeys: Set<String> = [
        "kind", "main_subject", "summary", "details", "people", "people_count", "filming", "setting", "setting_sure", "cannot_tell", "mirrored",
        "visible_text", "said_in_chat", "heard", "sounds", "faces", "moments", "censor", "funny_score", "funny_why", "interest", "filter",
        "best_start", "heard_names", "redact", "sensitive", "sensitive_why",
    ]
    /// Inside heard, sounds, faces, moments and censor: seconds and words only (a line's `words` timings or any box never pass).
    static let spanKeys: Set<String> = ["t0", "t1", "text", "bleeped", "label", "conf", "what", "funny"]

    static func build(items: [SensedItem], files: [URL], engine: String, seed: Int, owner: String, sfx: [String]) throws -> Data {
        let place = Dictionary(files.enumerated().map { (fileKey($1), $0 + 1) }, uniquingKeysWith: { a, _ in a })
        let list: [JSONValue] = try items.map { it in
            var o = pick(try JSONValue(encoding: it).object ?? [:], itemKeys)
            if let n = place[fileKey(URL(fileURLWithPath: it.file))] { o["n"] = .number(Double(n)) }
            if let d = it.desc {
                o["desc"] = .object((try JSONValue(encoding: d).object ?? [:]).reduce(into: [:]) { out, kv in
                    guard descKeys.contains(kv.key) else { return }
                    switch kv.value {
                    case .object: return
                    case .array(let a):
                        // strings stay (details, said_in_chat...); objects keep only their span keys; nothing nested deeper
                        out[kv.key] = .array(a.compactMap { v in
                            if case .object(let x) = v { return .object(pick(x, spanKeys)) }
                            return isScalar(v) ? v : nil
                        })
                    default: out[kv.key] = kv.value
                    }
                })
            }
            return .object(o)
        }
        let request: JSONValue = ["v": 1, "engine": .string(engine), "seed": .number(Double(seed)), "owner": .string(owner),
                                  "sfx": .array(sfx.map { .string($0) }), "items": .array(list)]
        return try ReelJSON.encoder().encode(request)
    }

    /// The keys asked for whose values are plain (a string, number, bool or null).
    static func pick(_ o: [String: JSONValue], _ keys: Set<String>) -> [String: JSONValue] { o.filter { keys.contains($0.key) && isScalar($0.value) } }
    static func isScalar(_ v: JSONValue) -> Bool {
        switch v { case .array, .object: return false; default: return true }
    }
    /// One file however its path was written (/tmp and /private/tmp are one folder).
    static func fileKey(_ u: URL) -> String { u.resolvingSymlinksInPath().standardizedFileURL.path }
}
