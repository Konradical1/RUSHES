import CoreGraphics
import CoreML
import Foundation
import FoundationModels
import os
import Speech
import UIKit
import VideoToolbox
import Vision

// What this iPhone can do (the Device screen and `-probe 1` -> Documents/probe.json). Apple frameworks only; package facts come from Lab.facts().

/// This process's memory, MB: phys_footprint (what jetsam counts), its lifetime peak, and os_proc_available_memory (0 in the simulator).
struct Memory {
    var footprintMB = 0.0
    var peakMB = 0.0
    var availableMB = 0.0
    /// os_proc_available_memory is 0 in the simulator: say so rather than "0 MB".
    static func available(_ mb: Double) -> String { mb > 0 ? String(format: "%.0f MB", mb) : "not reported here" }

    static func now() -> Memory {
        var info = task_vm_info_data_t()
        var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<integer_t>.size)
        let kr = withUnsafeMutablePointer(to: &info) {
            $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count) }
        }
        let mb = 1_048_576.0
        var m = Memory(availableMB: Double(os_proc_available_memory()) / mb)
        if kr == KERN_SUCCESS { m.footprintMB = Double(info.phys_footprint) / mb; m.peakMB = Double(info.ledger_phys_footprint_peak) / mb }
        return m
    }
}

enum Probe {
    /// "iPhone16,2", or the simulated model in the simulator.
    static var modelID: String {
        if let sim = ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"] { return "\(sim) (simulator)" }
        var size = 0
        sysctlbyname("hw.machine", nil, &size, nil, 0)
        var buf = [CChar](repeating: 0, count: max(size, 1))
        sysctlbyname("hw.machine", &buf, &size, nil, 0)
        return String(cString: buf)
    }
    static var os: String {
        let v = ProcessInfo.processInfo.operatingSystemVersion
        return "iOS \(v.majorVersion).\(v.minorVersion).\(v.patchVersion)"
    }
    static func thermal(_ t: ProcessInfo.ThermalState) -> String {
        switch t {
        case .nominal: return "nominal"
        case .fair: return "fair"
        case .serious: return "serious"
        case .critical: return "critical"
        @unknown default: return "unknown"
        }
    }

    @MainActor
    static func rows() async -> [(String, String)] {
        let m = Memory.now()
        var r: [(String, String)] = [
            ("Probed", Date().ISO8601Format()),
            ("Model", modelID),
            ("RAM", String(format: "%.1f GB", Double(ProcessInfo.processInfo.physicalMemory) / 1_073_741_824)),
            ("OS", os),
            ("Memory now", String(format: "footprint %.0f MB, available ", m.footprintMB) + Memory.available(m.availableMB)),
            ("Memory limit (footprint + available)", m.availableMB > 0 ? String(format: "%.0f MB", m.footprintMB + m.availableMB) : "not reported here"),
            ("Memory entitlement", Bundle.main.path(forResource: "embedded", ofType: "mobileprovision").flatMap { try? String(contentsOfFile: $0, encoding: .isoLatin1) }
                .map { $0.contains("increased-memory-limit") ? "in the profile" : "not in the profile" } ?? "no profile (simulator)"),
            ("Thermal state", thermal(ProcessInfo.processInfo.thermalState)),
        ]
        r += appleModel()
        r.append(("Apple model answer", await appleAnswer()))
        if UserDefaults.standard.bool(forKey: "probe") { r.append(("llama answer", await Lab.llamaAnswer())) } // loads 2.8 GB: the probe only
        r.append(("SpeechTranscriber", SpeechTranscriber.isAvailable ? "available" : "unavailable"))
        let locales = await SpeechTranscriber.installedLocales.map(\.identifier).sorted()
        r.append(("Speech locales installed", locales.isEmpty ? "none" : locales.joined(separator: ", ")))
        r.append(("Bundled model", Store.model.map { "\($0.lastPathComponent), \(Store.bytes(Store.size($0))) (\($0.path))" } ?? "missing: copy a .gguf into Documents/models"))
        r.append(("Vision classification", await vision()))
        r.append(("Hardware video encoder", encoder()))
        r.append(("Engine root", Store.engineRoot.map { "bundled (\($0.lastPathComponent))" } ?? "missing"))
        r.append(("Test roll", Store.testRoll.isEmpty ? "missing" : "\(Store.testRoll.count) files"))
        r.append(("Fish key", Store.fishKey.isEmpty ? "missing" : "present"))
        r += Lab.facts()
        return r
    }

