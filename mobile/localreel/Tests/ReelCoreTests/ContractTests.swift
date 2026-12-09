import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers
import XCTest
@testable import ReelCore

/// The shared contracts against the golden makes (LOCALREEL_GOLDEN, skipped when unset): render plans, host exec kinds, pieces, probes,
/// overlays, the engine root. The fixtures come from js/dump-renderplan.mjs (renderplan.json, hostcalls.json).
final class ContractTests: XCTestCase {
    func goldens() throws -> [URL] {
        guard let root = ProcessInfo.processInfo.environment["LOCALREEL_GOLDEN"] else { throw XCTSkip("LOCALREEL_GOLDEN not set") }
        let base = URL(fileURLWithPath: root), fm = FileManager.default
        if fm.fileExists(atPath: base.appendingPathComponent("renderplan.json").path) { return [base] }
        let dirs = try fm.contentsOfDirectory(at: base, includingPropertiesForKeys: nil)
            .filter { fm.fileExists(atPath: $0.appendingPathComponent("renderplan.json").path) }.sorted { $0.path < $1.path }
        if dirs.isEmpty { throw XCTSkip("no renderplan.json under \(root): run node js/dump-renderplan.mjs") }
        return dirs
    }

    func same<T: Codable>(_ type: T.Type, _ url: URL) throws -> T {
        let data = try Data(contentsOf: url), typed = try ReelJSON.decoder().decode(T.self, from: data)
        let a = try JSONSerialization.jsonObject(with: data), b = try JSONSerialization.jsonObject(with: ReelJSON.encoder().encode(typed))
        if let d = diff(a, b, "$") { XCTFail("\(url.deletingLastPathComponent().lastPathComponent)/\(url.lastPathComponent): \(d)") }
        return typed
    }

    func hostcalls(_ dir: URL) throws -> JSONValue { try ReelJSON.read(JSONValue.self, from: dir.appendingPathComponent("hostcalls.json")) }

    // MARK: render plan

    func testRenderPlansRoundTrip() throws {
        for dir in try goldens() {
            let plan = try same(RenderPlan.self, dir.appendingPathComponent("renderplan.json"))
            let overlays = try same(OverlaysDump.self, dir.appendingPathComponent("overlays.json"))
            let mix = try same(MixPlan.self, dir.appendingPathComponent("mix.json"))
            XCTAssertEqual(plan.order.count, overlays.overlays.count, dir.lastPathComponent)
            XCTAssertEqual(plan.mix.sources.count, mix.sources.count, dir.lastPathComponent)
            XCTAssertEqual(plan.pictures.count, plan.tl.shots.count)
            XCTAssertEqual(plan.reel.frames, Reel.frame(plan.reel.total))
            let drawn = plan.captions.compactMap(\.sprite.drawn).map(\.count).reduce(0, +) + plan.layers.compactMap(\.sprite.drawn).map(\.count).reduce(0, +)
            print("renderplan ok: \(dir.lastPathComponent): \(plan.captions.count) captions, \(plan.layers.count) layers, \(plan.order.count) overlays, \(drawn) frames drawn, \(plan.pictures.count) pictures, \(plan.mix.sources.count) sounds; extra keys: \(extraKeys(in: plan).filter { !$0.key.hasPrefix("Shot.") && !$0.key.hasPrefix("Timeline.") }.keys.sorted())")
        }
    }

    // MARK: exec kinds

