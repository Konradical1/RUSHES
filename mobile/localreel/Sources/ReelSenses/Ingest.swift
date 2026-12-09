import Foundation
import ReelCore

// The pure parts of engine/lib/ingest.mjs, ported line for line (the bundle does not export them: RushesEngine has no pickTimes, peaks,
// expressionScores, soundSpans, cleanHeard, curveOf, bigFrames, duplicates or labelPlaces). Tests/ReelSensesTests checks each against the
// engine's own function run in node on the same input. Rounding follows JS: `toFixed` (exact decimal, half up) and `Math.round`.
public enum Ingest {
    // MARK: JS numbers

    /// `+x.toFixed(d)`: the exact decimal value of the double, rounded half away from zero (what the spec's "pick the larger n" gives).
    public static func fixed(_ x: Double, _ d: Int) -> Double {
        guard x.isFinite else { return x }
        let s = String(format: "%.\(d + 30)f", abs(x)) // Darwin's printf prints the exact binary value's digits
        guard let dot = s.firstIndex(of: ".") else { return x }
        var digits = Array(s[..<dot] + s[s.index(after: dot)...].prefix(d)).map { Int($0.asciiValue! - 48) }
        if s[s.index(after: dot)...].dropFirst(d).first.map({ $0 >= "5" }) ?? false {
            var i = digits.count - 1
            while i >= 0 { digits[i] += 1; if digits[i] < 10 { break }; digits[i] = 0; i -= 1 }
            if i < 0 { digits.insert(1, at: 0) }
        }
        let str = String(digits.map { Character(String($0)) })
        let v = Double(d == 0 ? str : String(str.dropLast(d)) + "." + String(str.suffix(d)))!
        return x < 0 ? -v : v
    }

    /// `Math.round`: halves go up (toward +infinity).
    public static func jsRound(_ x: Double) -> Double { let f = x.rounded(.down); return x - f >= 0.5 ? f + 1 : f }

    /// ffmpeg's av_ts2timestr (7.1+): 6 decimals, more below 1, trailing zeros dropped. What the engine parses `pts_time:` and `t:` from.
    public static func ffTime(_ v: Double) -> Double {
        let l = v == 0 ? -Double.infinity : log10(abs(v)).rounded(.down)
        let p = l.isFinite && l < 0 ? Int(-l) + 5 : 6
        return Double(String(format: "%.\(p)f", v))!
    }

    static func median(_ a: [Double]) -> Double {
        let s = a.sorted()
        return s.isEmpty ? 0 : (s[(s.count - 1) >> 1] + s[s.count >> 1]) / 2
    }

    // MARK: marks

    /// `peaks`: the highest values at or above `min`, at least `gap` s apart, at most `n`, in time order.
    public static func peaks(_ series: [(Double, Double)], min: Double, n: Int = 3, gap: Double = 1.5) -> [Double] {
        let top = series.enumerated().filter { $0.element.1 >= min }.sorted { $0.element.1 != $1.element.1 ? $0.element.1 > $1.element.1 : $0.offset < $1.offset }
        var out: [(Double, Double)] = []
        for (_, p) in top where out.count < n && out.allSatisfy({ abs($0.0 - p.0) >= gap }) { out.append(p) }
        return out.map(\.0).sorted()
    }

    /// `pickTimes`: which seconds of a clip the describer sees.
    public static func pickTimes(dur: Double, faces: [Double] = [], speech: Double? = nil, loud: [Double] = [], cuts: [Double] = [], n: Int? = nil) -> [Double] {
        let n = n ?? Swift.min(10, Swift.max(3, Int(dur.rounded(.up)) + 1))
        let end = Swift.max(0, dur - 0.05)
        var t: [Double] = []
        let wants: [Double?] = faces.map { $0 } + [0, speech] + loud.map { $0 } + cuts.map { $0 } + [dur * 0.95]
        for x in wants {
            let c = Swift.min(Swift.max(0, x ?? -1), end)
            if x != nil, t.count < n, t.allSatisfy({ abs($0 - c) >= 0.4 }) { t.append(c) }
        }
        while t.count < n {
            let s = t.sorted()
            var w = (0.0, 0.0)
            for (i, u) in s.enumerated() { let v = i + 1 < s.count ? s[i + 1] : end; if v - u > w.1 - w.0 { w = (u, v) } }
            if w.1 - w.0 < 0.8 { break }
            t.append((w.0 + w.1) / 2)
        }
        return t.sorted().map { fixed($0, 2) }
    }

