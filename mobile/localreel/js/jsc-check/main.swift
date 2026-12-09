// jsc-check: dist/engine.bundle.js in JavaScriptCore (JSContext, as an iOS app has it), measuring with Core Text, against the golden reels.
//   swiftc -O jsc-check/main.swift -o out/jsc-check          (from mobile/localreel/js)
//   codesign -f -s - --entitlements jsc-check/jit.entitlements -o runtime out/jsc-check   (without it macOS gives the process no JIT, as iOS)
//   JSC_useJIT=false out/jsc-check all                         (modes: features, measure, parity, story, all; "notables": width tables off)
// The host is what the app gives RushesEngine (README.md): measureText (Core Text, fonts from engine/assets/fonts), file reads, exec
// (ffprobe answered from <golden>/facts.json, ffmpeg a no-op) resolved asynchronously from Swift, timers, now.
// Writes <golden>/parity-jsc.json (private: the roll's captions).
import Foundation
import JavaScriptCore
import CoreText

let args = CommandLine.arguments.dropFirst()
let mode = args.first ?? "all"
let jsDir = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
let engine = jsDir.appendingPathComponent("../../../engine").standardized, golden = engine.appendingPathComponent("work/golden")
func text(_ u: URL) -> String { (try? String(contentsOf: u, encoding: .utf8)) ?? "" }
func now() -> Double { Double(DispatchTime.now().uptimeNanoseconds) / 1e6 }

// ---------------------------------------------------------------- fonts: Core Text, matched the way Skia matched them on the Mac

struct Face { let family: String; let file: String; let desc: CTFontDescriptor; let variable: Bool }
var faces: [Face] = [] // in the order lib/text.mjs registers them (its readdirSync order: sorted)
let fontDir = engine.appendingPathComponent("assets/fonts")
for f in ((try? FileManager.default.contentsOfDirectory(at: fontDir, includingPropertiesForKeys: nil)) ?? []).sorted(by: { $0.path < $1.path }) where f.pathExtension == "ttf" {
  CTFontManagerRegisterFontsForURL(f as CFURL, .process, nil)
  for d in (CTFontManagerCreateFontDescriptorsFromURL(f as CFURL) as? [CTFontDescriptor]) ?? [] {
    var family = CTFontCopyFamilyName(CTFontCreateWithFontDescriptor(d, 12, nil)) as String
    if f.lastPathComponent == "TikTokSans-Bold.ttf" { family = "TikTok Sans" } // lib/text.mjs registers these two under their own names
    if f.lastPathComponent == "LeagueGothic-Regular.ttf" { family = "League Gothic" }
    faces.append(Face(family: family, file: f.standardizedFileURL.path, desc: d, variable: f.lastPathComponent.contains("-Variable")))
  }
}
// No optional ligatures or contextual alternates when letters are spaced (CSS letter-spacing; Skia on the Mac did the same).
let SPACED: [[CFString: Any]] = ["liga", "clig", "calt"].map { [kCTFontOpenTypeFeatureTag: $0, kCTFontOpenTypeFeatureValue: 0] }
var fontCache: [String: CTFont] = [:]
// The face Skia drew on the Mac: a file a genre registered under that name; else the family's face registered LAST, whatever weight was
// asked for (Skia's quirk: "Of Passion One's two files only the one registered last draws", lib/genres/mission.mjs), a variable face at
// exactly that weight; else the font string's next family from the system ("Helvetica Neue"; Georgia is a system face too).
func fontFor(_ family: String, _ size: Double, _ weight: Int, _ italic: Bool, _ file: String?, _ spaced: Bool) -> CTFont {
  let key = "\(family)|\(size)|\(weight)|\(italic)|\(file ?? "")|\(spaced)"
  if let f = fontCache[key] { return f }
  var d: CTFontDescriptor
  let face = file.flatMap { p in faces.last { $0.file == URL(fileURLWithPath: p).standardizedFileURL.path } } ?? faces.last { $0.family.caseInsensitiveCompare(family) == .orderedSame }
  if let face {
    d = face.variable ? CTFontDescriptorCreateCopyWithVariation(face.desc, NSNumber(value: 0x77676874), CGFloat(weight)) : face.desc // 'wght'
  } else {
    let sys = ["Georgia", "Helvetica Neue", "Arial"].contains(family) ? family : "Helvetica Neue"
    let w: CGFloat = weight >= 700 ? 0.4 : weight >= 600 ? 0.3 : weight >= 500 ? 0.23 : 0
    d = CTFontDescriptorCreateWithAttributes([kCTFontFamilyNameAttribute: sys, kCTFontTraitsAttribute: [kCTFontWeightTrait: w, kCTFontSymbolicTrait: italic ? CTFontSymbolicTraits.traitItalic.rawValue : 0]] as CFDictionary)
  }
  if spaced { d = CTFontDescriptorCreateCopyWithAttributes(d, [kCTFontFeatureSettingsAttribute: SPACED] as CFDictionary) }
  let font = CTFontCreateWithFontDescriptor(d, CGFloat(size), nil)
  fontCache[key] = font
  return font
}
func coreText(_ family: String, _ size: Double, _ spacing: Double, _ str: String, _ weight: Int, _ italic: Bool, _ file: String? = nil) -> [String: Double] {
  var attrs: [CFString: Any] = [kCTFontAttributeName: fontFor(family, size, weight, italic, file, spacing != 0)]
  if spacing != 0 { attrs[kCTKernAttributeName] = spacing; attrs[kCTLigatureAttributeName] = 0 }
  let line = CTLineCreateWithAttributedString(CFAttributedStringCreate(nil, str as CFString, attrs as CFDictionary))
  let width = CTLineGetTypographicBounds(line, nil, nil, nil), ink = CTLineGetImageBounds(line, nil)
  return ["width": width, "ascent": Double(ink.maxY), "descent": Double(-ink.minY), "left": Double(-ink.minX), "right": Double(ink.maxX)]
}

