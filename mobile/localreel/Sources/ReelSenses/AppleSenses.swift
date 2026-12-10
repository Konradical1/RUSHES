import AVFoundation
import Foundation
import ReelCore
import UniformTypeIdentifiers

/// The engine's ingest (lib/ingest.mjs) on Apple's frameworks: AVFoundation (probe, frames), Vision (faces, text, mirror check, hands,
/// scene labels), Sound Analysis (labels), Speech (words, on device only). One decoder at a time; frames stream through and are dropped.
/// Cancel the task to stop; `progress(fraction, what)` reports each item's passes.
public struct AppleSenses: MediaSensing {
    public var progress: (@Sendable (Double, String) -> Void)?
    /// Scene labels (`item.labels`: each frame's top 8 at confidence >= 0.3) for a notes maker that cannot see pictures. Not in the engine.
    public var sceneLabels: Bool
    /// Speech to text (SpeechTranscriber, installed English model only).
    public var speech: Bool

    public init(sceneLabels: Bool = true, speech: Bool = true, progress: (@Sendable (Double, String) -> Void)? = nil) {
        self.sceneLabels = sceneLabels; self.speech = speech; self.progress = progress
    }

    public func probe(_ file: URL) async throws -> SensedItem { try await Probe.facts(file).item }

    public func sense(_ file: URL, id: String, workspace: Workspace) async throws -> SensedItem {
        var f = try await Probe.facts(file)
        f.item.id = id
        return try await grab(f, dir: workspace.dir("frames"))
    }

    // MARK: the roll

    public struct Roll: Sendable {
        /// In time order, ids c01... given before repeats were left out (as ingest does); places labelled, GPS dropped.
        public var items: [SensedItem]
        /// `{name, why}`: not media, unreadable, too small or short, a repeat of another.
        public var skipped: [(name: String, why: String)]
    }

    /// ingest(): every file probed, ids in time order, each sensed in turn, the bad and the repeats left out, places labelled.
    public func roll(_ files: [URL], workspace: Workspace) async throws -> Roll {
        var skipped: [(String, String)] = [], found: [Probe.Facts] = []
        // a Live Photo given as its two files (IMG_1.HEIC + IMG_1.MOV, as a folder copied off the phone has it): the still alone, as the
        // photo picker gives it, else the reel shows one moment twice back to back
        let stem = { (u: URL) in u.deletingPathExtension().path.lowercased() }
        let stills = Set(files.filter { UTType(filenameExtension: $0.pathExtension)?.conforms(to: .image) == true }.map(stem))
        let motion = Set(files.filter { UTType(filenameExtension: $0.pathExtension)?.conforms(to: .movie) == true && stills.contains(stem($0)) })
        for m in motion.sorted(by: { $0.path < $1.path }) { skipped.append((m.lastPathComponent, "the moving part of a Live Photo (its still is used)")) }
        for file in files where !motion.contains(file) {
            do { found.append(try await Probe.facts(file)) } catch { skipped.append((file.lastPathComponent, Self.why(error))) }
        }
        found = found.enumerated().sorted { $0.element.item.epoch != $1.element.item.epoch ? $0.element.item.epoch < $1.element.item.epoch : $0.offset < $1.offset }.map(\.element)
        for i in found.indices { found[i].item.id = String(format: "c%02d", i + 1) }
        let dir = try workspace.dir("frames")
        var items: [SensedItem] = []
        for f in found {
            try Task.checkCancellation()
            do { items.append(try await grab(f, dir: dir)) } catch is CancellationError { throw CancellationError() } catch {
                skipped.append((f.item.name, "could not be decoded (\(String(Self.why(error).prefix(140))))"))
            }
        }
        let twins = Ingest.duplicates(items)
        for t in twins { skipped.append((items[t.item].name, "duplicate of \(items[t.of].name)")) }
        let drop = Set(twins.map(\.item))
        items = items.enumerated().filter { !drop.contains($0.offset) }.map(\.element)
        Ingest.labelPlaces(&items)
        return Roll(items: items, skipped: skipped)
    }

    static func why(_ e: Error) -> String { (e as? ReelError)?.description ?? e.localizedDescription }

