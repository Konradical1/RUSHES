import AVFoundation
import CryptoKit
import Foundation
import ImageIO
import ReelCore

// ingest.mjs readHead/fingerprint, readVideo, readImage: what a file is, when it was taken, where, with which lens. No decoding.
enum Probe {
    static let video: Set<String> = ["mov", "mp4", "m4v"]
    static let image: Set<String> = ["jpg", "jpeg", "png", "webp", "heic", "heif", "gif", "avif", "tif", "tiff", "bmp"]

    /// The engine's id for a file: sha1 of its first 64 KB and its size in decimal, 16 hex.
    static func fingerprint(_ file: URL, size: Int) throws -> String {
        let h = try FileHandle(forReadingFrom: file)
        defer { try? h.close() }
        var sha = Insecure.SHA1()
        sha.update(data: try h.read(upToCount: 1 << 16) ?? Data())
        sha.update(data: Data(String(size).utf8))
        return sha.finalize().map { String(format: "%02x", $0) }.joined().prefix(16).description
    }

    /// `wall`: local "YYYY-MM-DDTHH:MM".
    static func wall(_ d: Date) -> String {
        let c = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: d)
        return String(format: "%04d-%02d-%02dT%02d:%02d", c.year!, c.month!, c.day!, c.hour!, c.minute!)
    }

    struct Facts {
        var item: SensedItem
        /// Coded size and how the picture turns upright (video), for the passes.
        var width = 0, height = 0
        var orientation: CGImagePropertyOrientation = .up
        var uprightWidth: Int { orientation.rawValue >= 5 ? height : width }
        var uprightHeight: Int { orientation.rawValue >= 5 ? width : height }
    }

    static func facts(_ file: URL) async throws -> Facts {
        let ext = file.pathExtension.lowercased()
        let kind = video.contains(ext) ? "video" : image.contains(ext) ? "photo" : nil
        guard let kind else { throw ReelError.failed("not a photo or video") }
        let attrs = try FileManager.default.attributesOfItem(atPath: file.path)
        guard (attrs[.type] as? FileAttributeType) == .typeRegular else { throw ReelError.failed("not a file") }
        let size = (attrs[.size] as? Int) ?? 0
        guard size >= 64 else { throw ReelError.failed("empty file") }
        let mtime = ((attrs[.modificationDate] as? Date) ?? Date()).timeIntervalSince1970 * 1000
        var item = SensedItem(.init(id: "", name: file.lastPathComponent, file: file.path, kind: kind, hash: try fingerprint(file, size: size),
                                    epoch: mtime, origin: "saved", dur: 0, hasAudio: false, aspect: 0))
        for k in ["taken", "place", "lens"] { item.extra[k] = .null } // the engine starts these as null
        var f = Facts(item: item)
        if kind == "video" { try await readVideo(file, size: size, &f) } else { try readImage(file, ext: ext, &f) }
        return f
    }

    static func tooSmall(_ w: Int, _ h: Int) throws {
        if min(w, h) < 100 { throw ReelError.failed("too small to show (\(w)x\(h))") }
    }

    // MARK: video

    static func readVideo(_ file: URL, size: Int, _ f: inout Facts) async throws {
        let asset = AVURLAsset(url: file)
        guard let (tracks, duration, meta) = try? await asset.load(.tracks, .duration, .metadata) else { throw ReelError.failed("not a readable video") }
        guard let v = tracks.first(where: { $0.mediaType == .video }) else { throw ReelError.failed("no video track") }
        let (natural, transform, range, formats, scale) = try await v.load(.naturalSize, .preferredTransform, .timeRange, .formatDescriptions, .naturalTimeScale)
        f.width = Int(natural.width.rounded()); f.height = Int(natural.height.rounded())
        try tooSmall(f.width, f.height)
        f.orientation = orientation(transform)
        // ffprobe prints both durations with 6 decimals; the picture can stop before the file does
        let six = { (s: Double) in Double(String(format: "%.6f", s)) ?? 0 }
        var it = f.item
        // ffprobe's stream duration is in the track's own timescale (AVFoundation gives the edit in the movie's): 594101/44100 -> 8083/600
        let ts = Double(max(scale, 1)), videoDur = range.duration.seconds.isFinite ? (range.duration.seconds * ts).rounded() / ts : .infinity
        it.dur = min(six(duration.seconds), six(videoDur))
        guard it.dur > 0.3 else { throw ReelError.failed("video is too short") }
        it.hasAudio = tracks.contains { $0.mediaType == .audio }
        let colr = formats.first.flatMap(colour)
        it.hdr = colr?.transfer == 18 || colr?.transfer == 16 // HLG or PQ
        it.matrix = colr.flatMap { matrixNames[$0.matrix] }
        var tags: [String: String] = [:]
        for m in meta { if let k = m.identifier?.rawValue, let s = try? await m.load(.stringValue) { tags[k] = s } }
        if let apple = tags["mdta/com.apple.quicktime.creationdate"] {
            if localDate(String(apple.prefix(16))) != nil { it.taken = String(apple.prefix(16)) }
            if let d = isoDate(apple) { it.epoch = d.timeIntervalSince1970 * 1000 }
        } else if let d = mvhdCreation(file) {
            it.taken = wall(d); it.epoch = d.timeIntervalSince1970 * 1000
        }
        if let loc = tags["mdta/com.apple.quicktime.location.ISO6709"],
           let m = loc.firstMatch(of: #/^([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)/#), let lat = Double(m.1), let lon = Double(m.2) {
            it.gps = GPS(lat: lat, lon: lon)
        }
        it.origin = tags["mdta/com.apple.quicktime.creationdate"] != nil || tags["mdta/com.apple.quicktime.make"] != nil ? "camera" : "saved"
        it.lens = lensInBytes(file, size: size)
        if it.lens == nil { it.extra["lens"] = .null }
        f.item = it
    }

    /// The display matrix as an EXIF orientation (what Vision and Core Image take).
    static func orientation(_ t: CGAffineTransform) -> CGImagePropertyOrientation {
        switch (Int(t.a.rounded()), Int(t.b.rounded()), Int(t.c.rounded()), Int(t.d.rounded())) {
        case (0, 1, -1, 0): return .right
        case (0, -1, 1, 0): return .left
        case (-1, 0, 0, -1): return .down
        case (-1, 0, 0, 1): return .upMirrored
        case (1, 0, 0, -1): return .downMirrored
        case (0, 1, 1, 0): return .leftMirrored
        case (0, -1, -1, 0): return .rightMirrored
        default: return .up
        }
    }

    /// ffprobe's names for ISO/IEC 23091-2 matrix coefficients.
    static let matrixNames: [Int: String] = [0: "gbr", 1: "bt709", 4: "fcc", 5: "bt470bg", 6: "smpte170m", 7: "smpte240m", 8: "ycgco", 9: "bt2020nc", 10: "bt2020c", 11: "smpte2085", 12: "chroma-derived-nc", 13: "chroma-derived-c", 14: "ictcp"]

    /// The sample description's `colr` box (nclx or nclc) (ffprobe reads the same box): transfer and matrix codes. nil: untagged.
    /// ponytail: a file with no colr box but colour in its bitstream (VUI) reads as untagged here; ffprobe would name it. Parse the SPS if one turns up.
    static func colour(_ f: CMFormatDescription) -> (transfer: Int, matrix: Int)? {
        guard let raw = CMFormatDescriptionGetExtension(f, extensionKey: kCMFormatDescriptionExtension_VerbatimSampleDescription) as? Data else { return nil }
        let b = [UInt8](raw)
        var i = 0
        while i + 18 <= b.count {
            if b[i] == 0x63, b[i + 1] == 0x6f, b[i + 2] == 0x6c, b[i + 3] == 0x72, b[i + 4] == 0x6e, b[i + 5] == 0x63, b[i + 6] == 0x6c, b[i + 7] == 0x78 || b[i + 7] == 0x63 { // "colrnclx" (MP4), "colrnclc" (QuickTime)
                let u16 = { (k: Int) in Int(b[k]) << 8 | Int(b[k + 1]) }
                let transfer = u16(i + 10), matrix = u16(i + 12)
                return (transfer, matrix == 2 ? -1 : matrix)
            }
            i += 1
        }
        return nil
    }

    /// The movie header's creation time (ffprobe's `creation_time` tag; 0 means none).
    static func mvhdCreation(_ file: URL) -> Date? {
        guard let h = try? FileHandle(forReadingFrom: file) else { return nil }
        defer { try? h.close() }
        func box(at o: UInt64) -> (size: UInt64, type: String, header: UInt64)? {
            try? h.seek(toOffset: o)
            guard let d = try? h.read(upToCount: 16), d.count >= 8 else { return nil }
            let b = [UInt8](d)
            var size = b[0..<4].reduce(UInt64(0)) { $0 << 8 | UInt64($1) }, header: UInt64 = 8
            if size == 1, b.count >= 16 { size = b[8..<16].reduce(UInt64(0)) { $0 << 8 | UInt64($1) }; header = 16 }
            return (size, String(bytes: b[4..<8], encoding: .isoLatin1) ?? "", header)
        }
        let end = (try? h.seekToEnd()) ?? 0
        var o: UInt64 = 0
        while o < end, let top = box(at: o), top.size >= 8 || top.size == 0 {
            let topEnd = top.size == 0 ? end : o + top.size
            if top.type == "moov" {
                var c = o + top.header
                while c < topEnd, let child = box(at: c), child.size >= 8 {
                    if child.type == "mvhd" {
                        try? h.seek(toOffset: c + child.header)
                        guard let d = try? h.read(upToCount: 12), d.count == 12 else { return nil }
                        let b = [UInt8](d)
                        let secs = b[0] == 1 ? b[4..<12].reduce(UInt64(0)) { $0 << 8 | UInt64($1) } : b[4..<8].reduce(UInt64(0)) { $0 << 8 | UInt64($1) }
                        guard secs > 0 else { return nil }
                        let unix = secs >= 2_082_844_800 ? Double(secs - 2_082_844_800) : Double(secs) // seconds from 1904
                        return Date(timeIntervalSince1970: unix)
                    }
                    c += child.size
                }
                return nil
            }
            o = topEnd
        }
        return nil
    }

    /// iPhones write the lens ("iPhone 15 back camera 6.86mm") in a metadata track: searched in the first and last megabyte, as ingest does.
    static func lensInBytes(_ file: URL, size: Int) -> String? {
        guard let h = try? FileHandle(forReadingFrom: file) else { return nil }
        defer { try? h.close() }
        let n = min(size, 1 << 20)
        var buf = (try? h.read(upToCount: n)) ?? Data()
        try? h.seek(toOffset: UInt64(max(0, size - n)))
        buf += (try? h.read(upToCount: n)) ?? Data()
        let s = String(decoding: buf.map { $0 < 0x80 ? $0 : 0x01 }, as: UTF8.self) // bytes above 127 are never [ \w] in JS: any other non-word byte
        return s.firstMatch(of: #/(?i)(front|back)[ A-Za-z0-9_]{0,24}camera/#).map { String($0.1).lowercased() }
    }

    static func isoDate(_ s: String) -> Date? {
        let fixed = s.replacing(#/([+-]\d\d)(\d\d)$/#) { "\($0.1):\($0.2)" }
        for o: ISO8601DateFormatter.Options in [[.withInternetDateTime], [.withInternetDateTime, .withFractionalSeconds]] {
            let f = ISO8601DateFormatter(); f.formatOptions = o
            if let d = f.date(from: fixed) { return d }
        }
        return nil
    }

    /// "YYYY-MM-DDTHH:MM" as local time (JS Date.parse of a date-time without a zone).
    static func localDate(_ s: String) -> Date? {
        let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.timeZone = .current; f.dateFormat = "yyyy-MM-dd'T'HH:mm"
        return f.date(from: s)
    }

    // MARK: photo

    static func readImage(_ file: URL, ext: String, _ f: inout Facts) throws {
        guard let src = CGImageSourceCreateWithURL(file as CFURL, nil), CGImageSourceGetCount(src) > 0,
              let p = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any],
              let w = p[kCGImagePropertyPixelWidth] as? Int, let h = p[kCGImagePropertyPixelHeight] as? Int, w > 0 else { throw ReelError.failed("not a readable image") }
        try tooSmall(w, h)
        f.width = w; f.height = h
        f.orientation = CGImagePropertyOrientation(rawValue: (p[kCGImagePropertyOrientation] as? UInt32) ?? 1) ?? .up
        var it = f.item
        // what exifr reads: the head's metadata, of the formats it knows (below); anything else has none, as on the server
        let meta = exifrReads(file, ext: ext) ? p : [:]
        let exif = meta[kCGImagePropertyExifDictionary] as? [CFString: Any] ?? [:], tiff = meta[kCGImagePropertyTIFFDictionary] as? [CFString: Any] ?? [:]
        // exifr: DateTimeOriginal, else CreateDate (DateTimeDigitized), read as local time
        if let s = (exif[kCGImagePropertyExifDateTimeOriginal] ?? exif[kCGImagePropertyExifDateTimeDigitized]) as? String, let d = exifDate(s) {
            it.taken = wall(d); it.epoch = d.timeIntervalSince1970 * 1000
        }
        if let g = meta[kCGImagePropertyGPSDictionary] as? [CFString: Any], let la = g[kCGImagePropertyGPSLatitude] as? Double, let lo = g[kCGImagePropertyGPSLongitude] as? Double {
            it.gps = GPS(lat: (g[kCGImagePropertyGPSLatitudeRef] as? String) == "S" ? -la : la, lon: (g[kCGImagePropertyGPSLongitudeRef] as? String) == "W" ? -lo : lo)
        }
        let make = tiff[kCGImagePropertyTIFFMake] as? String
        let tall = Double(max(w, h)) / Double(min(w, h))
        it.origin = make != nil ? "camera" : ext == "png" && tall > 1.9 && tall < 2.4 ? "screenshot" : "saved"
        let lens = (exif[kCGImagePropertyExifLensModel] as? String) ?? ""
        it.lens = lens.range(of: "front", options: .caseInsensitive) != nil ? "front" : lens.range(of: "back|rear", options: [.regularExpression, .caseInsensitive]) != nil ? "back"
            : make.map { $0.range(of: "apple|samsung|google|huawei|xiaomi|oneplus|motorola|oppo|nothing", options: [.regularExpression, .caseInsensitive]) == nil } == true ? "dedicated" : nil
        if it.lens == nil { it.extra["lens"] = .null }
        f.item = it
    }

    /// Whether exifr 7 (ingest.mjs readImage) finds any metadata in this file: JPEG, TIFF, PNG; HEIC/AVIF only when the ftyp box is at most
    /// 50 bytes and lists the brand ("heic"/"avif") among its compatible brands (HeifFileParser.canHandle). Newer iPhone HEICs have a
    /// 52-byte ftyp, so the engine sees no date, place or camera in them: we do the same, so ids, seeds and caches line up.
    /// ponytail: an engine quirk kept on purpose; when the engine reads them, drop this.
    static func exifrReads(_ file: URL, ext: String) -> Bool {
        switch ext {
        case "jpg", "jpeg", "tif", "tiff", "png": return true
        case "heic", "heif", "avif":
            guard let h = try? FileHandle(forReadingFrom: file), let d = try? h.read(upToCount: 64), d.count >= 16 else { return false }
            try? h.close()
            let b = [UInt8](d), size = Int(b[2]) << 8 | Int(b[3])
            guard b[0] == 0, b[1] == 0, size <= 50 else { return false }
            let want = ext == "avif" ? "avif" : "heic"
            return stride(from: 16, to: min(size, b.count - 3), by: 4).contains { String(bytes: b[$0..<$0 + 4], encoding: .isoLatin1) == want }
        default: return false
        }
    }

    static func exifDate(_ s: String) -> Date? {
        let parts = s.trimmingCharacters(in: .whitespaces).split(separator: " ")
        let ymd = parts.first?.split(separator: ":").compactMap { Int($0) } ?? []
        guard ymd.count == 3 else { return nil }
        var c = DateComponents(year: ymd[0], month: ymd[1], day: ymd[2], hour: 0, minute: 0, second: 0)
        if parts.count > 1 { let hms = parts[1].split(separator: ":").compactMap { Int($0) }; if hms.count == 3 { c.hour = hms[0]; c.minute = hms[1]; c.second = hms[2] } }
        return Calendar.current.date(from: c)
    }
}