// ---------------------------------------------------------------- the context and its host

var pending = 0, execCalls = 0, timers: [Int: Bool] = [:], nextTimer = 1
var facts: [String: Any] = [:]
let ctx = JSContext()!
ctx.exceptionHandler = { _, e in FileHandle.standardError.write("JS exception: \(e?.toString() ?? "?") \(e?.objectForKeyedSubscript("stack")?.toString() ?? "")\n".data(using: .utf8)!) }
let log: @convention(block) () -> Void = { FileHandle.standardError.write(((JSContext.currentArguments() as? [JSValue]) ?? []).map { $0.toString() }.joined(separator: " ").appending("\n").data(using: .utf8)!) }
let console = JSValue(newObjectIn: ctx)!
for k in ["log", "info", "warn", "error", "debug"] { console.setObject(log, forKeyedSubscript: k as NSString) }
ctx.setObject(console, forKeyedSubscript: "console" as NSString)
ctx.setObject(engine.path, forKeyedSubscript: "RUSHES_ROOT" as NSString)

let host = JSValue(newObjectIn: ctx)!
var measures = 0
let measureBlock: @convention(block) (String, Double, Double, String, JSValue, JSValue, JSValue) -> [String: Double] = { fam, size, sp, str, w, it, file in
  measures += 1
  return coreText(fam, size, sp, str, Int(w.isUndefined ? "400" : w.toString()) ?? 400, it.toBool(), file.isString ? file.toString() : nil)
}
host.setObject(measureBlock, forKeyedSubscript: "measureText" as NSString)
let nowBlock: @convention(block) () -> Double = { now() }
host.setObject(nowBlock, forKeyedSubscript: "now" as NSString)
let readBlock: @convention(block) (String, Bool) -> JSValue = { path, asText in
  let c = JSContext.current()!
  guard let data = FileManager.default.contents(atPath: path) else { return JSValue(nullIn: c) }
  if asText { return JSValue(object: String(decoding: data, as: UTF8.self), in: c) }
  let n = data.count, bytes = UnsafeMutableRawPointer.allocate(byteCount: max(1, n), alignment: 8)
  data.copyBytes(to: bytes.assumingMemoryBound(to: UInt8.self), count: n)
  let arr = JSObjectMakeTypedArrayWithBytesNoCopy(c.jsGlobalContextRef, kJSTypedArrayTypeUint8Array, bytes, n, { p, _ in p?.deallocate() }, nil, nil)
  return JSValue(jsValueRef: arr, in: c)
}
host.setObject(readBlock, forKeyedSubscript: "readFile" as NSString)
let existsBlock: @convention(block) (String) -> Bool = { FileManager.default.fileExists(atPath: $0) }
host.setObject(existsBlock, forKeyedSubscript: "exists" as NSString)
let listBlock: @convention(block) (String) -> JSValue = { dir in
  let c = JSContext.current()!
  guard let names = try? FileManager.default.contentsOfDirectory(atPath: dir) else { return JSValue(nullIn: c) }
  return JSValue(object: names, in: c)
}
host.setObject(listBlock, forKeyedSubscript: "list" as NSString)
// exec: a Promise the JS awaits, resolved from Swift on a later turn of the run loop (every ffprobe the cut asks for comes through here).
let execBlock: @convention(block) (String, JSValue) -> JSValue = { cmd, a in
  let c = JSContext.current()!, key = c.objectForKeyedSubscript("JSON").invokeMethod("stringify", withArguments: [a]).toString()!
  pending += 1
  return JSValue(newPromiseIn: c) { resolve, _ in
    DispatchQueue.main.async {
      execCalls += 1; pending -= 1
      if cmd.hasSuffix("ffprobe") {
        if let out = facts[key] as? String { resolve?.call(withArguments: [["stdout": out, "stderr": ""]]) }
        else { resolve?.call(withArguments: [["error": "no recorded probe for \(key)"]]) }
      } else { resolve?.call(withArguments: [["stdout": "", "stderr": ""]]) }
    }
  }
}
host.setObject(execBlock, forKeyedSubscript: "exec" as NSString)
let setTimeoutBlock: @convention(block) (JSValue, Double) -> Int = { fn, ms in
  let id = nextTimer; nextTimer += 1; timers[id] = true
  DispatchQueue.main.asyncAfter(deadline: .now() + ms / 1000) { if timers.removeValue(forKey: id) != nil { fn.call(withArguments: []) } }
  return id
}
host.setObject(setTimeoutBlock, forKeyedSubscript: "setTimeout" as NSString)
let clearTimeoutBlock: @convention(block) (Int) -> Void = { timers.removeValue(forKey: $0) }
host.setObject(clearTimeoutBlock, forKeyedSubscript: "clearTimeout" as NSString)
ctx.setObject(host, forKeyedSubscript: "RushesHost" as NSString)

