import CoreVideo
import Foundation

// The renderer works in ffmpeg's own picture format the whole way: yuv420p, 8 bits, BT.709 limited range (what every chain of the
// engine's graph ends in, `format=yuv420p`). No picture is converted to RGB unless an ffmpeg filter does it too (rgbashift, the blooms),
// so there is no matrix or gamma round trip to drift: a pixel the engine copied is copied.

/// One 8-bit plane, top-left origin.
struct Plane {
    var p: UnsafeMutablePointer<UInt8>
    var w: Int
    var h: Int
    var stride: Int
    @inline(__always) func row(_ y: Int) -> UnsafeMutablePointer<UInt8> { p + y * stride }
    /// The w x h window at (x, y).
    func crop(_ x: Int, _ y: Int, _ w: Int, _ h: Int) -> Plane { Plane(p: p + y * stride + x, w: w, h: h, stride: stride) }
    func fill(_ v: UInt8) { for y in 0..<h { row(y).update(repeating: v, count: w) } }
    func copy(to d: Plane) {
        for y in 0..<min(h, d.h) { d.row(y).update(from: row(y), count: min(w, d.w)) }
    }
}

/// A yuv420p picture (plus an optional alpha plane: yuva420p).
final class Pic {
    let w: Int, h: Int
    let cw: Int, ch: Int
    private let buf: UnsafeMutablePointer<UInt8>
    let hasAlpha: Bool

    init(_ w: Int, _ h: Int, alpha: Bool = false) {
        self.w = w; self.h = h; cw = (w + 1) / 2; ch = (h + 1) / 2; hasAlpha = alpha
        let n = w * h + 2 * cw * ch + (alpha ? w * h : 0)
        buf = .allocate(capacity: n)
        buf.initialize(repeating: 0, count: n)
    }
    deinit { buf.deallocate() }

    var y: Plane { Plane(p: buf, w: w, h: h, stride: w) }
    var u: Plane { Plane(p: buf + w * h, w: cw, h: ch, stride: cw) }
    var v: Plane { Plane(p: buf + w * h + cw * ch, w: cw, h: ch, stride: cw) }
    var a: Plane { Plane(p: buf + w * h + 2 * cw * ch, w: w, h: h, stride: w) }
    var planes: [Plane] { [y, u, v] }
    func plane(_ i: Int) -> Plane { i == 0 ? y : i == 1 ? u : i == 2 ? v : a }

    func fill(y yv: UInt8, u uv: UInt8 = 128, v vv: UInt8 = 128) { y.fill(yv); u.fill(uv); v.fill(vv) }
    func copy(from s: Pic) { for i in 0..<3 { s.plane(i).copy(to: plane(i)) } }
    func clone() -> Pic { let c = Pic(w, h); c.copy(from: self); return c }

    /// Raw yuv420p bytes (ffmpeg -f rawvideo -pix_fmt yuv420p), for comparisons.
    func write(to h: FileHandle) throws {
        for i in 0..<3 { let p = plane(i); for r in 0..<p.h { try h.write(contentsOf: Data(bytesNoCopy: p.row(r), count: p.w, deallocator: .none)) } }
    }

    /// Into a 420v / 420f bi-planar pixel buffer (the encoder's input).
    func put(into pb: CVPixelBuffer) {
        CVPixelBufferLockBaseAddress(pb, [])
        defer { CVPixelBufferUnlockBaseAddress(pb, []) }
        let yd = CVPixelBufferGetBaseAddressOfPlane(pb, 0)!.assumingMemoryBound(to: UInt8.self), ys = CVPixelBufferGetBytesPerRowOfPlane(pb, 0)
        let cd = CVPixelBufferGetBaseAddressOfPlane(pb, 1)!.assumingMemoryBound(to: UInt8.self), cs = CVPixelBufferGetBytesPerRowOfPlane(pb, 1)
        let Y = y, U = u, V = v
        for r in 0..<h { (yd + r * ys).update(from: Y.row(r), count: w) }
        DispatchQueue.concurrentPerform(iterations: 8) { k in
            for r in stride(from: k, to: ch, by: 8) {
                let d = cd + r * cs, su = U.row(r), sv = V.row(r)
                for x in 0..<cw { d[2 * x] = su[x]; d[2 * x + 1] = sv[x] }
            }
        }
    }

    /// From a bi-planar 4:2:0 pixel buffer (decoder output), as is.
    func take(from pb: CVPixelBuffer) {
        CVPixelBufferLockBaseAddress(pb, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(pb, .readOnly) }
        let ys = CVPixelBufferGetBaseAddressOfPlane(pb, 0)!.assumingMemoryBound(to: UInt8.self), yr = CVPixelBufferGetBytesPerRowOfPlane(pb, 0)
        let cs = CVPixelBufferGetBaseAddressOfPlane(pb, 1)!.assumingMemoryBound(to: UInt8.self), cr = CVPixelBufferGetBytesPerRowOfPlane(pb, 1)
        let Y = y, U = u, V = v
        for r in 0..<h { Y.row(r).update(from: ys + r * yr, count: w) }
        for r in 0..<ch {
            let s = cs + r * cr, du = U.row(r), dv = V.row(r)
            for x in 0..<cw { du[x] = s[2 * x]; dv[x] = s[2 * x + 1] }
        }
    }
}

/// Rows in parallel: `body(range)` on about `parts` slices of 0..<n.
@inline(__always) func parallelRows(_ n: Int, parts: Int = 12, _ body: (Range<Int>) -> Void) {
    let k = max(1, min(parts, n / 16))
    if k == 1 { body(0..<n); return }
    DispatchQueue.concurrentPerform(iterations: k) { i in body((n * i / k)..<(n * (i + 1) / k)) }
}

// JavaScript / ffmpeg rounding helpers.
@inline(__always) func jsRound(_ x: Double) -> Int { Int((x + 0.5).rounded(.down)) }
/// C's lrint (round half to even), what ffmpeg's crop uses for its x and y.
@inline(__always) func lrint(_ x: Double) -> Int { Int(x.rounded(.toNearestOrEven)) }
/// libavutil av_rescale: a * b / c rounded to nearest, halves away from zero.
@inline(__always) func avRescale(_ a: Int, _ b: Int, _ c: Int) -> Int {
    let n = a * b
    return n >= 0 ? (n + c / 2) / c : -((-n + c / 2) / c)
}
@inline(__always) func clip8(_ v: Int) -> UInt8 { UInt8(truncatingIfNeeded: v < 0 ? 0 : v > 255 ? 255 : v) }
