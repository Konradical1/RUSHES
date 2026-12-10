import AVFoundation
import CryptoKit
import Foundation
import ReelCore

// engine/lib/voice.mjs and censor.mjs speakWithBleeps, ported: Fish Audio lines through NetGuard with the engine's cache keys, trimmed
// sample for sample the way ffmpeg trims them; AVSpeechSynthesizer as the offline stand-in.

/// A Fish voice and its speed: engine/lib/genres/<genre>.json `voice.fish`; `safeFish` is the store build's pick (--safe-voices).
public struct FishPreset: Equatable, Sendable {
    public var id: String
    public var speed: Double
    public init(id: String, speed: Double) { self.id = id; self.speed = speed }

    public static let roast = FishPreset(id: "ba3f035601774fc1bdfbf768e56330a1", speed: 1.1)
    /// voice.fish of every genre with one (2026-12-09).
    public static let byGenre: [Genre: FishPreset] = [
        .roast: .roast,
        .fight: .init(id: "88872b3d83694d8490b55d75480205a0", speed: 1.15),
        .mission: .init(id: "a086315d3e614b53ad4be8d1bb734cc8", speed: 0.85),
        .quandale: .init(id: "6b5d8dab6de149a88eff4db5cadd3147", speed: 1),
        .reality: .init(id: "802e3bc2b27e49c2995d23ef70e6ac89", speed: 0.9),
        .tiktokvoice: .init(id: "b3a3709cecf94bcf8a4747cca1c6fb4c", speed: 1.12),
        .timecards: .init(id: "860d047f3cc5495da86326c86d04fafb", speed: 0.9),
        .truecrime: .init(id: "55fbd2288d934d68b789b7263f5929e6", speed: 1),
    ]
    /// voice.safeFish. Roast has none: a store build speaks roast with the stand-in (voice.mjs fishOf).
    public static let safeByGenre: [Genre: FishPreset] = [
        .fight: .init(id: "4c6a6762e4ac4bdebdb4fa8525d054a2", speed: 1),
        .mission: .init(id: "732ea755bd9e446eb31dc79966b50428", speed: 0.9),
        .reality: .init(id: "802e3bc2b27e49c2995d23ef70e6ac89", speed: 0.9),
        .timecards: .init(id: "f94dea27d470451f964a7fdf722d6f86", speed: 0.95),
        .truecrime: .init(id: "bf4a01bacf1b43b188c2c13ebdc77166", speed: 0.92),
    ]
    static func known(_ id: String) -> FishPreset? { (byGenre.values.first { $0.id == id }) ?? safeByGenre.values.first { $0.id == id } }
}

/// What spoke a make and what it cost (voice.mjs voiceUse), numbers only, for the report.
public struct VoiceUse: Codable, Equatable, Sendable {
    /// "fish audio (ba3f0356)" or "standin (AVSpeechSynthesizer ...): not the genre's voice".
    public var by = ""
    /// UTF-8 bytes of text sent to Fish (it bills every call by byte: $15 per million on s2.1-pro).
    public var bytes = 0
    public var calls = 0
    public var cacheHits = 0
    /// Why the genre's own voice did not speak the reel (nil when it did).
    public var fell: String?
    public var usd: Double { Double(bytes) * 15e-6 }
}

/// One make's VoiceUse, shared by every copy of a voice (and its concurrent lines), with the make's byte budget.
public final class VoiceMeter: @unchecked Sendable {
    /// Bytes of text one make may send to Fish (every call counts, retries too). 0: no limit.
    public let budget: Int
    private let lock = NSLock()
    private var u = VoiceUse()
    public init(budget: Int = 4000) { self.budget = budget }
    public var use: VoiceUse { lock.withLock { u } }
    func update(_ f: (inout VoiceUse) -> Void) { lock.withLock { f(&u) } }
    /// Counts a call before it is sent; refuses one that would pass the budget.
    func spend(_ bytes: Int) throws {
        try lock.withLock {
            if budget > 0, u.bytes + bytes > budget { throw FishError(nil, "voice budget: \(u.bytes) + \(bytes) bytes would pass \(budget)", permanent: true) }
            u.bytes += bytes
            u.calls += 1
        }
    }
}