// Awaits a promise the JS returned: the run loop turns (Swift resolves exec calls on it) until it settles.
func settle(_ p: JSValue) -> (ok: Bool, value: JSValue?) {
  var done = false, ok = false, value: JSValue?
  let fulfil: @convention(block) (JSValue) -> Void = { v in ok = true; value = v; done = true }
  let fail: @convention(block) (JSValue) -> Void = { e in value = e; done = true }
  p.invokeMethod("then", withArguments: [JSValue(object: fulfil, in: ctx)!, JSValue(object: fail, in: ctx)!])
  while !done { RunLoop.main.run(mode: .default, before: Date(timeIntervalSinceNow: 0.01)) }
  return (ok, value)
}

let t0 = now()
ctx.evaluateScript(text(jsDir.appendingPathComponent("dist/engine.bundle.js")), withSourceURL: URL(string: "file:///engine.bundle.js"))
let loadMs = now() - t0
ctx.evaluateScript(text(jsDir.appendingPathComponent("check/diff.js")))
ctx.evaluateScript(text(jsDir.appendingPathComponent("check/run.js")))
ctx.evaluateScript(text(jsDir.appendingPathComponent("check/story.js")))
let jit = ProcessInfo.processInfo.environment["JSC_useJIT"] ?? "(default: on)"
print("bundle loaded in \(String(format: "%.1f", loadMs)) ms (JSC_useJIT=\(jit)); RushesEngine: \(ctx.evaluateScript("Object.keys(RushesEngine).length")!.toInt32()) functions")

// ---------------------------------------------------------------- features the engine leans on

