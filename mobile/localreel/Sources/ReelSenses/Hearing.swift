import AVFoundation
import Foundation
import ReelCore
import Speech

// What was said in a clip, on the device only (the engine runs whisper.cpp on the Mac). SpeechTranscriber never sends audio anywhere;
// it runs only when its English model is already installed (no download during a make: the only network call of a make is Fish).
// Not available (the simulator, no model, older OS): nil, as the engine without its whisper model. Never SFSpeechRecognizer (server-based).
enum Hearing {
    /// The installed English locale to use, or nil.
    static func locale() async -> Locale? {
        guard SpeechTranscriber.isAvailable else { return nil }
        let installed = await SpeechTranscriber.installedLocales
        let want = ["en-US", "en-GB", "en-CA", "en-AU"] + installed.map { $0.identifier(.bcp47) }.filter { $0.hasPrefix("en") }
        return want.lazy.compactMap { w in installed.first { $0.identifier(.bcp47) == w } }.first
    }

    /// Lines with each word's seconds (wordsOf's shape: a run that does not start with a space joins the word before it).
    static func transcribe(_ file: URL) async throws -> [Ingest.Said]? {
        guard let locale = await locale() else { return nil }
        let transcriber = SpeechTranscriber(locale: locale, transcriptionOptions: [], reportingOptions: [], attributeOptions: [.audioTimeRange])
        guard let format = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [transcriber]) else { return nil }
        let analyzer = SpeechAnalyzer(modules: [transcriber])
        let (stream, input) = AsyncStream<AnalyzerInput>.makeStream()
        let collect = Task { () throws -> [Ingest.Said] in
            var out: [Ingest.Said] = []
            for try await r in transcriber.results where r.isFinal {
                var words: [(t0: Double, t1: Double, w: String)] = []
                for run in r.text.runs {
                    guard let tr = run.audioTimeRange else { continue }
                    let s = String(r.text[run.range].characters)
                    if s.first?.isWhitespace == true || words.isEmpty { words.append((tr.start.seconds, tr.end.seconds, s.trimmingCharacters(in: .whitespaces))) }
                    else { words[words.count - 1].w += s; words[words.count - 1].t1 = max(words[words.count - 1].t1, tr.end.seconds) }
                }
                out.append(.init(t0: r.range.start.seconds, t1: r.range.end.seconds, text: String(r.text.characters),
                                 words: words.filter { $0.w.contains { $0.isLetter || $0.isNumber } }))
            }
            return out
        }
        try await analyzer.start(inputSequence: stream)
        do {
            // the clip's sound, mono, at the model's rate
            let mono = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: format.sampleRate, channels: 1, interleaved: false)!
            guard let convert = AVAudioConverter(from: mono, to: format) else { throw ReelError.unavailable("speech format") }
            try await AudioPass.decode(file, rate: format.sampleRate, channels: 1) { p, frames, _ in
                guard frames > 0, let src = AVAudioPCMBuffer(pcmFormat: mono, frameCapacity: AVAudioFrameCount(frames)),
                      let dst = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(frames)) else { return }
                src.frameLength = AVAudioFrameCount(frames)
                src.floatChannelData![0].update(from: p, count: frames)
                try convert.convert(to: dst, from: src)
                input.yield(AnalyzerInput(buffer: dst))
            }
            input.finish()
            try await analyzer.finalizeAndFinishThroughEndOfInput()
        } catch {
            input.finish()
            await analyzer.cancelAndFinishNow()
            collect.cancel()
            throw error
        }
        return try await collect.value
    }
}