    /// One face sample: `[x, y, w, h, mouth, eyes, brows, roll, yaw]` per face (tools/sense.swift faces).
    public struct FaceFrame: Sendable { public var t: Double; public var f: [[Double]]; public init(t: Double, f: [[Double]]) { self.t = t; self.f = f } }
    public struct TrackPoint: Sendable { public var t, cx, cy: Double; public var v: [Double]; public var i: Int; public var box: [Double] }

    /// `faceTracks`: a face followed from sample to sample by where its box is (faces under 6 % of the height skipped).
    public static func faceTracks(_ samples: [FaceFrame]) -> [[TrackPoint]] {
        var tracks: [[TrackPoint]] = []
        for (i, s) in samples.enumerated() {
            var taken = Set<Int>()
            for face in s.f where face[3] >= 0.06 {
                let cx = face[0] + face[2] / 2, cy = face[1] + face[3] / 2
                var k = tracks.indices.first { !taken.contains($0) && s.t - tracks[$0].last!.t <= 1 && hypot(tracks[$0].last!.cx - cx, tracks[$0].last!.cy - cy) < 0.2 }
                if k == nil { tracks.append([]); k = tracks.count - 1 }
                taken.insert(k!)
                tracks[k!].append(TrackPoint(t: s.t, cx: cx, cy: cy, v: Array(face.dropFirst(4)), i: i, box: Array(face.prefix(4))))
            }
        }
        return tracks
    }

    static let scale = [0.08, 0.06, 0.03, 0.3, 0.5]
    /// `expressionScores`: `[second, score]` for every sample of every face followed for 6 samples or more.
    public static func expressionScores(_ samples: [FaceFrame]) -> [(Double, Double)] {
        faceTracks(samples).filter { $0.count >= 6 }.flatMap { k -> [(Double, Double)] in
            let mid = scale.indices.map { j in median(k.map { $0.v[j] }) }
            let spread = scale.indices.map { j in Swift.max(scale[j], 1.48 * median(k.map { abs($0.v[j] - mid[j]) })) }
            return k.map { s in (s.t, sqrt(s.v.indices.reduce(0) { a, j in let x = Swift.min(4, abs(s.v[j] - mid[j]) / spread[j]); return a + x * x })) }
        }
    }

    // MARK: curve

    public static let curveStep = 0.25
    /// `curveOf`: per 0.25 s, the most the picture changed (3 dp) and the loudest momentary LUFS (-70 = none).
    public static func curveOf(motion: [(Double, Double)], level: [(Double, Double)], dur: Double) -> Curve {
        let n = Swift.max(1, Int((dur / curveStep).rounded(.up)))
        func bin(_ pairs: [(Double, Double)], _ fill: (Int) -> Double) -> [Double] {
            var out = [Double?](repeating: nil, count: n)
            for (t, v) in pairs { let i = Swift.min(n - 1, Int((t / curveStep).rounded(.down))); if i >= 0 { out[i] = Swift.max(out[i] ?? v, v) } } // JS: out[-1] is a stray key
            return out.enumerated().map { $0.element ?? fill($0.offset) }
        }
        let near: (Int) -> Double = { i in
            guard var a = motion.first else { return 0 }
            let c = (Double(i) + 0.5) * curveStep
            for p in motion.dropFirst() where abs(p.0 - c) < abs(a.0 - c) { a = p }
            return a.1
        }
        return Curve(.init(step: curveStep, motion: bin(motion, near).map { fixed($0, 3) }, loud: bin(level, { _ in -70 }).map(jsRound)))
    }

    // MARK: sound

    public struct SoundWindow: Codable, Equatable, Sendable {
        public var t0: Double, t1: Double
        /// `[label, confidence]`, the top 4 at 0.2 or more (sense.swift sound).
        public var l: [Label]
        public struct Label: Codable, Equatable, Sendable { public var id: String; public var c: Double
            public init(_ id: String, _ c: Double) { self.id = id; self.c = c }
            public init(from d: Decoder) throws { var u = try d.unkeyedContainer(); id = try u.decode(String.self); c = try u.decode(Double.self) }
            public func encode(to e: Encoder) throws { var u = e.unkeyedContainer(); try u.encode(id); try u.encode(c) }
        }
        public init(t0: Double, t1: Double, l: [Label]) { self.t0 = t0; self.t1 = t1; self.l = l }
    }

