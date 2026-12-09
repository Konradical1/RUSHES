import AVFoundation
import CoreImage
import Foundation
import ImageIO
import ReelCore

// Where a shot's frames come from, as the engine's ffmpeg inputs give them.
//
// A clip: `-ss start -t take -i file` (input seeking: frames from the first at or after `start`, timestamps from 0, none at or after
// `take`), autorotated, then the cut's filters (scale to at most 1080 x 1920 with out_range=tv, fps=30). Decoded with VideoToolbox in the
// source's own range (420f for a full-range clip, as most phone clips are), so the bytes are the decoder's, as ffmpeg's are, and the range
// conversion is swscale's own integer one (Scale.swift). fps=30 keeps, for each 1/30 s tick, the last frame whose timestamp rounds to it.

final class VideoFrames {
    private let reader: AVAssetReader
    private let output: AVAssetReaderTrackOutput
    private let transform: (a: Int, b: Int, c: Int, d: Int)
    let fullRange: Bool
    let toneMapped: Bool
    private let startTicks: CMTime
    private let take: Double?
    private let emptyEnd: CMTime
    /// Decoded frames in order: (tick at 30 a second, the upright picture), one ahead.
    private var pending: (tick: Int, pic: Pic)?
    private var done = false
    private(set) var firstTick: Int?


    /// `start`, `take`: seconds, as the engine wrote them (toFixed(3)). `toneMap`: an HDR source, converted to SDR BT.709 by VideoToolbox.
    init(url: URL, start: Double, take: Double?, toneMap: Bool = false) async throws {
        let asset = AVURLAsset(url: url)
        guard let track = try await asset.loadTracks(withMediaType: .video).first else { throw ReelError.failed("no picture in \(url.lastPathComponent)") }
        let (fds, t, segments) = try await track.load(.formatDescriptions, .preferredTransform, .segments)
        // An empty edit at the start (an ffmpeg-made piece starts at 1/30 s): AVAssetReader fills it with a black frame, ffmpeg starts
        // the stream after it. Skip what falls inside it.
        emptyEnd = segments.prefix { $0.isEmpty }.last.map { $0.timeMapping.target.end } ?? .zero
        let fd = fds.first
        let ext = fd.flatMap { CMFormatDescriptionGetExtensions($0) as? [String: Any] } ?? [:]
        let full = (ext[kCMFormatDescriptionExtension_FullRangeVideo as String] as? Bool) ?? false
        let transfer = ext[kCMFormatDescriptionExtension_TransferFunction as String] as? String
        let hdr = toneMap || transfer == (kCMFormatDescriptionTransferFunction_ITU_R_2100_HLG as String) || transfer == (kCMFormatDescriptionTransferFunction_SMPTE_ST_2084_PQ as String)
        toneMapped = hdr
        fullRange = full && !hdr
        var settings: [String: Any] = [kCVPixelBufferPixelFormatTypeKey as String: fullRange ? kCVPixelFormatType_420YpCbCr8BiPlanarFullRange : kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange]
        if hdr {
            settings[AVVideoColorPropertiesKey] = [AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
                                                   AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
                                                   AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2]
        }
        output = AVAssetReaderTrackOutput(track: track, outputSettings: settings)
        output.alwaysCopiesSampleData = false
        reader = try AVAssetReader(asset: asset)
        let ts = track.naturalTimeScale > 0 ? track.naturalTimeScale : 600
        // ffmpeg: -ss in microseconds, moved to the stream's time base with av_rescale (nearest).
        startTicks = CMTime(value: CMTimeValue(avRescale(Int((start * 1_000_000).rounded()), Int(ts), 1_000_000)), timescale: ts)
        self.take = take
        let from = CMTimeSubtract(startTicks, CMTime(seconds: 1, preferredTimescale: ts))
        reader.timeRange = CMTimeRange(start: CMTimeMaximum(.zero, from), duration: .positiveInfinity)
        reader.add(output)
        guard reader.startReading() else { throw reader.error ?? ReelError.failed("cannot read \(url.lastPathComponent)") }
        transform = (Int(t.a.rounded()), Int(t.b.rounded()), Int(t.c.rounded()), Int(t.d.rounded()))
    }

