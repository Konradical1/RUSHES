#if os(macOS)
import XCTest
@testable import ReelWriters

// Proof.swift, from XCTest (skipped unless LOCALREEL_GOLDEN and LOCALREEL_WRITERS_PROOF are set).
final class ReelWritersProofTests: XCTestCase {
    func testProofOnGoldens() async throws {
        let here = URL(fileURLWithPath: #filePath).resolvingSymlinksInPath().deletingLastPathComponent()
        if try await !Proof.run(here: here) { throw XCTSkip("set LOCALREEL_GOLDEN and LOCALREEL_WRITERS_PROOF") }
    }
}
#endif
