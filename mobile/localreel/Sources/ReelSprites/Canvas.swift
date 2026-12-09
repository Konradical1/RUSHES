import Accelerate
import CoreGraphics
import CoreText
import Foundation
import ImageIO
import ReelCore

// A recorded canvas drawing (js/shims/canvas.mjs drawList: what lib/text.mjs and lib/dress.mjs drew with Skia) drawn again with Core Graphics
// and Core Text, canvas semantics: top-left origin, px, premultiplied RGBA8, every op with its own transform `m` and state, shadows under
// the shape, motion blur as the average of its copies. The constants below were fitted to the engine's PNGs (Tests/ReelSpritesTests).

/// Fitted to Skia's frames: change only with the golden comparison's numbers (GoldenSpriteTests).
enum Knobs {
    /// shadowBlur -> Gaussian sigma: Skia blurs a little wider than the canvas rule (blur / 2); 0.51 fits its shadows of blur 8, 10 and 20.
    static let sigmaPerBlur: CGFloat = 0.51
    /// imageSmoothingQuality 'low' (the default: every caption and dress move; bilinear beat the others on the goldens) and 'high'
    /// (speaker pictures; no golden has one).
    static let smoothLow = CGInterpolationQuality.low
    static let smoothHigh = CGInterpolationQuality.high
}

/// A premultiplied RGBA8 bitmap, top-left origin (the context's CTM is flipped once at birth).
final class Bitmap {
    static let space = CGColorSpace(name: CGColorSpace.sRGB)!
    let w: Int, h: Int, ctx: CGContext
    init(_ w: Int, _ h: Int) {
        self.w = max(1, w); self.h = max(1, h)
        ctx = CGContext(data: nil, width: self.w, height: self.h, bitsPerComponent: 8, bytesPerRow: self.w * 4, space: Self.space,
                        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue)!
        ctx.translateBy(x: 0, y: CGFloat(self.h)); ctx.scaleBy(x: 1, y: -1)
        ctx.setAllowsFontSmoothing(false); ctx.setShouldSmoothFonts(false)
        ctx.setAllowsFontSubpixelQuantization(false); ctx.setShouldSubpixelQuantizeFonts(false)
    }
    var bytes: UnsafeMutablePointer<UInt8> { ctx.data!.assumingMemoryBound(to: UInt8.self) }
    var count: Int { w * h * 4 }
    /// Take it only when drawing is done (the image shares the bitmap's memory until the context draws again).
    func image() -> CGImage { ctx.makeImage()! }
}

/// Draws `img` upright into `r` (canvas coordinates) whatever the context's flip.
func put(_ img: CGImage, in r: CGRect, on ctx: CGContext) {
    ctx.saveGState(); ctx.translateBy(x: r.minX, y: r.maxY); ctx.scaleBy(x: 1, y: -1)
    ctx.draw(img, in: CGRect(x: 0, y: 0, width: r.width, height: r.height))
    ctx.restoreGState()
}

// MARK: - Colours and paints

struct RGBA: Equatable {
    var r: CGFloat, g: CGFloat, b: CGFloat, a: CGFloat
    var cg: CGColor { CGColor(colorSpace: Bitmap.space, components: [r, g, b, a])! }

    private static let named: [String: UInt32] = ["black": 0x000000, "white": 0xffffff, "red": 0xff0000, "green": 0x008000, "blue": 0x0000ff,
        "yellow": 0xffff00, "orange": 0xffa500, "gray": 0x808080, "grey": 0x808080, "gold": 0xffd700, "silver": 0xc0c0c0, "purple": 0x800080,
        "pink": 0xffc0cb, "cyan": 0x00ffff, "magenta": 0xff00ff, "lime": 0x00ff00, "navy": 0x000080, "maroon": 0x800000, "teal": 0x008080]