    deinit { reader.cancelReading() }

    /// The next decoded frame in the window, upright, with its tick; nil at the end.
    private func decodeNext() -> (Int, Pic)? {
        while !done {
            guard let sb = output.copyNextSampleBuffer() else { done = true; break }
            guard let pb = CMSampleBufferGetImageBuffer(sb) else { continue }
            let pts = CMSampleBufferGetPresentationTimeStamp(sb)
            if CMTimeCompare(pts, emptyEnd) < 0 { continue }
            let rel = CMTimeSubtract(pts, CMTimeConvertScale(startTicks, timescale: pts.timescale, method: .roundHalfAwayFromZero))
            if rel.value < 0 { continue }
            if let take, Double(rel.value) / Double(rel.timescale) >= take - 1e-9 { done = true; break }
            // av_rescale_q_rnd(pts, tb, 1/30, NEAR_INF)
            let tick = avRescale(Int(rel.value), 30, Int(rel.timescale))
            let w = CVPixelBufferGetWidth(pb), h = CVPixelBufferGetHeight(pb)
            let raw = Pic(w, h)
            raw.take(from: pb)
            return (tick, rotate(raw))
        }
        return nil
    }

    /// ffmpeg's autorotate (transpose / hflip / vflip from the display matrix): exact moves of the samples.
    private func rotate(_ s: Pic) -> Pic {
        let (a, b, c, d) = transform
        if a == 1 && b == 0 && c == 0 && d == 1 { return s }
        let swap = a == 0
        let o = swap ? Pic(s.h, s.w) : Pic(s.w, s.h)
        for i in 0..<3 {
            let sp = s.plane(i), dp = o.plane(i)
            let W = sp.w, H = sp.h
            // output = (a x + c y, b x + d y) moved into range
            let ox = (a < 0 ? W - 1 : 0) + (c < 0 ? H - 1 : 0), oy = (b < 0 ? W - 1 : 0) + (d < 0 ? H - 1 : 0)
            parallelRows(H) { rows in
                for y in rows {
                    let r = sp.row(y)
                    for x in 0..<W { dp.row(b * x + d * y + oy)[a * x + c * y + ox] = r[x] }
                }
            }
        }
        return o
    }

    /// Decode the first frame (sets `firstTick`).
    func prime() {
        if pending == nil, current == nil, !done, let f = decodeNext() { pending = f; firstTick = f.0 }
    }

    /// The picture for tick `n`: the last frame whose tick is <= n (the first before it starts, the last after the end: tpad clone).
    private var current: Pic?
    func frame(tick n: Int) -> Pic? {
        prime()
        while let p = pending, p.tick <= n {
            current = p.pic
            pending = decodeNext()
        }
        if current == nil, let p = pending { current = p.pic }
        return current
    }
}

/// A clip shot's picture at 30 a second after the cut: frame j = the source's tick firstTick + j. `cut` (a descriptor or a direct
/// shot): the cut's scale to at most 1080 x 1920 with out_range=tv (cutFilters), and the descriptor's mosaics; a piece file as it is.
final class Frames30 {
    private let src: VideoFrames
    private let cut: Bool
    private let mosaics: [PieceDescriptor.Mosaic]
    private var cache: (j: Int, raw: ObjectIdentifier, pic: Pic)?

    init(_ src: VideoFrames, cut: Bool, mosaics: [PieceDescriptor.Mosaic] = []) {
        self.src = src; self.cut = cut; self.mosaics = mosaics
    }

    func frame(_ j: Int) -> Pic? {
        src.prime()
        guard let raw = src.frame(tick: (src.firstTick ?? 0) + j) else { return nil }
        let id = ObjectIdentifier(raw)
        if let c = cache, c.raw == id, mosaics.isEmpty { return c.pic }
        var pic = raw
        if cut {
            let (w, h) = FFScale.fitDown(w: raw.w, h: raw.h, maxW: Reel.width, maxH: Reel.height)
            if raw.w != w || raw.h != h || src.fullRange {
                let o = Pic(w, h)
                SWS.scale(raw, to: o, chroma: Chroma.cut, fromJPEG: src.fullRange)
                pic = o
            }
            if !mosaics.isEmpty {
                if pic === raw { pic = raw.clone() }
                for m in mosaics { Frames30.mosaic(pic, m, t: Double(j) / 30) }
            }
        }
        cache = (j, id, pic)
        return pic
    }

