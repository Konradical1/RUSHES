import Foundation
import ReelCore
import ReelSenses
import XCTest

/// AppleSenses on the goldens' own camera rolls, field by field against the engine's items (inputs.json; ffmpeg + whisper + the Mac's
/// Vision tools). LOCALREEL_GOLDEN=engine/work/golden turns it on. Writes work/senses/<roll>.json (our items) and work/senses/report.json
/// (every number below) beside this package; both hold the owner's private captions and paths and stay in gitignored work/.
final class GoldenSensesTests: XCTestCase {
    static var golden: URL? { ProcessInfo.processInfo.environment["LOCALREEL_GOLDEN"].map { URL(fileURLWithPath: $0) } }
    static var out: URL { Engine.root.deletingLastPathComponent().appendingPathComponent("mobile/localreel/work/senses") }

    func testGoldenRolls() async throws {
        guard let golden = Self.golden, FileManager.default.fileExists(atPath: golden.path) else { throw XCTSkip("LOCALREEL_GOLDEN not set") }
        let names = ["recap-dec1", "recap-landen2", "roast-bry2", "roast-dec1", "roast-landen1"].filter { FileManager.default.fileExists(atPath: golden.appendingPathComponent("\($0)/inputs.json").path) }
        var theirs: [String: (golden: String, item: JSONValue)] = [:], rolls: [String: [String]] = [:] // by file path; roll folder -> goldens
        for g in names {
            let inputs = try ReelJSON.read(JSONValue.self, from: golden.appendingPathComponent("\(g)/inputs.json"))
            let muted = Set(inputs["muted"]?.array?.compactMap { $0["item"]?.string } ?? [])
            for var it in inputs["items"]?.array ?? [] {
                if muted.contains(it["id"]?.string ?? "") { it["hasAudio"] = true } // rushes.mjs mutes a clip after ingest (hasAudio = false)
                let file = it["file"]!.string!
                theirs[file] = (g, it)
                let folder = URL(fileURLWithPath: file).deletingLastPathComponent().path
                if !(rolls[folder] ?? []).contains(g) { rolls[folder, default: []].append(g) }
            }
        }
        try FileManager.default.createDirectory(at: Self.out, withIntermediateDirectories: true)
        var report: [String: JSONValue] = [:], stats = Stats()
        for (folder, gs) in rolls.sorted(by: { $0.key < $1.key }) {
            // the engine read every file in the folder, sorted by name
            let files = try FileManager.default.contentsOfDirectory(atPath: folder).filter { !$0.hasPrefix(".") }.sorted().map { URL(fileURLWithPath: folder).appendingPathComponent($0) }
            let ws = Workspace(root: Self.out.appendingPathComponent(gs[0]), cache: Self.out.appendingPathComponent("cache"))
            try? FileManager.default.removeItem(at: ws.root)
            let clock = Clock()
            let senses = AppleSenses(progress: { _, what in clock.mark(String(what.prefix(3))) })
            let t0 = Date()
            let roll = try await senses.roll(files, workspace: ws)
            let total = Date().timeIntervalSince(t0)
            try ReelJSON.write(roll.items, to: Self.out.appendingPathComponent("\(gs[0]).json"))
            var rows: [JSONValue] = []
            for ours in roll.items {
                guard let (g, it) = theirs[ours.file] else { XCTFail("\(ours.name): not in any golden"); continue }
                var row = try compare(ours: ours, theirs: it, stats: &stats)
                row["golden"] = .string(g); row["seconds"] = .number(Ingest.fixed(clock.seconds(ours.id), 2))
                rows.append(.object(row))
            }
            report[gs.joined(separator: "+")] = ["items": .array(rows), "skipped": .array(roll.skipped.map { .string("\($0.name): \($0.why)") }),
                                                 "seconds": .number(Ingest.fixed(total, 2)), "peakMB": .number(Ingest.fixed(ReelReport.memoryPeakMB, 1))]
            print("roll \(gs.joined(separator: "+")): \(roll.items.count) items in \(Ingest.fixed(total, 1)) s, skipped \(roll.skipped.map { "\($0.name) (\($0.why))" }), peak \(Ingest.fixed(ReelReport.memoryPeakMB, 0)) MB")
        }
        report["summary"] = stats.summary
        try ReelJSON.write(JSONValue.object(report), to: Self.out.appendingPathComponent("report.json"))
        print(stats.printed)
        XCTAssertEqual(stats.identityDiffs, 0, "probe facts and hashes must be identical")
    }