    /// A CSS colour as the engine writes them: #rgb[a], #rrggbb[aa], rgb[a](), hsl[a](), a few names, transparent.
    static func css(_ str: String) -> RGBA? {
        let s = str.trimmingCharacters(in: .whitespaces).lowercased()
        if s == "transparent" { return RGBA(r: 0, g: 0, b: 0, a: 0) }
        if let v = named[s] { return RGBA(r: CGFloat(v >> 16 & 255) / 255, g: CGFloat(v >> 8 & 255) / 255, b: CGFloat(v & 255) / 255, a: 1) }
        if s.hasPrefix("#") {
            var hex = Array(s.dropFirst())
            if hex.count == 3 || hex.count == 4 { hex = hex.flatMap { [$0, $0] } }
            guard hex.count == 6 || hex.count == 8, let v = UInt64(String(hex), radix: 16) else { return nil }
            let c = hex.count == 6 ? v << 8 | 0xff : v
            return RGBA(r: CGFloat(c >> 24 & 255) / 255, g: CGFloat(c >> 16 & 255) / 255, b: CGFloat(c >> 8 & 255) / 255, a: CGFloat(c & 255) / 255)
        }
        guard let open = s.firstIndex(of: "("), s.hasSuffix(")") else { return nil }
        let fn = s[..<open], parts = s[s.index(after: open)..<s.index(before: s.endIndex)]
            .split(whereSeparator: { $0 == "," || $0 == " " || $0 == "/" }).map(String.init)
        func num(_ i: Int, _ scale: CGFloat) -> CGFloat? {
            guard i < parts.count else { return nil }
            let p = parts[i]
            return p.hasSuffix("%") ? Double(p.dropLast()).map { CGFloat($0) / 100 * scale } : Double(p.replacingOccurrences(of: "deg", with: "")).map { CGFloat($0) }
        }
        let alpha = min(1, max(0, num(3, 1) ?? 1))
        if fn.hasPrefix("rgb"), let r = num(0, 255), let g = num(1, 255), let b = num(2, 255) {
            return RGBA(r: min(255, max(0, r)) / 255, g: min(255, max(0, g)) / 255, b: min(255, max(0, b)) / 255, a: alpha)
        }
        if fn.hasPrefix("hsl"), let h = num(0, 360), let sat = num(1, 1), let l = num(2, 1) {
            let f = { (n: CGFloat) -> CGFloat in
                let k = (n + h / 30).truncatingRemainder(dividingBy: 12), a = sat * min(l, 1 - l)
                return l - a * max(-1, min(k - 3, 9 - k, 1))
            }
            return RGBA(r: f(0), g: f(8), b: f(4), a: alpha)
        }
        return nil
    }
}

/// fillStyle / strokeStyle: a colour or a gradient `{gradient: {kind, args, stops}}`.
enum Paint {
    case color(RGBA)
    case linear(CGGradient, CGPoint, CGPoint)
    case radial(CGGradient, CGPoint, CGFloat, CGPoint, CGFloat)

    init?(_ v: JSONValue?) {
        if let s = v?.string { guard let c = RGBA.css(s) else { Log.warn("canvas: colour \(s) not understood"); return nil }; self = .color(c); return }
        guard let g = v?["gradient"], let kind = g["kind"]?.string else { return nil }
        let a = (g["args"]?.array ?? []).map { CGFloat($0.double ?? 0) }
        let stops = (g["stops"]?.array ?? []).compactMap { s -> (CGFloat, RGBA)? in
            guard let o = s[0]?.double, let c = s[1]?.string.flatMap(RGBA.css) else { return nil }
            return (CGFloat(o), c)
        }
        guard !stops.isEmpty, let grad = CGGradient(colorsSpace: Bitmap.space, colors: stops.map(\.1.cg) as CFArray, locations: stops.map(\.0)) else { return nil }
        if kind == "linear", a.count >= 4 { self = .linear(grad, CGPoint(x: a[0], y: a[1]), CGPoint(x: a[2], y: a[3])); return }
        if kind == "radial", a.count >= 6 { self = .radial(grad, CGPoint(x: a[0], y: a[1]), a[2], CGPoint(x: a[3], y: a[4]), a[5]); return }
        Log.warn("canvas: \(kind) paint not drawn") // ponytail: patterns (createPattern) are unused by recap/roast; draw one when a genre needs it
        return nil
    }