    /// censor.mjs mosaicOf: the box scaled down to cols x rows by area and back up by nearest neighbour (block means here).
    /// ponytail: block means stand in for swscale's area filter; exact only when the box divides evenly.
    static func mosaic(_ p: Pic, _ m: PieceDescriptor.Mosaic, t: Double) {
        if let e = m.enable, e.count == 2, !(t >= e[0] && t <= e[1]) { return }
        let (fx, fy) = m.at(t)
        let x = max(0, min(lrint(fx), p.w - m.bw)) & ~1, y = max(0, min(lrint(fy), p.h - m.bh)) & ~1
        guard m.cols > 0, m.rows > 0, m.bw > 1, m.bh > 1 else { return }
        for i in 0..<3 {
            let k = i == 0 ? 1 : 2, pl = p.plane(i).crop(x / k, y / k, m.bw / k, m.bh / k)
            for r in 0..<m.rows {
                let y0 = r * pl.h / m.rows, y1 = max(y0 + 1, (r + 1) * pl.h / m.rows)
                for c in 0..<m.cols {
                    let x0 = c * pl.w / m.cols, x1 = max(x0 + 1, (c + 1) * pl.w / m.cols)
                    var sum = 0
                    for yy in y0..<y1 { let row = pl.row(yy); for xx in x0..<x1 { sum += Int(row[xx]) } }
                    let v = UInt8(sum / ((y1 - y0) * (x1 - x0)))
                    for yy in y0..<y1 { pl.row(yy).advanced(by: x0).update(repeating: v, count: x1 - x0) }
                }
            }
        }
    }
}

/// Horizontal chroma siting each scale sees, in swscale's get_local_pos units (left-sited 4:2:0 = 64, centre = 128): (source, output).
/// ffmpeg 9 takes it from the frames (phone clips are left-sited); zoompan's own scaler has none (centre).
enum Chroma {
    nonisolated(unsafe) static var cut: (Int, Int) = (64, 64)
    nonisolated(unsafe) static var layout: (Int, Int) = (64, 64)
    static let zoompan: (Int, Int) = (128, 128)
}

// MARK: - Stills

