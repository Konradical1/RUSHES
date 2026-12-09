import Foundation
import XCTest
@testable import ReelCore

/// The proof the types are right: every golden make's JSON decodes into the typed structs and encodes back to the same JSON
/// (no key dropped, renamed or retyped). LOCALREEL_GOLDEN = one golden folder, or a folder of them (engine/work/golden). Skipped when unset.
final class GoldenRoundTripTests: XCTestCase {
    func testGoldensRoundTrip() throws {
        guard let root = ProcessInfo.processInfo.environment["LOCALREEL_GOLDEN"] else { throw XCTSkip("LOCALREEL_GOLDEN not set") }
        let base = URL(fileURLWithPath: root), fm = FileManager.default
        let dirs = fm.fileExists(atPath: base.appendingPathComponent("tl.json").path) ? [base]
            : try fm.contentsOfDirectory(at: base, includingPropertiesForKeys: nil).filter { fm.fileExists(atPath: $0.appendingPathComponent("tl.json").path) }
                .sorted { $0.path < $1.path }
        XCTAssertFalse(dirs.isEmpty, "no golden folders under \(root)")
        for dir in dirs {
            try roundTrip(TimelineDump.self, dir.appendingPathComponent("tl.json"))
            try roundTrip(EngineInputs.self, dir.appendingPathComponent("inputs.json"))
            for name in ["plan.json", "source.plan.json"] where fm.fileExists(atPath: dir.appendingPathComponent(name).path) {
                try roundTrip(Plan.self, dir.appendingPathComponent(name))
            }
            // every stage of the timeline too (timeline, mix, cut, censor, dress, chatPings, transitions, levelFx, render)
            try roundTrip([StageDump].self, dir.appendingPathComponent("stages.json"))
            let stages = try ReelJSON.read([StageDump].self, from: dir.appendingPathComponent("stages.json")).map(\.stage)
            print("round trip ok: \(dir.lastPathComponent): tl.json, inputs.json, plans, stages.json \(stages.joined(separator: ","))")
        }
    }

    private func roundTrip<T: Codable>(_ type: T.Type, _ url: URL) throws {
        try roundTrip(type, Data(contentsOf: url), "\(url.deletingLastPathComponent().lastPathComponent)/\(url.lastPathComponent)")
    }

    private func roundTrip<T: Codable>(_ type: T.Type, _ data: Data, _ name: String) throws {
        let typed = try ReelJSON.decoder().decode(T.self, from: data)
        let extras = extraKeys(in: typed)
        if !extras.isEmpty { print("  \(name) keys kept in extra: \(extras.sorted { $0.key < $1.key }.map { "\($0.key) x\($0.value)" }.joined(separator: ", "))") }
        let again = try ReelJSON.encoder().encode(typed)
        let a = try JSONSerialization.jsonObject(with: data), b = try JSONSerialization.jsonObject(with: again)
        if let d = diff(a, b, "$") { XCTFail("\(name): \(d)") }
    }
}

/// One entry of stages.json (lib/dump.mjs stage()).
struct StageDump: Codable {
    var stage: String
    var tl: Timeline
}

/// The first difference between two JSONSerialization trees, strict about bool vs number; nil when they are the same.
func diff(_ a: Any, _ b: Any, _ at: String) -> String? {
    switch (a, b) {
    case (let x as [String: Any], let y as [String: Any]):
        for k in Set(x.keys).union(y.keys).sorted() {
            guard let xv = x[k] else { return "\(at).\(k) added" }
            guard let yv = y[k] else { return "\(at).\(k) dropped" }
            if let d = diff(xv, yv, "\(at).\(k)") { return d }
        }
        return nil
    case (let x as [Any], let y as [Any]):
        if x.count != y.count { return "\(at) length \(x.count) -> \(y.count)" }
        for (i, (xv, yv)) in zip(x, y).enumerated() { if let d = diff(xv, yv, "\(at)[\(i)]") { return d } }
        return nil
    case (let x as NSNumber, let y as NSNumber):
        let xb = CFGetTypeID(x) == CFBooleanGetTypeID(), yb = CFGetTypeID(y) == CFBooleanGetTypeID()
        if xb != yb { return "\(at) \(x) (\(xb ? "bool" : "number")) -> \(y) (\(yb ? "bool" : "number"))" }
        return x.doubleValue == y.doubleValue ? nil : "\(at) \(x) -> \(y)"
    case (let x as String, let y as String):
        return x == y ? nil : "\(at) string changed"
    case (is NSNull, is NSNull):
        return nil
    default:
        return "\(at) \(type(of: a)) -> \(type(of: b))"
    }
}
