import CoreGraphics
import CoreText
import Foundation
import ImageIO
import ReelCore

/// Core Text / Core Graphics drawing of the engine's text.mjs and dress.mjs: every caption, chat bubble, dress layer, speaker picture and
/// card the render plan records as draw lists (`sprite.drawn`, `cards[].comp`), and the canvas measureText the JS lays text out with.
public struct SpriteDrawer: TextMeasuring {
    /// Engine paths that live somewhere else here (a speaker's picture file), as RenderJob.files.
    public var files: [String: URL]
    /// Inner canvases (a caption's words, a bubble) by content, shared by every frame and sprite that draws them.
    let canvases: ImageLRU

    public init(files: [String: URL] = [:], canvasBudget: Int = 32 << 20) {
        self.files = files
        canvases = ImageLRU(budget: canvasBudget)
        Fonts.registerBundled()
    }

    /// canvas measureText (js/shims/canvas.mjs, RushesHost.measureText): advance width and ink bounds about the alphabetic baseline.
    public func measure(_ text: String, family: String, size: Double, letterSpacing: Double, weight: String, italic: Bool) -> TextMetrics {
        let spaced = letterSpacing != 0
        var attrs: [CFString: Any] = [kCTFontAttributeName: Fonts.font(family, size: size, weight: Int(weight) ?? 400, italic: italic, spaced: spaced)]
        if spaced { attrs[kCTKernAttributeName] = letterSpacing; attrs[kCTLigatureAttributeName] = 0 }
        let line = CTLineCreateWithAttributedString(CFAttributedStringCreate(nil, text as CFString, attrs as CFDictionary))
        let width = CTLineGetTypographicBounds(line, nil, nil, nil), ink = CTLineGetImageBounds(line, nil)
        return TextMetrics(width: width, ascent: Double(ink.maxY), descent: Double(-ink.minY), left: Double(-ink.minX), right: Double(ink.maxX))
    }

    /// One recorded drawing (a sprite frame, a card's comp) as a premultiplied RGBA image the size of its root canvas.
    public func draw(_ list: DrawList) -> CGImage? {
        Painter(list, file: picture, shared: canvases).render()
    }

    /// A picture file the JS drew (`{canvas: "file:<path>"}`: a speaker's PNG).
    func picture(_ path: String) -> CGImage? {
        let url = files[path] ?? URL(fileURLWithPath: path)
        guard let src = CGImageSourceCreateWithURL(url as CFURL, nil), let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else {
            Log.warn("sprites: no picture at \(url.path)")
            return nil
        }
        return img
    }
}

/// The overlays of a render plan, drawn lazily from its draw lists (`renderPlan` with `frames: true`): `image(id, index)` draws frame
/// `index` of `plan.sprite(id).drawn` once and keeps it while it is in use (LRU, `budget` bytes), so a frame at rest is one image however
/// long it holds. Thread-safe; two threads asking for the same new frame may both draw it.
public final class SpriteFrames: OverlayFrameProviding, @unchecked Sendable {
    public let plan: RenderPlan
    public let drawer: SpriteDrawer
    let frames: ImageLRU

    /// `budget`: bytes of drawn frames kept. Every frame of the 25-caption golden is 84 MB; the compositor walks the reel in order and
    /// needs only the sprites on screen, so 64 MB never redraws in practice.
    public init(plan: RenderPlan, files: [String: URL] = [:], budget: Int = 64 << 20) {
        self.plan = plan
        drawer = SpriteDrawer(files: files)
        frames = ImageLRU(budget: budget)
    }

    public func image(_ id: String, index: Int) throws -> CGImage? {
        guard let sprite = plan.sprite(id) else { return nil }
        guard let drawn = sprite.drawn else { throw ReelError.failed("sprite \(id) has no drawn frames: call renderPlan with frames: true") }
        guard drawn.indices.contains(index) else { return nil }
        let key = "\(id)#\(index)"
        if let img = frames.get(key) { return img }
        guard let img = drawer.draw(drawn[index]) else { throw ReelError.failed("sprite \(id) frame \(index) did not draw") }
        frames.put(key, img)
        return img
    }

    /// A card shot's own W x H drawing (`plan.cards[].comp`), nil when the card has none (a chat straight on its ground).
    public func card(shot: Int) -> CGImage? {
        guard let comp = plan.cards.first(where: { $0.shot == shot })?.comp else { return nil }
        let key = "card#\(shot)"
        if let img = frames.get(key) { return img }
        let img = drawer.draw(comp)
        if let img { frames.put(key, img) }
        return img
    }

    /// Bytes of frames held now.
    public var heldBytes: Int { frames.bytes + drawer.canvases.bytes }
}