    /// Fills the context's current path (or clip area) with this paint.
    func fill(_ ctx: CGContext, rule: CGPathFillRule) {
        switch self {
        case .color(let c): ctx.setFillColor(c.cg); ctx.fillPath(using: rule)
        case .linear(let g, let p0, let p1): ctx.clip(using: rule); ctx.drawLinearGradient(g, start: p0, end: p1, options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
        case .radial(let g, let c0, let r0, let c1, let r1):
            ctx.clip(using: rule); ctx.drawRadialGradient(g, startCenter: c0, startRadius: r0, endCenter: c1, endRadius: r1, options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
        }
    }
}

// MARK: - One op's state (canvas.mjs records the transform and every state key that is not the default)

struct State {
    var m = CGAffineTransform.identity, alpha: CGFloat = 1
    var font = "10px sans-serif", fill: JSONValue = "#000000", stroke: JSONValue = "#000000"
    var lineWidth: CGFloat = 1, join = CGLineJoin.miter, align = "start", baseline = "alphabetic", spacing: CGFloat = 0
    var shadow: (color: RGBA, blur: CGFloat, dx: CGFloat, dy: CGFloat)?
    var smoothing = Knobs.smoothLow

    init(_ op: DrawOp) {
        if let t = op.m, t.count == 6 { m = CGAffineTransform(a: t[0], b: t[1], c: t[2], d: t[3], tx: t[4], ty: t[5]) }
        alpha = CGFloat(min(1, max(0, op.globalAlpha ?? 1)))
        font = op.font ?? font
        fill = op.fillStyle ?? fill
        let x = op.extra
        stroke = x["strokeStyle"] ?? stroke
        if let w = x["lineWidth"]?.double, w > 0 { lineWidth = CGFloat(w) }
        join = ["round": .round, "bevel": .bevel][x["lineJoin"]?.string ?? ""] ?? .miter
        align = x["textAlign"]?.string ?? align
        baseline = x["textBaseline"]?.string ?? baseline
        if let s = x["letterSpacing"]?.string {
            let v = CGFloat(Double(s.prefix { "-+.0123456789".contains($0) }) ?? 0)
            spacing = s.hasSuffix("em") ? v * CGFloat(Fonts.parse(font).size) : v
        }
        if let c = x["shadowColor"]?.string.flatMap(RGBA.css), c.a > 0 {
            let blur = CGFloat(x["shadowBlur"]?.double ?? 0), dx = CGFloat(x["shadowOffsetX"]?.double ?? 0), dy = CGFloat(x["shadowOffsetY"]?.double ?? 0)
            if blur > 0 || dx != 0 || dy != 0 { shadow = (c, blur, dx, dy) }
        }
        if x["imageSmoothingQuality"]?.string == "high" { smoothing = Knobs.smoothHigh }
    }
}

// MARK: - Text: glyph outlines from Core Text, drawn the way Skia's glyph cache draws them

struct TextShape {
    /// Outline glyphs and their origins (canvas user space, on the baseline, before a maxWidth squeeze).
    var glyphs: [(font: CTFont, glyph: CGGlyph, at: CGPoint)] = []
    /// Colour glyphs (emoji) have no outline: drawn by Core Text on fill, left out of a stroke.
    var color: [(font: CTFont, glyphs: [CGGlyph], positions: [CGPoint])] = []
    var origin = CGPoint.zero, squeeze = CGAffineTransform.identity, size: CGFloat = 10

    init(_ str: String, x: CGFloat, y: CGFloat, maxWidth: CGFloat?, _ st: State) {
        let css = Fonts.parse(st.font), spaced = st.spacing != 0
        let font = Fonts.font(css.family, size: css.size, weight: css.weight, italic: css.italic, spaced: spaced)
        size = CGFloat(css.size)
        var attrs: [CFString: Any] = [kCTFontAttributeName: font]
        if spaced { attrs[kCTKernAttributeName] = st.spacing; attrs[kCTLigatureAttributeName] = 0 }
        let line = CTLineCreateWithAttributedString(CFAttributedStringCreate(nil, str as CFString, attrs as CFDictionary))
        let width = CGFloat(CTLineGetTypographicBounds(line, nil, nil, nil)), asc = CTFontGetAscent(font), desc = CTFontGetDescent(font)
        let ox: CGFloat = switch st.align { case "center": x - width / 2; case "right", "end": x - width; default: x }
        // Skia (@napi-rs/canvas) puts the em box (size px tall) across the baseline in the ratio of OS/2's typo ascender to descender;
        // 'hanging' is 0.8 of the ascent, 'ideographic' the descent (measured with its measureText on 6 faces, to 0.01 px).
        let top = size * Self.emTop(font)
        let by: CGFloat = switch st.baseline {
        case "middle": y + top - size / 2
        case "top": y + top
        case "bottom": y - (size - top)
        case "hanging": y + 0.8 * asc
        case "ideographic": y - desc
        default: y
        }
        origin = CGPoint(x: ox, y: by)
        if let mw = maxWidth, mw > 0, width > mw { squeeze = CGAffineTransform(translationX: x, y: 0).scaledBy(x: mw / width, y: 1).translatedBy(x: -x, y: 0) }
        for run in (CTLineGetGlyphRuns(line) as? [CTRun]) ?? [] {
            let n = CTRunGetGlyphCount(run)
            guard n > 0 else { continue }
            let runFont = (CTRunGetAttributes(run) as NSDictionary)[kCTFontAttributeName] as! CTFont
            var gs = [CGGlyph](repeating: 0, count: n), pos = [CGPoint](repeating: .zero, count: n)
            CTRunGetGlyphs(run, CFRange(location: 0, length: n), &gs)
            CTRunGetPositions(run, CFRange(location: 0, length: n), &pos)
            if CTFontGetSymbolicTraits(runFont).contains(.traitColorGlyphs) { color.append((runFont, gs, pos)); continue }
            for (g, p) in zip(gs, pos) { glyphs.append((runFont, g, CGPoint(x: ox + p.x, y: by - p.y))) }
        }
    }

    /// The outlines in device pixels under the op's transform `m`. `snap`: each glyph's origin rounded as Skia's glyph cache places a
    /// glyph, to a quarter pixel across and a whole pixel down (measured with @napi-rs/canvas: x 0.125 -> 0.25, y 0.5 -> 1).
    func path(_ m: CGAffineTransform, snap: Bool) -> CGPath {
        let p = CGMutablePath(), lin = CGAffineTransform(a: m.a, b: m.b, c: m.c, d: m.d, tx: 0, ty: 0)
        let shape = CGAffineTransform(scaleX: 1, y: -1).concatenating(CGAffineTransform(a: squeeze.a, b: 0, c: 0, d: 1, tx: 0, ty: 0)).concatenating(lin)
        for g in glyphs {
            var o = g.at.applying(squeeze).applying(m)
            if snap { o = CGPoint(x: (o.x * 4 + 0.5).rounded(.down) / 4, y: (o.y + 0.5).rounded(.down)) }
            var t = shape.concatenating(CGAffineTransform(translationX: o.x, y: o.y))
            if let gp = CTFontCreatePathForGlyph(g.font, g.glyph, &t) { p.addPath(gp) }
        }
        return p
    }

    /// The share of the em box above the baseline: OS/2 sTypoAscender / (sTypoAscender - sTypoDescender), else hhea's.
    static func emTop(_ font: CTFont) -> CGFloat {
        if let os2 = CTFontCopyTable(font, CTFontTableTag(kCTFontTableOS2), []) as Data?, os2.count >= 72 {
            let i16 = { (o: Int) in CGFloat(Int16(bitPattern: UInt16(os2[os2.startIndex + o]) << 8 | UInt16(os2[os2.startIndex + o + 1]))) }
            let a = i16(68), d = i16(70)
            if a - d > 0 { return a / (a - d) }
        }
        let a = CTFontGetAscent(font), d = CTFontGetDescent(font)
        return a + d > 0 ? a / (a + d) : 0.8
    }

    func drawColor(_ ctx: CGContext) {
        for r in color {
            ctx.saveGState()
            ctx.concatenate(squeeze); ctx.translateBy(x: origin.x, y: origin.y); ctx.scaleBy(x: 1, y: -1); ctx.textMatrix = .identity
            CTFontDrawGlyphs(r.font, r.glyphs, r.positions, r.glyphs.count, ctx)
            ctx.restoreGState()
        }
    }
}

// MARK: - Skia's glyph masks: coverage through SkMaskGamma's preblend table

/// Skia draws canvas text (fill and stroke, up to 256 px) from glyph masks whose coverage goes through a table picked by the paint's
/// luminance (SkMaskGamma: contrast 0.5, sRGB, 3 bits of luminance; a gradient counts as grey 0x7F807F): white text comes out bolder,
/// black text thinner. Fitted with @napi-rs/canvas on stem edges: white at coverage 0.5 gives 187.7 (table 187), grey 143.8 (143), black 90.9 (90).
enum Preblend {
    static let tables: [[UInt8]] = (0..<8).map(build)
    static let identity: [UInt8] = (0..<256).map { UInt8($0) }

    static func table(_ paint: Paint) -> [UInt8] {
        guard case .color(let c) = paint else { return tables[((127 * 54 + 128 * 183 + 127 * 19) >> 8) >> 5] }
        let v = { (x: CGFloat) in Int((min(1, max(0, x)) * 255).rounded()) }
        return tables[((v(c.r) * 54 + v(c.g) * 183 + v(c.b) * 19) >> 8) >> 5]
    }

    /// SkTMaskGamma_build_correcting_lut for luminance level `level` of 8.
    static func build(_ level: Int) -> [UInt8] {
        func lin(_ v: Float) -> Float { v <= 0.04045 ? v / 12.92 : powf((v + 0.055) / 1.055, 2.4) }
        func enc(_ v: Float) -> Float { v <= 0.0031308 ? v * 12.92 : 1.055 * powf(v, 1 / 2.4) - 0.055 }
        let src = Float((level << 5) | (level << 2) | (level >> 1)) / 255, dst = 1 - src, linSrc = lin(src), linDst = lin(dst), contrast = 0.5 * linDst
        return (0..<256).map { i in
            let raw = Float(i) / 255, srca = raw + (1 - raw) * contrast * raw
            let v = abs(src - dst) < 1 / 256 ? srca : (enc(linSrc * srca + (1 - srca) * linDst) - dst) / (src - dst)
            return UInt8(min(255, max(0, (255 * v + 0.5).rounded(.down))))
        }
    }

    /// The coverage of `path` (device pixels, top-left origin) filled or stroked, through `table`, as a DeviceGray mask image.
    static func mask(_ path: CGPath, w: Int, h: Int, stroke: CGFloat?, join: CGLineJoin, table: [UInt8]) -> CGImage {
        let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)!
        ctx.translateBy(x: 0, y: CGFloat(h)); ctx.scaleBy(x: 1, y: -1)
        ctx.addPath(path)
        if let lw = stroke {
            ctx.setLineWidth(lw); ctx.setLineJoin(join); ctx.setLineCap(.butt); ctx.setMiterLimit(10); ctx.setStrokeColor(gray: 1, alpha: 1); ctx.strokePath()
        } else { ctx.setFillColor(gray: 1, alpha: 1); ctx.fillPath() }
        let b = ctx.data!.assumingMemoryBound(to: UInt8.self)
        for i in 0..<(w * h) where b[i] != 0 { b[i] = table[Int(b[i])] }
        return ctx.makeImage()!
    }

    /// Paints `paint` through a device mask on a context whose CTM is the canvas flip then `m`.
    static func paint(_ paint: Paint, through mask: CGImage, on ctx: CGContext, m: CGAffineTransform, w: Int, h: Int) {
        guard m.a * m.d - m.b * m.c != 0 else { return }
        ctx.saveGState()
        ctx.concatenate(m.inverted())                                          // canvas pixels, y down
        ctx.translateBy(x: 0, y: CGFloat(h)); ctx.scaleBy(x: 1, y: -1)         // Core Graphics' own, y up: the mask lands upright
        ctx.clip(to: CGRect(x: 0, y: 0, width: w, height: h), mask: mask)
        ctx.translateBy(x: 0, y: CGFloat(h)); ctx.scaleBy(x: 1, y: -1)
        ctx.concatenate(m)                                                     // back in user space for a gradient's points
        ctx.addRect(CGRect(x: 0, y: 0, width: w, height: h).applying(m.inverted()))
        paint.fill(ctx, rule: .winding)
        ctx.restoreGState()
    }
}

// MARK: - Shadows (canvas: the shape's alpha, blurred, in shadowColor, offset in canvas pixels, drawn under the shape)

enum Shadow {
    /// The shadow of a drawn layer: its alpha blurred (sigma), coloured. Returns the image and where its top left goes before the offset.
    static func of(_ layer: Bitmap, color: RGBA, sigma: CGFloat) -> (image: CGImage, at: CGPoint)? {
        let r = sigma > 0 ? Int((3 * sigma).rounded(.up)) : 0, W = layer.w + 2 * r, H = layer.h + 2 * r
        var a = [Float](repeating: 0, count: W * H)
        let src = layer.bytes
        var any = false
        for y in 0..<layer.h { for x in 0..<layer.w { let v = src[(y * layer.w + x) * 4 + 3]; if v != 0 { a[(y + r) * W + x + r] = Float(v) / 255; any = true } } }
        guard any else { return nil }
        if r > 0 {
            let k = (-r...r).map { i in Float(exp(-Double(i * i) / (2 * Double(sigma * sigma)))) }, sum = k.reduce(0, +), kernel = k.map { $0 / sum }
            var tmp = [Float](repeating: 0, count: W * H)
            a.withUnsafeMutableBytes { ab in tmp.withUnsafeMutableBytes { tb in
                var s = vImage_Buffer(data: ab.baseAddress, height: vImagePixelCount(H), width: vImagePixelCount(W), rowBytes: W * 4)
                var t = vImage_Buffer(data: tb.baseAddress, height: vImagePixelCount(H), width: vImagePixelCount(W), rowBytes: W * 4)
                vImageConvolve_PlanarF(&s, &t, nil, 0, 0, kernel, 1, UInt32(kernel.count), 0, vImage_Flags(kvImageBackgroundColorFill))
                vImageConvolve_PlanarF(&t, &s, nil, 0, 0, kernel, UInt32(kernel.count), 1, 0, vImage_Flags(kvImageBackgroundColorFill))
            } }
        }
        let out = Bitmap(W, H), o = out.bytes
        let cr = Float(color.r), cg = Float(color.g), cb = Float(color.b), ca = Float(color.a)
        for i in 0..<(W * H) {
            let v = min(1, max(0, a[i] * ca))
            if v == 0 { continue }
            o[i * 4] = UInt8(cr * v * 255 + 0.5); o[i * 4 + 1] = UInt8(cg * v * 255 + 0.5); o[i * 4 + 2] = UInt8(cb * v * 255 + 0.5); o[i * 4 + 3] = UInt8(v * 255 + 0.5)
        }
        return (out.image(), CGPoint(x: -r, y: -r))
    }
}

// MARK: - The replay

/// Draws one draw list. `file` loads a picture file (`{canvas: "file:<path>"}`); `shared` keeps drawn canvases by content across lists.
final class Painter {
    let list: DrawList
    let file: (String) -> CGImage?
    let shared: ImageLRU?
    private var done: [String: CGImage] = [:]
    private var keys: [String: String] = [:]
    private let rootID: String

