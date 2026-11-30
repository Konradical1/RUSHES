// On-device text recognition (Apple Vision). Prints one JSON line per image: {"file":..., "score":..., "text":[...]}.
// score = sum over recognised lines of confidence * letters, counting only lines the recogniser is confident about.
// Mirror check: run on a frame and on its left-right flipped copy; the orientation with the clearly higher score is the readable one.
import Foundation
import Vision
import AppKit

for path in CommandLine.arguments.dropFirst() {
    guard let img = NSImage(contentsOfFile: path), let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else { print("{\"file\":\"\(path)\",\"score\":0,\"text\":[]}"); continue }
    let req = VNRecognizeTextRequest()
    req.recognitionLevel = .accurate
    req.usesLanguageCorrection = true
    try? VNImageRequestHandler(cgImage: cg, options: [:]).perform([req])
    var score = 0.0
    var lines: [String] = []
    for obs in req.results ?? [] {
        guard let c = obs.topCandidates(1).first, c.confidence >= 0.5 else { continue }
        let letters = c.string.filter { $0.isLetter }.count
        if letters < 3 { continue }
        score += Double(c.confidence) * Double(letters)
        lines.append(c.string)
    }
    let data = try! JSONSerialization.data(withJSONObject: ["file": path, "score": (score * 10).rounded() / 10, "text": lines])
    print(String(data: data, encoding: .utf8)!)
}