    static func appleModel() -> [(String, String)] {
        let model = SystemLanguageModel.default
        guard case .available = model.availability else {
            var why = "unknown"
            if case .unavailable(let reason) = model.availability { why = "\(reason)" }
            return [("Apple model", "unavailable: \(why)")]
        }
        var pictures = "no (needs iOS 27)"
        if #available(iOS 27.0, *) { pictures = model.capabilities.contains(.vision) ? "yes" : "no" }
        return [("Apple model", "available"), ("Apple model variant", "SystemLanguageModel.default (general)"),
                ("Apple model context", "\(model.contextSize) tokens"), ("Apple model pictures", pictures)]
    }

    /// One short question: "available" is not "answers" (the simulator borrows the Mac's model).
    static func appleAnswer() async -> String {
        guard case .available = SystemLanguageModel.default.availability else { return "not asked (unavailable)" }
        let t0 = Date()
        do {
            let r = try await LanguageModelSession().respond(to: "Reply with one word: the colour of a ripe banana.")
            return String(format: "%.1f s: ", Date().timeIntervalSince(t0)) + r.content.prefix(40)
        } catch {
            return String(format: "failed after %.1f s: ", Date().timeIntervalSince(t0)) + chain(error)
        }
    }

    /// "Domain code" of an error and every error under it, outermost first, repeats dropped.
    static func chain(_ error: Error) -> String {
        var out: [String] = [], queue = [error as NSError]
        while !queue.isEmpty {
            let e = queue.removeFirst(), s = "\(e.domain) \(e.code)"
            if !out.contains(s) { out.append(s) }
            queue += (e.userInfo[NSMultipleUnderlyingErrorsKey] as? [NSError]) ?? []
            if let u = e.userInfo[NSUnderlyingErrorKey] as? NSError { queue.append(u) }
        }
        return out.joined(separator: " < ")
    }

    /// Classifies a small drawn picture: proves the Vision models load here.
    static func vision() async -> String {
        guard let ctx = CGContext(data: nil, width: 128, height: 128, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                                  bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return "no context" }
        ctx.setFillColor(red: 1, green: 0.42, blue: 0.07, alpha: 1)
        ctx.fill(CGRect(x: 0, y: 0, width: 128, height: 128))
        guard let image = ctx.makeImage() else { return "no image" }
        do {
            let labels = try await ClassifyImageRequest().perform(on: image)
            return "working (\(labels.count) labels)"
        } catch {
            return "failed: \(error.localizedDescription); on the CPU: \(visionCPU(image))"
        }
    }

    /// The simulator has no Neural Engine ("Failed to create espresso context"): the same classification pinned to the CPU.
    static func visionCPU(_ image: CGImage) -> String {
        let req = VNClassifyImageRequest()
        guard let cpu = (try? req.supportedComputeStageDevices[.main])?.first(where: { if case .cpu = $0 { true } else { false } }) else { return "no CPU device" }
        req.setComputeDevice(cpu, for: .main)
        do {
            try VNImageRequestHandler(cgImage: image).perform([req])
            return "working (\(req.results?.count ?? 0) labels)"
        } catch {
            return "failed: \(error.localizedDescription)"
        }
    }

    static func encoder() -> String {
        var list: CFArray?
        guard VTCopyVideoEncoderList(nil, &list) == noErr, let encoders = list as? [[String: Any]] else { return "encoder list unavailable" }
        let hw = encoders.filter { ($0[kVTVideoEncoderList_IsHardwareAccelerated as String] as? Bool) == true }
        let names = Set(hw.compactMap { $0[kVTVideoEncoderList_CodecName as String] as? String }).sorted()
        return hw.isEmpty ? "none (\(encoders.count) software)" : "present: \(names.joined(separator: ", "))"
    }
}
