import CoreGraphics
import Foundation
import ReelCore

// One shot's chain of render.mjs pictureGraph, frame by frame: its source (clip, photo comp, card ground), layout, time warp, finish()
// (punch/shake zoom, flashes, freeze grey, grey ramps, grade, card grain) and its transition edges (transitions.mjs). Frames are asked for
// in order, 0 ..< picture.frames; nothing is decided here that the plan has not decided.

let W = Reel.width, H = Reel.height, FPS = Double(Reel.fps)
/// The time of frame m as ffmpeg evaluates it (pts * av_q2d(1/30)).
@inline(__always) func tOf(_ m: Int) -> Double { Double(m) * (1.0 / 30.0) }
/// JavaScript toFixed(k) back to a number (what the engine writes into its filter strings).
func fixed(_ x: Double, _ k: Int) -> Double { Double(String(format: "%.\(k)f", x)) ?? x }

/// fps=30 after a setpts: for output m, the last input frame whose new pts is <= first pts + m. Sequential.
struct Retime {
    let pts: (Int) -> Int
    let limit: Int?
    private var j = 0
    init(limit: Int? = nil, pts: @escaping (Int) -> Int) { self.pts = pts; self.limit = limit }
    mutating func index(_ m: Int) -> Int {
        let target = pts(0) + m
        while (limit.map { j + 1 < $0 } ?? true), pts(j + 1) <= target { j += 1 }
        return j
    }
}

/// warpOf: freeze holds the frame at `a` for `hold` s, slowmo plays on at half speed (setpts truncates to the 1/30 time base).
func warpRetime(_ w: PictureWarp?, limit: Int? = nil) -> Retime? {
    guard let w else { return nil }
    let tb = 1.0 / 30.0
    return Retime(limit: limit) { j in
        let T = Double(j) * tb
        let v = w.kind == "freeze" ? (T < w.a ? T : T + w.hold) : (T < w.a ? T : w.a + (T - w.a) * 2)
        let d = v / tb
        return d.isFinite ? Int(d) : Int.max / 4
    }
}

// MARK: - Layout

enum Layout {
    /// render.mjs layout(): fill (cover and crop), wide (blurred ground, the picture widened and cropped), whole (blurred ground, the
    /// picture fitted). `ow x oh` 1080 x 1920 for clips, 2160 x 3840 for a photo's comp.
    static func apply(_ s: Pic, _ l: PictureLayout?, chroma: (Int, Int) = Chroma.layout) -> Pic {
        let ow = l?.out.first ?? W, oh = l?.out.last ?? H
        let fit = l?.fit ?? "fill"
        if fit == "fill" { return cover(s, ow, oh, chroma: chroma) }
        let bw = l?.bg?.first ?? (jsRound(Double(ow) / 20) * 2), bh = l?.bg?.last ?? (jsRound(Double(oh) / 20) * 2)
        let small = cover(s, bw, bh, chroma: chroma)
        Ops.gblur(small, sigma: 5)
        let bg = Pic(ow, oh)
        SWS.scale(small, to: bg, chroma: chroma)
        Ops.eqPlane(bg.y, contrast: 1, brightness: -0.1, gamma: 1)
        let fg: Pic
        if fit == "wide" {
            let fw = jsRound(Double(ow) * (l?.widen ?? 1.3) / 2) * 2, fh = avRescale(fw, s.h, s.w * 2) * 2
            let big = Pic(fw, fh)
            SWS.scale(s, to: big, chroma: chroma)
            fg = Pic(ow, fh)
            let x = FFSize.centre(fw, ow)
            for i in 0..<3 { let sp = big.plane(i), dp = fg.plane(i); sp.crop(i == 0 ? x : x / 2, 0, dp.w, dp.h).copy(to: dp) }
        } else {
            let (fw, fh) = FFSize.fit(s.w, s.h, ow, oh, by: 2)
            fg = Pic(fw, fh)
            SWS.scale(s, to: fg, chroma: chroma)
        }
        // overlay=(W-w)/2:(H-h)/2: truncated, then even
        let x = Int(Double(ow - fg.w) / 2) & ~1, y = Int(Double(oh - fg.h) / 2) & ~1
        for i in 0..<3 {
            let sp = fg.plane(i), dp = bg.plane(i), k = i == 0 ? 1 : 2
            sp.copy(to: dp.crop(x / k, y / k, min(sp.w, dp.w - x / k), min(sp.h, dp.h - y / k)))
        }
        return bg
    }

