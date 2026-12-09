import CoreText
import Foundation
import ReelCore

/// RushesHost.measureText with Core Text, picking faces the way Skia picked them on the Mac (js/README.md "Known differences",
/// js/jsc-check/main.swift): a font a genre registered under its own name is that file; otherwise the family's face registered LAST
/// (lib/text.mjs registers the folder in name order), whatever weight is asked, a variable face at exactly that weight; no liga/clig/calt
/// when letters are spaced; anything else from the system (Georgia, Helvetica Neue). The bundle's width tables cover the faces Core Text
/// measures otherwise (Londrina Solid, Jost 600), so widths here are only used where they agree with Skia.
public final class CoreTextMeasure: TextMeasuring, @unchecked Sendable {
    struct Face { let family: String; let file: String; let desc: CTFontDescriptor; let variable: Bool }
    let faces: [Face]
    private var cache: [String: CTFont] = [:]
    private let lock = NSLock()

    /// `fonts`: a folder of .ttf files (ReelSprites' resources, or the engine's assets/fonts). Fonts are not registered process-wide.
    public init(fonts: URL) {
        let files = ((try? FileManager.default.contentsOfDirectory(at: fonts, includingPropertiesForKeys: nil)) ?? [])
            .filter { $0.pathExtension.lowercased() == "ttf" }.sorted { $0.lastPathComponent < $1.lastPathComponent }
        var list: [Face] = []
        for f in files {
            for d in (CTFontManagerCreateFontDescriptorsFromURL(f as CFURL) as? [CTFontDescriptor]) ?? [] {
                var family = CTFontCopyFamilyName(CTFontCreateWithFontDescriptor(d, 12, nil)) as String
                // lib/text.mjs registers these two under names of their own
                if f.lastPathComponent == "TikTokSans-Bold.ttf" { family = "TikTok Sans" }
                if f.lastPathComponent == "LeagueGothic-Regular.ttf" { family = "League Gothic" }
                list.append(Face(family: family, file: f.lastPathComponent, desc: d, variable: f.lastPathComponent.contains("-Variable")))
            }
        }
        faces = list
    }

    public func measure(_ text: String, family: String, size: Double, letterSpacing: Double, weight: String, italic: Bool) -> TextMetrics {
        measure(text, family: family, size: size, letterSpacing: letterSpacing, weight: weight, italic: italic, file: nil)
    }

    /// `file`: the font file a genre registered under `family` (js/shims/canvas.mjs aliases), matched here by its file name.
    public func measure(_ text: String, family: String, size: Double, letterSpacing: Double, weight: String, italic: Bool, file: String?) -> TextMetrics {
        var attrs: [CFString: Any] = [kCTFontAttributeName: font(family, size, Int(weight) ?? 400, italic, file, letterSpacing != 0)]
        if letterSpacing != 0 { attrs[kCTKernAttributeName] = letterSpacing; attrs[kCTLigatureAttributeName] = 0 }
        let line = CTLineCreateWithAttributedString(CFAttributedStringCreate(nil, text as CFString, attrs as CFDictionary))
        let width = CTLineGetTypographicBounds(line, nil, nil, nil), ink = CTLineGetImageBounds(line, nil)
        return TextMetrics(width: width, ascent: Double(ink.maxY), descent: Double(-ink.minY), left: Double(-ink.minX), right: Double(ink.maxX))
    }

    static let spacedOff: [[CFString: Any]] = ["liga", "clig", "calt"].map { [kCTFontOpenTypeFeatureTag: $0, kCTFontOpenTypeFeatureValue: 0] }

    func font(_ family: String, _ size: Double, _ weight: Int, _ italic: Bool, _ file: String?, _ spaced: Bool) -> CTFont {
        let key = "\(family)|\(size)|\(weight)|\(italic)|\(file ?? "")|\(spaced)"
        lock.lock(); defer { lock.unlock() }
        if let f = cache[key] { return f }
        var d: CTFontDescriptor
        let named = file.flatMap { p in faces.last { $0.file == URL(fileURLWithPath: p).lastPathComponent } }
        if let face = named ?? faces.last(where: { $0.family.caseInsensitiveCompare(family) == .orderedSame }) {
            d = face.variable ? CTFontDescriptorCreateCopyWithVariation(face.desc, NSNumber(value: 0x7767_6874), CGFloat(weight)) : face.desc // 'wght'
        } else {
            let sys = ["Georgia", "Helvetica Neue", "Arial"].contains(family) ? family : "Helvetica Neue"
            let w: CGFloat = weight >= 700 ? 0.4 : weight >= 600 ? 0.3 : weight >= 500 ? 0.23 : 0
            d = CTFontDescriptorCreateWithAttributes([kCTFontFamilyNameAttribute: sys, kCTFontTraitsAttribute: [kCTFontWeightTrait: w,
                kCTFontSymbolicTrait: italic ? CTFontSymbolicTraits.traitItalic.rawValue : 0]] as CFDictionary)
        }
        if spaced { d = CTFontDescriptorCreateCopyWithAttributes(d, [kCTFontFeatureSettingsAttribute: CoreTextMeasure.spacedOff] as CFDictionary) }
        let f = CTFontCreateWithFontDescriptor(d, CGFloat(size), nil)
        cache[key] = f
        return f
    }
}