    /// What this device's senses can do: speech to text (an installed English model) and scene labels (Vision's classifier).
    public static func capabilities() async -> (speech: String, labels: String) {
        let speech = await Hearing.locale().map { "on device (\($0.identifier(.bcp47)) installed)" } ?? "unavailable (no installed English SpeechTranscriber model)"
        var labels = "unavailable (Vision cannot classify here)"
        if let ctx = CGContext(data: nil, width: 64, height: 64, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                               bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue), let img = ctx.makeImage(), See.labels(.image(img)) != nil {
            labels = "available"
        }
        return (speech, labels)
    }

    // MARK: one item (ingest.mjs grab)

    func grab(_ f: Probe.Facts, dir: URL) async throws -> SensedItem {
        var it = f.item
        let base = dir.appendingPathComponent(it.id).path
        let id = it.id, report = progress
        let say: (Double, String) -> Void = { x, what in report?(x, "\(id) \(what)") }
        var samples: [Double] = [] // the 6 fps pass's seconds, for the one-pass frame times
        if it.kind == "video" {
            do { samples = try await senseClip(&it, facts: f, say: say) } catch is CancellationError { throw CancellationError() } catch {
                Log.warn("senses: \(it.id) pass failed (\(error)): frames spread evenly")
                it.marks = nil; it.extra["marks"] = .null
            }
        }
        // RUSHES_ONEPASS: a clip the mirror check does not read takes the pass's nearest sample (its time to 2 dp)
        let onePass = it.kind == "video" && (it.origin == "screenshot" || it.lens == "back" || it.lens == "dedicated") && !samples.isEmpty
        let times = it.kind == "video" ? Ingest.pickTimes(dur: it.dur, faces: it.marks?.faces ?? [], speech: it.marks?.speech, loud: it.marks?.loud ?? [], cuts: it.marks?.cuts ?? []) : [0]
        let mirrorCheck = !(it.origin == "screenshot" || it.lens == "back" || it.lens == "dedicated")
        say(0.8, "frames")
        var shot = try await shoot(it, f, base: base, times: times, flip: false, snap: onePass ? samples : nil, score: mirrorCheck && it.kind == "video")
        guard !shot.frames.isEmpty else { throw ReelError.failed("no picture in this video") }
        if shot.lastMissing { it.dur = shot.frames.last!.t } // a file cut off promises more than it holds
        var photo = shot.image // the photo as Vision reads it: its 1568 JPEG
        if it.kind == "photo" {
            if let img = photo {
                it.faces = [FaceSample(.init(t: 0, boxes: See.faces(.image(img)).map { Array($0.prefix(4)) }))]
                // Text is read from the file itself: from the re-made 1568 picture the iPhone read "You'll" as "YouiẠl" in a small chat
                // screenshot, and read it right from the file.
                let text = See.text(Frames.whole(URL(fileURLWithPath: it.file)) ?? .image(img))
                it.text = text
                if !text.contains(where: { $0.s.contains(#/\p{L}{3}/#) }) { // no text: the describer gets 1024, made from the 1568 frame
                    let (w, h) = FFScale.fitDown(w: img.width, h: img.height, maxW: Frames.long, maxH: Frames.long)
                    if let small = Frames.fit(img, w, h) {
                        photo = try Frames.jpeg(small, to: URL(fileURLWithPath: base + "-s.jpg"))
                        shot.frames = [Frame(.init(file: base + "-s.jpg", t: 0))]
                    }
                }
                it.look = Frames.look(photo!)
            } else { it.faces = nil; it.text = nil; it.extra["faces"] = .null; it.extra["text"] = .null; it.extra["look"] = .null }
        }
        // a back camera, a dedicated camera and a screen capture never mirror; everything else is read both ways round
        it.mirrored = mirrorCheck ? nil : false
        if mirrorCheck {
            let recorded = it.kind == "photo" ? photo.map { See.readable(.image($0)) } ?? 0 : shot.scores.reduce(0, +)
            let flipped = try await shoot(it, f, base: base + "-m", times: shot.frames.map(\.t), flip: true, snap: nil, score: true)
            let flippedScore = it.kind == "photo" ? flipped.photoScore : flipped.scores.reduce(0, +)
            it.mirrored = Ingest.mirrorVerdict(recorded: recorded, flipped: flippedScore)
            if it.mirrored == true { shot.frames = flipped.frames } else { for fr in flipped.frames { try? FileManager.default.removeItem(atPath: fr.file) } }
            if it.mirrored == nil { it.extra["mirrored"] = .null }
        }
        it.frames = shot.frames
        if it.kind == "video" { try thin(&it) }
        if let (w, h) = Frames.size(URL(fileURLWithPath: it.frames[0].file)) { it.aspect = Ingest.fixed(Double(w) / Double(h), 3) }
        if sceneLabels { labels(&it) }
        say(1, "done")
        return it
    }

    struct Shot { var frames: [Frame] = []; var scores: [Double] = []; var lastMissing = false; var photoScore = 0.0; var image: CGImage? }

    /// `shoot`: a photo's still at 1568, or a clip's frames at 1024 (each wanted second exact, or the pass's nearest sample), as JPEGs.
    /// `score`: the mirror check's readability of each frame, read while it is in hand.
    func shoot(_ it: SensedItem, _ f: Probe.Facts, base: String, times: [Double], flip: Bool, snap: [Double]?, score: Bool) async throws -> Shot {
        var out = Shot()
        let file = URL(fileURLWithPath: it.file)
        if it.kind == "photo" {
            guard let still = Frames.still(file, bound: Frames.read, flip: flip) else { return out }
            let img = try Frames.jpeg(still, to: URL(fileURLWithPath: base + ".jpg"))
            out.frames = [Frame(.init(file: base + ".jpg", t: 0))]
            out.image = img
            if score { out.photoScore = See.readable(.image(img)) }
            return out
        }
        let size = FFScale.fitDown(w: f.uprightWidth, h: f.uprightHeight, maxW: Frames.long, maxH: Frames.long)
        let gen = Frames.generator(file, size: size)
        for (i, t) in times.enumerated() {
            try Task.checkCancellation()
            let near = snap.flatMap { Ingest.nearest($0, t) }
            let at = near.map { Ingest.fixed($0, 2) } ?? t
            guard let frame = await Frames.grab(gen, at: near ?? t, size: size, flip: flip) else { if i == times.count - 1 { out.lastMissing = true }; continue }
            let url = URL(fileURLWithPath: "\(base)-\(i).jpg")
            let img = try Frames.jpeg(frame, to: url)
            out.frames.append(Frame(.init(file: url.path, t: at)))
            if score { out.scores.append(See.readable(.image(img))) }
        }
        return out
    }

    /// `thin`: the 3 most detailed frames (largest files, a second apart) stay 1024; the rest get a 512 copy (`small`).
    func thin(_ it: inout SensedItem) throws {
        if it.frames.count <= 3 { for i in it.frames.indices { it.frames[i].big = true }; return }
        let sizes = it.frames.map { ((try? FileManager.default.attributesOfItem(atPath: $0.file)[.size]) as? Int) ?? 0 }
        let big = Set(Ingest.bigFrames(times: it.frames.map(\.t), sizes: sizes))
        for i in it.frames.indices {
            if big.contains(i) { it.frames[i].big = true; continue }
            let small = it.frames[i].file.replacingOccurrences(of: ".jpg", with: "-s.jpg", options: [.anchored, .backwards])
            if let img = Frames.still(URL(fileURLWithPath: it.frames[i].file), bound: Frames.small) { try Frames.jpeg(img, to: URL(fileURLWithPath: small)) }
            it.frames[i].small = small
        }
    }

    func labels(_ it: inout SensedItem) {
        var out: [SceneLabel] = [], ran = false
        for fr in it.frames {
            guard let img = Frames.still(URL(fileURLWithPath: fr.file), bound: Frames.small), let got = See.labels(.image(img)) else { continue }
            ran = true
            out += got.map { SceneLabel(t: fr.t, label: $0.0, conf: Ingest.fixed($0.1, 2)) }
        }
        if ran { it.labels = out }
    }

    // MARK: a clip's senses (ingest.mjs senseClip)

    /// Marks, curve, faces, sounds, heard, words. Returns the 6 fps samples' seconds.
    func senseClip(_ it: inout SensedItem, facts: Probe.Facts, say: (Double, String) -> Void) async throws -> [Double] {
        let file = URL(fileURLWithPath: it.file), dur = it.dur
        var scene = VideoPass.Scene(), motion: [(Double, Double)] = [], faceFrames: [Ingest.FaceFrame] = [], last: [[Double]] = []
        let jpeg = SampleJPEG()
        try await VideoPass.run(file, facts: facts, dur: dur, progress: { say(0.6 * $0, "picture") }) { s, pb in
            motion.append((s.t, Double(String(format: "%f", scene.score(pb)))!))
            if !s.repeated { last = See.faces(jpeg.picture(pb, facts.orientation)) }
            faceFrames.append(.init(t: Ingest.fixed(s.t, 2), f: last))
        }
        var level: [(Double, Double)] = [], windows: [Ingest.SoundWindow]? = nil
        if it.hasAudio {
            say(0.6, "sound")
            let a = try await AudioPass.run(file)
            level = a.level; windows = a.windows
        }
        var marks = Marks(.init(cuts: Ingest.peaks(motion.filter { $0.0 >= 0.5 }, min: max(0.15, 4 * Ingest.median(motion.map(\.1)))),
                                loud: Ingest.peaks(level, min: Ingest.median(level.map(\.1)) + 8)))
        marks.extra["speech"] = .null
        it.curve = Ingest.curveOf(motion: motion, level: level, dur: dur)
        it.faces = faceFrames.map { FaceSample(.init(t: $0.t, boxes: $0.f.map { Array($0.prefix(4)) })) }
        let scored = Ingest.expressionScores(faceFrames)
        marks.faces = Ingest.peaks(scored, min: 3)
        marks.peak = Ingest.fixed(scored.reduce(0) { max($0, $1.1) }, 2)
        for k in ["sounds", "heard", "words"] { it.extra[k] = .null }
        if !it.hasAudio { it.sounds = []; it.heard = []; it.words = [] } // no sound track: nothing to hear, for certain
        else if let windows { it.sounds = Ingest.soundSpans(windows) }
        if let sounds = it.sounds, sounds.contains(where: { Ingest.isVoice($0.label) }) {
            say(0.75, "speech")
            if speech, let said = try? await Hearing.transcribe(file) {
                let clean = Ingest.cleanHeard(said, sounds: sounds)
                it.heard = clean.heard; it.words = clean.words
            }
            if let t0 = it.heard?.first?.t0 { marks.speech = t0 }
        } else if it.sounds != nil { it.heard = [] }
        it.marks = marks
        return motion.map(\.0)
    }

    // MARK: hands (censor.mjs findHands)

    /// sense.swift hands on what findHands reads: a photo's frame, or every 6 fps sample of a clip (the faces' seconds).
    /// `[(t, [[x, y, w, h, confidence, mid]])]`.
    public func hands(of item: SensedItem) async throws -> [(t: Double, hands: [[Double]])] {
        if item.kind == "photo" {
            guard let fr = item.frames.first, let img = Frames.still(URL(fileURLWithPath: fr.file), bound: 100_000) else { return [] }
            return [(0, See.hands(.image(img)))]
        }
        let f = try await Probe.facts(URL(fileURLWithPath: item.file))
        var out: [(Double, [[Double]])] = []
        try await VideoPass.run(URL(fileURLWithPath: item.file), facts: f, dur: item.dur) { s, pb in
            out.append((Ingest.fixed(s.t, 2), s.repeated ? out.last?.1 ?? [] : See.hands(.buffer(pb, f.orientation))))
        }
        return out
    }

    /// censor.mjs: a raised middle finger (mid >= 1.25) in the item. The boxes to pixelate `[{t, boxes}]` (a photo: every hand, flipped back
    /// when the describer saw it mirrored; a clip: the raised fingers only), or nil: none found, so the engine leaves the item out.
    public func findHands(_ item: SensedItem) async -> [FaceSample]? {
        guard let seen = try? await hands(of: item) else { return nil }
        let photo = item.kind == "photo", flip = photo && item.mirrored == true
        var rude = false, out: [FaceSample] = []
        for (t, hs) in seen {
            var boxes: [[Double]] = []
            for h in hs {
                let r = (h.count > 5 ? h[5] : 0) >= 1.25
                rude = rude || r
                if photo || r { boxes.append([flip ? 1 - h[0] - h[2] : h[0], h[1], h[2], h[3]]) }
            }
            if !boxes.isEmpty { out.append(FaceSample(.init(t: t, boxes: boxes))) }
        }
        return rude ? out : nil
    }
}
