import CoreGraphics
import CryptoKit
import Foundation

// The ffmpeg filters the engine's picture graph uses, on yuv420p planes, each reproduced from its libavfilter source and checked against
// ffmpeg 9 (Tests/ReelVideoTests, scratch experiments 2026-12-09): gblur (Alvarez-Mazorra IIR, bit-exact), avgblur (box, edges clamped,
// truncated), eq (the integer path when gamma is 1, the LUT otherwise), noise (the lagged Fibonacci generator seeded through MD5,
// bit-exact), overlay (yuva420p, FAST_DIV255), hue=s=0, fillborders mirror, and the RGB ones (rgbashift, lutrgb + screen blend).

enum Ops {
    // MARK: gblur

    /// vf_gblur on one plane, in place: `steps` passes each way, postscale, rounded.
    static func gblur(_ p: Plane, sigma: Double, steps: Int = 1) {
        guard sigma > 0 else { return }
        let lambda = sigma * sigma / (2.0 * Double(steps))
        let dnu = (1.0 + 2.0 * lambda - (1.0 + 4.0 * lambda).squareRoot()) / (2.0 * lambda)
        var post = Float(pow(dnu / lambda, Double(steps))), bscale = Float(1.0 / (1.0 - dnu)), nu = Float(dnu)
        if !post.isNormal { post = 1 }
        if !bscale.isNormal { bscale = 1 }
        if !nu.isNormal { nu = 0 }
        let W = p.w, H = p.h
        let buf = UnsafeMutablePointer<Float>.allocate(capacity: W * H)
        defer { buf.deallocate() }
        parallelRows(H) { rows in
            for y in rows {
                let s = p.row(y), b = buf + y * W
                for x in 0..<W { b[x] = Float(s[x]) }
                for _ in 0..<steps {
                    b[0] *= bscale
                    if W > 1 { for x in 1..<W { b[x] += nu * b[x - 1] } }
                    b[W - 1] *= bscale
                    var x = W - 1
                    while x > 0 { b[x - 1] += nu * b[x]; x -= 1 }
                }
            }
        }
        // Columns, in strips (ffmpeg goes column by column; the order of adds per column is the same).
        let strips = max(1, min(12, W / 8))
        DispatchQueue.concurrentPerform(iterations: strips) { k in
            let x0 = W * k / strips, x1 = W * (k + 1) / strips
            for _ in 0..<steps {
                for x in x0..<x1 { buf[x] *= bscale }
                for y in 1..<max(1, H) { let r = buf + y * W, q = r - W; for x in x0..<x1 { r[x] += nu * q[x] } }
                let last = buf + (H - 1) * W
                for x in x0..<x1 { last[x] *= bscale }
                var y = H - 1
                while y > 0 { let r = buf + y * W, q = r - W; for x in x0..<x1 { q[x] += nu * r[x] }; y -= 1 }
            }
        }
        let ps = post * post
        parallelRows(H) { rows in
            for y in rows {
                let d = p.row(y), b = buf + y * W
                for x in 0..<W { let v = min(255, max(0, b[x] * ps)); d[x] = UInt8(v.rounded(.toNearestOrAwayFromZero)) }
            }
        }
    }

    static func gblur(_ pic: Pic, sigma: Double, steps: Int = 1) { for p in pic.planes { gblur(p, sigma: sigma, steps: steps) } }

    // MARK: avgblur

    /// vf_avgblur on one plane, in place: (2rx+1) x (2ry+1) box, coordinates clamped to the edge, the sum divided once and truncated.
    static func avgblur(_ p: Plane, rx: Int, ry: Int) {
        let W = p.w, H = p.h, rx = min(rx, W / 2), ry = min(ry, H / 2)
        let rowSum = UnsafeMutablePointer<Int32>.allocate(capacity: W * H)
        defer { rowSum.deallocate() }
        parallelRows(H) { rows in
            for y in rows {
                let s = p.row(y), o = rowSum + y * W
                var acc: Int32 = 0
                for k in -rx...rx { acc += Int32(s[min(max(k, 0), W - 1)]) }
                for x in 0..<W {
                    o[x] = acc
                    acc += Int32(s[min(x + rx + 1, W - 1)]) - Int32(s[max(x - rx, 0)])
                }
            }
        }
        let area = Int32((2 * rx + 1) * (2 * ry + 1))
        parallelRows(H) { rows in
            for y in rows {
                let d = p.row(y)
                for x in 0..<W {
                    var acc: Int32 = 0
                    for k in -ry...ry { acc += rowSum[min(max(y + k, 0), H - 1) * W + x] }
                    d[x] = UInt8(truncatingIfNeeded: acc / area)
                }
            }
        }
    }