    init(_ list: DrawList, file: @escaping (String) -> CGImage?, shared: ImageLRU?) {
        self.list = list; self.file = file; self.shared = shared
        rootID = Self.id(list.root) ?? ""
    }

    static func id(_ v: JSONValue?) -> String? {
        if let s = v?.string { return s }
        if let n = v?.int { return String(n) }
        if let o = v?["canvas"] { return id(o) }
        return nil
    }

    func render() -> CGImage? { image(rootID) }

    func image(_ id: String) -> CGImage? {
        if let c = done[id] { return c }
        if id.hasPrefix("file:") { let c = file(String(id.dropFirst(5))); done[id] = c; return c }
        guard let cv = list.canvases[id] else { Log.warn("canvas: no canvas \(id) in the draw list"); return nil }
        let key = id == rootID ? nil : contentKey(id)
        if let key, let c = shared?.get(key) { done[id] = c; return c }
        let bm = Bitmap(cv.w, cv.h)
        replay(cv.ops, on: bm)
        let c = bm.image()
        done[id] = c
        if let key { shared?.put(key, c) }
        return c
    }

    /// What a canvas draws, as text (its ops and the content of every canvas it draws): the same words in the same style share one picture.
    func contentKey(_ id: String) -> String {
        if let k = keys[id] { return k }
        guard let cv = list.canvases[id] else { return id }
        var children: [String] = []
        func walk(_ ops: [DrawOp]) { for o in ops { for a in o.args ?? [] { if let c = a["canvas"], let i = Self.id(c) { children.append(i) } }; o.copies?.forEach(walk) } }
        walk(cv.ops)
        let me = "\(cv.w)x\(cv.h)" + ((try? ReelJSON.encoder().encode(cv.ops)).map { String(decoding: $0, as: UTF8.self) } ?? id)
        let k = ([me] + children.map { $0.hasPrefix("file:") ? $0 : contentKey($0) }).joined(separator: "|")
        keys[id] = k
        return k
    }