public struct FishError: Error, CustomStringConvertible {
    public var status: Int?
    public var description: String
    /// A bad key, no credit, a cache-only miss, the budget: the same on the next try (voice.mjs raw(): 4xx but 408 and 429).
    public var permanent: Bool
    init(_ status: Int?, _ description: String, permanent: Bool? = nil) {
        self.status = status; self.description = description
        self.permanent = permanent ?? status.map { (400..<500).contains($0) && $0 != 408 && $0 != 429 } ?? false
    }
    /// The relay's day cap: the one 429 made permanent (any other 429 is not).
    public var isCap: Bool { status == 429 && permanent }
}

/// voice.mjs ttsKey: sha256 of JSON.stringify(parts), first 32 hex characters. Strings and numbers written exactly as JavaScript does.
public func ttsKey(_ parts: [Any]) -> String {
    func js(_ v: Any) -> String {
        if let d = v as? Double { return d == d.rounded() && abs(d) < 1e21 ? String(Int(d)) : "\(d)" }
        if let i = v as? Int { return String(i) }
        var s = "\""
        for u in "\(v)".unicodeScalars {
            switch u {
            case "\"": s += "\\\""
            case "\\": s += "\\\\"
            case "\n": s += "\\n"
            case "\r": s += "\\r"
            case "\t": s += "\\t"
            case "\u{8}": s += "\\b"
            case "\u{c}": s += "\\f"
            case _ where u.value < 0x20: s += String(format: "\\u%04x", u.value)
            default: s.unicodeScalars.append(u)
            }
        }
        return s + "\""
    }
    let json = "[" + parts.map(js).joined(separator: ",") + "]"
    return SHA256.hash(data: Data(json.utf8)).map { String(format: "%02x", $0) }.joined().prefix(32).description
}

