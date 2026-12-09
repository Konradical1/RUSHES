import Foundation

// ffmpeg's `scale` (libswscale, flags=bicubic, the filter's default) reproduced to the bit: the same filter taps (Keys cubic B=0, C=0.6,
// widened when shrinking), the same 14-bit horizontal and 12-bit vertical coefficients with swscale's error-diffusing normalisation, the
// same 15-bit intermediate clipped at 32767, and the same JPEG-to-MPEG range conversion on it. Checked against ffmpeg 9 on up- and
// downscales (0 different pixels; Tests/ReelVideoTests). zoompan, the layouts, the card ground and the cut all scale through this.

enum SWS {
    /// One axis: for each output pixel `size` (source index, coefficient) pairs, indices clamped to the edge (swscale shifts the taps).
    struct Taps {
        let n: Int, size: Int
        let idx: [Int32]
        let coef: [Int32]
        let identity: Bool
    }

    private static var cache: [[Int]: Taps] = [:]
    private static let lock = NSLock()

    /// swscale initFilter for SWS_BICUBIC. `one`: 1 << 14 horizontal, 1 << 12 vertical. Positions in swscale's get_local_pos units
    /// (128: the sample's centre; chroma sited left: 64 horizontally).
    static func taps(src: Int, dst: Int, one: Int, srcPos: Int = 128, dstPos: Int = 128) -> Taps {
        let key = [src, dst, one, srcPos, dstPos]
        lock.lock(); if let t = cache[key] { lock.unlock(); return t }; lock.unlock()
        let t = makeTaps(src: src, dst: dst, one: one, srcPos: srcPos, dstPos: dstPos)
        lock.lock(); if cache.count >= 64 { cache.removeAll() }; cache[key] = t; lock.unlock() // a zoom makes new sizes every frame: keep few
        return t
    }

    /// libswscale utils.c initFilter for SWS_BICUBIC (B 0, C 0.6), in its own int64 fixed point: the kernel, the near-zero taps trimmed
    /// (SWS_MAX_REDUCE_CUTOFF 0.002), the size padded to `align` (NEON: 4 across, 2 down), the borders folded in, then normalised to
    /// `one` with the rounding error carried tap to tap.
    private static func makeTaps(src srcW: Int, dst dstW: Int, one: Int, srcPos: Int, dstPos: Int) -> Taps {
        let align0 = one == 1 << 14 ? 4 : 2
        let xInc = ((srcW << 16) + (dstW >> 1)) / dstW
        let fone = 1 << (54 - min(log2i(srcW / dstW), 8))
        var filterSize: Int
        var filter: [Int]
        var pos = [Int](repeating: 0, count: dstW)
        if abs(xInc - 0x10000) < 10 && srcPos == dstPos {
            filterSize = 1
            filter = [Int](repeating: fone, count: dstW)
            for i in 0..<dstW { pos[i] = i }
        } else {
            filterSize = xInc <= 1 << 16 ? 1 + 4 : 1 + (4 * srcW + dstW - 1) / dstW
            filterSize = max(min(filterSize, srcW - 2), 1)
            filter = [Int](repeating: 0, count: dstW * filterSize)
            let B = 0, C = Int(0.6 * Double(1 << 24))
            var xDst = ((dstPos * xInc) >> 7) - ((srcPos * 0x10000) >> 7)
            for i in 0..<dstW {
                var xx = (xDst - (filterSize - 2) * (1 << 16)) / (1 << 17) // C division
                pos[i] = xx
                for j in 0..<filterSize {
                    var d = abs(xx * (1 << 17) - xDst) << 13
                    if xInc > 1 << 16 { d = d * dstW / srcW }
                    var coeff: Int
                    if d >= 1 << 31 { coeff = 0 } else {
                        let dd = (d * d) >> 30, ddd = (dd * d) >> 30
                        if d < 1 << 30 {
                            coeff = (12 * (1 << 24) - 9 * B - 6 * C) * ddd + (-18 * (1 << 24) + 12 * B + 6 * C) * dd + (6 * (1 << 24) - 2 * B) * (1 << 30)
                        } else {
                            coeff = (-B - 6 * C) * ddd + (6 * B + 30 * C) * dd + (-12 * B - 48 * C) * d + (8 * B + 24 * C) * (1 << 30)
                        }
                    }
                    coeff /= (1 << 54) / fone
                    filter[i * filterSize + j] = coeff
                    xx += 1
                }
                xDst += 2 * xInc
            }
        }
        // reduce (step 1): shift near-zero taps out on the left, count them on the right
        let f2 = filterSize
        let cut = 0.002 * Double(fone)
        var minFilterSize = 0
        for i in stride(from: dstW - 1, through: 0, by: -1) {
            var mn = f2
            var cutOff = 0
            for _ in 0..<f2 {
                cutOff += abs(filter[i * f2])
                if Double(cutOff) > cut { break }
                if i < dstW - 1 && pos[i] >= pos[i + 1] { break }
                for k in 1..<max(f2, 1) { filter[i * f2 + k - 1] = filter[i * f2 + k] }
                filter[i * f2 + f2 - 1] = 0
                pos[i] += 1
            }
            cutOff = 0
            var j = f2 - 1
            while j > 0 {
                cutOff += abs(filter[i * f2 + j])
                if Double(cutOff) > cut { break }
                mn -= 1; j -= 1
            }
            minFilterSize = max(minFilterSize, mn)
        }
        var align = align0
        if minFilterSize == 1 && align == 2 { align = 1 }
        filterSize = (minFilterSize + (align - 1)) & ~(align - 1)
        var fl = [Int](repeating: 0, count: dstW * filterSize)
        for i in 0..<dstW { for j in 0..<filterSize where j < f2 { fl[i * filterSize + j] = filter[i * f2 + j] } }
        // borders
        for i in 0..<dstW {
            if pos[i] < 0 {
                for j in 1..<max(filterSize, 1) {
                    let left = max(j + pos[i], 0)
                    fl[i * filterSize + left] += fl[i * filterSize + j]
                    fl[i * filterSize + j] = 0
                }
                pos[i] = 0
            }
            if pos[i] + filterSize > srcW {
                let shift = pos[i] + min(filterSize - srcW, 0)
                var acc = 0
                for j in stride(from: filterSize - 1, through: 0, by: -1) where pos[i] + j >= srcW {
                    acc += fl[i * filterSize + j]; fl[i * filterSize + j] = 0
                }
                for j in stride(from: filterSize - 1, through: 0, by: -1) {
                    fl[i * filterSize + j] = j < shift ? 0 : fl[i * filterSize + j - shift]
                }
                pos[i] -= shift
                fl[i * filterSize + srcW - 1 - pos[i]] += acc
            }
        }
        let outSize = min(filterSize, (srcW + align - 1) & ~(align - 1))
        var idx = [Int32](repeating: 0, count: dstW * outSize), coef = [Int32](repeating: 0, count: dstW * outSize)
        for i in 0..<dstW {
            var sum = 0
            for j in 0..<filterSize { sum += fl[i * filterSize + j] }
            sum = (sum + one / 2) / one
            if sum == 0 { sum = 1 }
            var error = 0
            for j in 0..<outSize {
                let v = fl[i * filterSize + j] + error
                let iv = (v >= 0 ? v + (sum >> 1) : v - (sum >> 1)) / sum
                coef[i * outSize + j] = Int32(iv)
                error = v - iv * sum
                idx[i * outSize + j] = Int32(min(pos[i] + j, srcW - 1))
            }
        }
        let identity = srcW == dstW && outSize == 1 && (0..<dstW).allSatisfy { pos[$0] == $0 }
        return Taps(n: dstW, size: outSize, idx: idx, coef: coef, identity: identity)
    }