    // MARK: comparison

    final class Clock: @unchecked Sendable {
        private let lock = NSLock(); private var first: [String: Date] = [:], last: [String: Date] = [:]
        func mark(_ id: String) { lock.withLock { let now = Date(); if first[id] == nil { first[id] = now }; last[id] = now } }
        func seconds(_ id: String) -> Double { lock.withLock { (last[id] ?? Date()).timeIntervalSince(first[id] ?? Date()) } }
    }

    struct Stats {
        var identity = 0, identityDiffs = 0, identityList: [String] = []
        var motionR: [Double] = [], motionMAE: [Double] = [], loudMAE: [Double] = [], loudWithin1: [Double] = []
        var faceCount = 0, faceCountSame = 0, ious: [Double] = [], photoIous: [Double] = [], photoFaceSame = 0, photoFaceN = 0
        var marks: [String: (same: Int, n: Int)] = [:], peakDiff: [Double] = []
        var soundJaccard: [Double] = [], frameDt: [Double] = [], frameCountSame = 0, frameN = 0
        var textLineSame = 0, textLineN = 0, textIous: [Double] = [], looks: [Int] = [], mirrorSame = 0, mirrorN = 0, bigSame = 0, bigN = 0
        var heard: [String] = []
        static func mean(_ a: [Double]) -> Double { a.isEmpty ? .nan : a.reduce(0, +) / Double(a.count) }
        var summary: JSONValue {
            let m = { (a: [Double]) in JSONValue.number(Ingest.fixed(Stats.mean(a), 3)) }
            return ["identity": ["fields": .number(Double(identity)), "differ": .number(Double(identityDiffs)), "list": .array(identityList.map { .string($0) })],
                    "motion": ["pearson_mean": m(motionR), "pearson_min": .number(Ingest.fixed(motionR.min() ?? .nan, 3)), "mae": m(motionMAE)],
                    "loud": ["mae_LU": m(loudMAE), "within_1LU": m(loudWithin1)],
                    "faces": ["samples": .number(Double(faceCount)), "same_count": .number(Double(faceCountSame)), "mean_iou": m(ious), "photo_mean_iou": m(photoIous), "photo_same_count": .string("\(photoFaceSame)/\(photoFaceN)")],
                    "marks": .object(marks.mapValues { .string("\($0.same)/\($0.n)") }), "peak_abs_diff": m(peakDiff),
                    "sounds_label_jaccard": m(soundJaccard), "frames": ["mean_abs_dt": m(frameDt), "same_count": .string("\(frameCountSame)/\(frameN)"), "big_same": .string("\(bigSame)/\(bigN)")],
                    "text": ["lines_same": .string("\(textLineSame)/\(textLineN)"), "mean_iou": m(textIous)], "look_bits": .array(looks.map { .number(Double($0)) }),
                    "mirrored_same": .string("\(mirrorSame)/\(mirrorN)"), "heard": .array(heard.map { .string($0) })]
        }
        var printed: String { String(decoding: (try? ReelJSON.encoder(pretty: true).encode(summary)) ?? Data(), as: UTF8.self) }
    }

    static func iou(_ a: [Double], _ b: [Double]) -> Double {
        let x0 = max(a[0], b[0]), y0 = max(a[1], b[1]), x1 = min(a[0] + a[2], b[0] + b[2]), y1 = min(a[1] + a[3], b[1] + b[3])
        let i = max(0, x1 - x0) * max(0, y1 - y0), u = a[2] * a[3] + b[2] * b[3] - i
        return u > 0 ? i / u : 0
    }
    /// Each of `a`'s boxes paired with its best unused match in `b`.
    static func matched(_ a: [[Double]], _ b: [[Double]]) -> [Double] {
        var used = Set<Int>(), out: [Double] = []
        for x in a {
            let best = b.indices.filter { !used.contains($0) }.max { iou(x, b[$0]) < iou(x, b[$1]) }
            if let best { used.insert(best); out.append(iou(x, b[best])) } else { out.append(0) }
        }
        return out
    }
    static func pearson(_ a: [Double], _ b: [Double]) -> Double {
        let n = Double(min(a.count, b.count)), a = Array(a.prefix(Int(n))), b = Array(b.prefix(Int(n)))
        let ma = a.reduce(0, +) / n, mb = b.reduce(0, +) / n
        let cov = zip(a, b).reduce(0) { $0 + ($1.0 - ma) * ($1.1 - mb) }, va = a.reduce(0) { $0 + pow($1 - ma, 2) }, vb = b.reduce(0) { $0 + pow($1 - mb, 2) }
        return va > 0 && vb > 0 ? cov / sqrt(va * vb) : (va == vb ? 1 : 0)
    }

