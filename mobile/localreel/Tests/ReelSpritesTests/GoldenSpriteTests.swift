import Accelerate
import CoreGraphics
import Foundation
import ImageIO
import ReelCore
import XCTest
@testable import ReelSprites

/// Every frame of every sprite of the golden reels, drawn from renderplan.json's draw lists, against the engine's own Skia PNGs
/// (overlays.json), premultiplied RGBA. Needs LOCALREEL_GOLDEN; writes work/sprites-compare/ (gitignored): summary.json and, per reel,
/// the three worst frames side by side (engine | ours | difference x4, on grey).
final class GoldenSpriteTests: XCTestCase {
    struct FrameScore { var id: String, index: Int, mad: Double, madInk: Double, over8: Double, over8Ink: Double, ssim: Double, inkOff: Int, dx: Double, dy: Double }

    func testGoldenSprites() throws {
        guard let root = ProcessInfo.processInfo.environment["LOCALREEL_GOLDEN"] else { throw XCTSkip("LOCALREEL_GOLDEN not set") }
        let fm = FileManager.default, base = URL(fileURLWithPath: root)
        let dirs = fm.fileExists(atPath: base.appendingPathComponent("renderplan.json").path) ? [base]
            : ((try? fm.contentsOfDirectory(at: base, includingPropertiesForKeys: nil)) ?? []).filter { fm.fileExists(atPath: $0.appendingPathComponent("renderplan.json").path) }.sorted { $0.path < $1.path }
        XCTAssertFalse(dirs.isEmpty)
        let out = URL(fileURLWithPath: #filePath).resolvingSymlinksInPath().deletingLastPathComponent().appendingPathComponent("../../work/sprites-compare").standardized
        try fm.createDirectory(at: out, withIntermediateDirectories: true)
        var summary: [String: JSONValue] = [:]
        for dir in dirs {
            let name = dir.lastPathComponent
            let plan = try ReelJSON.read(RenderPlan.self, from: dir.appendingPathComponent("renderplan.json"))
            let golden = try GoldenOverlayProvider(overlays: dir.appendingPathComponent("overlays.json"), plan: plan)
            // Timing: a fresh provider draws every frame of every sprite once.
            let timed = SpriteFrames(plan: plan, budget: 1 << 30)
            let t0 = Date()
            var mine: [String: CGImage] = [:]
            for place in plan.order { for k in 0..<(plan.sprite(place.id)?.frames ?? 0) { mine["\(place.id)#\(k)"] = try timed.image(place.id, index: k) } }
            let seconds = Date().timeIntervalSince(t0)
            var scores: [FrameScore] = []
            for place in plan.order {
                for k in 0..<(plan.sprite(place.id)?.frames ?? 0) {
                    let g = try XCTUnwrap(golden.image(place.id, index: k)), m = try XCTUnwrap(mine["\(place.id)#\(k)"])
                    XCTAssertEqual(g.width, m.width, "\(name) \(place.id)#\(k) width"); XCTAssertEqual(g.height, m.height, "\(name) \(place.id)#\(k) height")
                    guard g.width == m.width, g.height == m.height else { continue }
                    scores.append(Self.score(place.id, k, Self.premultiplied(g), Self.premultiplied(m), w: g.width, h: g.height))
                }
            }
            let n = Double(scores.count), mean = { (f: (FrameScore) -> Double) in scores.map(f).reduce(0, +) / n }
            var bySprite: [String: [FrameScore]] = [:]
            for s in scores { bySprite[s.id, default: []].append(s) }
            let worstSprite = bySprite.max { a, b in a.value.map(\.mad).reduce(0, +) / Double(a.value.count) < b.value.map(\.mad).reduce(0, +) / Double(b.value.count) }!
            let worst = scores.sorted { $0.madInk > $1.madInk }.prefix(3)
            try Self.sideBySide(Array(worst).map { s in (try golden.image(s.id, index: s.index)!, mine["\(s.id)#\(s.index)"]!) }, to: out.appendingPathComponent("\(name)-worst.png"))
            let rest = scores.filter { s in plan.sprite(s.id).map { s.index == $0.intro } ?? false }
            let moving = scores.filter { s in plan.sprite(s.id).map { s.index != $0.intro } ?? false }
            let avg = { (l: [FrameScore], f: (FrameScore) -> Double) in l.map(f).reduce(0, +) / Double(max(1, l.count)) }
            print(String(format: "SPLIT %@ rest %d frames MAD %.3f >8ink %.4f | moving %d frames MAD %.3f >8ink %.4f | %.1f MB drawn", name, rest.count, avg(rest, \.mad), avg(rest, \.over8Ink), moving.count, avg(moving, \.mad), avg(moving, \.over8Ink), Double(timed.heldBytes) / 1e6))
            let line: [String: JSONValue] = [
                "frames": .number(n), "seconds": .number(seconds), "madAll": .number(mean(\.mad)), "madInk": .number(mean(\.madInk)),
                "over8All": .number(mean(\.over8)), "over8Ink": .number(mean(\.over8Ink)), "ssim": .number(mean(\.ssim)), "ssimMin": .number(scores.map(\.ssim).min() ?? 0),
                "inkOffMax": .number(Double(scores.map(\.inkOff).max() ?? 0)), "inkOffOver1": .number(Double(scores.filter { $0.inkOff > 1 }.count)),
                "restDx": .number(rest.map(\.dx).reduce(0, +) / Double(max(1, rest.count))), "restDy": .number(rest.map(\.dy).reduce(0, +) / Double(max(1, rest.count))),
                "worstSprite": .string("\(worstSprite.key) mad \(String(format: "%.3f", worstSprite.value.map(\.mad).reduce(0, +) / Double(worstSprite.value.count)))"),
                "worstFrames": .array(worst.map { .string("\($0.id)#\($0.index) madInk \(String(format: "%.2f", $0.madInk)) over8Ink \(String(format: "%.3f", $0.over8Ink)) ssim \(String(format: "%.4f", $0.ssim))") }),
            ]
            summary[name] = .object(line)
            print("SPRITES \(name): \(scores.count) frames in \(String(format: "%.3f", seconds)) s; MAD \(String(format: "%.3f", mean(\.mad))) (ink \(String(format: "%.2f", mean(\.madInk)))), >8/255 \(String(format: "%.4f", mean(\.over8))) (ink \(String(format: "%.4f", mean(\.over8Ink)))), SSIM \(String(format: "%.4f", mean(\.ssim))) (min \(String(format: "%.4f", scores.map(\.ssim).min() ?? 0))), ink bbox max off \(scores.map(\.inkOff).max() ?? 0) px (\(scores.filter { $0.inkOff > 1 }.count) frames > 1), rest centroid d (\(String(format: "%+.3f", rest.map(\.dx).reduce(0, +) / Double(max(1, rest.count)))), \(String(format: "%+.3f", rest.map(\.dy).reduce(0, +) / Double(max(1, rest.count))))); worst sprite \(worstSprite.key)")
            // Measured 2026-12-09: ink boxes all within 1 px, MAD 0.51 to 0.80, SSIM 0.991 to 0.996.
            XCTAssertLessThanOrEqual(scores.map(\.inkOff).max() ?? 99, 1, "\(name): a frame's ink box is more than 1 px off")
            XCTAssertLessThan(mean(\.mad), 1.0, "\(name): mean absolute difference")
            XCTAssertGreaterThan(mean(\.ssim), 0.99, "\(name): SSIM")
        }
        try ReelJSON.write(JSONValue.object(summary), to: out.appendingPathComponent("summary.json"))
    }

    // MARK: - Pixels and scores

    /// Premultiplied RGBA8, read from the image's own bytes (no colour conversion): PNGs come unpremultiplied and are premultiplied here.
    static func premultiplied(_ img: CGImage) -> [UInt8] {
        let w = img.width, h = img.height, info = img.alphaInfo
        var out = [UInt8](repeating: 0, count: w * h * 4)
        guard img.bitsPerComponent == 8, img.bitsPerPixel == 32, img.bitmapInfo.intersection(.byteOrderMask) == [] || img.bitmapInfo.contains(.byteOrder32Big),
              info == .last || info == .premultipliedLast || info == .noneSkipLast, let data = img.dataProvider?.data, let p = CFDataGetBytePtr(data) else {
            let ctx = CGContext(data: &out, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue)!
            ctx.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h))
            return out
        }
        for y in 0..<h { for x in 0..<w {
            let s = y * img.bytesPerRow + x * 4, d = (y * w + x) * 4, a = info == .noneSkipLast ? 255 : Int(p[s + 3])
            for c in 0..<3 { out[d + c] = info == .last ? UInt8((Int(p[s + c]) * a + 127) / 255) : p[s + c] }
            out[d + 3] = UInt8(a)
        } }
        return out
    }

    static func score(_ id: String, _ index: Int, _ g: [UInt8], _ m: [UInt8], w: Int, h: Int) -> FrameScore {
        var sum = 0.0, sumInk = 0.0, over = 0, overInk = 0, ink = 0
        var box = [(w, h, -1, -1), (w, h, -1, -1)], cen = [(0.0, 0.0, 0.0), (0.0, 0.0, 0.0)]
        for i in 0..<(w * h) {
            var d = 0, dm = 0
            for c in 0..<4 { let v = abs(Int(g[i * 4 + c]) - Int(m[i * 4 + c])); d += v; dm = max(dm, v) }
            sum += Double(d) / 4
            if dm > 8 { over += 1 }
            if g[i * 4 + 3] > 0 || m[i * 4 + 3] > 0 { ink += 1; sumInk += Double(d) / 4; if dm > 8 { overInk += 1 } }
            for (k, px) in [g, m].enumerated() {
                let a = Int(px[i * 4 + 3]), x = i % w, y = i / w
                if a > 24 { box[k] = (min(box[k].0, x), min(box[k].1, y), max(box[k].2, x + 1), max(box[k].3, y + 1)) }
                cen[k].0 += Double(a * x); cen[k].1 += Double(a * y); cen[k].2 += Double(a)
            }
        }
        let off = box[0].2 < 0 && box[1].2 < 0 ? 0 : max(abs(box[0].0 - box[1].0), abs(box[0].1 - box[1].1), abs(box[0].2 - box[1].2), abs(box[0].3 - box[1].3))
        let c = cen.map { $0.2 > 0 ? ($0.0 / $0.2, $0.1 / $0.2) : (0, 0) }
        return FrameScore(id: id, index: index, mad: sum / Double(w * h), madInk: sumInk / Double(max(1, ink)), over8: Double(over) / Double(w * h),
                          over8Ink: Double(overInk) / Double(max(1, ink)), ssim: ssim(g, m, w: w, h: h), inkOff: off, dx: c[1].0 - c[0].0, dy: c[1].1 - c[0].1)
    }

    /// SSIM (Gaussian window 11, sigma 1.5, C1 = (0.01 L)^2, C2 = (0.03 L)^2), each premultiplied channel, averaged.
    static func ssim(_ a: [UInt8], _ b: [UInt8], w: Int, h: Int) -> Double {
        let k = (-5...5).map { Float(exp(-Double($0 * $0) / (2 * 1.5 * 1.5))) }, s = k.reduce(0, +), kernel = k.map { $0 / s }
        func blur(_ v: [Float]) -> [Float] {
            var src = v, tmp = [Float](repeating: 0, count: v.count)
            src.withUnsafeMutableBytes { sb in tmp.withUnsafeMutableBytes { tb in
                var x = vImage_Buffer(data: sb.baseAddress, height: vImagePixelCount(h), width: vImagePixelCount(w), rowBytes: w * 4)
                var t = vImage_Buffer(data: tb.baseAddress, height: vImagePixelCount(h), width: vImagePixelCount(w), rowBytes: w * 4)
                vImageConvolve_PlanarF(&x, &t, nil, 0, 0, kernel, 1, 11, 0, vImage_Flags(kvImageEdgeExtend))
                vImageConvolve_PlanarF(&t, &x, nil, 0, 0, kernel, 11, 1, 0, vImage_Flags(kvImageEdgeExtend))
            } }
            return src
        }
        let c1: Float = 6.5025, c2: Float = 58.5225
        var total = 0.0
        for c in 0..<4 {
            let x = (0..<(w * h)).map { Float(a[$0 * 4 + c]) }, y = (0..<(w * h)).map { Float(b[$0 * 4 + c]) }
            let mx = blur(x), my = blur(y), xx = blur(zip(x, x).map(*)), yy = blur(zip(y, y).map(*)), xy = blur(zip(x, y).map(*))
            var acc = 0.0
            for i in 0..<(w * h) {
                let vx = xx[i] - mx[i] * mx[i], vy = yy[i] - my[i] * my[i], cxy = xy[i] - mx[i] * my[i]
                acc += Double(((2 * mx[i] * my[i] + c1) * (2 * cxy + c2)) / ((mx[i] * mx[i] + my[i] * my[i] + c1) * (vx + vy + c2)))
            }
            total += acc / Double(w * h)
        }
        return total / 4
    }

    /// Rows of engine | ours | |difference| x 4, the sprites over mid grey.
    static func sideBySide(_ pairs: [(CGImage, CGImage)], to url: URL) throws {
        let gap = 8, W = (pairs.map { $0.0.width }.max() ?? 1) * 3 + gap * 4, H = pairs.map { $0.0.height + gap }.reduce(gap, +)
        var px = [UInt8](repeating: 40, count: W * H * 4)
        var y0 = gap
        for (g, m) in pairs {
            let w = g.width, h = g.height, a = premultiplied(g), b = premultiplied(m)
            for y in 0..<h { for x in 0..<w {
                let i = (y * w + x) * 4
                for (panel, src) in [(0, a), (1, b)] {
                    let o = ((y0 + y) * W + gap + panel * (w + gap) + x) * 4, al = Int(src[i + 3])
                    for c in 0..<3 { px[o + c] = UInt8(min(255, Int(src[i + c]) + 128 * (255 - al) / 255)) }
                    px[o + 3] = 255
                }
                let d = (0..<4).map { abs(Int(a[i + $0]) - Int(b[i + $0])) }.max()!, o = ((y0 + y) * W + gap + 2 * (w + gap) + x) * 4
                px[o] = UInt8(min(255, d * 4)); px[o + 1] = UInt8(min(255, d * 4)); px[o + 2] = UInt8(min(255, d * 4)); px[o + 3] = 255
            } }
            y0 += h + gap
        }
        let ctx = CGContext(data: &px, width: W, height: H, bitsPerComponent: 8, bytesPerRow: W * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue)!
        let dest = try XCTUnwrap(CGImageDestinationCreateWithURL(url as CFURL, "public.png" as CFString, 1, nil))
        CGImageDestinationAddImage(dest, ctx.makeImage()!, nil)
        XCTAssertTrue(CGImageDestinationFinalize(dest))
    }
}
