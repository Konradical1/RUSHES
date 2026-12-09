import CoreGraphics
import CoreText
import ReelCore
import XCTest
@testable import ReelSprites

final class ReelSpritesTests: XCTestCase {
    func testBundledFontsRegister() {
        XCTAssertEqual(Fonts.registerBundled().count, 14)
        let families = CTFontManagerCopyAvailableFontFamilyNames() as! [String]
        XCTAssertTrue(families.contains("TikTok Sans"), "TikTok Sans not registered")
        XCTAssertTrue(families.contains("League Gothic"), "League Gothic not registered")
        // Skia's quirk: a family draws the face registered last (Passion One: Black, then Bold), whatever weight is asked.
        XCTAssertTrue((CTFontCopyFullName(Fonts.font("Passion One", size: 40, weight: 900, italic: false, spaced: false)) as String).contains("Bold"))
        XCTAssertTrue((CTFontCopyFullName(Fonts.font("Passion One Black", size: 40, weight: 900, italic: false, spaced: false)) as String).contains("Black"))
    }

    /// The preblend tables against Skia's own edges (@napi-rs/canvas, a stem at coverage 0.5): white 187.7, grey 143.8, black 90.9.
    func testPreblendMatchesSkia() {
        let at = { (c: String) in Int(Preblend.table(Paint(.string(c))!)[128]) }
        XCTAssertEqual(at("#ffffff"), 188, accuracy: 1)
        XCTAssertEqual(at("#808080"), 144, accuracy: 1)
        XCTAssertEqual(at("#000000"), 91, accuracy: 1)
        XCTAssertEqual(at("rgba(255,255,255,0.55)"), at("#ffffff"), "alpha does not pick the table")
        XCTAssertEqual(RGBA.css("rgba(0,0,0,0.6)"), RGBA(r: 0, g: 0, b: 0, a: 0.6))
        XCTAssertEqual(RGBA.css("#3a3b41")?.g, 59.0 / 255)
    }

    /// A caption-like draw list (text.mjs textCanvas): middle baseline puts TikTok Sans's em box, split 1000:300, across y.
    func testCaptionDraws() throws {
        let font = #"700 78px "TikTok Sans", "Helvetica Neue", Arial, sans-serif"#
        let op: [String: Any] = ["m": [1, 0, 0, 1, 0, 0], "font": font, "lineWidth": 8, "lineJoin": "round", "textAlign": "center", "textBaseline": "middle"]
        var stroke = op, fill = op
        stroke["op"] = "strokeText"; stroke["args"] = ["H", 100, 60]; stroke["shadowColor"] = "rgba(0,0,0,0.6)"; stroke["shadowBlur"] = 8; stroke["shadowOffsetY"] = 2
        fill["op"] = "fillText"; fill["args"] = ["H", 100, 60]; fill["fillStyle"] = "#ffffff"
        let json = try JSONSerialization.data(withJSONObject: ["root": 1, "canvases": ["1": ["w": 200, "h": 120, "ops": [stroke, fill]]]])
        let img = try XCTUnwrap(SpriteDrawer().draw(try ReelJSON.decoder().decode(DrawList.self, from: json)))
        XCTAssertEqual(img.width, 200); XCTAssertEqual(img.height, 120)
        let px = GoldenSpriteTests.premultiplied(img)
        // White ink: 'H' sits from baseline 60 + 78 * (1000/1300 - 0.5) = 81.0 up to the cap height (55 px).
        let rows = (0..<120).filter { y in (0..<200).contains { px[(y * 200 + $0) * 4] > 128 } }
        XCTAssertEqual(Double(rows.max()! + 1), 81, accuracy: 1)
        XCTAssertEqual(Double(rows.min()!), 81 - 0.705 * 78, accuracy: 1)
    }
}