    func replay(_ ops: [DrawOp], on bm: Bitmap) {
        var path = CGMutablePath(), dash: [CGFloat] = [], saved: [[CGFloat]] = []
        for op in ops {
            let a = op.args ?? []
            func n(_ i: Int) -> CGFloat { CGFloat(i < a.count ? a[i].double ?? 0 : 0) }
            func p(_ i: Int) -> CGPoint { CGPoint(x: n(i), y: n(i + 1)) }
            func start(_ q: CGPoint) { if path.isEmpty { path.move(to: q) } }
            let rule: CGPathFillRule = a.contains(where: { $0.string == "evenodd" }) ? .evenOdd : .winding
            switch op.op {
            case "save": bm.ctx.saveGState(); saved.append(dash)
            case "restore": if let d = saved.popLast() { bm.ctx.restoreGState(); dash = d }
            case "beginPath": path = CGMutablePath()
            case "closePath": if !path.isEmpty { path.closeSubpath() }
            case "moveTo": path.move(to: p(0))
            case "lineTo": if path.isEmpty { path.move(to: p(0)) } else { path.addLine(to: p(0)) }
            case "quadraticCurveTo": start(p(0)); path.addQuadCurve(to: p(2), control: p(0))
            case "bezierCurveTo": start(p(0)); path.addCurve(to: p(4), control1: p(0), control2: p(2))
            case "rect": path.addRect(CGRect(x: n(0), y: n(1), width: n(2), height: n(3)))
            case "roundRect": roundRect(path, CGRect(x: n(0), y: n(1), width: n(2), height: n(3)), a.count > 4 ? a[4] : 0)
            case "arc", "ellipse":
                let e = op.op == "ellipse", (rx, ry) = (n(2), e ? n(3) : n(2)), rot = e ? n(4) : 0, a0 = n(e ? 5 : 3), ccw = (a.count > (e ? 7 : 5) ? a[e ? 7 : 5].bool : nil) ?? false
                var a1 = n(e ? 6 : 4)
                if !ccw, a1 - a0 >= 2 * .pi { a1 = a0 + 2 * .pi } else if ccw, a0 - a1 >= 2 * .pi { a1 = a0 - 2 * .pi }
                path.addArc(center: .zero, radius: 1, startAngle: a0, endAngle: a1, clockwise: ccw,
                            transform: CGAffineTransform(translationX: n(0), y: n(1)).rotated(by: rot).scaledBy(x: rx, y: ry))
            case "arcTo": start(p(0)); path.addArc(tangent1End: p(0), tangent2End: p(2), radius: n(4))
            case "setLineDash": dash = (a.first?.array ?? []).compactMap { $0.double.map { CGFloat($0) } }
            case "clip":
                var t = State(op).m
                if let clip = path.copy(using: &t) { bm.ctx.addPath(clip); bm.ctx.clip(using: rule) }
            case "fill", "fillRect":
                let st = State(op), shape = op.op == "fill" ? path.copy()! : CGPath(rect: CGRect(x: n(0), y: n(1), width: n(2), height: n(3)), transform: nil)
                guard let paint = Paint(st.fill) else { continue }
                draw(bm, st) { ctx in ctx.addPath(shape); paint.fill(ctx, rule: rule) }
            case "stroke", "strokeRect":
                let st = State(op), shape = op.op == "stroke" ? path.copy()! : CGPath(rect: CGRect(x: n(0), y: n(1), width: n(2), height: n(3)), transform: nil)
                guard let paint = Paint(st.stroke) else { continue }
                draw(bm, st) { ctx in ctx.addPath(shape); Self.stroke(ctx, st, dash, paint) }
            case "clearRect":
                let st = State(op)
                bm.ctx.saveGState(); bm.ctx.concatenate(st.m); bm.ctx.setBlendMode(.clear)
                bm.ctx.fill(CGRect(x: n(0), y: n(1), width: n(2), height: n(3))); bm.ctx.restoreGState()
            case "fillText", "strokeText":
                let st = State(op), fill = op.op == "fillText"
                guard let str = a.first?.string, let paint = Paint(fill ? st.fill : st.stroke) else { continue }
                let shape = TextShape(str, x: n(1), y: n(2), maxWidth: a.count > 3 ? n(3) : nil, st), scale = sqrt(abs(st.m.a * st.m.d - st.m.b * st.m.c))
                if shape.size * scale > 256 { // Skia draws text this big as paths: no glyph cache, no preblend
                    let p = shape.path(.identity, snap: false)
                    draw(bm, st) { ctx in
                        ctx.addPath(p)
                        if fill { ctx.saveGState(); paint.fill(ctx, rule: .winding); ctx.restoreGState(); shape.drawColor(ctx) } else { Self.stroke(ctx, st, dash, paint) }
                    }
                } else {
                    let p = shape.path(st.m, snap: st.m.b == 0 && st.m.c == 0), lw: CGFloat? = fill ? nil : st.lineWidth * scale
                    let mask = Preblend.mask(p, w: bm.w, h: bm.h, stroke: lw, join: st.join, table: Preblend.table(paint))
                    // The shadow comes from the glyphs' plain coverage: Skia skips the preblend for a mask that a blur reads.
                    let plain = st.shadow == nil ? nil : Preblend.mask(p, w: bm.w, h: bm.h, stroke: lw, join: st.join, table: Preblend.identity)
                    draw(bm, st, shadowOf: plain.map { m in { ctx in Preblend.paint(paint, through: m, on: ctx, m: st.m, w: bm.w, h: bm.h) } }) { ctx in
                        Preblend.paint(paint, through: mask, on: ctx, m: st.m, w: bm.w, h: bm.h); if fill { shape.drawColor(ctx) }
                    }
                }
            case "drawImage":
                let st = State(op)
                guard let ref = Self.id(a.first), var img = image(ref) else { continue }
                var dst = CGRect(x: n(1), y: n(2), width: CGFloat(img.width), height: CGFloat(img.height))
                if a.count >= 9 {
                    img = img.cropping(to: CGRect(x: n(1), y: n(2), width: n(3), height: n(4)).integral) ?? img
                    dst = CGRect(x: n(5), y: n(6), width: n(7), height: n(8))
                } else if a.count >= 5 { dst.size = CGSize(width: n(3), height: n(4)) }
                draw(bm, st) { ctx in ctx.interpolationQuality = st.smoothing; put(img, in: dst, on: ctx) }
            case "blurred": blurred(op, on: bm)
            default: Log.warn("canvas: op \(op.op) not drawn")
            }
        }
    }