    static let people = try! NSRegularExpression(pattern: "^(speech|shout|yell|battle_cry|children_shouting|screaming|whispering|laughter|baby_laughter|giggling|snicker|belly_laugh|chuckle_chortle|crying_sobbing|gasp|cheering|applause|booing|clapping|singing|choir_singing|rapping|humming)$")
    static let music = try! NSRegularExpression(pattern: "^music$|guitar|piano|drum|organ|synth|cymbal|percussion|violin|cello|double_bass|trumpet|trombone|french_horn|flute|saxophone|clarinet|harp|ukulele|banjo|keyboard_musical|instrument|orchestra|hi_hat|tambourine|marimba")
    static let bang = try! NSRegularExpression(pattern: "^(thump_thud|glass_breaking|slap_smack|crushing|boom|door_slam)$")
    static let things = try! NSRegularExpression(pattern: "^(dog|dog_[A-Za-z0-9_]+|cat|cat_[A-Za-z0-9_]+|bird|bird_[A-Za-z0-9_]+|horse_[A-Za-z0-9_]+|cow_moo|pig_oink|sheep_bleat|rooster_crow|duck_quack|goose_honk|bang_or_thud)$")
    static let voiceRe = try! NSRegularExpression(pattern: "^(speech|shout|yell|battle_cry|children_shouting|screaming|whispering)$")
    static func test(_ re: NSRegularExpression, _ s: String) -> Bool { re.firstMatch(in: s, range: NSRange(s.startIndex..., in: s)) != nil }
    static func family(_ l: String) -> String? { test(people, l) || test(things, l) ? l : test(music, l) ? "music" : test(bang, l) ? "bang_or_thud" : nil }
    /// A sound span's label says a person talks (ingest.mjs VOICE).
    public static func isVoice(_ label: String) -> Bool { test(voiceRe, label.replacingOccurrences(of: " ", with: "_")) }

    /// `soundSpans`: windows -> labelled spans (two most likely kept labels a window, joined while a label runs on).
    public static func soundSpans(_ windows: [SoundWindow]) -> [SoundSpan] {
        final class Span { var label: String; var t0, t1, conf: Double; var n = 1; init(_ l: String, _ a: Double, _ b: Double, _ c: Double) { label = l; t0 = a; t1 = b; conf = c } }
        var open: [String: Span] = [:], out: [Span] = []
        for w in windows {
            var best: [(String, Double)] = []
            for x in w.l { if let f = family(x.id), x.c >= 0.3 { if let i = best.firstIndex(where: { $0.0 == f }) { if !(best[i].1 >= x.c) { best[i].1 = x.c } } else { best.append((f, x.c)) } } }
            let two = best.enumerated().sorted { $0.element.1 != $1.element.1 ? $0.element.1 > $1.element.1 : $0.offset < $1.offset }.prefix(2).map(\.element)
            for (label, conf) in two {
                if let s = open[label], w.t0 <= s.t1 + 0.75 { s.t1 = w.t1; s.conf = Swift.max(s.conf, conf); s.n += 1 }
                else { let s = Span(label, w.t0, w.t1, conf); open[label] = s; out.append(s) }
            }
        }
        return out.filter { !test(things, $0.label) || ($0.n >= 2 && $0.conf >= 0.5) }.enumerated()
            .sorted { $0.element.t0 != $1.element.t0 ? $0.element.t0 < $1.element.t0 : $0.offset < $1.offset }
            .map { SoundSpan(.init(label: $0.element.label.replacingOccurrences(of: "_", with: " "), t0: $0.element.t0, t1: $0.element.t1, conf: fixed($0.element.conf, 2))) }
    }

    // MARK: speech

    /// A transcript line as the recogniser gives it, with its words (`wordsOf`'s shape).
    public struct Said: Sendable { public var t0, t1: Double; public var text: String; public var words: [(t0: Double, t1: Double, w: String)]
        public init(t0: Double, t1: Double, text: String, words: [(t0: Double, t1: Double, w: String)]) { self.t0 = t0; self.t1 = t1; self.text = text; self.words = words } }

    static let stock = try! NSRegularExpression(pattern: "^(thank you|thanks for watching|please subscribe|subscribe|you|bye)[.!]*$", options: .caseInsensitive)
    static let tags = try! NSRegularExpression(pattern: "\\[[^\\]]*\\]|\\([^)]*\\)|\\*[^*]*\\*|[♪♫]")
    /// `cleanHeard`: drops tags, lines with no voice label near them, lines under surer music, a line said twice in a row.
    /// Returns the lines (heard) and the words `[t0, t1, word, line]`.
    public static func cleanHeard(_ segs: [Said], sounds: [SoundSpan]?) -> (heard: [Heard], words: [[JSONValue]]) {
        let voice = sounds?.filter { isVoice($0.label) }, musicSpans = sounds?.filter { $0.label == "music" } ?? []
        func over(_ a0: Double, _ a1: Double, _ b0: Double, _ b1: Double, _ pad: Double = 0) -> Bool { a0 <= b1 + pad && a1 >= b0 - pad }
        var heard: [Heard] = [], words: [[JSONValue]] = []
        for s in segs {
            var text = tags.stringByReplacingMatches(in: s.text, range: NSRange(s.text.startIndex..., in: s.text), withTemplate: "")
            text = text.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
            let near = voice?.filter { over($0.t0, $0.t1, s.t0, s.t1, 1) } ?? []
            let sure = near.compactMap(\.conf).reduce(0, Swift.max)
            let ok = voice != nil ? !near.isEmpty && !musicSpans.contains { over($0.t0, $0.t1, s.t0, s.t1) && ($0.conf ?? 0) > sure } : !test(stock, text)
            if text.contains(where: \.isLetter), ok, text != heard.last?.text {
                let k = heard.count
                heard.append(Heard(.init(t0: fixed(s.t0, 1), t1: fixed(s.t1, 1), text: text)))
                words += s.words.map { [.number(fixed($0.t0, 2)), .number(fixed($0.t1, 2)), .string($0.w), .number(Double(k))] }
            }
        }
        return (heard, words)
    }