    /// scale=ow:oh:force_original_aspect_ratio=increase,crop=ow:oh
    static func cover(_ s: Pic, _ ow: Int, _ oh: Int, chroma: (Int, Int)) -> Pic {
        let (cw, ch) = FFSize.cover(s.w, s.h, ow, oh)
        let big: Pic
        if cw == s.w && ch == s.h { big = s } else { big = Pic(cw, ch); SWS.scale(s, to: big, chroma: chroma) }
        if cw == ow && ch == oh { return big }
        let o = Pic(ow, oh), x = FFSize.centre(cw, ow), y = FFSize.centre(ch, oh)
        for i in 0..<3 { let k = i == 0 ? 1 : 2; big.plane(i).crop(x / k, y / k, o.plane(i).w, o.plane(i).h).copy(to: o.plane(i)) }
        return o
    }

    /// render.mjs BLUR (a card's ground, a grade's blur): a tenth of the size, gaussian sigma 3, back up, darkened to 45 %.
    static func blurGround(_ s: Pic) -> Pic {
        let small = cover(s, 108, 192, chroma: Chroma.layout)
        let g = small === s ? s.clone() : small
        Ops.gblur(g, sigma: 3)
        let o = Pic(W, H)
        SWS.scale(g, to: o, chroma: Chroma.layout)
        Ops.eq(o, contrast: 0.45, brightness: -0.275, saturation: 0.45)
        return o
    }
}

// MARK: - zoompan

/// vf_zoompan for one output frame: zoom clipped to 1..10, the window `iw/zoom x ih/zoom` (truncated) at x, y (clipped, truncated, even),
/// swscale bicubic to 1080 x 1920 (a fresh scaler with no chroma siting: centre).
func zoompan(_ s: Pic, zoom z: Double, x xf: (Double) -> Double, y yf: (Double) -> Double) -> Pic {
    let zoom = min(10, max(1, z))
    let w = Int(Double(s.w) * (1.0 / zoom)), h = Int(Double(s.h) * (1.0 / zoom))
    var x = Int(min(max(xf(zoom), 0), Double(max(s.w - w, 0))))
    var y = Int(min(max(yf(zoom), 0), Double(max(s.h - h, 0))))
    x &= ~1; y &= ~1
    let o = Pic(W, H)
    SWS.scale(s, x: x, y: y, w: w, h: h, to: o, chroma: Chroma.zoompan)
    return o
}

// MARK: - A shot

final class ShotChain {
    let index: Int
    let shot: Shot
    let pic: Picture
    let frames: Int
    private let look: Look
    private let grade: Grade?
    private var produce: (Int) throws -> Pic = { _ in Pic(W, H) }
    private var retime: Retime?
    private var noise: Ops.Noise?
    private var gradeNoise: Ops.Noise?
    private var edges: [(ShotEdge, LeakFrames?)] = []