if mode == "features" || mode == "all" {
  let checks: [(String, String)] = [
    ("\\p{} regex", "/^[\\p{L}][\\p{L}'-]{0,19}$/u.test('Zoë') && 'a1é'.replace(/[^\\p{L}\\p{N}]+/gu, '') === 'a1é'"),
    ("findLast", "[1,2,3].findLast(x => x < 3) === 2"),
    ("toLocaleDateString weekday", "new Date(2026, 10, 28).toLocaleDateString('en-US', { weekday: 'long' })"),
    ("toLocaleString", "(1234567.891).toLocaleString('en-US')"),
    ("Intl.NumberFormat", "new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(12.345)"),
    ("structuredClone (native)", "String(Object.getOwnPropertyDescriptor(globalThis, 'structuredClone')?.value).includes('[native code]')"),
    ("structuredClone (bundle's)", "structuredClone({ a: [1, { b: 2 }] }).a[1].b === 2"),
    ("top-level await in a script", "(() => { try { new Function('await 1'); return 'parses'; } catch (e) { return 'SyntaxError (expected: the bundle has none)'; } })()"),
    ("sha1 (shim) = Node", "RushesEngine.random('studio-konrad-dec1|6|x', 1)[0]"),
  ]
  for (name, src) in checks { print("feature \(name): \(ctx.evaluateScript(src)!.toString()!)") }
  // One async round trip: JS awaits a host promise Swift resolves on a later run-loop turn, and gets Swift's value back.
  let echo: @convention(block) (JSValue) -> JSValue = { v in
    let c = JSContext.current()!
    return JSValue(newPromiseIn: c) { resolve, _ in DispatchQueue.main.asyncAfter(deadline: .now() + 0.01) { resolve?.call(withArguments: ["swift saw \(v.toString()!)"]) } }
  }
  host.setObject(echo, forKeyedSubscript: "echo" as NSString)
  let r = settle(ctx.evaluateScript("(async () => { const a = await RushesHost.echo('ping'); const b = await RushesHost.exec('ffmpeg', ['-version']); return a + ' | exec resolved ' + JSON.stringify(b); })()"))
  print("feature async host round trip: \(r.ok ? "ok" : "FAILED") -> \(r.value?.toString() ?? "")")
  let t = now()
  _ = ctx.evaluateScript("(() => { let h = 0; for (let i = 0; i < 300; i++) h ^= RushesEngine.random('seed' + i, 50).length; return h; })()")
  print("cpu probe: 300 sha1 seeds x 50 draws in \(String(format: "%.1f", now() - t)) ms")
}

// ---------------------------------------------------------------- Core Text against Skia, on every measure the goldens made and a corpus

if mode == "measure" || mode == "all" {
  for file in ["measures.json", "measures-fonts.json"] {
    guard let data = FileManager.default.contents(atPath: golden.appendingPathComponent(file).path), let list = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else { print("measure: no \(file) (node parity.mjs, then node parity.mjs --corpus)"); continue }
    var byFace: [String: (n: Int, off: Int, maxW: Double, sumW: Double, maxRel: Double, maxAsc: Double)] = [:]
    var worst: [(Double, String)] = []
    for m in list {
      let fam = m["family"] as! String, size = m["size"] as! Double, sp = m["spacing"] as! Double, str = m["text"] as! String, w = Int(m["weight"] as! String) ?? 400
      let r = ctx.objectForKeyedSubscript("RushesEngine").invokeMethod("measure", withArguments: [["family": fam, "size": size, "spacing": sp, "text": str, "weight": String(w)]])!.toDictionary() as! [String: Double]
      let dw = r["width"]! - (m["width"] as! Double)
      let key = "\(fam) \(w) sp\(Int(sp))"
      var s = byFace[key] ?? (0, 0, 0, 0, 0, 0)
      s.n += 1; if abs(dw) > 0.01 { s.off += 1 }; s.maxW = max(s.maxW, abs(dw)); s.sumW += dw; s.maxRel = max(s.maxRel, abs(dw) / max(1, m["width"] as! Double))
      s.maxAsc = max(s.maxAsc, abs(r["ascent"]! - (m["ascent"] as! Double)))
      byFace[key] = s
      if let want = ProcessInfo.processInfo.environment["DETAIL"], key == want, abs(dw) > 0.01 { print(String(format: "  detail %@ %.0fpx %@: CT %.3f Skia %.3f d %+.3f", key, size, "\"\(str)\"", r["width"]!, m["width"] as! Double, dw)) }
      worst.append((abs(dw), "\(key) \(Int(size))px \"\(str.prefix(24))\": CT \(String(format: "%.3f", r["width"]!)) Skia \(String(format: "%.3f", m["width"] as! Double))"))
    }
    print("measure \(file): \(list.count) strings")
    for (k, s) in byFace.sorted(by: { $0.key < $1.key }) { print(String(format: "  %@: %d strings, %d off by >0.01 px, max |dw| %.3f px (%.3f%%), mean dw %+.3f px, max |d ascent| %.2f px", k, s.n, s.off, s.maxW, s.maxRel * 100, s.sumW / Double(s.n), s.maxAsc)) }
    for (_, line) in worst.sorted(by: { $0.0 > $1.0 }).prefix(3) { print("  worst: \(line)") }
  }
}