    /// One op with its transform and alpha. With a shadow it is drawn alone first (or `shadowOf` is) so its alpha makes the shadow under it.
    private func draw(_ bm: Bitmap, _ st: State, shadowOf: ((CGContext) -> Void)? = nil, _ body: (CGContext) -> Void) {
        func direct() { bm.ctx.saveGState(); bm.ctx.concatenate(st.m); bm.ctx.setAlpha(st.alpha); body(bm.ctx); bm.ctx.restoreGState() }
        guard let sh = st.shadow else { return direct() }
        let layer = Bitmap(bm.w, bm.h)
        layer.ctx.concatenate(st.m); layer.ctx.setAlpha(st.alpha)
        if let shadowOf { shadowOf(layer.ctx) } else { body(layer.ctx) }
        let shadow = Shadow.of(layer, color: sh.color, sigma: sh.blur * Knobs.sigmaPerBlur)
        if let shadow {
            put(shadow.image, in: CGRect(x: shadow.at.x + sh.dx, y: shadow.at.y + sh.dy, width: CGFloat(shadow.image.width), height: CGFloat(shadow.image.height)), on: bm.ctx)
        }
        if shadowOf != nil { direct() } else { put(layer.image(), in: CGRect(x: 0, y: 0, width: bm.w, height: bm.h), on: bm.ctx) }
    }