    func compare(ours: SensedItem, theirs: JSONValue, stats: inout Stats) throws -> [String: JSONValue] {
        let o = try JSONValue(encoding: ours)
        var row: [String: JSONValue] = ["id": o["id"]!, "name": o["name"]!, "kind": o["kind"]!]
        var diffs: [String] = []
        for k in ["id", "kind", "hash", "epoch", "taken", "origin", "place", "lens", "dur", "hasAudio", "hdr", "matrix", "aspect"] { // mirrored is Vision's verdict: mirrored_same
            let a = o[k] ?? .null, b = theirs[k] ?? .null
            stats.identity += 1
            if a != b { diffs.append("\(k): ours \(a) theirs \(b)") }
        }
        stats.identityDiffs += diffs.count
        stats.identityList += diffs.map { "\(ours.name) \($0)" }
        row["identity_diffs"] = .array(diffs.map { .string($0) })
        stats.mirrorN += 1; if (o["mirrored"] ?? .null) == (theirs["mirrored"] ?? .null) { stats.mirrorSame += 1 }
        // frames: times, count, which stay big
        let ft = o["frames"]!.array!.map { $0["t"]!.double! }, tt = theirs["frames"]!.array!.map { $0["t"]!.double! }
        stats.frameN += 1; if ft.count == tt.count { stats.frameCountSame += 1 }
        stats.frameDt += ft.map { t in tt.map { abs($0 - t) }.min() ?? 0 }
        let fb = o["frames"]!.array!.map { $0["big"]?.bool ?? false }, tb = theirs["frames"]!.array!.map { $0["big"]?.bool ?? false }
        if ft == tt { stats.bigN += fb.count; stats.bigSame += zip(fb, tb).filter { $0 == $1 }.count }
        row["frames"] = ["ours": .array(ft.map { .number($0) }), "theirs": .array(tt.map { .number($0) })]
        if ours.kind == "photo" {
            let ob = o["faces"]?[0]?["boxes"]?.array?.map { $0.array!.map(\.double!) } ?? [], tb2 = theirs["faces"]?[0]?["boxes"]?.array?.map { $0.array!.map(\.double!) } ?? []
            stats.photoFaceN += 1; if ob.count == tb2.count { stats.photoFaceSame += 1 }
            stats.photoIous += Self.matched(tb2, ob)
            let ol = o["text"]?.array ?? [], tl = theirs["text"]?.array ?? []
            stats.textLineN += tl.count
            var pool = ol
            for l in tl { if let i = pool.firstIndex(where: { $0["s"] == l["s"] }) { stats.textLineSame += 1; stats.textIous.append(Self.iou(pool[i]["b"]!.array!.map(\.double!), l["b"]!.array!.map(\.double!))); pool.remove(at: i) } }
            row["text"] = ["ours": .number(Double(ol.count)), "theirs": .number(Double(tl.count))]
            if let a = o["look"]?.string, let b = theirs["look"]?.string { stats.looks.append(Ingest.looksApart(a, b)); row["look_bits"] = .number(Double(Ingest.looksApart(a, b))) }
            return row
        }
        // curves
        let om = o["curve"]?["motion"]?.array?.map(\.double!) ?? [], tm = theirs["curve"]?["motion"]?.array?.map(\.double!) ?? []
        let r = Self.pearson(om, tm), mae = zip(om, tm).map { abs($0 - $1) }.reduce(0, +) / Double(max(1, min(om.count, tm.count)))
        stats.motionR.append(r); stats.motionMAE.append(mae)
        let ol = o["curve"]?["loud"]?.array?.map(\.double!) ?? [], tl = theirs["curve"]?["loud"]?.array?.map(\.double!) ?? []
        let ld = zip(ol, tl).map { abs($0 - $1) }
        if !ld.isEmpty { stats.loudMAE.append(ld.reduce(0, +) / Double(ld.count)); stats.loudWithin1.append(Double(ld.filter { $0 <= 1 }.count) / Double(ld.count)) }
        row["curve"] = ["motion_r": .number(Ingest.fixed(r, 3)), "motion_mae": .number(Ingest.fixed(mae, 4)), "bins": .string("\(om.count)/\(tm.count)"),
                        "loud_mae": .number(Ingest.fixed(ld.isEmpty ? 0 : ld.reduce(0, +) / Double(ld.count), 2))]
        // marks
        var mk: [String: JSONValue] = [:]
        for k in ["cuts", "loud", "faces"] {
            let a = o["marks"]?[k]?.array?.map(\.double!) ?? [], b = theirs["marks"]?[k]?.array?.map(\.double!) ?? []
            let same = b.filter { t in a.contains { abs($0 - t) <= 0.25 } }.count
            stats.marks[k, default: (0, 0)].same += same; stats.marks[k, default: (0, 0)].n += max(a.count, b.count)
            mk[k] = ["ours": .array(a.map { .number($0) }), "theirs": .array(b.map { .number($0) })]
        }
        mk["speech"] = ["ours": o["marks"]?["speech"] ?? .null, "theirs": theirs["marks"]?["speech"] ?? .null]
        if let a = o["marks"]?["peak"]?.double, let b = theirs["marks"]?["peak"]?.double { stats.peakDiff.append(abs(a - b)); mk["peak"] = ["ours": .number(a), "theirs": .number(b)] }
        row["marks"] = .object(mk)
        // faces per sample
        let of = o["faces"]?.array ?? [], tf = theirs["faces"]?.array ?? []
        var same = 0, ious: [Double] = []
        for (a, b) in zip(of, tf) {
            let ab = a["boxes"]!.array!.map { $0.array!.map(\.double!) }, bb = b["boxes"]!.array!.map { $0.array!.map(\.double!) }
            if ab.count == bb.count { same += 1 }
            ious += Self.matched(bb, ab)
        }
        stats.faceCount += min(of.count, tf.count); stats.faceCountSame += same; stats.ious += ious
        row["faces"] = ["samples": .string("\(of.count)/\(tf.count)"), "same_count": .number(Double(same)), "mean_iou": .number(Ingest.fixed(Stats.mean(ious), 3))]
        // sounds and words
        let os = Set(o["sounds"]?.array?.compactMap { $0["label"]?.string } ?? []), ts = Set(theirs["sounds"]?.array?.compactMap { $0["label"]?.string } ?? [])
        if !os.isEmpty || !ts.isEmpty { stats.soundJaccard.append(Double(os.intersection(ts).count) / Double(os.union(ts).count)) }
        row["sounds"] = ["ours": o["sounds"] ?? .null, "theirs": theirs["sounds"] ?? .null]
        row["heard"] = ["ours": o["heard"] ?? .null, "theirs": theirs["heard"] ?? .null]
        if o["heard"] != .null || theirs["heard"] != .null {
            stats.heard.append("\(ours.name): ours \(o["heard"]?.array?.compactMap { $0["text"]?.string } ?? []) | theirs \(theirs["heard"]?.array?.compactMap { $0["text"]?.string } ?? [])")
        }
        return row
    }