    func testExecKindsAgreeWithTheJS() throws {
        var total = [String: Int]()
        for dir in try goldens() {
            let h = try hostcalls(dir)
            let fflog = try String(contentsOf: dir.appendingPathComponent("ff.log"), encoding: .utf8).split(separator: "\n")
                .map { try ReelJSON.decoder().decode(JSONValue.self, from: Data($0.utf8))["args"]?.array?.compactMap(\.string) ?? [] }
            let kinds = h["fflog"]?.array?.compactMap(\.string) ?? []
            XCTAssertEqual(fflog.count, kinds.count, dir.lastPathComponent)
            for (args, js) in zip(fflog, kinds) {
                let k = HostExec(cmd: "ffmpeg", args: args).kind
                XCTAssertEqual(k.rawValue, js, "\(dir.lastPathComponent) ff.log: \(args.prefix(8).joined(separator: " "))")
                XCTAssertNotEqual(k, .unknown)
                total["ff.log " + k.rawValue, default: 0] += 1
            }
            for c in h["calls"]?.array ?? [] where c["fn"]?.string == "exec" {
                let a = c["args"]?.array ?? [], x = HostExec(cmd: a[0].string ?? "", args: a[1].array?.compactMap(\.string) ?? [])
                XCTAssertEqual(x.kind.rawValue, c["kind"]?.string, "\(dir.lastPathComponent) host call \(c["i"]?.int ?? -1)")
                total["host " + x.kind.rawValue, default: 0] += 1
            }
        }
        // Kinds no golden has, in the engine's own argument shapes (censor.mjs, transitions.mjs, sounds.mjs, rushes.mjs).
        let made: [([String], HostExec.Kind)] = [
            (["-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-f", "lavfi", "-i", "sine=frequency=1000:sample_rate=48000:duration=2,volume=1.4,afade=t=in:d=0.01,afade=t=out:st=1.980:d=0.02", "-ac", "2", "/e/cache/bleep-3.wav"], .bleepTone),
            (["-f", "lavfi", "-i", "anoisesrc=d=1:c=pink", "-t", "1.2", "-ar", "48000", "-ac", "2", "/e/assets/genres/nature/wind-1a2b3c4d.wav"], .synthSound),
            (["-ss", "0.500", "-t", "0.800", "-i", "/e/assets/leaks-local/leak-02.mp4", "-vn", "-af", "afade=t=in:d=0.03,afade=t=out:st=0.700:d=0.1", "-ar", "48000", "-ac", "2", "/w/leaks/leak-02-0.5-0.8.wav"], .leakSound),
            (["-loglevel", "info", "-i", "/e/assets/sfx-local/fah.mp3", "-vn", "-af", "apad=whole_dur=0.5,ebur128=peak=true", "-f", "null", "-"], .fxLevel),
            (["-i", "/w/pieces/p02.mp4", "-vf", Self.mosaic + ",format=yuv420p", "-c:a", "copy", "/w/pieces/p02-censored.mp4"], .censorMosaic),
            (["-i", "/w/vo/a.wav", "-f", "lavfi", "-i", "sine=frequency=1000:sample_rate=24000:duration=0.32", "-i", "/w/vo/b.wav", "-filter_complex", "[0:a]aresample=24000[s0];[1:a]adelay=40[s1];[2:a]aresample=24000[s2];[s0][s1][s2]concat=n=3:v=0:a=1[out]", "-map", "[out]", "/w/vo/bleeped-00.wav"], .bleepVoice),
        ]
        for (a, k) in made { XCTAssertEqual(HostExec(cmd: "ffmpeg", args: a).kind, k, a.joined(separator: " ")) }
        print("exec kinds: \(total.sorted { $0.key < $1.key }.map { "\($0.key) \($0.value)" }.joined(separator: ", "))")
    }

    // MARK: pieces and probes

    static let mosaic = "split[cz0][cz1];[cz1]crop=w=324:h=480:x='if(lt(t,0.2),108,if(lt(t,0.6),108+108*(t-0.2)/0.400,if(lt(t,1.1),216+54*(t-0.6)/0.500,270)))':y='if(lt(t,0.2),384,if(lt(t,0.6),384+96*(t-0.2)/0.400,if(lt(t,1.1),480+-144*(t-0.6)/0.500,336)))',scale=6:8:flags=area,scale=324:480:flags=neighbor[cz2];[cz0][cz2]overlay=x='if(lt(t,0.2),108,if(lt(t,0.6),108+108*(t-0.2)/0.400,if(lt(t,1.1),216+54*(t-0.6)/0.500,270)))':y='if(lt(t,0.2),384,if(lt(t,0.6),384+96*(t-0.2)/0.400,if(lt(t,1.1),480+-144*(t-0.6)/0.500,336)))'"

