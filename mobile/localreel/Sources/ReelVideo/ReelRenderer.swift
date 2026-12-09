import AVFoundation
import CoreGraphics
import Foundation
import ReelCore
import ReelSprites

/// The picture, frame by frame, as the engine's ffmpeg graph makes it (render.mjs pictureGraph, transitions.mjs): each shot's chain
/// (Shots.swift), joined, the full-screen tints, look.fade, then the overlays in plan.order (job.overlays), encoded H.264 1080 x 1920
/// 30 fps BT.709 limited at 8 Mb/s with the mixed sound as AAC, faststart. Every frame is made on the CPU in yuv420p with the
/// filters' own integer maths, one at a time (nothing but the current frame and each source's last decoded frame is held).
public struct ReelRenderer: ReelRendering {
    /// Also write every frame as raw yuv420p here (for comparisons: `ffmpeg -f rawvideo -pix_fmt yuv420p -s 1080x1920 -r 30`).
    public var rawOutput: URL?

    public init() {}
    public init(rawOutput: URL?) { self.rawOutput = rawOutput }

    public func render(_ job: RenderJob) async throws -> URL {
        let plan = job.plan
        let total = plan.reel.frames
        let enc = try await Encoder(output: job.output, frames: total, audio: job.audio, hardware: job.options.hardwareCodec)
        var raw: FileHandle?
        if let rawOutput {
            FileManager.default.createFile(atPath: rawOutput.path, contents: nil)
            raw = try FileHandle(forWritingTo: rawOutput)
        }
        defer { try? raw?.close() }
        let stills = StillCache()
        let drawer = SpriteDrawer(files: job.files)
        let sprites = SpriteCache()
        let tints = Tints(plan.tints, total: plan.tl.total)
        let timeline = SpriteTimeline(plan)
        var n = 0
        var last: Pic?
        do {
            for i in plan.tl.shots.indices where n < total {
                let card = plan.tl.shots[i].kind == "card" ? plan.cards.first { $0.shot == i }?.comp.flatMap { drawer.draw($0) } : nil
                let chain = try await ShotChain(index: i, plan: plan, job: job, stills: stills, cardImage: card)
                for m in 0..<chain.frames where n < total {
                    let pic = try autoreleasepool { try compose(chain.frame(m), n: n, job: job, tints: tints, sprites: sprites, timeline: timeline) }
                    try raw?.write(contentsOf: pic)
                    try await enc.append(pic, frame: n)
                    last = pic
                    n += 1
                    job.options.progress?(Double(n) / Double(total))
                }
            }
            // The shots fall short of the reel (they never should): the last frame holds.
            while n < total, let l = last {
                try await enc.append(l, frame: n)
                try raw?.write(contentsOf: l)
                n += 1
            }
            try await enc.finish()
        } catch {
            enc.cancel()
            throw error
        }
        return job.output
    }

    /// After the shots: tints, look.fade, overlays (render.mjs pictureGraph from `[cat]` on). Works on the frame in place.
    private func compose(_ p: Pic, n: Int, job: RenderJob, tints: Tints, sprites: SpriteCache, timeline: SpriteTimeline) throws -> Pic {
        let t = Double(n) / 30
        let changes = tints.any(at: t) || job.plan.reel.fadeOut.map { t >= $0.at } == true || job.overlays != nil
        let o = changes ? p.clone() : p
        tints.apply(o, at: t)
        if let f = job.plan.reel.fadeOut, f.dur > 0, t >= f.at {
            // fade=t=out:st:d (time based): factor = 65535 - (t - st) * 65535 / d; luma about 16, chroma about 128
            let k = max(0, min(65535, 65535 - Int((t - f.at) * 65535 / f.dur)))
            let Y = o.y
            parallelRows(Y.h) { rows in for y in rows { let r = Y.row(y); for x in 0..<Y.w { r[x] = UInt8(truncatingIfNeeded: ((Int(r[x]) - 16) * k + (16 << 16) + 32768) >> 16) } } }
            for C in [o.u, o.v] {
                parallelRows(C.h) { rows in for y in rows { let r = C.row(y); for x in 0..<C.w { r[x] = UInt8(truncatingIfNeeded: ((Int(r[x]) - 128) * k + (128 << 16) + 32768) >> 16) } } }
            }
        }
        if let ov = job.overlays {
            for s in timeline.all {
                guard let (k, alpha) = s.show(n), alpha > 0, let img = try ov.image(s.id, index: k) else { continue }
                Ops.overlay(sprites.yuva(img), on: o, x: Int(s.x), y: Int(s.y), alpha: alpha)
            }
            sprites.endFrame()
        }
        return o
    }
}