    // MARK: the decisive test

    /// The engine's timeline (dist/engine.bundle.js in the js/ harness) on each golden's plan, voice and bed, once with the golden items
    /// (the baseline: must give tl.json) and once with ours plus the golden notes (`desc`). ffprobe live, ffmpeg for real but only into
    /// work/timeline/<golden> (test instruments: the pieces are the cuts these items ask for). Then: which sense moves a shot's start,
    /// ours with one field put back to the golden's. Run after testGoldenRolls (it reads work/senses/<roll>.json).
    func testTimelineOnOurItems() throws {
        #if os(macOS)
        guard Self.golden != nil, FileManager.default.fileExists(atPath: Self.out.appendingPathComponent("recap-dec1.json").path) else { throw XCTSkip("LOCALREEL_GOLDEN not set or testGoldenRolls not run") }
        let root = Engine.root.deletingLastPathComponent().path
        let r = try Engine.run(Self.timelineJS, input: try JSONSerialization.data(withJSONObject: ["root": root]))
        try ReelJSON.write(r, to: Self.out.appendingPathComponent("timeline.json"))
        for g in r.array ?? [] {
            let name = g["golden"]?.string ?? "?"
            print("\(name): shots \(g["shots"]!) same item in order \(g["same_item_in_order"]!) | t0 \(g["t0"]!) dur \(g["dur"]!) start \(g["start"]!) | texts \(g["texts"]!) | leaves \(g["ours_leaf_diffs"]!) (baseline \(g["baseline_leaf_diffs"]!)) | starts \(g["starts"]!) | left after one swap \(g["swap_remaining_start_diffs"]!)")
            let n = g["same_item_in_order"]!.string!.split(separator: "/")
            XCTAssertEqual(n.first, n.last, "\(name): shot choice")
            XCTAssertEqual(g["dur"]?["max"]?.double, 0, "\(name): shot lengths")
            XCTAssertLessThanOrEqual(g["start"]?["max"]?.double ?? 9, 1, "\(name): a shot's start moved more than a second")
        }
        #endif
    }