    // MARK: eq

    /// vf_eq: contrast/brightness/gamma on Y, saturation on U and V. Each value per frame (eval=frame).
    static func eq(_ pic: Pic, contrast: Double = 1, brightness: Double = 0, saturation: Double = 1, gamma: Double = 1) {
        eqPlane(pic.y, contrast: contrast, brightness: brightness, gamma: gamma)
        eqPlane(pic.u, contrast: saturation, brightness: 0, gamma: 1)
        eqPlane(pic.v, contrast: saturation, brightness: 0, gamma: 1)
    }

    static func eqLUT(contrast: Double, brightness: Double, gamma: Double) -> [UInt8]? {
        if contrast == 1 && brightness == 0 && gamma == 1 { return nil }
        // EQParameters holds floats (av_clipf): brightness -0.1 is -0.100000001, so int(100 b + 100) is 89 and the offset -29.
        let contrast = Double(Float(contrast)), brightness = Double(Float(brightness)), gamma = Double(Float(gamma))
        var lut = [UInt8](repeating: 0, count: 256)
        if gamma == 1 && abs(contrast) < 7.9 {
            // process_c: integer maths.
            let c = Int(contrast * 256 * 16), b = (Int(100.0 * brightness + 100.0) * 511) / 200 - 128 - c / 32
            for i in 0..<256 { lut[i] = clip8(((i * c) >> 12) + b) }
        } else {
            let g = 1.0 / gamma
            for i in 0..<256 {
                var v = Double(i) / 255.0
                v = contrast * (v - 0.5) + 0.5 + brightness
                if v <= 0 { lut[i] = 0 } else { v = pow(v, g); lut[i] = v >= 1 ? 255 : UInt8(256.0 * v) }
            }
        }
        return lut
    }

    static func eqPlane(_ p: Plane, contrast: Double, brightness: Double, gamma: Double) {
        guard let lut = eqLUT(contrast: contrast, brightness: brightness, gamma: gamma) else { return }
        map(p, lut)
    }

    static func map(_ p: Plane, _ lut: [UInt8]) {
        lut.withUnsafeBufferPointer { l in
            parallelRows(p.h) { rows in for y in rows { let r = p.row(y); for x in 0..<p.w { r[x] = l[Int(r[x])] } } }
        }
    }

    /// hue=s=0: no colour.
    static func grey(_ pic: Pic) { pic.u.fill(128); pic.v.fill(128) }

    // MARK: overlay

    /// vf_overlay of a yuva420p sprite (straight alpha) at (x, y) on a yuv420p picture, alpha scaled by `alpha` (fade=...:alpha=1).
    static func overlay(_ s: Pic, on d: Pic, x: Int, y: Int, alpha: Double = 1) {
        let x = x & ~1, y = y & ~1 // overlay rounds to the chroma grid (normalize_xy)
        let x0 = max(0, x), y0 = max(0, y), x1 = min(d.w, x + s.w), y1 = min(d.h, y + s.h)
        guard x1 > x0, y1 > y0 else { return }
        let A = s.a
        // fade=t=out:alpha=1 scales the alpha plane: ((a * factor + 32768) >> 16)? the engine's fades are <= 1 frame; ffmpeg rounds.
        let fa = alpha >= 1 ? 65536 : Int(alpha * 65536)
        @inline(__always) func am(_ a: UInt8) -> Int { fa == 65536 ? Int(a) : (Int(a) * fa + 32768) >> 16 }
        @inline(__always) func div255(_ v: Int) -> Int { ((v + 128) * 257) >> 16 }
        let Y = s.y, U = s.u, V = s.v, DY = d.y, DU = d.u, DV = d.v
        parallelRows(y1 - y0) { rows in
            for r in rows {
                let dy = y0 + r, sy = dy - y
                let dr = DY.row(dy), sr = Y.row(sy), ar = A.row(sy)
                for dx in x0..<x1 {
                    let a = am(ar[dx - x])
                    if a == 0 { continue }
                    dr[dx] = UInt8(truncatingIfNeeded: div255(Int(dr[dx]) * (255 - a) + Int(sr[dx - x]) * a))
                }
            }
        }
        let cx0 = x0 >> 1, cy0 = y0 >> 1, cx1 = (x1 + 1) >> 1, cy1 = (y1 + 1) >> 1
        for (sp, dp) in [(U, DU), (V, DV)] {
            parallelRows(cy1 - cy0) { rows in
                for r in rows {
                    let cy = cy0 + r, sy = cy - (y >> 1)
                    let dr = dp.row(cy), sr = sp.row(sy)
                    let a0 = A.row(min(2 * sy, s.h - 1)), a1 = A.row(min(2 * sy + 1, s.h - 1))
                    for cx in cx0..<cx1 {
                        let sx = cx - (x >> 1), ax = 2 * sx, ax1 = min(ax + 1, s.w - 1)
                        let a = (am(a0[ax]) + am(a0[ax1]) + am(a1[ax]) + am(a1[ax1])) >> 2
                        if a == 0 { continue }
                        dr[cx] = UInt8(truncatingIfNeeded: div255(Int(dr[cx]) * (255 - a) + Int(sr[sx]) * a))
                    }
                }
            }
        }
    }