private extension FileHandle {
    func write(contentsOf p: Pic) throws { try p.write(to: self) }
}

/// Sprite frames as yuva420p, converted once while they show (a caption holds the same frame for seconds).
final class SpriteCache {
    private var held: [ObjectIdentifier: (img: CGImage, pic: Pic, used: Bool)] = [:]
    func yuva(_ img: CGImage) -> Pic {
        let id = ObjectIdentifier(img)
        if let h = held[id] { held[id]?.used = true; return h.pic }
        let p = Ops.yuva(img)
        held[id] = (img, p, true)
        return p
    }
    /// Drop what this frame did not use.
    func endFrame() {
        held = held.filter { $0.value.used }
        for k in held.keys { held[k]?.used = false }
    }
}

/// render.mjs tintFilters: full-screen tints on the joined picture, each on only between its t0 and t1.
struct Tints {
    struct One { let kind: String; let a: Double; let d: Double; let amount: Double; let up: Double; let down: Double; let color: (UInt8, UInt8, UInt8); let n: Int }
    let all: [One]

    init(_ layers: [Layer], total: Double) {
        let sec = { (v: Double) in fixed(v, 4) }
        all = layers.compactMap { l in
            guard let kind = l.tint else { return nil }
            let a = max(0, l.t0), d = min(l.t1, total)
            guard d > a else { return nil }
            return One(kind: kind, a: sec(a), d: sec(d), amount: l.amount ?? (kind == "flash" ? 0.45 : 1), up: (l.in ?? 0) / 30, down: (l.out ?? 0) / 30,
                       color: Tints.yuv(l.color ?? "white"), n: jsRound(a * 30))
        }
    }

    /// A colour name or #rrggbb as BT.709 limited YUV.
    static func yuv(_ c: String) -> (UInt8, UInt8, UInt8) {
        let names: [String: (Double, Double, Double)] = ["white": (255, 255, 255), "black": (0, 0, 0), "red": (255, 0, 0)]
        var rgb = names[c.lowercased()] ?? (255, 255, 255)
        let hex = c.hasPrefix("#") ? String(c.dropFirst()) : c.hasPrefix("0x") ? String(c.dropFirst(2)) : ""
        if hex.count == 6, let v = Int(hex, radix: 16) { rgb = (Double(v >> 16), Double((v >> 8) & 255), Double(v & 255)) }
        let l = 0.2126 * rgb.0 + 0.7152 * rgb.1 + 0.0722 * rgb.2
        return (clip8(Int((16 + 219 * l / 255).rounded())), clip8(Int((128 + 224 * (rgb.2 - l) / (255 * 1.8556)).rounded())), clip8(Int((128 + 224 * (rgb.0 - l) / (255 * 1.5748)).rounded())))
    }

    func any(at t: Double) -> Bool { all.contains { t >= $0.a - 0.05 && t <= $0.d } }

    func apply(_ p: Pic, at t: Double) {
        for tn in all {
            if tn.kind == "flash" {
                let k = min(0.45, tn.amount) / 0.45
                for (i, v) in [0.45, 0.2, 0.08].enumerated() {
                    let lo = fixed((Double(tn.n + i) - 0.5) / 30, 4), hi = fixed((Double(tn.n + i) + 0.5) / 30, 4)
                    if t >= lo && t <= hi { Tints.box(p, tn.color, alpha: fixed(v * k, 3)) }
                }
                continue
            }
            guard t >= tn.a && t <= tn.d else { continue }
            let rampOut = tn.up > 0 ? 1 - pow(1 - min(1, max(0, (t - tn.a) / fixed(tn.up, 4))), 4) : (t >= tn.a ? 1 : 0)
            let b = fixed(tn.d - tn.down, 4)
            let rampIn = tn.down > 0 ? pow(min(1, max(0, (t - b) / fixed(tn.down, 4))), 1.7) : (t >= b ? 1 : 0)
            let e = tn.amount * rampOut * (1 - rampIn)
            switch tn.kind {
            case "dim": Ops.eq(p, contrast: 1 - e, brightness: -0.5 * e, saturation: 1 - e)
            case "grey": Ops.eq(p, saturation: 1 - e)
            case "vignette": Grade709.vignette(p, angle: e * .pi / 2)
            default: break
            }
        }
    }