    static let timelineJS = #"""
// node tl.mjs <worktree>: each golden's timeline on the golden items (baseline) and on ReelSenses' items with the golden notes attached.
import { readFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const run1 = promisify(execFile);
import path from 'node:path';
const root = JSON.parse(readFileSync(process.argv[2], 'utf8')).root, gdir = path.join(root, 'engine/work/golden'), sdir = path.join(root, 'mobile/localreel/work/senses');
const { load, diskHost, goldenFiles } = await import(path.join(root, 'mobile/localreel/js/parity.mjs'));
const J = f => JSON.parse(readFileSync(f, 'utf8'));
const out = [];
for (const g of ['recap-dec1', 'roast-dec1', 'roast-bry2', 'roast-landen1', 'recap-landen2']) {
  const dir = path.join(gdir, g), I = J(path.join(dir, 'inputs.json')), T = J(path.join(dir, 'tl.json')).tl;
  const oursFile = path.join(sdir, (g === 'roast-dec1' ? 'recap-dec1' : g) + '.json');
  const facts = { probe: {}, ...(existsSync(path.join(dir, 'facts.json')) ? J(path.join(dir, 'facts.json')) : {}) };
  // the host: ffprobe live, ffmpeg for real but only into our own work folder (test instruments), so pieces are the cuts these items ask for
  const work = path.join(root, 'mobile/localreel/work/timeline', g);
  const host = diskHost(facts, true), skipped = [];
  host.exec = async (cmd, a) => {
    const name = path.basename(cmd);
    const outs = a.filter(x => x.startsWith('/') && !existsSync(x));
    if (name !== 'ffprobe' && outs.some(x => !x.startsWith(work))) { skipped.push(a.at(-1)); return { stdout: '', stderr: '' }; }
    try { const r = await run1(name, a, { maxBuffer: 1 << 26 }); return { stdout: r.stdout, stderr: r.stderr }; }
    catch (e) { return { error: String(e.message).split('\n')[0], stderr: e.stderr ?? '' }; }
  };
  const { ctx, call } = load(host);
  const E = ctx.RushesEngine, diff = ctx.rushesDiff;
  const files = goldenFiles(dir), catalog = JSON.parse(files.catalog);
  E.setEnv(Object.fromEntries(Object.entries(I.env ?? {}).filter(([k]) => !['RUSHES_DUMP', 'RUSHES_FF_LOG'].includes(k))));
  const sounds = E.soundsFor({ genre: I.genre, catalog });
  const muted = new Set((I.muted ?? []).map(m => m.item));
  const ours = J(oursFile).map(it => {
    const gi = I.items.find(x => x.id === it.id);
    const o = { ...it, desc: gi?.desc };
    delete o.labels; // a ReelSenses extra the engine never had
    if (muted.has(o.id)) o.hasAudio = false; // rushes.mjs, after ingest
    return o;
  });
  const run = async (items, sub) => {
    const w = path.join(work, sub); rmSync(w, { recursive: true, force: true }); mkdirSync(path.join(w, 'pieces'), { recursive: true });
    const input = { genre: I.genre, plan: JSON.parse(JSON.stringify(I.plan)), items: JSON.parse(JSON.stringify(items)), vo: I.vo.map(v => v && Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'text'))), bed: JSON.parse(JSON.stringify(I.bed)), roll: I.seeds.roll,
      muted: I.muted, work: w, owner: I.owner, sfx: I.timeline_opts.sfx, cast: I.timeline_opts.cast, riser: I.timeline_opts.riser, own: sounds.own, stages: false };
    return JSON.parse(JSON.stringify((await E.timeline(input)).tl));
  };
  const base = await run(I.items, 'golden'), mine = await run(ours, 'ours');
  // which sense moves a start: ours with one field put back to the golden's
  const swap = {};
  for (const [k, put] of Object.entries({ marks: (o, gi) => { o.marks = gi.marks; }, faceMarks: (o, gi) => { o.marks = { ...o.marks, faces: gi.marks?.faces }; }, motion: (o, gi) => { o.curve = { ...o.curve, motion: gi.curve?.motion }; }, loud: (o, gi) => { o.curve = { ...o.curve, loud: gi.curve?.loud }; }, faces: (o, gi) => { o.faces = gi.faces; } })) {
    const items = ours.map(o => { const gi = I.items.find(x => x.id === o.id), c = JSON.parse(JSON.stringify(o)); if (gi && o.kind === 'video') put(c, gi); return c; });
    const tl = await run(items, 'swap-' + k);
    swap[k] = T.shots.map((s, i) => [s.item, s.start, tl.shots[i]?.start]).filter(([, x, y]) => x !== y).length;
  }
  const norm = tl => JSON.parse(JSON.stringify(tl).replaceAll(/"[^"]*\/frames\/(c\d+[^"]*)"/g, '"FRAMES/$1"').replaceAll(/"[^"]*\/pieces(\/[^"]*)?"/g, '"PIECES$1"'));
  const shots = tl => tl.shots.map(s => ({ item: s.item, t0: s.t0, dur: s.dur, start: s.start ?? null }));
  const a = shots(T), b = shots(mine);
  const sameItem = a.filter((s, i) => b[i]?.item === s.item).length;
  const d = (k) => { const v = a.map((s, i) => b[i] && b[i].item === s.item && s[k] != null && b[i][k] != null ? Math.abs(s[k] - b[i][k]) : null).filter(x => x != null); return { mean: +(v.reduce((x, y) => x + y, 0) / (v.length || 1)).toFixed(3), max: +Math.max(0, ...v).toFixed(3), exact: v.filter(x => x < 1e-6).length + '/' + v.length }; };
  const lv = diff(norm(base), norm(T)), lm = diff(norm(mine), norm(T), 100000);
  const used = s => [...new Set(s.map(x => x.item))].sort().join(',');
  out.push({ golden: g, ffmpeg_skipped: skipped.length, skipped_first: skipped.slice(0, 3), baseline_leaf_diffs: `${lv.diffs}/${lv.leaves}`, ours_leaf_diffs: `${lm.diffs}/${lm.leaves}`, shots: `${b.length} vs ${a.length}`, same_item_in_order: `${sameItem}/${a.length}`,
    items_used_same: used(a) === used(b), total: [mine.total, T.total], t0: d('t0'), dur: d('dur'), start: d('start'),
    texts: `${mine.texts?.length} vs ${T.texts?.length}`, text_t0_mean_abs: +((T.texts ?? []).map((x, i) => mine.texts?.[i] ? Math.abs(x.t0 - mine.texts[i].t0) : 0).reduce((x, y) => x + y, 0) / ((T.texts ?? []).length || 1)).toFixed(3),
    first_diffs: lm.first?.slice(0, 6), base_first: lv.first?.slice(0, 3), by_kind: Object.entries((lm.first ?? []).reduce((m, [p]) => { const k = p.replace(/\.\d+/g, '[]').replace(/^\$\./, ''); m[k] = (m[k] ?? 0) + 1; return m; }, {})).sort((x, y) => y[1] - x[1]).slice(0, 12), swap_remaining_start_diffs: swap, starts: a.map((s, i) => [s.item, s.start, b[i]?.start]).filter(([, x, y]) => x !== y), order_theirs: a.map(s => s.item).join(' '), order_ours: b.map(s => s.item).join(' ') });
}
console.log(JSON.stringify(out, null, 1));
"""#
}
