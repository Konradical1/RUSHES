import Foundation

// The stub adapter (RushesLabStub target, LAB_STUB): Lab.swift's API with no package, so the app compiles while a module is mid-edit.
// It walks the stages and fails on purpose.

enum Lab {
    static let linked = "stub (no package linked)"

    static func facts() -> [(String, String)] { [("Package", linked)] }

    static func llamaAnswer() async -> String { "not asked (stub build)" }

    static func make(_ job: LabJob, events: LabEvents) async -> LabRun {
        for stage in job.settings.stages {
            events.stage(stage)
            try? await Task.sleep(for: .milliseconds(150))
        }
        return .failed("stub build: the LocalReel package is not linked")
    }
}