    private static func stroke(_ ctx: CGContext, _ st: State, _ dash: [CGFloat], _ paint: Paint) {
        ctx.setLineWidth(st.lineWidth); ctx.setLineJoin(st.join); ctx.setLineCap(.butt); ctx.setMiterLimit(10)
        if !dash.isEmpty { ctx.setLineDash(phase: 0, lengths: dash.count % 2 == 1 ? dash + dash : dash) }
        if case .color(let c) = paint { ctx.setStrokeColor(c.cg); ctx.strokePath(); return }
        ctx.replacePathWithStrokedPath()
        paint.fill(ctx, rule: .winding)
    }

    /// canvas roundRect: radii a number, or 1 to 4 numbers / {x, y}, scaled down together when they do not fit.
    private func roundRect(_ path: CGMutablePath, _ r0: CGRect, _ radii: JSONValue) {
        let r = r0.standardized
        let list = (radii.array ?? [radii]).map { v -> CGSize in
            if let d = v.double { return CGSize(width: d, height: d) }
            return CGSize(width: v["x"]?.double ?? 0, height: v["y"]?.double ?? 0)
        }
        var c: [CGSize] = switch list.count { // top left, top right, bottom right, bottom left
        case 0: [.zero, .zero, .zero, .zero]
        case 1: [list[0], list[0], list[0], list[0]]
        case 2: [list[0], list[1], list[0], list[1]]
        case 3: [list[0], list[1], list[2], list[1]]
        default: Array(list.prefix(4))
        }
        let f = min(1, r.width / max(1e-9, c[0].width + c[1].width), r.height / max(1e-9, c[1].height + c[2].height),
                    r.width / max(1e-9, c[2].width + c[3].width), r.height / max(1e-9, c[0].height + c[3].height))
        c = c.map { CGSize(width: $0.width * f, height: $0.height * f) }
        func corner(_ cx: CGFloat, _ cy: CGFloat, _ s: CGSize, _ a0: CGFloat) {
            path.addArc(center: .zero, radius: 1, startAngle: a0, endAngle: a0 + .pi / 2, clockwise: false,
                        transform: CGAffineTransform(translationX: cx, y: cy).scaledBy(x: s.width, y: s.height))
        }
        path.move(to: CGPoint(x: r.minX + c[0].width, y: r.minY))
        path.addLine(to: CGPoint(x: r.maxX - c[1].width, y: r.minY))
        if c[1].width > 0, c[1].height > 0 { corner(r.maxX - c[1].width, r.minY + c[1].height, c[1], -.pi / 2) } else { path.addLine(to: CGPoint(x: r.maxX, y: r.minY)) }
        path.addLine(to: CGPoint(x: r.maxX, y: r.maxY - c[2].height))
        if c[2].width > 0, c[2].height > 0 { corner(r.maxX - c[2].width, r.maxY - c[2].height, c[2], 0) } else { path.addLine(to: CGPoint(x: r.maxX, y: r.maxY)) }
        path.addLine(to: CGPoint(x: r.minX + c[3].width, y: r.maxY))
        if c[3].width > 0, c[3].height > 0 { corner(r.minX + c[3].width, r.maxY - c[3].height, c[3], .pi / 2) } else { path.addLine(to: CGPoint(x: r.minX, y: r.maxY)) }
        path.addLine(to: CGPoint(x: r.minX, y: r.minY + c[0].height))
        if c[0].width > 0, c[0].height > 0 { corner(r.minX + c[0].width, r.minY + c[0].height, c[0], .pi) } else { path.addLine(to: CGPoint(x: r.minX, y: r.minY)) }
        path.closeSubpath()
        path.move(to: CGPoint(x: r.minX, y: r.minY))
    }