/// voice.mjs noCues / truncated: Fish sometimes stops a line early. Shorter than 0.22 s a word at speed 1 (cues not counted) is cut short.
func noCues(_ line: String) -> String {
    line.replacingOccurrences(of: #"\[[^\]]*\]"#, with: " ", options: .regularExpression)
        .replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression).trimmingCharacters(in: .whitespaces)
}
func truncated(_ dur: Double, _ line: String, speed: Double = 1) -> Bool {
    dur * speed < 0.22 * Double(noCues(line).split(separator: " ").filter { $0.unicodeScalars.contains { CharacterSet.letters.union(.decimalDigits).contains($0) } }.count)
}
/// voice.mjs cutOff: a line the writer ended on a dash is an interruption.
func cutOff(_ line: String) -> Bool { line.range(of: #"[—–-]\s*$"#, options: .regularExpression) != nil }

/// Our server's voice (supabase/functions/voice): each line is POSTed as {"text", "genre"} with these headers (the user's token) and the
/// answer is the line's audio. The server picks the Fish voice, model and speed for the genre and holds the Fish key: an app never does.
public struct VoiceRelay: Sendable, Equatable {
    public var url: URL
    public var headers: [String: String]
    /// The reel's genre (set by the maker): what the server picks the voice by.
    public var genre = ""
    public init(url: URL, headers: [String: String] = [:]) { self.url = url; self.headers = headers }
}

/// Fish Audio text-to-speech: the one network call a make may make, text only, through NetGuard. Straight to Fish with an injected key (the
/// CLI reads FISH_API_KEY, the Lab a gitignored build setting; the library never reads it from disk), or through `relay` (the app: no key).
public struct FishVoice: VoiceSpeaking {
    public static let endpoint = URL(string: "https://api.fish.audio/v1/tts")!
    public let name = "fish"
    public let guardian: NetGuard
    let apiKey: String
    public var preset: FishPreset
    /// RUSHES_FISH_MODEL. A missing model header silently becomes the paid default, so it is always sent; a 402 (no credit) asks once
    /// more with s2.1-pro-free. Part of the cache key.
    public var model = "s2.1-pro"
    /// cache/tts: `<ttsKey>.mp3`, the engine's own keys (engine/cache/tts on the Mac, Workspace.cacheDir("tts") on the phone).
    /// nil: the mp3 goes beside its WAV and is not reused.
    public var cache: URL?
    /// RUSHES_TTS_CACHE_ONLY: every line from `cache`, no key, no call; a line not there fails.
    public var cacheOnly: Bool
    /// Lines asked at once (voice.mjs FISH_AT_ONCE: 5 measured without a 429).
    public var atOnce = 5
    /// Waits before asking again for a line that failed (RUSHES_FISH_WAIT 1500,4000 ms); 4xx but 408/429 is not asked again.
    public var waits: [Double] = [1.5, 4]
    public let meter: VoiceMeter
    /// Set: every line goes to our server instead of Fish (no key, no model header; the server answers a 402 itself).
    public var relay: VoiceRelay?

    public static let freeModel = "s2.1-pro-free"
    private static let lock = NSLock()
    nonisolated(unsafe) private static var refused = false
    /// Set by the first 402 (no API credit) on the paid model: every later call this process makes asks `freeModel` directly. Settable
    /// (the CLI's --fish-free) to never ask the paid model at all. The cache key keeps `model`, so lines stay shared with the engine's.
    public static var noCredit: Bool {
        get { lock.withLock { refused } }
        set { lock.withLock { refused = newValue } }
    }

    public init(apiKey: String, guardian: NetGuard, preset: FishPreset = .roast, cache: URL? = nil, cacheOnly: Bool = false, meter: VoiceMeter = VoiceMeter()) {
        self.apiKey = apiKey; self.guardian = guardian; self.preset = preset; self.cache = cache; self.cacheOnly = cacheOnly; self.meter = meter
    }

    /// `voice`: a Fish id ("" = the preset's); its speed comes from the genre tables, else the preset's.
    public func speak(_ text: String, voice: String, into dir: URL) async throws -> VoiceLine {
        let p = voice.isEmpty ? preset : FishPreset.known(voice) ?? FishPreset(id: voice, speed: preset.speed)
        // the relay's voice is the server's choice for the genre: its lines never share a key with Fish's own
        let key = relay.map { ttsKey(["relay", $0.genre, text]) } ?? ttsKey(["fish", model, p.id, p.speed, text])
        var k = 0
        while true { // voice.mjs raw(): a failed line is asked again after 1.5 then 4 s; the lines that came back are in the cache already
            do {
                let mp3 = try await remember(key: key, text: text, preset: p, dir: dir)
                meter.update { $0.by = relay.map { "fish audio via our server (\($0.genre))" } ?? "fish audio (\(p.id.prefix(8)))" }
                return try heard(mp3, text: text, name: "line-\(key)", into: dir)
            } catch {
                // asked again: network errors and Fish's own (5xx, 408, 429 past its waits, an empty or cut-short clip)
                let again = error is URLError || (error as? FishError)?.permanent == false
                if !again || k >= waits.count { throw error }
                Log.warn("voice: \(error). Asking Fish Audio again in \(waits[k]) s.")
                try await Task.sleep(for: .seconds(waits[k]))
                k += 1
            }
        }
    }

    /// The request, and all it sends: the line and the voice settings (voice.mjs fish() call), or to the relay the line and the genre.
    public func request(_ text: String, preset p: FishPreset, model: String) -> URLRequest {
        if let relay {
            var r = URLRequest(url: relay.url, timeoutInterval: 60)
            r.httpMethod = "POST"
            for (k, v) in relay.headers { r.setValue(v, forHTTPHeaderField: k) }
            r.setValue("application/json", forHTTPHeaderField: "content-type")
            r.httpBody = try? JSONSerialization.data(withJSONObject: ["text": text, "genre": relay.genre], options: [.sortedKeys])
            return r
        }
        var r = URLRequest(url: Self.endpoint, timeoutInterval: 60)
        r.httpMethod = "POST"
        r.setValue("Bearer \(apiKey)", forHTTPHeaderField: "authorization")
        r.setValue("application/json", forHTTPHeaderField: "content-type")
        r.setValue(model, forHTTPHeaderField: "model")
        let e = JSONEncoder()
        e.outputFormatting = [.sortedKeys, .withoutEscapingSlashes] // JSONEncoder writes 1.1 as 1.1 (JSONSerialization: 1.1000000000000001)
        r.httpBody = try? e.encode(Body(text: text, reference_id: p.id, prosody: .init(speed: p.speed)))
        return r
    }
    struct Body: Encodable {
        var text: String, reference_id: String, format = "mp3", normalize = true, latency = "normal", prosody: Prosody
        struct Prosody: Encodable { var speed: Double, volume = 0 }
    }

    /// voice.mjs patient(): a 429 is waited out (Retry-After, else 1, 2, 4 s; at most 10 s) and asked again up to 3 times.
    func call(_ text: String, preset p: FishPreset, model: String) async throws -> (Data, Int) {
        for k in 0... {
            try Task.checkCancellation()
            try meter.spend(text.utf8.count)
            let (data, response) = try await guardian.data(for: request(text, preset: p, model: model))
            let http = response as? HTTPURLResponse, status = http?.statusCode ?? 0
            // the relay's 429: its own day cap (final) or not (asked again like a 5xx, remember()): the relay's own word, not waited out here
            if status != 429 || k >= 3 || relay != nil { return (data, status) }
            let wait = min(10, Double(http?.value(forHTTPHeaderField: "retry-after") ?? "").flatMap { $0 > 0 ? $0 : nil } ?? pow(2, Double(k)))
            Log.info("voice: too many lines at once (429), asked again in \(wait) s")
            try await Task.sleep(for: .seconds(wait))
        }
        fatalError("unreachable")
    }

    /// voice.mjs remember() + fish(): the cached mp3, or a new one asked for and renamed into place only when whole.
    func remember(key: String, text: String, preset p: FishPreset, dir: URL) async throws -> URL {
        let folder = cache ?? dir, file = folder.appendingPathComponent("\(key).mp3")
        if ((try? file.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0) > 0 {
            meter.update { $0.cacheHits += 1 }
            return file
        }
        if cacheOnly { throw FishError(404, "a spoken line is not in cache/tts and cache-only mode asks for nothing new (fish)") }
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let tmp = folder.appendingPathComponent("\(key).\(UUID().uuidString.prefix(8)).tmp.mp3")
        defer { try? FileManager.default.removeItem(at: tmp) }
        func say(_ t: String) async throws -> Double { // the clip's length in seconds
            // No API credit (402): the free model, and for the rest of this process the free model straight away.
            let asked = FishVoice.noCredit && relay == nil ? FishVoice.freeModel : model
            var (data, status) = try await call(t, preset: p, model: asked)
            if status == 402 && asked != FishVoice.freeModel && relay == nil {
                FishVoice.noCredit = true
                Log.warn("voice: Fish Audio has no API credit (402 on \(asked)): \(FishVoice.freeModel) from now on")
                (data, status) = try await call(t, preset: p, model: FishVoice.freeModel)
            }
            guard (200..<300).contains(status) else {
                let said = String(decoding: data.prefix(400), as: UTF8.self).replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
                // only the relay's own cap ({"error":"voice_cap"}) is final; any other 429 is asked again like a 5xx (FishError.isCap)
                let cap = relay != nil && status == 429 && said.contains("voice_cap")
                throw FishError(status, "\(relay == nil ? "Fish Audio" : "the voice relay") said \(status): \(said.prefix(160))", permanent: cap ? true : nil)
            }
            try data.write(to: tmp)
            let f = try AVAudioFile(forReading: tmp)
            return Double(f.length) / f.fileFormat.sampleRate
        }
        var dur = try await say(text)
        if truncated(dur, text, speed: p.speed) { dur = try await say(noCues(text)) }
        guard dur > 0.2 else { throw FishError(nil, "Fish Audio returned an empty clip") }
        if truncated(dur, text, speed: p.speed) { throw FishError(nil, "Fish Audio cut a line short twice (\(String(format: "%.2f", dur)) s)") }
        try? FileManager.default.removeItem(at: file)
        try FileManager.default.moveItem(at: tmp, to: file)
        return file
    }
}

/// voice.mjs heard() + tidy(): the line trimmed into `<dir>/<name>.wav`; `dur` is the trimmed WAV's ffprobe duration / age.
/// Trimmed to 0.15 s or less (nearly silent): kept whole, as it came.
func heard(_ source: URL, text: String, name: String, into dir: URL, age: Double = 1, chop: Bool = false) throws -> VoiceLine {
    let (x, rate) = try Sound.read(source)
    let raw = Sound.seconds(x.count, rate: rate) / age
    var y = Sound.tidy(x, rate: rate, chop: chop ? min(0.12, raw * age * 0.12) : nil)
    if Sound.seconds(y.count, rate: rate) / age <= 0.15 { y = x }
    let file = dir.appendingPathComponent("\(name).wav")
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    try Sound.writeWAV(y, rate: rate, to: file)
    return VoiceLine(.init(file: file.path, rate: rate, age: age, dur: Sound.seconds(y.count, rate: rate) / age, text: text))
}

/// Ends one stand-in line once, whoever says so first.
private final class SpeechEnd: NSObject, AVSpeechSynthesizerDelegate, @unchecked Sendable {
    private let lock = NSLock()
    var done: CheckedContinuation<Void, Error>?
    func finish(_ result: Result<Void, Error> = .success(())) {
        lock.lock(); let d = done; done = nil; lock.unlock()
        d?.resume(with: result)
    }
    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) { finish() }
    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) { finish() }
}

/// The offline stand-in (the engine's is Kokoro): AVSpeechSynthesizer written to a file, no network, in the simulator too. Same VoiceLine
/// fields; `meter.use.by` says it is the stand-in, not the genre's voice.
public struct StandInVoice: VoiceSpeaking {
    public let name = "standin"
    /// AVSpeechUtterance.rate (0...1). ponytail: the default pace; tune against the Fish roast voice's words a second if it matters.
    public var rate: Float = AVSpeechUtteranceDefaultSpeechRate
    public var language = "en-US"
    public let meter: VoiceMeter
    public init(meter: VoiceMeter = VoiceMeter()) { self.meter = meter }

    /// A man's voice for a roast (the genre's Fish voice is one; the default en-US voice was Samantha): a male voice first, the language
    /// asked, the best quality, never a novelty voice (Bad News, Bubbles...). iPhone: Aaron; this Mac: Reed (Eloquence).
    static func voice(_ language: String) -> AVSpeechSynthesisVoice? {
        let eloquenceMen: Set<String> = ["Reed", "Rocko", "Eddy"]
        func score(_ v: AVSpeechSynthesisVoice) -> Int {
            (v.gender == .male || (v.identifier.contains("eloquence") && eloquenceMen.contains(v.name)) ? 4 : 0) + (v.language == language ? 2 : 0)
                + 3 * v.quality.rawValue - (v.identifier.contains("speech.synthesis.voice") ? 20 : 0)
        }
        return AVSpeechSynthesisVoice.speechVoices().filter { $0.language.hasPrefix("en") }.max { score($0) < score($1) } ?? AVSpeechSynthesisVoice(language: language)
    }

    /// `voice` (a Fish id) is not used.
    public func speak(_ text: String, voice: String, into dir: URL) async throws -> VoiceLine {
        let say = AVSpeechUtterance(string: text)
        say.rate = rate
        say.voice = Self.voice(language)
        let synth = AVSpeechSynthesizer()
        var pcm: [Float] = [], sampleRate = 0.0
        // On the iPhone the empty last buffer never came and the make hung for good: the end is whichever comes first of that buffer,
        // the delegate's "finished", or a time limit (then the guard below decides on what was heard).
        let end = SpeechEnd()
        synth.delegate = end
        try await withCheckedThrowingContinuation { (done: CheckedContinuation<Void, Error>) in
            end.done = done
            DispatchQueue.main.async {
                synth.write(say) { buffer in
                    guard let b = buffer as? AVAudioPCMBuffer, b.frameLength > 0 else { end.finish(); return }
                    sampleRate = b.format.sampleRate
                    if let f = b.floatChannelData { pcm += UnsafeBufferPointer(start: f[0], count: Int(b.frameLength)) }
                    else if let i = b.int16ChannelData { pcm += UnsafeBufferPointer(start: i[0], count: Int(b.frameLength)).map { Float($0) / 32768 } }
                    else { end.finish(.failure(ReelError.failed("standin: unexpected sample format"))) }
                }
            }
            DispatchQueue.global().asyncAfter(deadline: .now() + 15 + Double(text.count) * 0.2) { end.finish() }
        }
        withExtendedLifetime(synth) {}
        guard !pcm.isEmpty, sampleRate > 0 else { throw ReelError.unavailable("standin: AVSpeechSynthesizer gave no audio") }
        let raw = dir.appendingPathComponent("standin-\(ttsKey(["standin", language, Double(rate), text])).raw.wav")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        try Sound.writeWAV(pcm, rate: sampleRate, to: raw)
        defer { try? FileManager.default.removeItem(at: raw) }
        meter.update { $0.by = "standin (AVSpeechSynthesizer \(say.voice?.identifier ?? language)): not the genre's voice" }
        return try heard(raw, text: text, name: raw.deletingPathExtension().deletingPathExtension().lastPathComponent, into: dir)
    }
}

public struct SpokenLines: Sendable {
    /// One per beat, nil for a beat with no line (inputs.json `vo`).
    public var vo: [VoiceLine?]
    public var use: VoiceUse
}

public extension VoiceSpeaking {
    /// rushes.mjs `speakWithBleeps(speak, beats' say)`: one entry per beat. "[bleep]" in a line: the words either side are spoken on their
    /// own and joined with the tone (`bleeped-NN.wav`). Lines are spoken a few at a time (Fish 5, the stand-in 1). `fallback`: a reel never
    /// mixes voices, so if any line fails every line is spoken again by it (voice.mjs raw(): Fish -> the local voice), and `use.fell` says why.
    /// Cancelling the task stops the lines still to come.
    func speak(lines: [String], voice: String, into dir: URL, fallback: VoiceSpeaking? = nil) async throws -> SpokenLines {
        let parts = lines.map { $0.components(separatedBy: "[bleep]", caseInsensitive: true) }
        let flat = parts.enumerated().flatMap { i, p in
            p.map { s in (i, s.unicodeScalars.contains { CharacterSet.letters.union(.decimalDigits).contains($0) } ? s.trimmingCharacters(in: .whitespacesAndNewlines) : "") }
        }
        let said: [VoiceLine?]
        do {
            said = try await limited(flat.count, atOnce: (self as? FishVoice)?.atOnce ?? 1) { k in
                flat[k].1.isEmpty ? nil : try await speak(flat[k].1, voice: voice, into: dir)
            }
        } catch {
            guard let fallback, !(error is CancellationError) else { throw error }
            Log.error("\(error). Using the stand-in voice for this reel.")
            var spoken = try await fallback.speak(lines: lines, voice: voice, into: dir)
            spoken.use.fell = "\(error)".components(separatedBy: "\n")[0]
            return spoken
        }
        var vo: [VoiceLine?] = []
        for (i, p) in parts.enumerated() {
            let mine = zip(flat, said).filter { $0.0.0 == i }.map(\.1)
            guard p.count > 1 else { vo.append(mine.first ?? nil); continue }
            let any = mine.compactMap { $0 }.first, rate = any?.rate ?? 24000, age = any?.age ?? 1
            let pieces = try mine.map { v -> [Float]? in try v.map { try Sound.read(URL(fileURLWithPath: $0.file)).samples } }
            let file = dir.appendingPathComponent(String(format: "bleeped-%02d.wav", i))
            let y = Sound.bleeped(pieces, rate: rate, age: age)
            try Sound.writeWAV(y, rate: rate, to: file)
            vo.append(VoiceLine(.init(file: file.path, rate: rate, age: age, dur: Sound.seconds(y.count, rate: rate) / age, text: lines[i])))
        }
        return SpokenLines(vo: vo, use: ((self as? FishVoice)?.meter ?? (self as? StandInVoice)?.meter)?.use ?? VoiceUse(by: name))
    }
}

/// `f(0..<n)` with at most `atOnce` running at a time, results in order (lib/ff.mjs pool).
func limited<T: Sendable>(_ n: Int, atOnce: Int, _ f: @escaping (Int) async throws -> T) async throws -> [T] {
    try await withThrowingTaskGroup(of: (Int, T).self) { group in
        var out = [T?](repeating: nil, count: n), next = 0
        func add() { let k = next; next += 1; group.addTask { (k, try await f(k)) } }
        while next < min(n, max(1, atOnce)) { add() }
        while let (k, v) = try await group.next() {
            out[k] = v
            if next < n { add() }
        }
        return out.map { $0! }
    }
}

extension String {
    /// JS `split(/x/gi)`.
    func components(separatedBy sep: String, caseInsensitive: Bool) -> [String] {
        var out: [String] = [], rest = self[...]
        while let r = rest.range(of: sep, options: caseInsensitive ? .caseInsensitive : []) {
            out.append(String(rest[..<r.lowerBound])); rest = rest[r.upperBound...]
        }
        return out + [String(rest)]
    }
}