    func testMosaicAndSilenceParse() throws {
        // censor.mjs mosaicOf([{t:.2,box:[.1,.2,.3,.25]},{t:.6,box:[.2,.25,.3,.25]},{t:1.1,box:[.3,.2,.2,.2]}], 1080, 1920), run 2026-12-09.
        let m = try XCTUnwrap(PieceDescriptor.mosaics(from: Self.mosaic).first)
        XCTAssertEqual([m.bw, m.bh, m.cols, m.rows], [324, 480, 6, 8])
        XCTAssertEqual(m.keys, [.init(t: 0.2, x: 108, y: 384), .init(t: 0.6, x: 216, y: 480), .init(t: 1.1, x: 270, y: 336)])
        XCTAssertEqual(m.at(0.4).x, 162, accuracy: 1e-9) // 108 + 108 * 0.2 / 0.4
        XCTAssertEqual(m.at(0.85).y, 480 - 144 * 0.25 / 0.5, accuracy: 1e-9)
        XCTAssertEqual(m.at(2).x, 270)
        let one = try XCTUnwrap(PieceDescriptor.mosaics(from: "split[c0z0][c0z1];[c0z1]crop=w=288:h=192:x='720':y='960',scale=8:6:flags=area,scale=288:192:flags=neighbor[c0z2];[c0z0][c0z2]overlay=x='720':y='960'").first)
        XCTAssertEqual(one.keys, [.init(t: 0, x: 720, y: 960)])
        XCTAssertEqual(PieceDescriptor.silence(from: "volume=0:enable='between(t,3.17,3.68)+between(t,5,5.4)'"), [[3.17, 3.68], [5, 5.4]])
        XCTAssertEqual(PieceDescriptor.frames(take: 3.779), 114)
        XCTAssertEqual(PieceDescriptor.frames(take: 1.165), 35)
        XCTAssertEqual(PieceDescriptor.frames(take: 1.45), 44)
        XCTAssertEqual(FFScale.fitDown(w: 4032, h: 3024, maxW: 1920, maxH: 1920).0, 1920)
    }

    /// Every cut, still and mute the engine asked for: the descriptor made from the command (and the source, probed with Apple's frameworks
    /// for photos) says what ffprobe said of the real piece: size, frames, sound.
    func testPieceDescriptorsMatchTheRealPieces() async throws {
        var checked = [String: Int](), probe = AppleMediaProbe()
        for dir in try goldens() {
            let calls = try hostcalls(dir)["calls"]?.array ?? []
            var probes = [String: ProbeResult]()
            // The engine's recorded ffprobe answers (facts.json, what parity replays), then the ones this run asked for.
            for (k, v) in try ReelJSON.read(JSONValue.self, from: dir.appendingPathComponent("facts.json"))["probe"]?.object ?? [:] {
                guard let file = try ReelJSON.decoder().decode([String].self, from: Data(k.utf8)).last, let out = v.string else { continue }
                probes[file] = try ReelJSON.decoder().decode(ProbeResult.self, from: Data(out.utf8))
            }
            for c in calls where c["kind"]?.string == "probe" {
                guard let file = c["args"]?[1]?.array?.last?.string, let out = c["answer"]?["stdout"]?.string else { continue }
                probes[file] = try ReelJSON.decoder().decode(ProbeResult.self, from: Data(out.utf8))
            }
            for c in calls where c["fn"]?.string == "exec" {
                let x = HostExec(cmd: c["args"]?[0]?.string ?? "", args: c["args"]?[1]?.array?.compactMap(\.string) ?? [])
                let name = "\(dir.lastPathComponent) \(x.output.map { URL(fileURLWithPath: $0).lastPathComponent } ?? "")"
                switch x.kind {
                case .cutVideo:
                    // The engine cut without probing the source when the item already said its size: then the host probes it (MediaProbing).
                    let here = FileManager.default.fileExists(atPath: x.inputs[0])
                    var found = probes[x.inputs[0]]
                    if found == nil, here { found = try await probe.probe(URL(fileURLWithPath: x.inputs[0])) }
                    guard let src = found else {
                        checked["cuts skipped (no source)", default: 0] += 1; continue
                    }
                    if probes[x.inputs[0]] == nil { checked["cuts from MediaProbing alone", default: 0] += 1 }
                    let piece = try XCTUnwrap(probes[x.output!])
                    let d = try PieceDescriptor(cut: x, source: src), p = d.probeAnswer
                    XCTAssertEqual([d.width, d.height], [piece.video!.width!, piece.video!.height!], name)
                    XCTAssertEqual(d.frames, Int((Double(piece.video!.duration!)! * 30).rounded()), name)
                    XCTAssertEqual(p.video?.duration, piece.video?.duration, name)
                    XCTAssertEqual(d.audio, piece.hasAudio, name)
                    if FileManager.default.fileExists(atPath: x.inputs[0]) { // MediaProbing against ffprobe on the same source
                        let mine = try await probe.probe(URL(fileURLWithPath: x.inputs[0]))
                        XCTAssertEqual(mine.upright?.w, src.upright?.w, name); XCTAssertEqual(mine.upright?.h, src.upright?.h, name)
                        XCTAssertEqual(mine.rotation, src.rotation, name)
                        XCTAssertEqual(mine.duration, src.duration, accuracy: 0.05, name)
                        XCTAssertEqual(mine.hasAudio, src.hasAudio, name)
                        checked["source probes", default: 0] += 1
                    }
                    checked["cuts", default: 0] += 1
                case .still:
                    guard FileManager.default.fileExists(atPath: x.inputs[0]) else { checked["stills skipped (no source)", default: 0] += 1; continue }
                    let src = try await probe.probe(URL(fileURLWithPath: x.inputs[0])), up = try XCTUnwrap(src.upright)
                    let d = try PieceDescriptor(still: x, sourceWidth: up.w, sourceHeight: up.h), piece = try XCTUnwrap(probes[x.output!], name)
                    XCTAssertEqual([d.width, d.height], [piece.video!.width!, piece.video!.height!], name)
                    XCTAssertEqual(d.probeAnswer.format.duration, piece.format.duration, name)
                    if (x.vf ?? "").contains("gblur") { XCTAssertEqual(d.blur?.count, (x.vf ?? "").components(separatedBy: "gblur").count - 1, name) }
                    checked["stills", default: 0] += 1
                case .muteSpans:
                    XCTAssertFalse(PieceDescriptor.silence(from: x.af ?? "").isEmpty, name)
                    checked["mutes", default: 0] += 1
                default: break
                }
            }
        }
        print("pieces: \(checked.sorted { $0.key < $1.key }.map { "\($0.key) \($0.value)" }.joined(separator: ", "))")
    }

