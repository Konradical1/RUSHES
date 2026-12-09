#if os(macOS)
import Foundation
import ReelCore

/// `localreel compare ours.mp4 golden.mp4`: ffmpeg and ffprobe as measuring instruments (never in the package or the app): frame counts,
/// SSIM per frame (mean, p5, min, the worst frames), scene cuts (select=gt(scene,0.3), as ReelVideo's golden test), integrated loudness and
/// true peak (ebur128=peak=true) of both.
enum Compare {
    static let ffmpeg = ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg"].first { FileManager.default.fileExists(atPath: $0) } ?? "ffmpeg"
    static let ffprobe = ffmpeg.replacingOccurrences(of: "ffmpeg", with: "ffprobe")

    static func run(_ ours: URL, _ golden: URL) throws -> JSONValue {
        let a = try facts(ours), b = try facts(golden)
        let stats = FileManager.default.temporaryDirectory.appendingPathComponent("localreel-ssim-\(UUID().uuidString.prefix(8)).log")
        defer { try? FileManager.default.removeItem(at: stats) }
        _ = try sh(ffmpeg, ["-hide_banner", "-nostats", "-i", ours.path, "-i", golden.path, "-lavfi", "[0:v][1:v]ssim=stats_file=\(stats.path)", "-f", "null", "-"])
        let ssim = try String(contentsOf: stats, encoding: .utf8).split(separator: "\n").compactMap { l in
            l.firstMatch(of: #/All:([\d.]+)/#).flatMap { Double($0.1) }
        }
        let sorted = ssim.sorted()
        let worst = ssim.enumerated().sorted { $0.element < $1.element }.prefix(8).map { JSONValue.array([.number(Double($0.offset)), .number(r4($0.element))]) }
        let cutsSame = a.cuts == b.cuts
        return [
            "ours": a.json, "golden": b.json,
            "ssim": ["frames": .number(Double(ssim.count)), "mean": .number(r4(ssim.reduce(0, +) / Double(max(1, ssim.count)))),
                     "p5": .number(r4(sorted.isEmpty ? 0 : sorted[sorted.count / 20])), "min": .number(r4(sorted.first ?? 0)), "worst": .array(worst)],
            "sameFrames": .bool(a.frames == b.frames), "sameCuts": .bool(cutsSame),
            "loudnessDiff": .number(r4(a.integrated - b.integrated)), "truePeakDiff": .number(r4(a.truePeak - b.truePeak)),
        ]
    }

    struct Facts {
        var frames: Int, seconds: Double, size: String, fps: String, codecs: String, cuts: [Int], integrated: Double, truePeak: Double
        var json: JSONValue {
            ["frames": .number(Double(frames)), "seconds": .number(seconds), "size": .string(size), "fps": .string(fps), "codecs": .string(codecs),
             "cuts": .array(cuts.map { .number(Double($0)) }), "integratedLUFS": .number(integrated), "truePeakDBTP": .number(truePeak)]
        }
    }

    static func facts(_ f: URL) throws -> Facts {
        let probe = try sh(ffprobe, ["-v", "error", "-count_frames", "-show_entries", "stream=codec_name,codec_type,width,height,avg_frame_rate,nb_read_frames:format=duration", "-of", "json", f.path])
        let j = try ReelJSON.decoder().decode(JSONValue.self, from: Data(probe.utf8))
        let streams = j["streams"]?.array ?? []
        let v = streams.first { $0["codec_type"]?.string == "video" }
        let frames = Int(v?["nb_read_frames"]?.string ?? "0") ?? 0
        let cutsLog = try sh(ffmpeg, ["-hide_banner", "-nostats", "-i", f.path, "-vf", "select='gt(scene,0.3)',showinfo", "-an", "-f", "null", "-"])
        let cuts = cutsLog.matches(of: #/pts_time:([\d.]+)/#).compactMap { Double($0.1) }.map { Int(($0 * 30).rounded()) }
        let loud = try sh(ffmpeg, ["-hide_banner", "-nostats", "-i", f.path, "-vn", "-af", "ebur128=peak=true", "-f", "null", "-"])
        let summary = loud.components(separatedBy: "Summary:").last ?? ""
        let i = summary.firstMatch(of: #/I:\s+(-?[\d.]+) LUFS/#).flatMap { Double($0.1) } ?? .nan
        let tp = summary.firstMatch(of: #/Peak:\s+(-?[\d.]+) dBFS/#).flatMap { Double($0.1) } ?? .nan
        return Facts(frames: frames, seconds: Double(j["format"]?["duration"]?.string ?? "0") ?? 0, size: "\(v?["width"]?.int ?? 0)x\(v?["height"]?.int ?? 0)",
                     fps: v?["avg_frame_rate"]?.string ?? "?", codecs: streams.compactMap { $0["codec_name"]?.string }.joined(separator: "+"), cuts: cuts, integrated: i, truePeak: tp)
    }

    static func r4(_ x: Double) -> Double { (x * 10_000).rounded() / 10_000 }

    /// stdout and stderr of a tool, together.
    static func sh(_ tool: String, _ args: [String]) throws -> String {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: tool)
        p.arguments = args
        let pipe = Pipe()
        p.standardOutput = pipe; p.standardError = pipe
        try p.run()
        let data = pipe.fileHandleForReading.readDataToEndOfFile()
        p.waitUntilExit()
        return String(decoding: data, as: UTF8.self)
    }
}
#endif