    init(index: Int, plan: RenderPlan, job: RenderJob, stills: StillCache, cardImage: CGImage?) async throws {
        self.index = index
        shot = plan.tl.shots[index]
        pic = plan.pictures[index]
        frames = pic.frames
        look = job.look
        grade = plan.grades.indices.contains(index) ? plan.grades[index] : nil
        retime = warpRetime(pic.warp)
        switch pic.kind {
        case "photo": try await setupPhoto(job: job, stills: stills)
        case "card": try await setupCard(plan: plan, job: job, stills: stills, image: cardImage)
        default: try await setupVideo(job: job)
        }
        if pic.kind == "card", let g = pic.grain, g > 0 { noise = Ops.Noise(strength: Int(g)) }
        for e in shot.edges ?? [] {
            var leak: LeakFrames?
            if e.kind == "leak", let l = e.leak { leak = try await LeakFrames(e, url: job.url(l.file)) }
            edges.append((e, leak))
        }
        if let f = grade?.filter, let s = f.firstMatch(of: #/noise=alls=(\d+)/#).flatMap({ Int($0.1) }) { gradeNoise = Ops.Noise(strength: s) }
    }

    // MARK: sources

    /// A clip's (or a card ground's) 30-a-second frames after the cut.
    static func clipFrames(_ s: Shot, job: RenderJob) async throws -> (Frames30, cut: Bool) {
        guard let src = try job.pieces.source(for: s) else { throw ReelError.failed("shot without footage") }
        switch src {
        case .media(let url):
            let v = try await VideoFrames(url: url, start: 0, take: nil)
            return (Frames30(v, cut: false), false)
        case .virtual(let d, _):
            let v = try await VideoFrames(url: job.url(d.source), start: fixed(d.start, 3), take: d.take.map { fixed($0, 3) }, toneMap: d.toneMap || (s.hdr ?? false))
            return (Frames30(v, cut: true, mosaics: d.mosaics ?? []), true)
        }
    }

    private func setupVideo(job: RenderJob) async throws {
        let (src, _) = try await ShotChain.clipFrames(shot, job: job)
        var laid: (j: Int, pic: Pic)?
        let layout = pic.layout
        produce = { [unowned self] m in
            let j = self.retime.map { var r = $0; let k = r.index(m); self.retime = r; return k } ?? m
            if let l = laid, l.j == j { return l.pic }
            guard let f = src.frame(j) else { throw ReelError.failed("shot \(self.index): no frames") }
            let o = Layout.apply(f, layout)
            laid = (j, o)
            return o
        }
    }

    private func setupPhoto(job: RenderJob, stills: StillCache) async throws {
        let comp = try stills.comp(for: shot, layout: pic.layout, job: job)
        let zf = pic.zoom?.from ?? 1, zt = pic.zoom?.to ?? 1, zb = pic.zoom?.by ?? 0
        let n = Double(frames)
        produce = { [unowned self] m in
            let on = self.retime.map { var r = $0; let k = r.index(m); self.retime = r; return min(k, self.frames - 1) } ?? m
            let o = Double(on)
            // `${(1+zm).toFixed(4)}-${zm}*on/${frames}` or `1+${zm}*on/${frames}`
            let zoom = zf > zt ? zf - zb * o / n : zf + zb * o / n
            return zoompan(comp, zoom: zoom, x: { Double(comp.w) / 2 - (Double(comp.w) / $0 / 2) }, y: { Double(comp.h) / 2 - (Double(comp.h) / $0 / 2) })
        }
    }

    private func setupCard(plan: RenderPlan, job: RenderJob, stills: StillCache, image: CGImage?) async throws {
        var ground: ((Int) throws -> Pic)?
        if let u = pic.under, plan.tl.shots.indices.contains(u.shot) {
            let us = plan.tl.shots[u.shot]
            if us.kind == "video" {
                let (src, cut) = try await ShotChain.clipFrames(us, job: job)
                let slow = u.slow ?? 2
                // setpts=slow*PTS,fps=30: a cut chain's PTS are 1/30 ticks (truncated); a piece's own times are rounded by fps
                var rt = Retime { j in cut ? Int(slow * Double(j)) : jsRound(slow * Double(j)) }
                var cache: (j: Int, pic: Pic)?
                ground = { m in
                    let j = rt.index(m)
                    if let c = cache, c.j == j { return c.pic }
                    guard let f = src.frame(j) else { throw ReelError.failed("card \(self.index): no ground frames") }
                    let o = Layout.blurGround(f)
                    cache = (j, o)
                    return o
                }
            } else if us.piece != nil || us.src != nil {
                let still = try stills.piece(for: us, job: job)
                let g = Layout.blurGround(Stills.to709tv(still))
                ground = { _ in g }
            }
        }
        var drawn: Pic?
        if let image {
            drawn = Ops.yuva(image) // BT.709 limited, straight alpha; without a ground its colour is used as it is (format=yuv420p)
        }
        let flatDrawn = drawn
        produce = { [unowned self] m in
            let k = self.retime.map { var r = $0; let k = r.index(m); self.retime = r; return k } ?? m
            let o: Pic
            if let ground { o = try ground(k).clone() } else { o = Pic(W, H); o.fill(y: 16) }
            if let d = flatDrawn {
                if ground != nil { Ops.overlay(d, on: o, x: 0, y: 0) } else { o.copy(from: d) }
            }
            return o
        }
    }

    // MARK: per frame

    func frame(_ m: Int) throws -> Pic {
        var p = try produce(m)
        p = finish(p, m)
        for (e, leak) in edges {
            let a = e.side == "in" ? 0 : frames - e.n
            if m >= a && m < a + e.n { p = Edges.apply(e, to: p, k: m - a, leak: leak) }
        }
        return p
    }

    /// finish(): motion (zoompan d=1), flashes, freeze grey, grey ramps, grade, card grain. Works on a copy when it changes anything.
    private func finish(_ src: Pic, _ m: Int) -> Pic {
        var p = src
        var owned = false
        func mine() { if !owned { p = p.clone(); owned = true } }
        let t = tOf(m)
        if let mo = pic.motion, !(mo.punches.isEmpty && mo.shakes.isEmpty) {
            let at = { (a: Double) in fixed(max(0, a), 3) }
            let ease = { (e: PictureMotion.Punch) -> Double in
                e.hard ? (t >= at(e.at) ? 1 : 0) : 1 - pow(1 - min(1, max(0, (t - at(e.at)) / 0.16)), 3)
            }
            let env = { (a: Double) -> Double in min(1, max(0, 1 - (t - at(a)) / 0.45)) * (t >= at(a) ? 1 : 0) }
            var z = 1.0
            for e in mo.punches { z += e.zoom * ease(e) }
            for s in mo.shakes { z += 0.06 * env(s) }
            let pull = mo.punches.isEmpty ? 0 : min(1, mo.punches.reduce(0) { $0 + ease($1) })
            let shake = mo.shakes.reduce(0) { $0 + env($1) }
            let ax = fixed(mo.aim[0] - 0.5, 3), ay = fixed(mo.aim[1] - 0.5, 3)
            let iw = Double(p.w), ih = Double(p.h)
            if z != 1 || shake != 0 {
                p = zoompan(p, zoom: z,
                            x: { zz in max(0, min(iw - iw / zz, (0.5 + ax * pull) * iw - iw / zz / 2 + iw * 0.022 * shake * sin(t * 71))) },
                            y: { zz in max(0, min(ih - ih / zz, (0.5 + ay * pull) * ih - ih / zz / 2 + ih * 0.012 * shake * cos(t * 53))) })
                owned = true
            }
        }
        if let fl = pic.flashes, !fl.isEmpty {
            let e = min(1, fl.reduce(0.0) { acc, a in let a = fixed(max(0, a), 3); return acc + (t >= a ? pow(min(1, max(0, 1 - (t - a) / 0.3)), 2) : 0) })
            if e > 0 { mine(); Ops.eq(p, brightness: 0.85 * e, saturation: 1 - e) }
        }
        if let g = pic.freezeGrey, t >= g.from, t <= fixed(g.to, 3) { mine(); Ops.grey(p) }
        for g in pic.grey ?? [] {
            let a = fixed(max(0, g.at), 3)
            guard t >= a else { continue }
            let d = fixed(g.frames / 30, 4)
            let r = d > 0 ? 1 - pow(1 - min(1, max(0, (t - a) / d)), 4) : 1
            mine(); Ops.eq(p, saturation: 1 - g.amount * r)
        }
        if let g = grade {
            mine()
            if g.saturation != nil || g.contrast != nil || g.brightness != nil || g.gamma != nil {
                Ops.eq(p, contrast: g.contrast ?? 1, brightness: g.brightness ?? 0, saturation: g.saturation ?? 1, gamma: g.gamma ?? 1)
            }
            if let v = g.vignette, v != .bool(false), v != .null { Grade709.vignette(p, angle: Grade709.angle(v)) }
            if let b = g.bars, b > 0 { Grade709.bars(p, Int(b)) }
            if let f = g.filter { Grade709.filter(f, p, noise: gradeNoise) }
            if let b = g.blur, b != .bool(false), b != .null { p = Layout.blurGround(p) }
        }
        if let n = noise { mine(); n.apply(p) }
        return p
    }
}

// MARK: - Stills and comps

/// Photo pieces and their 2160 x 3840 comps (render.mjs drawAndRun step 1), made once per shot.
final class StillCache {
    private var pieces: [String: Pic] = [:]

