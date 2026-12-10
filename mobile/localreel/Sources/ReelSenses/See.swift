import CoreGraphics
import CoreVideo
import Foundation
import ImageIO
import ReelCore
import Vision

// engine/tools/sense.swift and ocr.swift, the same Vision calls (the engine compiled them on this Mac; the phone makes them itself).
// Boxes are 0..1 of the upright picture, top-left origin, 3 decimals.
enum See {
    static func r(_ v: Double) -> Double { (v * 1000).rounded() / 1000 }
    static func box(_ b: CGRect) -> [Double] { [r(b.minX), r(1 - b.maxY), r(b.width), r(b.height)] }

    /// A picture Vision reads: a decoded frame turned upright by `orientation`, or an upright image.
    enum Picture {
        case buffer(CVPixelBuffer, CGImagePropertyOrientation)
        case image(CGImage)
        case oriented(CGImage, CGImagePropertyOrientation)
        func handler() -> VNImageRequestHandler {
            switch self {
            case .buffer(let b, let o): return VNImageRequestHandler(cvPixelBuffer: b, orientation: o, options: [:])
            case .image(let c): return VNImageRequestHandler(cgImage: c, options: [:])
            case .oriented(let c, let o): return VNImageRequestHandler(cgImage: c, orientation: o, options: [:])
            }
        }
        /// Upright pixel size.
        var size: (w: Double, h: Double) {
            switch self {
            case .buffer(let b, let o): let w = Double(CVPixelBufferGetWidth(b)), h = Double(CVPixelBufferGetHeight(b)); return o.rawValue >= 5 ? (h, w) : (w, h)
            case .image(let c): return (Double(c.width), Double(c.height))
            case .oriented(let c, let o): let w = Double(c.width), h = Double(c.height); return o.rawValue >= 5 ? (h, w) : (w, h)
            }
        }
    }

    static func span(_ region: VNFaceLandmarkRegion2D?) -> (w: Double, h: Double, y: Double)? {
        guard let p = region?.normalizedPoints, !p.isEmpty else { return nil }
        let xs = p.map { Double($0.x) }, ys = p.map { Double($0.y) }
        return (xs.max()! - xs.min()!, ys.max()! - ys.min()!, ys.reduce(0, +) / Double(ys.count))
    }

    /// sense.swift faces: `[x, y, w, h, mouth, eyes, brows, roll, yaw]` per face, left to right then top to bottom.
    static func faces(_ pic: Picture) -> [[Double]] {
        let req = VNDetectFaceLandmarksRequest()
        try? pic.handler().perform([req])
        let found = (req.results ?? []).sorted { ($0.boundingBox.minX, -$0.boundingBox.maxY) < ($1.boundingBox.minX, -$1.boundingBox.maxY) }
        return found.map { f in
            let l = f.landmarks
            let lips = span(l?.outerLips), inner = span(l?.innerLips)
            let mouth = lips.map { o in (inner?.h ?? 0) / max(o.w, 0.01) } ?? 0
            let eyeSpans = [span(l?.leftEye), span(l?.rightEye)].compactMap { $0 }
            let eyes = eyeSpans.map { $0.h / max($0.w, 0.01) }
            let eyeY = eyeSpans.map(\.y), browY = [span(l?.leftEyebrow), span(l?.rightEyebrow)].compactMap { $0?.y }
            let brows = eyeY.isEmpty || browY.isEmpty ? 0 : browY.reduce(0, +) / Double(browY.count) - eyeY.reduce(0, +) / Double(eyeY.count)
            return box(f.boundingBox) + [r(mouth), r(eyes.isEmpty ? 0 : eyes.reduce(0, +) / Double(eyes.count)), r(brows), r(f.roll?.doubleValue ?? 0), r(f.yaw?.doubleValue ?? 0)]
        }
    }

    /// sense.swift text: recognised lines at confidence 0.3 or more, each with its words' boxes.
    static func text(_ pic: Picture) -> [TextLine] {
        let req = VNRecognizeTextRequest()
        req.recognitionLevel = .accurate
        try? pic.handler().perform([req])
        return (req.results ?? []).compactMap { obs in
            guard let c = obs.topCandidates(1).first, c.confidence >= 0.3 else { return nil }
            var words: [[JSONValue]] = []
            c.string.enumerateSubstrings(in: c.string.startIndex..., options: .byWords) { w, range, _, _ in
                if let w, let b = try? c.boundingBox(for: range)?.boundingBox { words.append([.string(w)] + box(b).map { .number($0) }) }
            }
            return TextLine(.init(s: c.string, b: box(obs.boundingBox), w: words))
        }
    }

    /// ocr.swift score: confidence x letters over the confident lines (0.5+, 3+ letters), one decimal. The mirror check compares two.
    static func readable(_ pic: Picture) -> Double {
        let req = VNRecognizeTextRequest()
        req.recognitionLevel = .accurate
        req.usesLanguageCorrection = true
        try? pic.handler().perform([req])
        var score = 0.0
        for obs in req.results ?? [] {
            guard let c = obs.topCandidates(1).first, c.confidence >= 0.5 else { continue }
            let letters = c.string.filter(\.isLetter).count
            if letters >= 3 { score += Double(c.confidence) * Double(letters) }
        }
        return (score * 10).rounded() / 10
    }

    /// sense.swift hands: `[x, y, w, h, confidence, mid]` per hand (mid: middle tip's reach over the farther of index and ring, from the wrist).
    static func hands(_ pic: Picture) -> [[Double]] {
        let req = VNDetectHumanHandPoseRequest()
        req.maximumHandCount = 12
        try? pic.handler().perform([req])
        let (W, H) = pic.size
        return (req.results ?? []).compactMap { h in
            let all = (try? h.recognizedPoints(.all)) ?? [:]
            let p = all.values.filter { $0.confidence > 0.3 }
            guard p.count >= 4 else { return nil }
            let xs = p.map { Double($0.location.x) }, ys = p.map { Double($0.location.y) }
            func far(_ j: VNHumanHandPoseObservation.JointName) -> Double? {
                guard let w = all[.wrist], let t = all[j], w.confidence > 0.3, t.confidence > 0.3 else { return nil }
                return hypot(Double(t.location.x - w.location.x) * W, Double(t.location.y - w.location.y) * H)
            }
            var mid = 0.0
            if let m = far(.middleTip), let i = far(.indexTip), let g = far(.ringTip) { mid = m / max(i, g, 1) }
            return box(CGRect(x: xs.min()!, y: ys.min()!, width: xs.max()! - xs.min()!, height: ys.max()! - ys.min()!)) + [r(Double(h.confidence)), r(mid)]
        }
    }

    /// Scene labels for the label-based notes maker (not in the engine: Claude sees the pictures). nil when Vision cannot classify here
    /// (the simulator).
    static func labels(_ pic: Picture, min: Float = 0.3, top: Int = 8) -> [(String, Double)]? {
        let req = VNClassifyImageRequest()
        do { try pic.handler().perform([req]) } catch {
            // the simulator has no Neural Engine ("Failed to create espresso context"): the same request pinned to the CPU works there
            guard #available(iOS 17, *),
                  let cpu = (try? req.supportedComputeStageDevices)?[.main]?.first(where: { if case .cpu = $0 { return true }; return false }) else { return nil }
            req.setComputeDevice(cpu, for: .main)
            do { try pic.handler().perform([req]) } catch { return nil }
        }
        guard let obs = req.results else { return nil }
        return obs.filter { $0.confidence >= min }.sorted { $0.confidence > $1.confidence }.prefix(top).map { ($0.identifier, Double($0.confidence)) }
    }
}