/// A photo piece (JPEG, or any picture: a descriptor's source) as the engine's still chain reads it: yuvj420p, BT.601 full range,
/// what ffmpeg's mjpeg decoder gives. Decoded by ImageIO to RGB (upright, transparency on black, at most `maxSide` on the long side)
/// and converted back with the JPEG matrix.
enum Stills {
    static func load(_ url: URL, width: Int? = nil, height: Int? = nil) throws -> Pic {
        guard let src = CGImageSourceCreateWithURL(url as CFURL, nil) else { throw ReelError.failed("cannot read \(url.lastPathComponent)") }
        let props = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any] ?? [:]
        let pw = props[kCGImagePropertyPixelWidth] as? Int ?? 0, ph = props[kCGImagePropertyPixelHeight] as? Int ?? 0
        let side = max(width ?? 0, height ?? 0)
        let opts: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
                                     kCGImageSourceThumbnailMaxPixelSize: side > 0 ? side : max(pw, ph), kCGImageSourceShouldCacheImmediately: true]
        guard let img = CGImageSourceCreateThumbnailAtIndex(src, 0, opts as CFDictionary) else { throw ReelError.failed("cannot decode \(url.lastPathComponent)") }
        let w = width ?? img.width, h = height ?? img.height
        var rgba = [UInt8](repeating: 0, count: w * h * 4)
        rgba.withUnsafeMutableBytes { b in
            // Device RGB: the decoded values as they are (an untagged JPEG from ffmpeg is sRGB to ImageIO; nothing is colour-matched).
            let ctx = CGContext(data: b.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: img.colorSpace ?? CGColorSpace(name: CGColorSpace.sRGB)!,
                                bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
            ctx.setFillColor(gray: 0, alpha: 1); ctx.fill(CGRect(x: 0, y: 0, width: w, height: h)) // premultiply onto black
            ctx.interpolationQuality = .high
            ctx.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h))
        }
        return jpegYUV(rgba, w, h)
    }

    /// RGB to yuvj420p (BT.601 full range), chroma from the 2 x 2 mean.
    static func jpegYUV(_ rgba: [UInt8], _ w: Int, _ h: Int) -> Pic {
        let p = Pic(w, h), Y = p.y, U = p.u, V = p.v
        rgba.withUnsafeBufferPointer { s in
            parallelRows(h) { rows in
                for y in rows {
                    let r = Y.row(y)
                    for x in 0..<w { let i = (y * w + x) * 4; r[x] = clip8(Int((0.299 * Double(s[i]) + 0.587 * Double(s[i + 1]) + 0.114 * Double(s[i + 2])).rounded())) }
                }
            }
            parallelRows(p.ch) { rows in
                for cy in rows {
                    for cx in 0..<p.cw {
                        var r = 0.0, g = 0.0, b = 0.0
                        for (dx, dy) in [(0, 0), (1, 0), (0, 1), (1, 1)] {
                            let i = (min(2 * cy + dy, h - 1) * w + min(2 * cx + dx, w - 1)) * 4
                            r += Double(s[i]); g += Double(s[i + 1]); b += Double(s[i + 2])
                        }
                        r /= 4; g /= 4; b /= 4
                        U.row(cy)[cx] = clip8(Int((128 - 0.168736 * r - 0.331264 * g + 0.5 * b).rounded()))
                        V.row(cy)[cx] = clip8(Int((128 + 0.5 * r - 0.418688 * g - 0.081312 * b).rounded()))
                    }
                }
            }
        }
        return p
    }

    /// `scale=out_color_matrix=bt709:out_range=tv` of a yuvj420p (BT.601 full) picture: ffmpeg 9 converts the matrix too (through RGB).
    static func to709tv(_ s: Pic) -> Pic {
        let o = Pic(s.w, s.h)
        // 601 full YCbCr -> RGB -> 709 limited, as one linear map (no clipping in between).
        func m(_ y: Double, _ cb: Double, _ cr: Double) -> (Double, Double, Double) {
            let r = y + 1.402 * cr, g = y - 0.344136 * cb - 0.714136 * cr, b = y + 1.772 * cb
            let l = 0.2126 * r + 0.7152 * g + 0.0722 * b
            return (16 + 219 * l / 255, 128 + 224 * (b - l) / (255 * 1.8556), 128 + 224 * (r - l) / (255 * 1.5748))
        }
        let Y = s.y, U = s.u, V = s.v, OY = o.y, OU = o.u, OV = o.v
        parallelRows(s.h) { rows in
            for y in rows {
                let sr = Y.row(y), ur = U.row(y >> 1), vr = V.row(y >> 1), dr = OY.row(y)
                for x in 0..<s.w {
                    let v = m(Double(sr[x]), Double(ur[x >> 1]) - 128, Double(vr[x >> 1]) - 128).0
                    dr[x] = clip8(Int(v.rounded()))
                }
            }
        }
        parallelRows(s.ch) { rows in
            for cy in rows {
                for cx in 0..<s.cw {
                    let y0 = Y.row(min(2 * cy, s.h - 1)), y1 = Y.row(min(2 * cy + 1, s.h - 1))
                    let yl = (Double(y0[2 * cx]) + Double(y0[min(2 * cx + 1, s.w - 1)]) + Double(y1[2 * cx]) + Double(y1[min(2 * cx + 1, s.w - 1)])) / 4
                    let c = m(yl, Double(U.row(cy)[cx]) - 128, Double(V.row(cy)[cx]) - 128)
                    OU.row(cy)[cx] = clip8(Int(c.1.rounded())); OV.row(cy)[cx] = clip8(Int(c.2.rounded()))
                }
            }
        }
        return o
    }
}
