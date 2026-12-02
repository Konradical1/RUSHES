// What the phone senses on its own (Apple Vision and SoundAnalysis), the same calls the iPhone app will make. Compiled once into cache/sense.
//   sense faces a.jpg b.jpg ...   one JSON line per image: {"file", "faces": [[x, y, w, h, mouth, eyes, brows, roll, yaw], ...]}
//   sense photo a.jpg             the same plus "text": [{"s": line, "b": [x, y, w, h], "w": [[word, x, y, w, h], ...]}]
//   sense sound a.wav             one JSON line per window: {"t0", "t1", "l": [[label, confidence], ...]}
//   sense hands a.jpg ...         one JSON line per image: {"file", "hands": [[x, y, w, h, confidence, mid], ...]} (the box round every joint it
//                                 is sure of; mid tells a raised middle finger, see hands())
//   sense prints dir a.jpg ...    one JSON line per image: {"file", "faces": [[x, y, w, h]], "prints": [[float, ...]], "crops": [path]}: each face
//                                 big enough to read, turned upright by its roll, cropped tight, saved into dir and described by Vision's
//                                 generic image feature print (not a face recogniser: see lib/cast.mjs for how well it tells people apart)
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

// mid: how much farther the middle fingertip is from the wrist than the farther of the index and ring tips (in pixels, so a tall
// picture does not stretch it); 0 when any of the four is unsure. About 1.1 on an open hand, about 2 with only the middle finger up.
func hands(_ cg: CGImage) -> [[Double]] {
    let req = VNDetectHumanHandPoseRequest()
    req.maximumHandCount = 12
    try? VNImageRequestHandler(cgImage: cg, options: [:]).perform([req])
    let W = Double(cg.width), H = Double(cg.height)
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

let ci = CIContext()
func prints(_ cg: CGImage, _ dir: String, _ name: Int) -> [String: Any] {
    let req = VNDetectFaceRectanglesRequest()
    try? VNImageRequestHandler(cgImage: cg, options: [:]).perform([req])
    var boxes: [[Double]] = [], out: [[Double]] = [], crops: [String] = []
    let W = Double(cg.width), H = Double(cg.height), img = CIImage(cgImage: cg)
    for (k, f) in (req.results ?? []).enumerated() where f.boundingBox.height * H >= 48 {
        // upright: turn the picture about the face's middle by its roll, then cut the face out with a little room round it
        let b = f.boundingBox, cx = b.midX * W, cy = b.midY * H, s = max(b.width * W, b.height * H) * 1.15
        let turn = CGAffineTransform(translationX: cx, y: cy).rotated(by: -CGFloat(f.roll?.doubleValue ?? 0)).translatedBy(x: -cx, y: -cy)
        let rect = CGRect(x: cx - s / 2, y: cy - s / 2, width: s, height: s)
        guard let face = ci.createCGImage(img.transformed(by: turn).cropped(to: rect), from: rect) else { continue }
        let fp = VNGenerateImageFeaturePrintRequest()
        fp.imageCropAndScaleOption = .scaleFill
        try? VNImageRequestHandler(cgImage: face, options: [:]).perform([fp])
        guard let o = fp.results?.first as? VNFeaturePrintObservation, o.elementType == .float else { continue }
        let path = "\(dir)/\(name)-f\(k).jpg"
        if let d = NSBitmapImageRep(cgImage: face).representation(using: .jpeg, properties: [.compressionFactor: 0.85]) { try? d.write(to: URL(fileURLWithPath: path)) }
        boxes.append(box(b)); crops.append(path)
        out.append(o.data.withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }.map { (Double($0) * 10000).rounded() / 10000 })
    }
    return ["faces": boxes, "prints": out, "crops": crops]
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
} else if mode == "hands" || mode == "prints" {
    let dir = mode == "prints" ? args.dropFirst().first ?? "." : ""
    for (n, path) in args.dropFirst(mode == "prints" ? 2 : 1).enumerated() {
        guard let img = NSImage(contentsOfFile: path), let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else { emit(["file": path, "hands": [], "faces": [], "prints": [], "crops": []]); continue }
        var o: [String: Any] = mode == "hands" ? ["hands": hands(cg)] : prints(cg, dir, n)
        o["file"] = path
        emit(o)
    }
} else {
    for path in args.dropFirst() {
        guard let img = NSImage(contentsOfFile: path), let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else { emit(["file": path, "faces": []]); continue }
        var o: [String: Any] = ["file": path, "faces": faces(cg)]
        if mode == "photo" { o["text"] = text(cg) }
        emit(o)
    }
}
