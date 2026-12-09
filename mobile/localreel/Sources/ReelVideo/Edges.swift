import Foundation
import ReelCore

// transitions.mjs look(): one side of a transition on one of its frames. `k`: the frame within the side (0 ..< n); p(k) is 1 next to the
// cut. whip and the zooms move a window over the mirror-padded double frame (crop / zoompan), then blur (avgblur / gblur, per frame);
// rgb shifts red and blue in RGB; glow and flash screen a blurred bloom over the frame in RGB; a leak screens a light-leak clip.

enum Edges {
    /// P as the engine's expression has it: out ((n+1)/N), in (1-n/N).
    static func progress(_ e: ShotEdge, _ k: Int) -> Double {
        e.side == "out" ? Double(k + 1) / Double(e.n) : 1 - Double(k) / Double(e.n)
    }

    static func apply(_ e: ShotEdge, to p: Pic, k: Int, leak: LeakFrames? = nil) -> Pic {
        let v = progress(e, k), sign = e.side == "out" ? 1.0 : -1.0
        switch e.kind {
        case "whip":
            let (dx, dy): (Double, Double) = ["left": (1, 0), "right": (-1, 0), "up": (0, 1), "down": (0, -1)][e.dir ?? "left"] ?? (1, 0)
            let D = dx != 0 ? Double(W) / 2 : Double(H) / 2
            let pad = Ops.mirrorPad(p)
            // crop x='W/2+(sign*dx*D)*pow(P,2)': lrint, clipped, even
            func at(_ c: Int, _ d: Double, _ lim: Int) -> Int {
                var x = lrint(Double(c) / 2 + (sign * d * D) * pow(v, 2))
                x = max(0, min(x, lim)); return x & ~1
            }
            let x = at(W, dx, pad.w - W), y = at(H, dy, pad.h - H)
            let o = Pic(W, H)
            for i in 0..<3 { let kk = i == 0 ? 1 : 2; pad.plane(i).crop(x / kk, y / kk, o.plane(i).w, o.plane(i).h).copy(to: o.plane(i)) }
            let r = jsRound((dx != 0 ? 110 : 160) * v * v)
            if r >= 2 { for pl in o.planes { Ops.avgblur(pl, rx: dx != 0 ? r : 1, ry: dx != 0 ? 1 : r) } }
            return o
        case "zoomin", "zoomout", "whipzoom":
            let (out, inn, blur): (Double, Double, Double) = ["zoomin": (0.5, 0.3, 10), "zoomout": (-0.3, -0.4, 10), "whipzoom": (0.8, 0.3, 18)][e.kind]!
            let c = 2 * (e.side == "out" ? out : -inn)
            let pad = Ops.mirrorPad(p)
            let o = zoompan(pad, zoom: 2 + c * pow(v, 2), x: { Double(pad.w) / 2 - (Double(pad.w) / $0 / 2) }, y: { Double(pad.h) / 2 - (Double(pad.h) / $0 / 2) })
            let s = fixed(blur * v * v, 1)
            if s >= 1 { Ops.gblur(o, sigma: s) }
            return o
        case "rgb":
            let rgb = RGB(p)
            let s = jsRound(54 * v * v)
            if s >= 2 { rgb.shift(rh: s, rv: jsRound(Double(s) / 4), bh: -s) }
            return rgb.yuv()
        case "glow":
            return bloom(p, e, k, th: 0.62, amount: 0.8)
        case "flash":
            let o = bloom(p, e, k, th: 0.45, amount: 1)
            Ops.eq(o, brightness: 0.9 * pow(v, 2), saturation: 1 - pow(v, 2))
            return o
        case "leak":
            guard let l = leak?.frame(k) else { return p }
            let rgb = RGB(p)
            rgb.screen(l, opacity: 1)
            return rgb.yuv()
        default:
            return p
        }
    }

