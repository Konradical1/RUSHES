import AVFoundation
import XCTest
import ReelCore
@testable import ReelVoice

final class ReelVoiceTests: XCTestCase {
    var tmp: URL!
    override func setUpWithError() throws {
        tmp = FileManager.default.temporaryDirectory.appendingPathComponent("reelvoice-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tmp, withIntermediateDirectories: true)
    }
    override func tearDownWithError() throws { try? FileManager.default.removeItem(at: tmp) } // private voice lines never stay

    /// (a) The three golden roasts re-voiced from engine/cache/tts in cache-only mode: every key hits, dur/rate/age equal inputs.json `vo`,
    /// and the trimmed WAVs equal the engine's vo files. LOCALREEL_GOLDEN=engine/work/golden; skipped when unset.
    func testGoldenRoastsReVoicedFromTheEngineCache() async throws {
        guard let root = ProcessInfo.processInfo.environment["LOCALREEL_GOLDEN"] else { throw XCTSkip("LOCALREEL_GOLDEN not set") }
        let golden = URL(fileURLWithPath: root), cache = golden.deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("cache/tts")
        var worstMs = 0.0, worstSamples = 0, worstCorr = 1.0, worstLSB = 0, lines = 0
        for name in ["roast-dec1", "roast-landen1", "roast-bry2"] {
            let dir = golden.appendingPathComponent(name)
            let inputs = try JSONSerialization.jsonObject(with: Data(contentsOf: dir.appendingPathComponent("inputs.json"))) as! [String: Any]
            let say = ((inputs["plan"] as! [String: Any])["beats"] as! [[String: Any]]).map { $0["say"] as? String ?? "" }
            let want = inputs["vo"] as! [Any]
            // the engine's own key per line, from its trim commands in ff.log (-i cache/tts/<key>.mp3 ... vo/line-NN.wav)
            var keyOf: [String: String] = [:]
            for row in try String(contentsOf: dir.appendingPathComponent("ff.log"), encoding: .utf8).split(separator: "\n") {
                guard let o = try? JSONSerialization.jsonObject(with: Data(row.utf8)) as? [String: Any], let a = o["args"] as? [String],
                      a.count == 5, a[2] == "-af", a[3].hasPrefix("silenceremove") else { continue }
                keyOf[URL(fileURLWithPath: a[4]).lastPathComponent] = URL(fileURLWithPath: a[1]).deletingPathExtension().lastPathComponent
            }
            let guardian = NetGuard(), fish = FishVoice(apiKey: "", guardian: guardian, cache: cache, cacheOnly: true)
            let got = try await fish.speak(lines: say, voice: "", into: tmp.appendingPathComponent(name))
            XCTAssertEqual(guardian.log.count, 0, "cache-only asks nothing")
            XCTAssertEqual(got.use.bytes, 0)
            XCTAssertEqual(got.vo.count, want.count)
            for (i, w) in want.enumerated() {
                guard let w = w as? [String: Any] else { XCTAssertNil(got.vo[i], "\(name) beat \(i) has no line"); continue }
                let v = try XCTUnwrap(got.vo[i]), engineWav = URL(fileURLWithPath: w["file"] as! String)
                XCTAssertEqual(ttsKey(["fish", "s2.1-pro", FishPreset.roast.id, 1.1, say[i]]), keyOf[engineWav.lastPathComponent], "\(name) line \(i) key")
                XCTAssertEqual(v.rate, w["rate"] as! Double); XCTAssertEqual(v.age, w["age"] as! Double); XCTAssertEqual(v.text, w["text"] as! String)
                let ms = abs(v.dur - (w["dur"] as! Double)) * 1000
                let mine = try Sound.read(URL(fileURLWithPath: v.file)).samples, theirs = try Sound.read(engineWav).samples
                // the waveform at its best alignment (-2...2 samples: Core Audio's mp3 decode differs from ffmpeg's by up to 2e-5, and on
                // a window rms within 2e-7 of -42 dB that moves the trim by one sample)
                var corr = -1.0, lsb = 0, lag = 0
                for l in -2...2 {
                    var dot = 0.0, a2 = 0.0, b2 = 0.0, d = 0
                    for k in max(0, -l)..<min(mine.count, theirs.count - l) {
                        let a = mine[k], b = theirs[k + l]
                        dot += Double(a * b); a2 += Double(a * a); b2 += Double(b * b); d = max(d, Int((abs(a - b) * 32768).rounded()))
                    }
                    let c = dot / (a2 * b2).squareRoot()
                    if c > corr { corr = c; lsb = d; lag = l }
                }
                print("voice \(name) line \(i): dur \(v.dur) vs \(w["dur"]!) (\(String(format: "%.3f", ms)) ms), samples \(mine.count) vs \(theirs.count), corr \(String(format: "%.7f", corr)) at lag \(lag), max diff \(lsb) LSB")
                worstMs = max(worstMs, ms); worstSamples = max(worstSamples, abs(mine.count - theirs.count)); worstCorr = min(worstCorr, corr); worstLSB = max(worstLSB, lsb)
                lines += 1
            }
            XCTAssertEqual(got.use.cacheHits, want.compactMap { $0 as? [String: Any] }.count)
        }
        print("voice goldens: \(lines) lines, max dur diff \(worstMs) ms, max sample-count diff \(worstSamples), min corr \(worstCorr), max diff \(worstLSB) LSB")
        XCTAssertEqual(lines, 16)
        XCTAssertLessThanOrEqual(worstMs, 0.0231, "one sample at 44.1 kHz at most")
        XCTAssertLessThanOrEqual(worstSamples, 1)
        XCTAssertGreaterThan(worstCorr, 0.99999)
    }

    /// The trim against ffmpeg 9.0.1's silenceremove on synthetic lines (numbers measured with ffmpeg in the build session): a lead of tiny
    /// distinct values (below -42 dB), then +-0.5, then 500 more. `out`: samples out; `head`: the first kept lead sample; the flush ends
    /// with the trigger sample then the oldest one in ffmpeg's queue (`oldest`).
    func testTrimMatchesFfmpegSilenceremove() {
        for (lead, out, head, oldest) in [(300, 1801, 1, 0), (881, 2382, 1, 0), (882, 2382, 2, 0), (883, 2382, 3, 1), (5000, 2382, 4120, 4118)] {
            let x = (0..<lead).map { Float(1e-6) * Float($0 + 1) } + (0..<1000).map { $0 % 2 == 0 ? Float(0.5) : -0.5 } + (0..<500).map { Float(1e-6) * Float($0 + 1) }
            let y = Sound.dropLeadingSilence(x, rate: 44100)
            let count = min(lead + 1, 882)
            XCTAssertEqual(y.count, out, "lead \(lead)")
            XCTAssertEqual(y[0], x[head], "lead \(lead)")
            XCTAssertEqual(y[count - 2], 0.5); XCTAssertEqual(y[count - 1], x[oldest]); XCTAssertEqual(y[count], 0.5)
        }
        XCTAssertEqual(Sound.dropLeadingSilence([Float](repeating: 0.001, count: 5000), rate: 44100), [], "all silence: nothing")
        // ffmpeg: quiet +-0.01 tone after 3000 zeros starts at 3556 (rms over the growing window), 5326 samples out of 8000
        XCTAssertEqual(Sound.dropLeadingSilence([Float](repeating: 0, count: 3000) + (0..<2000).map { $0 % 2 == 0 ? Float(0.01) : -0.01 } + [Float](repeating: 0, count: 3000), rate: 44100).count, 5326)
        // both ends, as ffmpeg's whole chain did it: 2764 of 11000
        XCTAssertEqual(Sound.tidy([Float](repeating: 0, count: 5000) + (0..<1000).map { $0 % 2 == 0 ? Float(0.5) : -0.5 } + [Float](repeating: 0, count: 5000), rate: 44100).count, 2764)
        // an interrupted line (cast genres only): its last 0.12 s go
        XCTAssertEqual(Sound.tidy([Float](repeating: 0.3, count: 44100), rate: 44100, chop: 0.12).count, Sound.tidy([Float](repeating: 0.3, count: 44100), rate: 44100).count - 5292)
        XCTAssertTrue(cutOff("Tuesday-night cymbal-hitting ass—")); XCTAssertFalse(cutOff("Off that drum kit"))
        XCTAssertTrue(truncated(0.57, "Steady beat, then total chaos", speed: 1.1)); XCTAssertFalse(truncated(1.8, "Steady beat, then total chaos", speed: 1.1))
        XCTAssertEqual(noCues("[laughs] off  that [sigh] kit"), "off that kit")
    }

    /// The request carries the line and the voice settings, nothing else, to api.fish.audio over https.
    func testRequestCarriesOnlyTheLineAndVoiceSettings() throws {
        let guardian = NetGuard(), fish = FishVoice(apiKey: "test-not-a-key", guardian: guardian)
        let r = fish.request("Off that drum kit", preset: .roast, model: fish.model)
        XCTAssertNoThrow(try guardian.check(r))
        XCTAssertEqual(r.url?.absoluteString, "https://api.fish.audio/v1/tts"); XCTAssertEqual(r.httpMethod, "POST")
        XCTAssertEqual(Set(r.allHTTPHeaderFields!.keys.map { $0.lowercased() }), ["authorization", "content-type", "model"])
        XCTAssertEqual(r.value(forHTTPHeaderField: "model"), "s2.1-pro")
        let body = try JSONSerialization.jsonObject(with: r.httpBody!) as! [String: Any]
        XCTAssertEqual(Set(body.keys), ["text", "reference_id", "format", "normalize", "latency", "prosody"])
        XCTAssertEqual(body["text"] as? String, "Off that drum kit"); XCTAssertEqual(body["reference_id"] as? String, FishPreset.roast.id)
        XCTAssertEqual(body["prosody"] as? [String: Double], ["speed": 1.1, "volume": 0])
        XCTAssertEqual(String(decoding: r.httpBody!, as: UTF8.self), #"{"format":"mp3","latency":"normal","normalize":true,"prosody":{"speed":1.1,"volume":0},"reference_id":"ba3f035601774fc1bdfbf768e56330a1","text":"Off that drum kit"}"#)
        XCTAssertEqual(ttsKey(["fish", "s2.1-pro", "x", 1.0, "a \"b\"\n—"]), ttsKey(["fish", "s2.1-pro", "x", 1, "a \"b\"\n—"]), "1.0 is written 1, as JS does")
    }

    /// (d) NetGuard lets nothing but https://api.fish.audio out, and a voice behind a closed guard fails at once without retrying.
    func testNetGuardRefusesEveryOtherHost() async throws {
        let guardian = NetGuard()
        for url in ["http://api.fish.audio/v1/tts", "https://api.anthropic.com/v1/messages", "https://api.elevenlabs.io/v1/text-to-speech/x",
                    "https://fish.audio/v1/tts", "https://api.fish.audio.example.com/v1/tts", "https://example.com/upload"] {
            var r = URLRequest(url: URL(string: url)!); r.httpMethod = "POST"; r.httpBody = Data("x".utf8)
            do { _ = try await guardian.data(for: r); XCTFail("\(url) got through") } catch { XCTAssertEqual(error as? ReelError, .networkRefused(url)) }
        }
        XCTAssertEqual(guardian.log.count, 6); XCTAssertTrue(guardian.log.allSatisfy { !$0.allowed && $0.status == nil })
        let closed = NetGuard(allowedHosts: []), fish = FishVoice(apiKey: "test-not-a-key", guardian: closed, cache: tmp)
        let t0 = Date()
        do { _ = try await fish.speak("Off that drum kit", voice: "", into: tmp); XCTFail("spoke through a closed guard") }
        catch { XCTAssertEqual(error as? ReelError, .networkRefused(FishVoice.endpoint.absoluteString)) }
        XCTAssertLessThan(Date().timeIntervalSince(t0), 1, "refused is not retried")
        XCTAssertEqual(closed.log.count, 1)
    }

    /// Offline, against a stubbed Fish: a 429 is waited out (Retry-After), a 402 asks once more with s2.1-pro-free and then stops (permanent),
    /// a 503 is asked again after each wait, every call is counted against the budget, and cancelling stops a line waiting to be asked again.
    func testRetriesFreeModelAndCancellationOffline() async throws {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubFish.self]
        let guardian = NetGuard(session: URLSession(configuration: config)), line = "Off that drum kit"
        var fish = FishVoice(apiKey: "test-not-a-key", guardian: guardian, cache: tmp)
        fish.waits = [0.01, 0.01]
        StubFish.reset([(429, ["Retry-After": "0.01"]), (402, [:]), (402, [:])])
        do { _ = try await fish.speak(line, voice: "", into: tmp); XCTFail() } catch { XCTAssertEqual((error as? FishError)?.status, 402) }
        XCTAssertEqual(StubFish.models, ["s2.1-pro", "s2.1-pro", "s2.1-pro-free"])
        StubFish.reset([(503, [:]), (503, [:]), (503, [:]), (200, [:])])
        do { _ = try await fish.speak(line, voice: "", into: tmp); XCTFail() } catch { XCTAssertEqual((error as? FishError)?.status, 503) }
        XCTAssertEqual(StubFish.models.count, 3, "asked, then again after 0.01 s and 0.01 s")
        XCTAssertEqual(fish.meter.use.calls, 6); XCTAssertEqual(fish.meter.use.bytes, 6 * line.utf8.count)
        XCTAssertEqual(guardian.log.map { $0.status }, [429, 402, 402, 503, 503, 503])
        fish.waits = [30]
        StubFish.reset([(503, [:])])
        let t0 = Date(), task = Task { try await fish.speak(line, voice: "", into: tmp) }
        try await Task.sleep(for: .milliseconds(200))
        task.cancel()
        do { _ = try await task.value; XCTFail() } catch { XCTAssertTrue(error is CancellationError, "\(error)") }
        XCTAssertLessThan(Date().timeIntervalSince(t0), 2)
        // lines a few at a time, in order
        let peak = Peak()
        let out = try await limited(12, atOnce: 3) { k in peak.enter(); try await Task.sleep(for: .milliseconds(20)); peak.leave(); return k }
        XCTAssertEqual(out, Array(0..<12)); XCTAssertEqual(peak.max, 3)
    }

    /// Our relay: a 429 whose body says voice_cap (the day's cap) is final after one call; any other 429 is asked again like a 5xx.
    func testRelayCapIsFinalOtherTooManyAsksAgain() async throws {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubFish.self]
        var fish = FishVoice(apiKey: "", guardian: NetGuard(allowedHosts: ["relay.test"], session: URLSession(configuration: config)), cache: tmp)
        fish.relay = VoiceRelay(url: URL(string: "https://relay.test/functions/v1/voice")!)
        fish.waits = [0.01, 0.01]
        StubFish.reset([(429, [:])], body: #"{"error":"voice_cap"}"#)
        do { _ = try await fish.speak("Off that drum kit", voice: "", into: tmp); XCTFail() } catch {
            let e = try XCTUnwrap(error as? FishError); XCTAssertTrue(e.isCap, "\(e)")
        }
        XCTAssertEqual(StubFish.models.count, 1, "the cap is not asked again")
        StubFish.reset([(429, [:]), (429, [:]), (429, [:])], body: #"{"error":"fish","status":429}"#)
        do { _ = try await fish.speak("Off that drum kit", voice: "", into: tmp); XCTFail() } catch {
            let e = try XCTUnwrap(error as? FishError); XCTAssertEqual(e.status, 429); XCTAssertFalse(e.isCap)
        }
        XCTAssertEqual(StubFish.models.count, 3, "asked, then again after each wait")
        StubFish.reset([])
    }

    /// Cache-only with a line not in the cache: fails with no call; the budget stops calls before they are sent.
    func testCacheOnlyMissAndBudget() async throws {
        let guardian = NetGuard()
        do { _ = try await FishVoice(apiKey: "", guardian: guardian, cache: tmp, cacheOnly: true).speak("Not cached", voice: "", into: tmp); XCTFail() }
        catch { XCTAssertEqual((error as? FishError)?.status, 404) }
        let tight = FishVoice(apiKey: "test-not-a-key", guardian: NetGuard(allowedHosts: []), cache: tmp, meter: VoiceMeter(budget: 5))
        do { _ = try await tight.speak("Longer than five bytes", voice: "", into: tmp); XCTFail() }
        catch { XCTAssertTrue("\(error)".hasPrefix("voice budget"), "\(error)") }
        XCTAssertEqual(guardian.log.count, 0); XCTAssertEqual(tight.guardian.log.count, 0)
        // a reel never mixes voices: one failed line and every line is spoken by the stand-in, with the reason
        let fell = try await FishVoice(apiKey: "", guardian: guardian, cache: tmp, cacheOnly: true)
            .speak(lines: ["Off that drum kit", "Not cached"], voice: "", into: tmp, fallback: StandInVoice())
        XCTAssertTrue(fell.use.by.hasPrefix("standin"), fell.use.by); XCTAssertTrue(fell.use.fell?.contains("not in cache/tts") == true)
        XCTAssertEqual(fell.vo.compactMap { $0 }.count, 2)
    }

    /// (c) The offline stand-in speaks a usable, trimmed line with no network, and a [bleep] line is joined with the tone.
    func testOfflineStandIn() async throws {
        let standin = StandInVoice()
        let v = try await standin.speak("You really thought that was a plan", voice: "", into: tmp)
        let (x, rate) = try Sound.read(URL(fileURLWithPath: v.file))
        let peak = x.map(abs).max() ?? 0, lead = x.prefix(Int(0.03 * rate)).map(abs).max() ?? 0
        print("standin: \(v.dur) s at \(v.rate) Hz, \(x.count) samples, peak \(peak), \(String(format: "%.2f", 7 / v.dur)) words/s, by: \(standin.meter.use.by)")
        XCTAssertGreaterThan(v.dur, 0.8); XCTAssertLessThan(v.dur, 6); XCTAssertEqual(v.age, 1); XCTAssertGreaterThan(peak, 0.05)
        XCTAssertEqual(v.dur, Sound.seconds(x.count, rate: rate), accuracy: 1e-6)
        XCTAssertGreaterThan(lead, 0.0079, "leading silence trimmed: sound within the first 30 ms")
        XCTAssertTrue(standin.meter.use.by.hasPrefix("standin"))
        let spoken = try await standin.speak(lines: ["You told [bleep] about it", "", "Off that drum kit"], voice: "", into: tmp)
        let b = try XCTUnwrap(spoken.vo[0])
        XCTAssertTrue(b.file.hasSuffix("bleeped-00.wav")); XCTAssertNil(spoken.vo[1]); XCTAssertNotNil(spoken.vo[2])
        var parts: [Int] = []
        for p in ["You told", "about it"] { parts.append(try Sound.read(URL(fileURLWithPath: try await standin.speak(p, voice: "", into: tmp).file)).samples.count) }
        XCTAssertEqual(Int((b.dur * b.rate).rounded()), parts.reduce(0, +) + Int((0.4 * b.rate).rounded()), accuracy: 2, "parts + 40 ms + 0.32 s tone + 40 ms")
    }

    /// (b) One real Fish request (a fraction of a cent): only with FISH_API_KEY and LOCALREEL_FISH_LIVE=1. The line is asked once, the
    /// second time it comes from the cache written by the first; NetGuard's log holds the one call.
    func testLiveFishOnce() async throws {
        let env = ProcessInfo.processInfo.environment
        guard env["LOCALREEL_FISH_LIVE"] == "1", let key = env["FISH_API_KEY"], !key.isEmpty else { throw XCTSkip("LOCALREEL_FISH_LIVE=1 and FISH_API_KEY not set") }
        let guardian = NetGuard(), cache = tmp.appendingPathComponent("tts"), line = "You really thought that was a plan."
        var fish = FishVoice(apiKey: key, guardian: guardian, cache: cache)
        fish.model = env["LOCALREEL_FISH_MODEL"] ?? fish.model // s2.1-pro-free asks for the $0 model at once
        let v: VoiceLine
        do { v = try await fish.speak(line, voice: "", into: tmp) } catch {
            for e in guardian.log { print("fish live: \(e.method) https://\(e.host)\(e.path) status \(e.status ?? 0) out \(e.bytesOut) B in \(e.bytesIn ?? 0) B") }
            print("fish live: failed: \(String("\(error)".prefix(400)))")
            throw error
        }
        var again = fish; again.cacheOnly = true // the second time from the cache the first wrote, with no call
        _ = try await again.speak(line, voice: "", into: tmp.appendingPathComponent("again"))
        let mp3 = cache.appendingPathComponent(ttsKey(["fish", fish.model, FishPreset.roast.id, 1.1, line]) + ".mp3")
        for e in guardian.log { print("fish live: \(e.method) https://\(e.host)\(e.path) allowed \(e.allowed) status \(e.status ?? 0) out \(e.bytesOut) B in \(e.bytesIn ?? 0) B \(String(format: "%.2f", e.seconds ?? 0)) s") }
        print("fish live: line \(v.dur) s at \(v.rate) Hz; cache \(mp3.lastPathComponent) \((try? mp3.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0) B; use \(fish.meter.use)")
        XCTAssertTrue(FileManager.default.fileExists(atPath: mp3.path))
        XCTAssertTrue((1...2).contains(guardian.log.count), "one call (two if Fish cut it short)")
        XCTAssertTrue(guardian.log.allSatisfy { $0.allowed && $0.host == "api.fish.audio" && $0.status == 200 })
        XCTAssertEqual(fish.meter.use.cacheHits, 1); XCTAssertEqual(v.rate, 44100); XCTAssertGreaterThan(v.dur, 1)
        XCTAssertEqual(fish.meter.use.bytes, line.utf8.count * guardian.log.count)
    }
}

private func XCTAssertEqual(_ a: Int, _ b: Int, accuracy: Int, _ message: String = "", file: StaticString = #filePath, line: UInt = #line) {
    XCTAssertLessThanOrEqual(abs(a - b), accuracy, "\(a) vs \(b) \(message)", file: file, line: line)
}

/// A Fish that answers from a script (status, headers; `body` or a stub's) and remembers the model header of each call. Headers only:
/// URLProtocol sees no body.
final class StubFish: URLProtocol {
    nonisolated(unsafe) static var script: [(Int, [String: String])] = []
    nonisolated(unsafe) static var models: [String] = []
    nonisolated(unsafe) static var body: String?
    static func reset(_ s: [(Int, [String: String])], body: String? = nil) { script = s; models = []; self.body = body }
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        StubFish.models.append(request.value(forHTTPHeaderField: "model") ?? "")
        let (status, headers) = StubFish.script.isEmpty ? (500, [:]) : StubFish.script.removeFirst()
        client?.urlProtocol(self, didReceive: HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers)!, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data((StubFish.body ?? #"{"status":\#(status),"message":"stub"}"#).utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}
}

final class Peak: @unchecked Sendable {
    private let lock = NSLock(); private var now = 0
    private(set) var max = 0
    func enter() { lock.withLock { now += 1; max = Swift.max(max, now) } }
    func leave() { lock.withLock { now -= 1 } }
}
