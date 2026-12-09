import XCTest
import AVFoundation
import ReelCore
@testable import LocalReel

final class LocalReelTests: XCTestCase {
    /// The golden roast-dec1, replayed from its own inputs and its cached voice (no network): every stage reported in order, the
    /// reel the golden's length, no fallbacks, no calls. Needs LOCALREEL_GOLDEN (engine/work/golden) and engine/cache/tts.
    func testReplayGoldenRoast() async throws {
        guard let g = ProcessInfo.processInfo.environment["LOCALREEL_GOLDEN"] else { throw XCTSkip("LOCALREEL_GOLDEN not set") }
        let golden = URL(fileURLWithPath: g).appendingPathComponent("roast-dec1")
        let tts = URL(fileURLWithPath: g).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("cache/tts")
        guard FileManager.default.fileExists(atPath: tts.path) else { throw XCTSkip("no engine/cache/tts beside \(g)") }
        var o = MakeOptions()
        o.genre = .roast
        o.ttsCache = tts
        let tmp = FileManager.default.temporaryDirectory.appendingPathComponent("localreel-test-\(UUID().uuidString.prefix(8))")
        defer { try? FileManager.default.removeItem(at: tmp) }
        let ws = try Workspace.make(under: tmp)
        let seen = Seen()
        let maker = ReelMaker(o)
        let r = try await maker.replay(golden: golden, sense: false, workspace: ws, output: tmp.appendingPathComponent("reel.mp4")) { e in
            if let t = e.timing { seen.add(t.stage) }
        }
        XCTAssertEqual(seen.stages, ["voice", "prepare", "timeline", "renderPlan", "mix", "render"])
        XCTAssertEqual(r.report.stages.map(\.stage), seen.stages)
        XCTAssertEqual(r.report.fallbacks, [])
        XCTAssertTrue(maker.net.log.isEmpty, "a replay asks for nothing")
        let d = try await AVURLAsset(url: r.reel).load(.duration).seconds
        XCTAssertEqual(d, 464.0 / 30, accuracy: 0.05)
        XCTAssertGreaterThan(r.report.memoryPeakMB ?? 0, 0)
    }
}

private final class Seen: @unchecked Sendable {
    private let lock = NSLock()
    private var list: [String] = []
    func add(_ s: String) { lock.withLock { list.append(s) } }
    var stages: [String] { lock.withLock { list } }
}