    /// transitions.mjs bloom(): the highlights over `th` lifted to full (lutrgb), gaussian sigma 30, faded in over the out side's frames
    /// (out over the in side's), screen-blended at `amount`, in RGB.
    static func bloom(_ p: Pic, _ e: ShotEdge, _ k: Int, th: Double, amount: Double) -> Pic {
        let rgb = RGB(p)
        let T = jsRound(th * 255), K = fixed(1 / (1 - th), 3)
        let lut = (0..<256).map { UInt8(max(0, min(255, Int((Double($0 - T) * K))))) }
        let g = rgb.copy()
        for pl in g.planes { Ops.map(pl, lut); Ops.gblur(pl, sigma: 30) }
        // fade=t=in|out:start_frame=0:nb_frames=n, in 1/65536 steps
        let per = (1 << 16) / max(1, e.n)
        var factor = k * per
        if e.side != "out" { factor = 65535 - factor }
        factor = max(0, min(65535, factor))
        for pl in g.planes { parallelRows(pl.h) { rows in for y in rows { let r = pl.row(y); for x in 0..<pl.w { r[x] = UInt8((Int(r[x]) * factor + 32768) >> 16) } } } }
        rgb.screen(g, opacity: amount)
        return rgb.yuv()
    }
}

/// gbrp: three full-size 8-bit planes, as ffmpeg converts a yuv420p frame for an RGB filter (BT.709 limited, chroma brought up with
/// swscale's bicubic) and back (chroma at full size, then scaled down).
final class RGB {
    let w: Int, h: Int
    let r: Pic, g: Pic, b: Pic // only their .y planes are used (full size)
    var planes: [Plane] { [r.y, g.y, b.y] }

    init(w: Int, h: Int) { self.w = w; self.h = h; r = Pic(w, h); g = Pic(w, h); b = Pic(w, h) }

    convenience init(_ p: Pic) {
        self.init(w: p.w, h: p.h)
        let U = Pic(p.w, p.h), V = Pic(p.w, p.h)
        SWS.scale(p.u, to: U.y); SWS.scale(p.v, to: V.y)
        let Y = p.y, R = r.y, G = g.y, B = b.y, UU = U.y, VV = V.y
        parallelRows(h) { rows in
            for yy in rows {
                let yr = Y.row(yy), ur = UU.row(yy), vr = VV.row(yy), rr = R.row(yy), gr = G.row(yy), br = B.row(yy)
                for x in 0..<w {
                    let l = 1.164383 * (Double(yr[x]) - 16), cb = Double(ur[x]) - 128, cr = Double(vr[x]) - 128
                    rr[x] = clip8(Int((l + 1.792741 * cr).rounded()))
                    gr[x] = clip8(Int((l - 0.213249 * cb - 0.532909 * cr).rounded()))
                    br[x] = clip8(Int((l + 2.112402 * cb).rounded()))
                }
            }
        }
    }

    func copy() -> RGB { let c = RGB(w: w, h: h); r.y.copy(to: c.r.y); g.y.copy(to: c.g.y); b.y.copy(to: c.b.y); return c }

    /// rgbashift (edge: smear): output x takes input x - shift.
    func shift(rh: Int, rv: Int, bh: Int) {
        func move(_ p: Plane, _ dx: Int, _ dy: Int) {
            let c = Pic(w, h); p.copy(to: c.y)
            let s = c.y
            parallelRows(h) { rows in
                for y in rows {
                    let sr = s.row(min(max(y - dy, 0), h - 1)), dr = p.row(y)
                    for x in 0..<w { dr[x] = sr[min(max(x - dx, 0), w - 1)] }
                }
            }
        }
        move(r.y, rh, rv)
        move(b.y, bh, 0)
    }

    /// blend=all_mode=screen:all_opacity=o (this the top, `o` the bottom).
    func screen(_ bottom: RGB, opacity: Double) {
        for (t, bt) in zip(planes, bottom.planes) {
            parallelRows(h) { rows in
                for y in rows {
                    let a = t.row(y), b = bt.row(y)
                    for x in 0..<w {
                        let A = Int(a[x]), B = Int(b[x]), s = 255 - (255 - A) * (255 - B) / 255
                        a[x] = UInt8(truncatingIfNeeded: Int(Double(A) + Double(s - A) * opacity))
                    }
                }
            }
        }
    }