    /// A straight-alpha RGBA picture as yuva420p, BT.709 limited range (the matrix ffmpeg 9 negotiates for an overlay on BT.709 video).
    /// Chroma from the 2 x 2 mean of the RGB. An 8-bit RGBA image with straight alpha (what a PNG decodes to) is read as its bytes;
    /// anything else is drawn premultiplied and divided back.
    static func yuva(_ img: CGImage) -> Pic {
        let w = img.width, h = img.height
        var rgba = [UInt8](repeating: 0, count: w * h * 4)
        let info = img.bitmapInfo, order = info.intersection(.byteOrderMask)
        if img.bitsPerComponent == 8, img.bitsPerPixel == 32, img.alphaInfo == .last, order == [] || order == .byteOrder32Big,
           let data = img.dataProvider?.data, let src = CFDataGetBytePtr(data) {
            let bpr = img.bytesPerRow
            rgba.withUnsafeMutableBufferPointer { d in for y in 0..<h { (d.baseAddress! + y * w * 4).update(from: src + y * bpr, count: w * 4) } }
        } else {
            rgba.withUnsafeMutableBytes { b in
                let ctx = CGContext(data: b.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: img.colorSpace ?? CGColorSpace(name: CGColorSpace.sRGB)!,
                                    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
                ctx.setBlendMode(.copy)
                ctx.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h))
            }
            for i in stride(from: 0, to: rgba.count, by: 4) {
                let a = Int(rgba[i + 3])
                guard a > 0 && a < 255 else { continue }
                for c in 0..<3 { rgba[i + c] = UInt8(min(255, (Int(rgba[i + c]) * 255 + a / 2) / a)) }
            }
        }
        let pic = Pic(w, h, alpha: true)
        let Y = pic.y, U = pic.u, V = pic.v, A = pic.a, cw = pic.cw
        rgba.withUnsafeBufferPointer { s in
            parallelRows(h) { rows in
                for yy in rows {
                    let yr = Y.row(yy), ar = A.row(yy), o = yy * w * 4
                    for x in 0..<w {
                        let i = o + 4 * x
                        let l = 0.2126 * Float(s[i]) + 0.7152 * Float(s[i + 1]) + 0.0722 * Float(s[i + 2])
                        yr[x] = UInt8(16 + 219 * l / 255 + 0.5)
                        ar[x] = s[i + 3]
                    }
                }
            }
            parallelRows(pic.ch) { rows in
                for cy in rows {
                    let ur = U.row(cy), vr = V.row(cy), y0 = 2 * cy, y1 = min(2 * cy + 1, h - 1)
                    for cx in 0..<cw {
                        let x0 = 2 * cx, x1 = min(2 * cx + 1, w - 1)
                        var r: Float = 0, g: Float = 0, b: Float = 0
                        for i in [(y0 * w + x0) * 4, (y0 * w + x1) * 4, (y1 * w + x0) * 4, (y1 * w + x1) * 4] { r += Float(s[i]); g += Float(s[i + 1]); b += Float(s[i + 2]) }
                        r *= 0.25; g *= 0.25; b *= 0.25
                        let l = 0.2126 * r + 0.7152 * g + 0.0722 * b
                        ur[cx] = UInt8(min(255, max(0, 128 + 224 * (b - l) / (255 * 1.8556) + 0.5)))
                        vr[cx] = UInt8(min(255, max(0, 128 + 224 * (r - l) / (255 * 1.5748) + 0.5)))
                    }
                }
            }
        }
        return pic
    }

    // MARK: fillborders mirror and pad

    /// pad=2W:2H:W/2:H/2 then fillborders=mode=mirror (transitions.mjs PAD): the frame in the middle of a canvas twice its size, the
    /// border the picture mirrored (half-sample symmetric: the edge pixel repeats).
    static func mirrorPad(_ s: Pic) -> Pic {
        let d = Pic(s.w * 2, s.h * 2)
        for i in 0..<3 {
            let sp = s.plane(i), dp = d.plane(i), ox = sp.w / 2, oy = sp.h / 2
            @inline(__always) func m(_ v: Int, _ n: Int) -> Int { var v = v; if v < 0 { v = -1 - v }; if v >= n { v = 2 * n - 1 - v }; return min(max(v, 0), n - 1) }
            parallelRows(dp.h) { rows in
                for y in rows {
                    let sr = sp.row(m(y - oy, sp.h)), dr = dp.row(y)
                    for x in 0..<dp.w { dr[x] = sr[m(x - ox, sp.w)] }
                }
            }
        }
        return d
    }

    // MARK: noise

    /// vf_noise with alls=strength:allf=t (temporal gaussian), seed 123457: one instance per filter in the graph (a card's grain).
    final class Noise {
        static let maxNoise = 5120, maxShift = 1024, maxRes = 5120 - 1024
        private var lfg: [LFG] = []
        private var table: [[Int8]] = []
        let strength: Int

        init(strength: Int, seed: UInt32 = 123457, uniform: Bool = false) {
            self.strength = strength
            for comp in 0..<4 {
                var g = LFG(seed: seed &+ UInt32(comp) &* 31415)
                var t = [Int8](repeating: 0, count: Noise.maxNoise)
                for i in 0..<Noise.maxNoise {
                    if uniform {
                        t[i] = Int8(truncatingIfNeeded: Int(Double(strength) * Double(g.get()) / 4294967296.0) - strength / 2)
                    } else {
                        var x1 = 0.0, w = 0.0
                        repeat {
                            x1 = 2.0 * Double(g.get()) / Double(Float(UInt32.max)) - 1.0
                            let x2 = 2.0 * Double(g.get()) / Double(Float(UInt32.max)) - 1.0
                            w = x1 * x1 + x2 * x2
                        } while w >= 1.0
                        w = ((-2.0 * log(w)) / w).squareRoot()
                        var y1 = x1 * w
                        y1 *= Double(strength) / 3.0.squareRoot()
                        y1 = min(127, max(-128, y1))
                        t[i] = Int8(Int(y1))
                    }
                    _ = g.get() // RAND_N(6) for the pattern index
                }
                for _ in 0..<(Noise.maxRes * 3) { _ = g.get() } // prev_shift
                lfg.append(g); table.append(t)
            }
        }

        /// One frame (each call is the next frame: temporal).
        func apply(_ pic: Pic) {
            for comp in 0..<4 {
                var shifts = [Int](repeating: 0, count: Noise.maxRes)
                for i in 0..<Noise.maxRes { shifts[i] = Int(lfg[comp].get() & UInt32(Noise.maxShift - 1)) }
                guard comp < 3 else { continue }
                let p = pic.plane(comp)
                table[comp].withUnsafeBufferPointer { t in
                    parallelRows(p.h) { rows in
                        for y in rows {
                            let r = p.row(y), s = shifts[y & (Noise.maxRes - 1)]
                            var x = 0
                            while x < p.w {
                                let n = min(p.w - x, Noise.maxRes)
                                for i in 0..<n { r[x + i] = clip8(Int(r[x + i]) + Int(t[s + i])) }
                                x += n
                            }
                        }
                    }
                }
            }
        }
    }

    /// libavutil's lagged Fibonacci generator (av_lfg_init: MD5 of a 16-byte block that keeps the previous digest's bytes).
    struct LFG {
        var state = [UInt32](repeating: 0, count: 64)
        var index = 0
        init(seed: UInt32) {
            var tmp = [UInt8](repeating: 0, count: 16)
            for i in stride(from: 8, to: 64, by: 4) {
                tmp[0] = UInt8(seed & 0xff); tmp[1] = UInt8((seed >> 8) & 0xff); tmp[2] = UInt8((seed >> 16) & 0xff); tmp[3] = UInt8(seed >> 24)
                tmp[4] = UInt8(i)
                tmp = Array(Insecure.MD5.hash(data: tmp))
                for k in 0..<4 { state[i + k] = UInt32(tmp[4 * k]) | UInt32(tmp[4 * k + 1]) << 8 | UInt32(tmp[4 * k + 2]) << 16 | UInt32(tmp[4 * k + 3]) << 24 }
            }
        }
        mutating func get() -> UInt32 {
            let a = state[(index - 24) & 63] &+ state[(index - 55) & 63]
            state[index & 63] = a
            index += 1
            return a
        }
    }
}
