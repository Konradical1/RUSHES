import CoreText
import Foundation
import ReelCore

/// The engine's fonts (SIL OFL 1.1, licence files beside them in Resources/fonts), registered for this process with Core Text.
/// Families as the engine names them: "TikTok Sans" (Bold 700: every caption in recap/roast), "League Gothic" (plain cards), and the genre faces.
public enum Fonts {
    /// The .ttf files (flattened into the bundle by `.process`; licences beside them).
    public static var files: [URL] {
        (Bundle.module.urls(forResourcesWithExtension: "ttf", subdirectory: nil) ?? []).sorted { $0.lastPathComponent < $1.lastPathComponent }
    }

    /// Registers every bundled .ttf once (safe to call again). Returns the font files registered.
    @discardableResult
    public static func registerBundled() -> [URL] {
        lock.lock()
        defer { lock.unlock() }
        if let done { return done }
        let files = Fonts.files
        for f in files {
            var error: Unmanaged<CFError>?
            if !CTFontManagerRegisterFontsForURL(f as CFURL, .process, &error) {
                Log.warn("font not registered: \(f.lastPathComponent) (\(error?.takeRetainedValue().localizedDescription ?? "?"))")
            }
        }
        done = files
        return files
    }

    // MARK: - Faces, picked the way Skia picked them on the Mac (js/README.md "Known differences", js/jsc-check)

    struct Face { let family: String; let file: String; let desc: CTFontDescriptor; let variable: Bool }

    /// In the order lib/text.mjs registers them (its readdirSync order: sorted by file name). text.mjs names two files itself.
    static let faces: [Face] = {
        registerBundled().flatMap { f -> [Face] in
            ((CTFontManagerCreateFontDescriptorsFromURL(f as CFURL) as? [CTFontDescriptor]) ?? []).map { d in
                let name = f.lastPathComponent
                let family = name == "TikTokSans-Bold.ttf" ? "TikTok Sans" : name == "LeagueGothic-Regular.ttf" ? "League Gothic"
                    : CTFontCopyFamilyName(CTFontCreateWithFontDescriptor(d, 12, nil)) as String
                return Face(family: family, file: name, desc: d, variable: name.contains("-Variable"))
            }
        }
    }()
    /// Families a genre registers under a name of its own (lib/genres/mission.mjs: 'Passion One Black').
    static let aliases = ["Passion One Black": "PassionOne-Black.ttf"]
    private static let spacedFeatures: [[CFString: Any]] = ["liga", "clig", "calt"].map { [kCTFontOpenTypeFeatureTag: $0, kCTFontOpenTypeFeatureValue: 0] }
    nonisolated(unsafe) private static var cache: [String: CTFont] = [:]

    /// The face Skia drew: an alias's file; else the family's face registered LAST whatever weight is asked (Skia's quirk), a variable face
    /// at exactly that weight; else the font string's fallback from the system ("Helvetica Neue"; Georgia, Arial are system faces too).
    /// Spaced text gets no liga/clig/calt (CSS letter-spacing, as Skia did).
    static func font(_ family: String, size: Double, weight: Int, italic: Bool, spaced: Bool) -> CTFont {
        let key = "\(family)|\(size)|\(weight)|\(italic)|\(spaced)", faces = Fonts.faces // (faces registers under the same lock: read it first)
        lock.lock(); defer { lock.unlock() }
        if let f = cache[key] { return f }
        var d: CTFontDescriptor
        let face = aliases[family].flatMap { file in faces.last { $0.file == file } } ?? faces.last { $0.family.caseInsensitiveCompare(family) == .orderedSame }
        if let face {
            d = face.variable ? CTFontDescriptorCreateCopyWithVariation(face.desc, NSNumber(value: 0x7767_6874), CGFloat(weight)) : face.desc // 'wght'
        } else {
            let sys = ["Georgia", "Helvetica Neue", "Arial"].contains(family) ? family : "Helvetica Neue"
            let w: CGFloat = weight >= 700 ? 0.4 : weight >= 600 ? 0.3 : weight >= 500 ? 0.23 : 0
            d = CTFontDescriptorCreateWithAttributes([kCTFontFamilyNameAttribute: sys,
                kCTFontTraitsAttribute: [kCTFontWeightTrait: w, kCTFontSymbolicTrait: italic ? CTFontSymbolicTraits.traitItalic.rawValue : 0]] as CFDictionary)
        }
        if spaced { d = CTFontDescriptorCreateCopyWithAttributes(d, [kCTFontFeatureSettingsAttribute: spacedFeatures] as CFDictionary) }
        let f = CTFontCreateWithFontDescriptor(d, CGFloat(size), nil)
        cache[key] = f
        return f
    }

    /// A CSS font as the engine writes it (`${italic }${weight} ${size}px "Family", "Helvetica Neue", Arial, sans-serif`), js/shims/canvas.mjs parseFont.
    struct CSS: Hashable { var italic = false, weight = 400, size = 10.0, family = "sans-serif" }
    static func parse(_ css: String) -> CSS {
        guard let m = css.firstMatch(of: #/^\s*(italic\s+)?(?:(normal|bold|\d{3})\s+)?([\d.]+)px\s+(?:"([^"]+)"|'([^']+)'|([^,]+))/#) else { return CSS() }
        let w = m.2.map(String.init)
        return CSS(italic: m.1 != nil, weight: w == "bold" ? 700 : w.flatMap { Int($0) } ?? 400, size: Double(m.3) ?? 10,
                   family: String(m.4 ?? m.5 ?? m.6 ?? "sans-serif").trimmingCharacters(in: .whitespaces))
    }

    private static let lock = NSLock()
    nonisolated(unsafe) private static var done: [URL]?
}