    /// drawbox t=fill: (1 - a) * v + a * colour, truncated.
    static func box(_ p: Pic, _ c: (UInt8, UInt8, UInt8), alpha a: Double) {
        for (pl, v) in [(p.y, c.0), (p.u, c.1), (p.v, c.2)] {
            parallelRows(pl.h) { rows in for y in rows { let r = pl.row(y); for x in 0..<pl.w { r[x] = UInt8(truncatingIfNeeded: Int((1 - a) * Double(r[x]) + a * Double(v))) } } }
        }
    }
}

/// render.mjs overlay(): which sprite frame each overlay shows on each reel frame, by running its ffmpeg chain on timestamps.
/// The PNG sequence (pts 0, 1, ...) goes through the loop / exit setpts+fps / tpad stage, one spare clone, then
/// `setpts=(N+n0)/30/TB`, whose double maths truncates: (245/30)/(1/30) is 244.99999999999997, so some frames land a tick early
/// and the sprite runs a frame ahead there (measured with ffmpeg 9: layer frames 1, 2, 2, 3, 4, ... from n0). overlay shows the
/// latest frame at or before the reel frame, inside `enable` (n0 - 0.5 ... n1 + exit - 0.5) and only until the stream ends.
/// The fade (fade=t=out:alpha=1) is taken on the shown frame's own timestamp. OverlayTiming (ReelCore) is the same without the
/// truncation; this is the frame-exact version.
struct SpriteTimeline {
    struct One {
        let id: String
        let x: Double, y: Double
        let n0: Int, end: Int
        let pts: [Int], index: [Int]
        let fade: (s: Int, len: Int)?
        func show(_ n: Int) -> (Int, Double)? {
            guard n >= n0, n < end, let first = pts.first, n >= first else { return nil }
            // framesync takes the main frame and the FIRST sprite frame of the same pts together; a second sprite frame on that pts
            // (setpts truncation makes such pairs) lands after the output. So: the first frame at pts n, else the latest before n.
            var lo = 0, hi = pts.count
            while lo < hi { let mid = (lo + hi) / 2; if pts[mid] < n { lo = mid + 1 } else { hi = mid } }
            let k = lo < pts.count && pts[lo] == n ? lo : lo - 1
            var alpha = 1.0
            if let f = fade { alpha = min(1, max(0, 1 - Double(pts[k] - f.s) / Double(f.len))) }
            return (index[k], alpha)
        }
    }
    let all: [One]

    @inline(__always) static func tb(_ v: Int) -> Int { Int((Double(v) / 30.0) / (1.0 / 30.0)) }

    init(_ plan: RenderPlan) {
        all = plan.order.compactMap { place in
            guard let sp = plan.sprite(place.id), sp.frames > 0 else { return nil }
            let w = place.at
            let n0 = Reel.frame(w.t0), n1 = max(n0 + 1, Reel.frame(w.t1))
            let intro = sp.intro, exit = sp.exit, cycle = sp.cycle ?? 0, frames = sp.frames
            var idx: [Int] = []
            if cycle > 0 {
                idx = (0..<(n1 - n0)).map { ($0 % cycle) % frames }
            } else if exit > 0 {
                let hold = max(0, n1 - n0 - intro - 1)
                // setpts='if(lte(N,intro),N,N+hold)/30/TB' (truncated), fps=30 (the latest frame at or before each tick, one tick past the end)
                let p = (0..<frames).map { SpriteTimeline.tb($0 <= intro ? $0 : $0 + hold) }
                var j = 0
                for t in (p.first ?? 0)...((p.last ?? 0) + 1) {
                    while j + 1 < frames && p[j + 1] <= t { j += 1 }
                    idx.append(j)
                }
            } else {
                idx = Array(0..<frames) + Array(repeating: frames - 1, count: max(0, n1 - n0 - intro - 1))
            }
            idx.append(idx.last ?? 0) // tpad=stop_mode=clone:stop=1
            let pts = idx.indices.map { SpriteTimeline.tb($0 + n0) }
            var fade: (Int, Int)?
            if let f = w.fadeOut, f > 0 {
                let st = ((max(Double(n0), Double(n1) - f * 30) / 30) * 10_000).rounded(.toNearestOrAwayFromZero) / 10_000
                fade = (Int((st * 30).rounded(.toNearestOrAwayFromZero)), max(1, Int((f * 30).rounded(.toNearestOrAwayFromZero))))
            }
            return One(id: place.id, x: w.x, y: w.y, n0: n0, end: n1 + exit, pts: pts, index: idx, fade: fade)
        }
    }
}