// ---------------------------------------------------------------- the goldens

if mode == "parity" || mode == "all" {
  if args.contains("notables") { ctx.evaluateScript("RushesEngine.useMetrics(false)") }
  let names = ((try? FileManager.default.contentsOfDirectory(atPath: golden.path)) ?? []).filter { FileManager.default.fileExists(atPath: golden.appendingPathComponent("\($0)/tl.json").path) }.sorted()
  var totalDiffs = 0, totalLeaves = 0
  for g in names {
    let dir = golden.appendingPathComponent(g)
    facts = ((try? JSONSerialization.jsonObject(with: Data(contentsOf: dir.appendingPathComponent("facts.json")))) as? [String: Any])?["probe"] as? [String: Any] ?? [:]
    var files: [String: String] = [:]
    for k in ["inputs", "stages", "tl", "mix", "overlays"] { files[k] = text(dir.appendingPathComponent("\(k).json")) }
    files["catalog"] = text(engine.appendingPathComponent("assets/sfx-local/sfx.json"))
    ctx.setObject(files, forKeyedSubscript: "__g" as NSString)
    execCalls = 0; measures = 0
    let t = now()
    let r = settle(ctx.evaluateScript("rushesParity(__g).then(r => JSON.stringify(r))"))
    let ms = now() - t
    guard r.ok, let json = r.value?.toString(), let rep = try? JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any] else { print("\(g): FAILED \(r.value?.toString() ?? "")"); totalDiffs += 1; continue }
    try? Data(json.utf8).write(to: dir.appendingPathComponent("parity-jsc.json"))
    let diffs = rep["diffs"] as! Int, leaves = rep["leaves"] as! Int, checks = rep["checks"] as! [String: [String: Any]]
    totalDiffs += diffs; totalLeaves += leaves
    print("\(g): \(diffs) of \(leaves) values differ | timeline \(rep["timelineMs"]!) ms with stage copies, \(rep["timelineAppMs"]!) ms without, renderPlan \(rep["renderPlanMs"]!) ms, all \(String(format: "%.0f", ms)) ms; \(execCalls) exec calls resolved from Swift, \(measures) Core Text measures")
    for (k, v) in checks.sorted(by: { $0.key < $1.key }) where (v["diffs"] as! Int) > 0 {
      let first = (try? JSONSerialization.data(withJSONObject: v["first"] ?? [])).map { String(decoding: $0, as: UTF8.self) } ?? ""
      print("  \(k): \(v["diffs"]!)/\(v["leaves"]!) differ, max |d| \(v["maxAbs"]!): \(first.prefix(400))")
    }
  }
  print("parity: \(totalDiffs) of \(totalLeaves) values differ over \(names.count) goldens (measure: Core Text\(args.contains("notables") ? "" : " + width tables"))")
}

// ---------------------------------------------------------------- the story, offline: the skeleton on golden notes, a stand-in model

if mode == "story" || mode == "all" {
  for (g, genre) in [("recap-dec1", "recap"), ("roast-dec1", "roast")] {
    ctx.setObject(text(golden.appendingPathComponent("\(g)/inputs.json")), forKeyedSubscript: "__in" as NSString)
    let r = settle(ctx.evaluateScript("rushesStoryCheck(__in, '\(genre)').then(r => JSON.stringify(r))"))
    guard r.ok, let json = r.value?.toString(), let rep = try? JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any] else { print("story \(g): FAILED \(r.value?.toString() ?? "")"); continue }
    try? Data(json.utf8).write(to: golden.appendingPathComponent("\(g)/story-jsc.json"))
    let path = (try? JSONSerialization.data(withJSONObject: rep["path"] ?? NSNull())).map { String(decoding: $0, as: UTF8.self) } ?? ""
    print("story \(g) (\(genre)): \(path), calls \((rep["calls"] as? [String] ?? []).joined(separator: ",")), lint issues \((rep["issues"] as? [Any])?.count ?? -1), \((rep["beats"] as? [Any])?.count ?? 0) beats, \(rep["ms"]!) ms")
  }
}