    func testPieceStoreRoundTrip() async throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("piecestore-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: dir) }
        let store = PieceStore(), path = dir.appendingPathComponent("pieces/p00.mp4").path
        var d = PieceDescriptor(kind: "video", source: "/src/a.mov", start: 0.125, take: 3.779, width: 720, height: 1280, audio: true)
        d.frames = 114
        try store.write(d, to: path + "-quiet")
        try store.rename(path + "-quiet", to: path)
        guard case .virtual(let back, _) = try store.resolve(path) else { return XCTFail("not a descriptor") }
        XCTAssertEqual(back, d)
        let p = try await store.probe(path)
        XCTAssertEqual(p.video?.duration, "3.800000")
        XCTAssertEqual(p.streams.last?.sample_rate, "48000")
    }

    // MARK: overlays

    func testGoldenOverlayProviderAndTiming() throws {
        for dir in try goldens() {
            let plan = try ReelJSON.read(RenderPlan.self, from: dir.appendingPathComponent("renderplan.json"))
            let golden = try GoldenOverlayProvider(overlays: dir.appendingPathComponent("overlays.json"), plan: plan)
            let graph = plan.picture?["ffmpeg"]?["graph"]?.array?.compactMap(\.string) ?? []
            var loaded = 0, windows = 0
            for (place, o) in zip(plan.order, golden.dump.overlays) {
                for k in [0, o.sprite.frames - 1] {
                    guard let path = golden.path(place.id, index: k), FileManager.default.fileExists(atPath: path) else { continue }
                    let img = try XCTUnwrap(golden.image(place.id, index: k))
                    // The engine's PNG is the size of the draw list's root canvas ReelSprites draws (captions: cw x ch = w + 2 padX, h + 2 padY).
                    let ps = try XCTUnwrap(plan.sprite(place.id))
                    if let drawn = ps.drawn, drawn.indices.contains(k), let c = drawn[k].canvases[drawn[k].root.int.map(String.init) ?? drawn[k].root.string ?? ""] {
                        XCTAssertEqual([img.width, img.height], [c.w, c.h], "\(place.id) frame \(k)")
                    } else { XCTAssertEqual([img.width, img.height], [o.sprite.w + 2 * o.sprite.padX, o.sprite.h + 2 * o.sprite.padY], place.id) }
                    loaded += 1
                }
                // The window the engine's overlay filter shows it in: setpts=(N+n0) and enable=between(t,(n0-0.5)/30,(n1+exit-0.5)/30).
                let sp = try XCTUnwrap(plan.sprite(place.id))
                guard let line = overlayLine(graph, pattern: o.sprite.pattern ?? "", plan: plan) else { XCTFail("\(place.id) not in the engine's graph"); continue }
                let n0 = Int(line.firstMatch(of: #/setpts=\(N\+(\d+)\)/30/TB/#)!.1)!
                let end = Double(line.firstMatch(of: #/enable='between\(t,[-\d.]+,([-\d.]+)\)'/#)!.1)!
                let last = Int((end * 30 + 0.5).rounded()) - 1
                let shown = (0..<(plan.reel.frames + 60)).filter { OverlayTiming.frame($0, sprite: sp, at: place.at) != nil }
                XCTAssertEqual(shown.first, n0, place.id); XCTAssertEqual(shown.last, last, place.id)
                windows += 1
            }
            print("overlays: \(dir.lastPathComponent): \(loaded) PNG frames loaded, \(windows)/\(plan.order.count) windows equal the engine's graph")
        }
    }

    /// The engine's overlay chain for the sprite whose PNGs are `pattern` (its input index is the `-i` before it).
    func overlayLine(_ graph: [String], pattern: String, plan: RenderPlan) -> String? {
        let name = URL(fileURLWithPath: pattern).lastPathComponent // the graph's sprites are "/render/<name>"
        guard let inputs = plan.picture?["ffmpeg"]?["inputs"]?.array?.compactMap(\.string), let i = inputs.firstIndex(where: { $0.hasSuffix("/" + name) }) else { return nil }
        let k = inputs[..<i].filter { $0 == "-i" }.count - 1
        guard let a = graph.firstIndex(where: { $0.hasPrefix("[\(k):v]format=") }), a + 1 < graph.count else { return nil }
        return graph[a] + ";" + graph[a + 1] // the sprite's chain, then its overlay with the enable window
    }

    #if os(macOS)
    /// OverlayTiming against ffmpeg itself (a test instrument): a sprite whose frame k is grey 20 + 20k, through the engine's own overlay
    /// chain (render.mjs overlay(), copied), over black; the grey read back on every frame must be the frame and alpha OverlayTiming says.
    func testOverlayTimingMatchesFFmpeg() throws {
        let ffmpeg = "/opt/homebrew/bin/ffmpeg"
        guard FileManager.default.isExecutableFile(atPath: ffmpeg) else { throw XCTSkip("no ffmpeg") }
        let cases: [(intro: Int, exit: Int, cycle: Int, frames: Int, t0: Double, t1: Double, fade: Double)] = [
            (8, 0, 0, 9, 0.4, 1.3, 0.18), (5, 3, 0, 9, 0.2, 1.0, 0), (0, 0, 4, 4, 0.1, 1.2, 0), (3, 0, 0, 4, 0.5, 0.52, 0)]
        var compared = 0
        for c in cases {
            let dir = FileManager.default.temporaryDirectory.appendingPathComponent("overlay-\(UUID().uuidString)")
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            defer { try? FileManager.default.removeItem(at: dir) }
            for k in 0..<c.frames { try writeGrey(UInt8(20 + 20 * k), to: dir.appendingPathComponent(String(format: "s_%02d.png", k))) }
            let n0 = Reel.frame(c.t0), n1 = max(n0 + 1, Reel.frame(c.t1)), hold = max(0, n1 - n0 - c.intro - 1)
            let at = { (n: Double) in String(format: "%.4f", n / 30) }
            let mode = c.cycle > 0 ? "loop=loop=\(Int((Double(n1 - n0) / Double(c.cycle)).rounded(.up))):size=\(c.cycle):start=0,trim=end_frame=\(n1 - n0)"
                : c.exit > 0 ? "setpts='if(lte(N,\(c.intro)),N,N+\(hold))/30/TB',fps=30" : "tpad=stop_mode=clone:stop=\(hold)"
            let fade = c.fade > 0 ? ",fade=t=out:st=\(at(max(Double(n0), Double(n1) - c.fade * 30))):d=\(c.fade):alpha=1" : ""
            let graph = "[1:v]format=rgba,\(mode),tpad=stop_mode=clone:stop=1,setpts=(N+\(n0))/30/TB\(fade)[s];[0:v][s]overlay=0:0:eof_action=pass:enable='between(t,\(at(Double(n0) - 0.5)),\(at(Double(n1 + c.exit) - 0.5)))',format=gray"
            let p = Process(), out = Pipe()
            p.executableURL = URL(fileURLWithPath: ffmpeg)
            p.arguments = ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=black:s=16x16:r=30:d=2", "-framerate", "30", "-i", dir.appendingPathComponent("s_%02d.png").path,
                           "-filter_complex", graph, "-frames:v", "60", "-f", "rawvideo", "-pix_fmt", "gray", "-"]
            p.standardOutput = out
            try p.run()
            let bytes = [UInt8](out.fileHandleForReading.readDataToEndOfFile()); p.waitUntilExit()
            XCTAssertEqual(bytes.count, 60 * 256)
            let w = OverlayWindow(x: 0, y: 0, t0: c.t0, t1: c.t1, fadeOut: c.fade)
            for n in 0..<min(60, bytes.count / 256) {
                let got = Double(bytes[n * 256 + 8 * 16 + 8])
                let want = OverlayTiming.frame(n, intro: c.intro, exit: c.exit, cycle: c.cycle, frames: c.frames, at: w).map { Double(20 + 20 * $0.index) * $0.alpha } ?? 0
                XCTAssertEqual(got, want, accuracy: 4, "case \(c) frame \(n)")
                compared += 1
            }
        }
        print("overlay timing: \(compared) frames equal ffmpeg's within 4 grey levels")
    }

    func writeGrey(_ v: UInt8, to url: URL) throws {
        let ctx = CGContext(data: nil, width: 16, height: 16, bitsPerComponent: 8, bytesPerRow: 64, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
        ctx.setFillColor(red: CGFloat(v) / 255, green: CGFloat(v) / 255, blue: CGFloat(v) / 255, alpha: 1)
        ctx.fill(CGRect(x: 0, y: 0, width: 16, height: 16))
        let dest = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil)!
        CGImageDestinationAddImage(dest, ctx.makeImage()!, nil)
        XCTAssertTrue(CGImageDestinationFinalize(dest))
    }
    #endif

    // MARK: writer requests

    /// WriterRequest against the requests story() really sent (story-node.json / story-jsc.json from js/check/story.js keep their shape:
    /// keys, max_tokens, system blocks, content blocks with their first characters).
    func testWriterRequestsFromTheStoryParityFiles() throws {
        var seen = 0
        for dir in try goldens() {
            for name in ["story-node.json", "story-jsc.json"] where FileManager.default.fileExists(atPath: dir.appendingPathComponent(name).path) {
                for (kind, shape) in try ReelJSON.read(JSONValue.self, from: dir.appendingPathComponent(name))["requests"]?.object ?? [:] {
                    let text = { (b: JSONValue) -> JSONValue in ["type": "text", "text": b["starts"] ?? b["text"] ?? "x"] }
                    var body = shape
                    body["system"] = .array((shape["system"]?.array ?? []).map(text))
                    body["messages"] = [["role": "user", "content": .array((shape["content"]?.array ?? []).map(text))]]
                    let r = WriterRequest(body: body)
                    XCTAssertEqual(r.kind.rawValue, kind, "\(dir.lastPathComponent)/\(name)")
                    XCTAssertEqual(r.system.count, 2)
                    XCTAssertEqual(r.maxTokens, kind == "pick" ? 1500 : 3000)
                    XCTAssertEqual(r.context.count, (shape["content"]?.array?.count ?? 0) - 1)
                    seen += 1
                }
            }
        }
        print("writer requests: \(seen) recorded requests read as pick/lines")
    }

    // MARK: engine root

    /// Every file the logic read or looked for maps 1:1 into the engine root: the checkout's, and the packed one when it exists.
    func testEngineRootMapsEveryHostRead() throws {
        let packed = EngineRoot.packed(), hasPacked = FileManager.default.fileExists(atPath: packed.path)
        var paths = Set<String>()
        for dir in try goldens() {
            let h = try hostcalls(dir), root = EngineRoot(URL(fileURLWithPath: h["root"]?.string ?? ""))
            XCTAssertEqual(root.path, EngineRoot.checkout().path)
            for c in h["calls"]?.array ?? [] where ["readFile", "exists", "list"].contains(c["fn"]?.string ?? "") {
                guard let p = c["args"]?[0]?.string, let rel = root.relative(p) else { continue }
                paths.insert(rel)
                if c["answer"] != .bool(false) { XCTAssertTrue(FileManager.default.fileExists(atPath: root.url(rel).path), rel) }
            }
        }
        if hasPacked {
            let missing = paths.filter { !FileManager.default.fileExists(atPath: packed.url($0).path) && !$0.hasSuffix("vine-boom.mp3") }
            XCTAssertEqual(missing.sorted(), [], "missing from assets-local/engine-root")
        }
        print("engine root: \(paths.count) paths read under the root\(hasPacked ? ", all in the packed root" : " (no packed root: run scripts/pack-engine-root.sh)")")
    }
}
