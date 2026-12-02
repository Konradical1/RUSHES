// What the phone senses on its own (Apple Vision and SoundAnalysis), the same calls the iPhone app will make. Compiled once into cache/sense.
//   sense faces a.jpg b.jpg ...   one JSON line per image: {"file", "faces": [[x, y, w, h, mouth, eyes, brows, roll, yaw], ...]}
//   sense photo a.jpg             the same plus "text": [{"s": line, "b": [x, y, w, h], "w": [[word, x, y, w, h], ...]}]
//   sense sound a.wav             one JSON line per window: {"t0", "t1", "l": [[label, confidence], ...]}
// Boxes are 0..1 of the picture, top-left origin. Face numbers come from the landmarks, inside the face's own box:
// mouth = inner lips height / outer lips width, eyes = eye height / width (both eyes), brows = brow height above the eyes, roll and yaw in radians.
import Foundation
import Vision
import AppKit
import SoundAnalysis

func r(_ v: Double) -> Double { (v * 1000).rounded() / 1000 }
func box(_ b: CGRect) -> [Double] { [r(b.minX), r(1 - b.maxY), r(b.width), r(b.height)] }
func emit(_ o: Any) { print(String(data: try! JSONSerialization.data(withJSONObject: o), encoding: .utf8)!) }

func span(_ region: VNFaceLandmarkRegion2D?) -> (w: Double, h: Double, y: Double)? {
    guard let p = region?.normalizedPoints, !p.isEmpty else { return nil }
    let xs = p.map { Double($0.x) }, ys = p.map { Double($0.y) }
    return (xs.max()! - xs.min()!, ys.max()! - ys.min()!, ys.reduce(0, +) / Double(ys.count))
}

func faces(_ cg: CGImage) -> [[Double]] {
    let req = VNDetectFaceLandmarksRequest()
    try? VNImageRequestHandler(cgImage: cg, options: [:]).perform([req])
    return (req.results ?? []).map { f in
        let l = f.landmarks
        let lips = span(l?.outerLips), inner = span(l?.innerLips)
        let mouth = lips.map { o in (inner?.h ?? 0) / max(o.w, 0.01) } ?? 0
        let eyes = [span(l?.leftEye), span(l?.rightEye)].compactMap { $0 }.map { $0.h / max($0.w, 0.01) }
        let eyeY = [span(l?.leftEye), span(l?.rightEye)].compactMap { $0?.y }, browY = [span(l?.leftEyebrow), span(l?.rightEyebrow)].compactMap { $0?.y }
        let brows = eyeY.isEmpty || browY.isEmpty ? 0 : browY.reduce(0, +) / Double(browY.count) - eyeY.reduce(0, +) / Double(eyeY.count)
        return box(f.boundingBox) + [r(mouth), r(eyes.isEmpty ? 0 : eyes.reduce(0, +) / Double(eyes.count)), r(brows), r(f.roll?.doubleValue ?? 0), r(f.yaw?.doubleValue ?? 0)]
    }
}

func text(_ cg: CGImage) -> [[String: Any]] {
    let req = VNRecognizeTextRequest()
    req.recognitionLevel = .accurate
    try? VNImageRequestHandler(cgImage: cg, options: [:]).perform([req])
    return (req.results ?? []).compactMap { obs in
        guard let c = obs.topCandidates(1).first, c.confidence >= 0.3 else { return nil }
        var words: [[Any]] = []
        c.string.enumerateSubstrings(in: c.string.startIndex..., options: .byWords) { w, range, _, _ in
            if let w = w, let b = try? c.boundingBox(for: range)?.boundingBox { words.append([w] + box(b)) }
        }
        return ["s": c.string, "b": box(obs.boundingBox), "w": words]
    }
}

class Heard: NSObject, SNResultsObserving {
    func request(_ request: SNRequest, didProduce result: SNResult) {
        guard let c = result as? SNClassificationResult else { return }
        let top = c.classifications.filter { $0.confidence >= 0.2 }.prefix(4).map { [$0.identifier, r($0.confidence)] as [Any] }
        if !top.isEmpty { emit(["t0": r(c.timeRange.start.seconds), "t1": r(c.timeRange.end.seconds), "l": top]) }
    }
}

let args = CommandLine.arguments.dropFirst()
let mode = args.first ?? ""
if mode == "sound" {
    for path in args.dropFirst() {
        guard let an = try? SNAudioFileAnalyzer(url: URL(fileURLWithPath: path)), let req = try? SNClassifySoundRequest(classifierIdentifier: .version1) else { continue }
        req.windowDuration = CMTime(seconds: 1.5, preferredTimescale: 48000) // finer than the 3 s default, so a shout is placed to the second
        req.overlapFactor = 0.5
        let obs = Heard()
        try? an.add(req, withObserver: obs)
        an.analyze()
    }
} else {
    for path in args.dropFirst() {
        guard let img = NSImage(contentsOfFile: path), let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else { emit(["file": path, "faces": []]); continue }
        var o: [String: Any] = ["file": path, "faces": faces(cg)]
        if mode == "photo" { o["text"] = text(cg) }
        emit(o)
    }
}