    @inline(__always) private static func log2i(_ v: Int) -> Int { v <= 1 ? 0 : (Int.bitWidth - 1 - v.leadingZeroBitCount) }

    enum RangeConv { case none, lumaFromJPEG, chromaFromJPEG }

    /// Scales plane `s` to fill plane `d` (swscale: horizontal pass to 15 bits, range conversion, vertical pass with rounding).
    static func scale(_ s: Plane, to d: Plane, srcPos: (Int, Int) = (128, 128), dstPos: (Int, Int) = (128, 128), range: RangeConv = .none) {
        let tx = taps(src: s.w, dst: d.w, one: 1 << 14, srcPos: srcPos.0, dstPos: dstPos.0)
        let ty = taps(src: s.h, dst: d.h, one: 1 << 12, srcPos: srcPos.1, dstPos: dstPos.1)
        if tx.identity && ty.identity && range == .none { s.copy(to: d); return }
        let W = d.w, H = s.h
        let tmp = Scratch.take(W * H)
        defer { Scratch.give(tmp) }
        // Horizontal: every source row the vertical pass reads (all of them).
        tx.idx.withUnsafeBufferPointer { ip in
            tx.coef.withUnsafeBufferPointer { cp in
                parallelRows(H) { rows in
                    for r in rows {
                        let src = s.row(r), out = tmp + r * W
                        if tx.identity {
                            for x in 0..<W { out[x] = Int32(src[x]) << 7 }
                        } else {
                            let fs = tx.size
                            for x in 0..<W {
                                var acc: Int32 = 0
                                let base = x * fs
                                for j in 0..<fs { acc &+= Int32(src[Int(ip[base + j])]) &* cp[base + j] }
                                out[x] = min(acc >> 7, 32767)
                            }
                        }
                        switch range {
                        case .none: break
                        case .lumaFromJPEG: for x in 0..<W { out[x] = (out[x] &* 14071 &+ 33561472) >> 14 }
                        // ffmpeg 9.0.1 measured on flat planes (2026-12-09): chroma 0..255 -> 16..240 about the top, not 128 (offset 33537152,
                        // all 256 values match); solve_range_convert's coefficients, luma likewise (all 256 match).
                        case .chromaFromJPEG: for x in 0..<W { out[x] = (out[x] &* 14393 &+ 33537152) >> 14 }
                        }
                    }
                }
            }
        }
        // Vertical.
        ty.idx.withUnsafeBufferPointer { ip in
            ty.coef.withUnsafeBufferPointer { cp in
                parallelRows(d.h) { rows in
                    let fs = ty.size
                    let acc = UnsafeMutablePointer<Int32>.allocate(capacity: W)
                    defer { acc.deallocate() }
                    for r in rows {
                        acc.update(repeating: 64 << 12, count: W)
                        for j in 0..<fs {
                            let c = cp[r * fs + j]
                            if c == 0 { continue }
                            let srow = tmp + Int(ip[r * fs + j]) * W
                            for x in 0..<W { acc[x] &+= srow[x] &* c }
                        }
                        let out = d.row(r)
                        for x in 0..<W { let v = acc[x] >> 19; out[x] = UInt8(truncatingIfNeeded: v < 0 ? 0 : v > 255 ? 255 : v) }
                    }
                }
            }
        }
    }

