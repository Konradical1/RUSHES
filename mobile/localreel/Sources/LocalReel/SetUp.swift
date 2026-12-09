import Foundation
import ReelCore
import ReelSenses
import ReelWriters

/// What this device can run: the facts the default set-up is chosen from (`localreel probe`, the app's Device screen).
public struct DeviceProbe: Codable, Sendable {
    /// AppleWriter.availability: "available" or why not.
    public var appleModel: String
    /// llama.cpp compiled into this build.
    public var llama: Bool
    /// The GGUF, when the file is there.
    public var model: String?
    /// Its picture projector (mmproj) next to it.
    public var eyes: Bool
    /// Vision's scene labels work here (the simulator: pinned to the CPU).
    public var sceneLabels: Bool
    public var memoryGB: Double
    public var fishKey: Bool

    public static func now(model: URL?, fishKey: String?) async -> DeviceProbe {
        let file = model.flatMap { FileManager.default.fileExists(atPath: $0.path) ? $0 : nil }
        let llama = lineWriter(named: "llama", model: URL(fileURLWithPath: "/dev/null")) != nil
        let eyes = file.map { m in llama && (lineWriter(named: "llama", model: m) as? WriterChain)?.eyes().0 != nil } ?? false
        return DeviceProbe(appleModel: AppleWriter.availability, llama: llama, model: file?.path, eyes: eyes,
                           sceneLabels: await AppleSenses.capabilities().labels == "available",
                           memoryGB: (Double(ProcessInfo.processInfo.physicalMemory) / 1_073_741_824 * 10).rounded() / 10, fishKey: !(fishKey ?? "").isEmpty)
    }

    /// Whether `option` (a notes maker, writer or voice) can run here.
    public func runs(_ option: String) -> Bool {
        switch option {
        case "labels", "bank", "standin", "none": return true
        case "apple": return appleModel == "available"
        case "llama": return llama && model != nil
        // the model and its projector mapped, about 3.4 GB of files and 1.1 GB in use on the Mac: not on a 4 GB phone
        case "gemma": return llama && model != nil && eyes && memoryGB >= 6
        case "fish": return fishKey
        default: return false
        }
    }
}

/// The notes maker, writer and voice a make uses when none is asked for, and why.
public struct SetUp: Codable, Sendable, Equatable {
    public var notes: String
    public var writer: String
    public var voice: String
    public var why: [String]
}

extension MakeOptions {
    // THE DEFAULT SET-UP (2026-12-09), best first; the first that runs on the device is used, and a make falls back on its own the same way
    // (writer -> bank, notes -> labels, fish -> the stand-in) when a model fails mid-make. The evidence (README "Default set-up"):
    // - writer: five 30-reel rounds scored by hand (work/lines/round-5.md): on the label notes a phone has, the bank scored 3.7 (roast) and
    //   4.0 (recap) of 8 against Apple's 3.4 / 2.6 and Gemma's 3.5 / 2.8, at 0.5 s a reel against 14 s and 4 s, with no model in memory.
    //   On Claude's notes the three were level (6.0 / 6.25 / 5.75) and most model lines were the bank's own picks.
    // - notes: Gemma reading the frames (gemma) agreed with Claude's notes about as often as the labels did (the same top item 1 time in 4,
    //   funny ranks 0.61 against 0.62), invented 7 things in 36 items, and costs 2.7 s a clip and 1.1 GB. Apple's own eyes (iOS 27) are
    //   untested. The labels make every make's notes in about 0 s.
    // - voice: Fish's roast voice (the genre's own, the only network call), else the offline stand-in. A recap never speaks.
    public static let notesOrder = ["labels"]
    public static let writerOrder = ["bank"]
    public static let voiceOrder = ["fish", "standin"]

    public static func defaultSetUp(_ genre: Genre, on device: DeviceProbe) -> SetUp {
        func first(_ order: [String], _ last: String) -> String { order.first(where: device.runs) ?? last }
        let voice = genre.isVoiced ? first(voiceOrder, "standin") : "none"
        var why = ["notes \(first(notesOrder, "labels")): no picture model matched Claude's notes better (README \"Default set-up\")",
                   "writer \(first(writerOrder, "bank")): the bank's lines scored as well as the models' on label notes, in 0.5 s"]
        if genre.isVoiced { why.append(voice == "fish" ? "voice fish: a Fish key is set (only the lines' text leaves the device)" : "voice standin: no Fish key") }
        return SetUp(notes: first(notesOrder, "labels"), writer: first(writerOrder, "bank"), voice: voice, why: why)
    }

    /// These options with the default set-up for the device in every field not asked for ("auto" or nil).
    public mutating func fillDefaults(on device: DeviceProbe, notes: String?, writer: String?, voice: String?) -> SetUp {
        let d = Self.defaultSetUp(genre, on: device)
        self.notes = notes.flatMap { $0 == "auto" ? nil : $0 } ?? d.notes
        self.writer = writer.flatMap { $0 == "auto" ? nil : $0 } ?? d.writer
        self.voice = genre.isVoiced ? voice.flatMap { $0 == "auto" ? nil : $0 } ?? d.voice : "none"
        setUp = d
        return d
    }
}