    func yuv() -> Pic {
        let o = Pic(w, h), U = Pic(w, h), V = Pic(w, h)
        let R = r.y, G = g.y, B = b.y, Y = o.y, UU = U.y, VV = V.y
        parallelRows(h) { rows in
            for yy in rows {
                let rr = R.row(yy), gr = G.row(yy), br = B.row(yy), yr = Y.row(yy), ur = UU.row(yy), vr = VV.row(yy)
                for x in 0..<w {
                    let rf = Double(rr[x]), gf = Double(gr[x]), bf = Double(br[x])
                    let l = 0.2126 * rf + 0.7152 * gf + 0.0722 * bf
                    yr[x] = clip8(Int((16 + 219 * l / 255).rounded()))
                    ur[x] = clip8(Int((128 + 224 * (bf - l) / (255 * 1.8556)).rounded()))
                    vr[x] = clip8(Int((128 + 224 * (rf - l) / (255 * 1.5748)).rounded()))
                }
            }
        }
        SWS.scale(UU, to: o.u); SWS.scale(VV, to: o.v)
        return o
    }
}

/// A leak edge's clip (transitions.mjs look 'leak'): `-ss from -t n/30+0.2`, fps 30, turned clockwise, scaled to 1080 x 1920, faded
/// over 3 frames at its outer end, black after its frames. Read in order.
final class LeakFrames {
    private let src: Frames30
    private let e: ShotEdge
    init(_ e: ShotEdge, url: URL) async throws {
        self.e = e
        let v = try await VideoFrames(url: url, start: fixed(e.from ?? 0, 3), take: fixed(Double(e.n) / 30 + 0.2, 3))
        src = Frames30(v, cut: false)
    }
    func frame(_ k: Int) -> RGB? {
        guard k < e.n, let f = src.frame(k) else { return nil }
        // transpose=1 (clockwise)
        let t = Pic(f.h, f.w)
        for i in 0..<3 {
            let s = f.plane(i), d = t.plane(i)
            for y in 0..<s.h { let r = s.row(y); for x in 0..<s.w { d.row(x)[s.h - 1 - y] = r[x] } }
        }
        let o = Pic(W, H)
        SWS.scale(t, to: o)
        let rgb = RGB(o)
        let fadeIn = e.side == "out", n = e.n
        var factor = 65535
        if fadeIn { factor = min(65535, k * ((1 << 16) / 3)) } else if k >= max(0, n - 3) { factor = max(0, 65535 - (k - max(0, n - 3)) * ((1 << 16) / 3)) }
        if factor < 65535 { for pl in rgb.planes { parallelRows(pl.h) { rows in for y in rows { let r = pl.row(y); for x in 0..<pl.w { r[x] = UInt8((Int(r[x]) * factor + 32768) >> 16) } } } } }
        return rgb
    }
}

// MARK: - Grades and tints (none in recap/roast; approximations of ffmpeg's vignette and colorbalance)