    // MARK: frames

    /// `bigFrames`: the n largest frame files at least a second apart.
    public static func bigFrames(times: [Double], sizes: [Int], n: Int = 3) -> [Int] {
        var big: [Int] = []
        for (_, i) in sizes.enumerated().map({ ($0.element, $0.offset) }).sorted(by: { $0.0 != $1.0 ? $0.0 > $1.0 : $0.1 < $1.1 })
        where big.count < n && big.allSatisfy({ abs(times[$0] - times[i]) >= 1 }) { big.append(i) }
        return big
    }

    /// `nearest`: the sample nearest t, when within `within` s.
    public static func nearest(_ times: [Double], _ t: Double, within: Double = 0.11) -> Double? {
        guard var a = times.first else { return nil }
        for x in times.dropFirst() where abs(x - t) < abs(a - t) { a = x }
        return abs(a - t) <= within ? a : nil
    }

    /// `mirrorVerdict`: true = mirrored, false = reads normally, nil = no text to judge by.
    public static func mirrorVerdict(recorded: Double, flipped: Double) -> Bool? {
        flipped >= 2 * recorded + 8 ? true : recorded >= 2 * flipped + 8 ? false : nil
    }

    // MARK: roll

    /// `looksApart`: bits that differ between two 64-bit looks.
    public static func looksApart(_ a: String, _ b: String) -> Int { ((UInt64(a, radix: 16) ?? 0) ^ (UInt64(b, radix: 16) ?? 0)).nonzeroBitCount }

    /// `duplicates`: `(item, of)` indexes into `items` for each repeat (same fingerprint; a camera burst within 10 s that looks the same).
    public static func duplicates(_ items: [SensedItem]) -> [(item: Int, of: Int)] {
        var first: [String: Int] = [:], out: [(Int, Int)] = []
        var prev: Int?, lead: Int?
        for i in items.indices.sorted(by: { items[$0].epoch != items[$1].epoch ? items[$0].epoch < items[$1].epoch : $0 < $1 }) {
            let it = items[i]
            let shot = it.kind == "photo" && it.origin == "camera" && it.taken != nil && it.look != nil
            var of = first[it.hash]
            if of == nil, shot, let p = prev, let l = lead, it.epoch - items[p].epoch <= 10_000, looksApart(items[l].look!, it.look!) <= 4 { of = l }
            if let of { out.append((i, of)) } else { first[it.hash] = i }
            if shot { prev = i; if of == nil { lead = i } }
        }
        return out
    }

    /// `labelPlaces`: GPS -> "place A", "place B, about 7 miles from where the roll starts" (200 m clusters in item order); GPS dropped.
    public static func labelPlaces(_ items: inout [SensedItem]) {
        func km(_ a: GPS, _ b: GPS) -> Double {
            let r = Double.pi / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r
            let h = pow(sin(dLat / 2), 2) + cos(a.lat * r) * cos(b.lat * r) * pow(sin(dLon / 2), 2)
            return 12742 * asin(sqrt(h))
        }
        var centers: [(GPS, [Int])] = []
        for (i, it) in items.enumerated() {
            guard let g = it.gps else { continue }
            if let c = centers.firstIndex(where: { km($0.0, g) < 0.2 }) { centers[c].1.append(i) } else { centers.append((g, [i])) }
        }
        for (i, c) in centers.enumerated() {
            let name = i < 26 ? "place \(Character(UnicodeScalar(65 + i)!))" : "place \(i + 1)", mi = km(centers[0].0, c.0) / 1.609344
            let r = Int(jsRound(mi))
            let far = i == 0 ? "" : ", about \(mi < 1 ? "under a mile" : "\(r) mile\(r == 1 ? "" : "s")") from where the roll starts"
            for k in c.1 { items[k].place = name + far }
        }
        for i in items.indices { items[i].gps = nil }
    }
}