    /// The photo's piece as yuvj420p: a real piece file, or a descriptor's source decoded at the piece's size.
    func piece(for s: Shot, job: RenderJob) throws -> Pic {
        let key = s.piece ?? s.src ?? ""
        if let p = pieces[key] { return p }
        var p: Pic
        switch try job.pieces.source(for: s) {
        case .virtual(let d, _):
            p = try Stills.load(job.url(d.source), width: d.width, height: d.height)
            for r in d.blur ?? [] { Stills.blurRect(p, r) }
        case .media(let url):
            p = try Stills.load(url)
        case nil:
            guard let src = s.src else { throw ReelError.failed("photo without a picture") }
            p = try Stills.load(job.url(src), width: s.w, height: s.h)
        }
        pieces[key] = p
        return p
    }

    /// layout('[0:v]', 's', w, h, 2W, 2H) on the piece (in its own JPEG range, as ffmpeg does it), then scale=out_color_matrix=bt709:out_range=tv.
    func comp(for s: Shot, layout: PictureLayout?, job: RenderJob) throws -> Pic {
        let p = try piece(for: s, job: job)
        return Stills.to709tv(Layout.apply(p, layout, chroma: (128, 128)))
    }
}

extension Stills {
    /// blurOf: gblur sigma 40, 3 steps, on a crop of the piece, laid back.
    static func blurRect(_ p: Pic, _ r: Box) {
        let f = { (v: Double) in fixed(max(0, min(1, v)), 4) }
        let w = Int(Double(p.w) * f(r.w)), h = Int(Double(p.h) * f(r.h))
        let x = Int(Double(p.w) * f(r.x)) & ~1, y = Int(Double(p.h) * f(r.y)) & ~1
        guard w > 1, h > 1 else { return }
        let c = Pic(w, h)
        for i in 0..<3 { let k = i == 0 ? 1 : 2; p.plane(i).crop(x / k, y / k, c.plane(i).w, c.plane(i).h).copy(to: c.plane(i)) }
        Ops.gblur(c, sigma: 40, steps: 3)
        for i in 0..<3 { let k = i == 0 ? 1 : 2; c.plane(i).copy(to: p.plane(i).crop(x / k, y / k, c.plane(i).w, c.plane(i).h)) }
    }
}