enum Grade709 {
    /// `true` = PI/4, or an angle expression such as "PI/5", or a number.
    static func angle(_ v: JSONValue) -> Double {
        switch v {
        case .number(let x): return x
        case .string(let s):
            let t = s.replacingOccurrences(of: " ", with: "")
            if let m = t.firstMatch(of: #/^PI/([\d.]+)$/#), let d = Double(m.1) { return .pi / d }
            if let m = t.firstMatch(of: #/^([\d.]+)\*PI/([\d.]+)$/#), let a = Double(m.1), let d = Double(m.2) { return a * .pi / d }
            return Double(t) ?? .pi / 4
        default: return .pi / 4
        }
    }

    /// vf_vignette (forward, aspect 1, centre): luma times cos(angle d)^4, chroma pulled to grey by the same factor.
    static func vignette(_ p: Pic, angle: Double) {
        let dmax = hypot(Double(p.w) / 2, Double(p.h) / 2)
        func f(_ x: Double, _ y: Double) -> Double {
            let d = hypot(x - Double(p.w) / 2, y - Double(p.h) / 2) / dmax
            if d > 1 { return 0 }
            let c = cos(angle * d); return c * c * c * c
        }
        let Y = p.y
        parallelRows(p.h) { rows in for y in rows { let r = Y.row(y); for x in 0..<p.w { r[x] = clip8(Int(Double(r[x]) * f(Double(x), Double(y)) + 0.5)) } } }
        for C in [p.u, p.v] {
            parallelRows(C.h) { rows in for y in rows { let r = C.row(y); for x in 0..<C.w { r[x] = clip8(Int((Double(r[x]) - 127) * f(Double(2 * x), Double(2 * y)) + 127.5)) } } }
        }
    }

    static func bars(_ p: Pic, _ n: Int) {
        let n = min(n, p.h / 2)
        for (pl, v, k) in [(p.y, UInt8(16), 1), (p.u, UInt8(128), 2), (p.v, UInt8(128), 2)] {
            pl.crop(0, 0, pl.w, n / k).fill(v); pl.crop(0, pl.h - n / k, pl.w, n / k).fill(v)
        }
    }

    /// A grade's raw ffmpeg filter string: colorbalance (in RGB) and noise are drawn; anything else is skipped (logged once).
    nonisolated(unsafe) static var skipped: Set<String> = []
    static func filter(_ f: String, _ p: Pic, noise: Ops.Noise?) {
        for part in f.split(separator: ",") {
            let s = String(part)
            if s.hasPrefix("colorbalance=") { colorbalance(p, s) }
            else if s.hasPrefix("noise=") { noise?.apply(p) }
            else { skipped.insert(s) }
        }
    }

    /// vf_colorbalance: shadows / midtones / highlights shifts per channel by lightness.
    static func colorbalance(_ p: Pic, _ s: String) {
        var k: [String: Double] = [:]
        for kv in s.dropFirst("colorbalance=".count).split(separator: ":") {
            let a = kv.split(separator: "="); if a.count == 2 { k[String(a[0])] = Double(a[1]) ?? 0 }
        }
        let rgb = RGB(p)
        func comp(_ v: Double, _ l: Double, _ s: Double, _ m: Double, _ h: Double) -> Double {
            let a = 4.0, b = 0.333, scale = 0.7
            var v = v
            v += s * min(1, max(0, (b - l) * a + 0.5)) * scale
            v += m * min(1, max(0, (l - b) * a + 0.5)) * min(1, max(0, (1 - l - b) * a + 0.5)) * scale
            v += h * min(1, max(0, (l + b - 1) * a + 0.5)) * scale
            return min(1, max(0, v))
        }
        let R = rgb.r.y, G = rgb.g.y, B = rgb.b.y
        parallelRows(p.h) { rows in
            for y in rows {
                let rr = R.row(y), gr = G.row(y), br = B.row(y)
                for x in 0..<p.w {
                    let r = Double(rr[x]) / 255, g = Double(gr[x]) / 255, b = Double(br[x]) / 255
                    let l = (max(r, g, b) + min(r, g, b)) / 2
                    rr[x] = clip8(Int((comp(r, l, k["rs"] ?? 0, k["rm"] ?? 0, k["rh"] ?? 0) * 255).rounded()))
                    gr[x] = clip8(Int((comp(g, l, k["gs"] ?? 0, k["gm"] ?? 0, k["gh"] ?? 0) * 255).rounded()))
                    br[x] = clip8(Int((comp(b, l, k["bs"] ?? 0, k["bm"] ?? 0, k["bh"] ?? 0) * 255).rounded()))
                }
            }
        }
        p.copy(from: rgb.yuv())
    }
}