    /// A yuv420p window (x, y, w, h in luma px; x, y even) of `s` scaled into `d`. Chroma window: ceil halves, as swscale sees a
    /// w x h source. `chroma`: (src, dst) horizontal chroma siting in get_local_pos units.
    static func scale(_ s: Pic, x: Int = 0, y: Int = 0, w: Int? = nil, h: Int? = nil, to d: Pic, chroma: (Int, Int) = (128, 128), fromJPEG: Bool = false) {
        let w = w ?? s.w, h = h ?? s.h
        scale(s.y.crop(x, y, w, h), to: d.y, range: fromJPEG ? .lumaFromJPEG : .none)
        let cx = (x + 1) >> 1, cy = (y + 1) >> 1, cw = (w + 1) >> 1, chh = (h + 1) >> 1
        for p in [(s.u, d.u), (s.v, d.v)] {
            scale(p.0.crop(cx, cy, cw, chh), to: p.1, srcPos: (chroma.0, 128), dstPos: (chroma.1, 128), range: fromJPEG ? .chromaFromJPEG : .none)
        }
    }
}

/// ffmpeg's force_original_aspect_ratio (ff_scale_adjust_dimensions): the size `w x h` becomes for a `iw x ih` picture.
enum FFSize {
    static func cover(_ iw: Int, _ ih: Int, _ w: Int, _ h: Int, by f: Int = 1) -> (Int, Int) {
        let tw = avRescale(h, iw, ih * f) * f, th = avRescale(w, ih, iw * f) * f
        var ow = max(tw, w), oh = max(th, h)
        if f > 1 { ow = (ow + f - 1) / f * f; oh = (oh + f - 1) / f * f }
        return (ow, oh)
    }
    static func fit(_ iw: Int, _ ih: Int, _ w: Int, _ h: Int, by f: Int = 1) -> (Int, Int) {
        let tw = avRescale(h, iw, ih * f) * f, th = avRescale(w, ih, iw * f) * f
        var ow = min(tw, w), oh = min(th, h)
        if f > 1 { ow = ow / f * f; oh = oh / f * f }
        return (ow, oh)
    }
    /// crop's default centred window start, as crop rounds it for yuv420p (lrint, then even).
    static func centre(_ inW: Int, _ outW: Int) -> Int { lrint(Double(inW - outW) / 2) & ~1 }
}

/// One reusable buffer for the scaler's 15-bit rows: a slow zoom asks for a slightly different size every frame, and a fresh
/// allocation each time left the allocator holding hundreds of MB of freed blocks it could not reuse (measured: 1 GB on the Mac).
enum Scratch {
    nonisolated(unsafe) private static var buf: UnsafeMutablePointer<Int32>?
    nonisolated(unsafe) private static var cap = 0
    nonisolated(unsafe) private static var busy = false
    private static let lock = NSLock()

    static func take(_ n: Int) -> UnsafeMutablePointer<Int32> {
        lock.lock(); defer { lock.unlock() }
        if busy { return .allocate(capacity: n) } // a second caller at once: its own (freed in give)
        if n > cap { buf?.deallocate(); cap = max(n, cap * 5 / 4); buf = .allocate(capacity: cap) }
        busy = true
        return buf!
    }

    static func give(_ p: UnsafeMutablePointer<Int32>) {
        lock.lock(); defer { lock.unlock() }
        if p == buf { busy = false } else { p.deallocate() }
    }
}
