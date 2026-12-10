import AVFoundation
import CoreGraphics
import Foundation
import ImageIO
import ReelCore
import UniformTypeIdentifiers

// The describer's frames (ingest.mjs shoot/still/thin/lookOf) without ffmpeg: upright, fit to a bound with ffmpeg's rounding
// (`scale='min(n,iw)':'min(n,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2`, FFScale.fitDown), transparency on black.
enum Frames {
    static let long = 1024, read = 1568, small = 512

    static func context(_ w: Int, _ h: Int) -> CGContext? {
        let c = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                          bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
        c?.interpolationQuality = .high
        return c
    }

    /// `img` drawn at exactly w x h on black, flipped left to right if asked.
    static func fit(_ img: CGImage, _ w: Int, _ h: Int, flip: Bool = false) -> CGImage? {
        if img.width == w, img.height == h, !flip, img.alphaInfo == .noneSkipLast || img.alphaInfo == .none { return img }
        guard let c = context(w, h) else { return nil }
        c.setFillColor(CGColor(gray: 0, alpha: 1)); c.fill(CGRect(x: 0, y: 0, width: w, height: h))
        if flip { c.translateBy(x: CGFloat(w), y: 0); c.scaleBy(x: -1, y: 1) }
        c.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h))
        return c.makeImage()
    }

    /// Writes a JPEG and gives back the picture as read from it: the engine's Vision calls read its ffmpeg JPEGs (`-q:v 2`), and at the
    /// margins (a junk word at confidence 0.5 in a flipped frame) the compression decides. 0.62 makes files the size ffmpeg's are
    /// (median ratio 0.98-1.10 on 92 golden frames; 0.9 made them twice as big), which also keeps `bigFrames`' size ranking alike.
    @discardableResult
    static func jpeg(_ img: CGImage, to url: URL, quality: Double = 0.62) throws -> CGImage {
        guard let d = CGImageDestinationCreateWithURL(url as CFURL, UTType.jpeg.identifier as CFString, 1, nil) else { throw ReelError.failed("cannot write \(url.lastPathComponent)") }
        CGImageDestinationAddImage(d, img, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
        guard CGImageDestinationFinalize(d) else { throw ReelError.failed("cannot write \(url.lastPathComponent)") }
        guard let src = CGImageSourceCreateWithURL(url as CFURL, nil), let back = CGImageSourceCreateImageAtIndex(src, 0, [kCGImageSourceShouldCacheImmediately: true] as CFDictionary) else { return img }
        return back
    }

    /// An image file upright and fit to `bound` (ffmpeg's still), decoded small (ImageIO's thumbnail path never holds the full picture).
    static func still(_ file: URL, bound: Int, flip: Bool = false) -> CGImage? {
        guard let src = CGImageSourceCreateWithURL(file as CFURL, nil),
              let p = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any],
              let pw = p[kCGImagePropertyPixelWidth] as? Int, let ph = p[kCGImagePropertyPixelHeight] as? Int else { return nil }
        let o = (p[kCGImagePropertyOrientation] as? Int) ?? 1
        let (uw, uh) = o >= 5 ? (ph, pw) : (pw, ph)
        let (w, h) = FFScale.fitDown(w: uw, h: uh, maxW: bound, maxH: bound)
        guard let t = CGImageSourceCreateThumbnailAtIndex(src, 0, [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
                                                                  kCGImageSourceThumbnailMaxPixelSize: max(w, h), kCGImageSourceShouldCacheImmediately: true] as CFDictionary) else { return nil }
        return fit(t, w, h, flip: flip)
    }

    /// The picture file itself at full size, turned upright by its own orientation: what a photo's text is read from.
    static func whole(_ file: URL) -> See.Picture? {
        guard let src = CGImageSourceCreateWithURL(file as CFURL, nil), let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else { return nil }
        let o = ((CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any])?[kCGImagePropertyOrientation] as? UInt32) ?? 1
        return .oriented(img, CGImagePropertyOrientation(rawValue: o) ?? .up)
    }

    /// One frame of a clip at `t` (exact, as `ffmpeg -ss t -i clip -frames:v 1`), upright and fit to `bound`. nil: no picture there.
    static func grab(_ gen: AVAssetImageGenerator, at t: Double, size: (Int, Int), flip: Bool = false) async -> CGImage? {
        guard let (img, _) = try? await gen.image(at: CMTime(seconds: t, preferredTimescale: 60000)) else { return nil }
        return fit(img, size.0, size.1, flip: flip)
    }

    static func generator(_ file: URL, size: (Int, Int)) -> AVAssetImageGenerator {
        let g = AVAssetImageGenerator(asset: AVURLAsset(url: file))
        g.appliesPreferredTrackTransform = true
        g.requestedTimeToleranceBefore = .zero
        g.requestedTimeToleranceAfter = .zero
        g.maximumSize = CGSize(width: size.0, height: size.1)
        return g
    }

    /// `lookOf`: 9 x 8 grey (area average of BT.601 luma, 8 bit), one bit per pixel brighter than its right-hand neighbour, 16 hex.
    static func look(_ img: CGImage) -> String? {
        let w = img.width, h = img.height
        guard let c = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue), let data = c.data else { return nil }
        c.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h))
        let px = data.assumingMemoryBound(to: UInt8.self)
        // luma per row, then exact box (area) averages with fractional edges
        var sums = [Double](repeating: 0, count: 72)
        let sx = Double(w) / 9, sy = Double(h) / 8
        func weight(_ i: Int, _ cell: Int, _ s: Double) -> Double { max(0, min(Double(i + 1), Double(cell + 1) * s) - max(Double(i), Double(cell) * s)) }
        for y in 0..<h {
            let cy0 = min(7, Int(Double(y) / sy)), cy1 = min(7, Int(Double(y + 1) / sy - 1e-9))
            for x in 0..<w {
                let p = px + y * w * 4 + x * 4
                let l = 0.299 * Double(p[0]) + 0.587 * Double(p[1]) + 0.114 * Double(p[2])
                let cx0 = min(8, Int(Double(x) / sx)), cx1 = min(8, Int(Double(x + 1) / sx - 1e-9))
                for cy in cy0...max(cy0, cy1) {
                    let wy = weight(y, cy, sy)
                    for cx in cx0...max(cx0, cx1) { sums[cy * 9 + cx] += l * wy * weight(x, cx, sx) }
                }
            }
        }
        let g = sums.map { UInt8(max(0, min(255, ($0 / (sx * sy)).rounded()))) }
        var bits: UInt64 = 0
        for y in 0..<8 { for x in 0..<8 { bits = bits << 1 | (g[y * 9 + x] > g[y * 9 + x + 1] ? 1 : 0) } }
        return String(format: "%016llx", bits)
    }

    static func size(_ url: URL) -> (Int, Int)? {
        guard let s = CGImageSourceCreateWithURL(url as CFURL, nil), let p = CGImageSourceCopyPropertiesAtIndex(s, 0, nil) as? [CFString: Any],
              let w = p[kCGImagePropertyPixelWidth] as? Int, let h = p[kCGImagePropertyPixelHeight] as? Int else { return nil }
        return (w, h)
    }
}