    /// text.mjs framesOf's motion blur (putImageData of the copies averaged): each copy drawn alone, the premultiplied pixels averaged in floats.
    private func blurred(_ op: DrawOp, on bm: Bitmap) {
        let copies = op.copies ?? []
        guard !copies.isEmpty else { return }
        let n = bm.count, tmp = Bitmap(bm.w, bm.h)
        var acc = [Float](repeating: 0, count: n), f = [Float](repeating: 0, count: n)
        for cp in copies {
            memset(tmp.bytes, 0, n)
            tmp.ctx.saveGState(); replay(cp, on: tmp); tmp.ctx.restoreGState()
            vDSP_vfltu8(tmp.bytes, 1, &f, 1, vDSP_Length(n))
            vDSP_vadd(f, 1, acc, 1, &acc, 1, vDSP_Length(n))
        }
        var scale = 1 / Float(copies.count), half: Float = 0.5
        vDSP_vsmsa(acc, 1, &scale, &half, &acc, 1, vDSP_Length(n))
        let ax = Int(op.at?.first ?? 0), ay = Int(op.at?.dropFirst().first ?? 0)
        if ax == 0, ay == 0 { vDSP_vfixu8(acc, 1, bm.bytes, 1, vDSP_Length(n)); return }
        var row = [UInt8](repeating: 0, count: bm.w * 4)
        for y in 0..<bm.h where y + ay >= 0 && y + ay < bm.h {
            acc.withUnsafeBufferPointer { vDSP_vfixu8($0.baseAddress! + y * bm.w * 4, 1, &row, 1, vDSP_Length(bm.w * 4)) }
            for x in 0..<bm.w where x + ax >= 0 && x + ax < bm.w {
                for c in 0..<4 { bm.bytes[((y + ay) * bm.w + x + ax) * 4 + c] = row[x * 4 + c] }
            }
        }
    }
}

// MARK: - A bounded image cache

/// Images by key, least recently used out first once over `budget` bytes.
final class ImageLRU: @unchecked Sendable {
    let budget: Int
    private var map: [String: (image: CGImage, bytes: Int, tick: Int)] = [:]
    private var used = 0, tick = 0
    private let lock = NSLock()
    init(budget: Int) { self.budget = budget }

    var bytes: Int { lock.withLock { used } }

    func get(_ key: String) -> CGImage? {
        lock.withLock {
            guard var e = map[key] else { return nil }
            tick += 1; e.tick = tick; map[key] = e
            return e.image
        }
    }

    func put(_ key: String, _ image: CGImage) {
        lock.withLock {
            let b = image.bytesPerRow * image.height
            tick += 1
            if let old = map[key] { used -= old.bytes }
            map[key] = (image, b, tick); used += b
            // ponytail: O(n) scan per eviction; n is a reel's frames (hundreds). A linked list if a cache ever holds thousands.
            while used > budget, map.count > 1, let lru = map.min(by: { $0.value.tick < $1.value.tick }) { used -= lru.value.bytes; map[lru.key] = nil }
        }
    }
}
