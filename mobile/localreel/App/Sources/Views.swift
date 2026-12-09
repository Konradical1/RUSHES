import AVKit
import Photos
import PhotosUI
import SwiftUI

// The four screens. Colours from mobile/src/theme.ts (dark set): ink ground, cream text, cue orange.

extension Color {
    init(hex: UInt32) { self.init(red: Double(hex >> 16 & 0xFF) / 255, green: Double(hex >> 8 & 0xFF) / 255, blue: Double(hex & 0xFF) / 255) }
    static let ink = Color(hex: 0x14110F), surface = Color(hex: 0x211C19), cream = Color(hex: 0xF6EFE4), muted = Color(hex: 0xA69E94)
    static let cue = Color(hex: 0xFF6A13), bulb = Color(hex: 0xFFD23F), alarm = Color(hex: 0xFF3B30)
}

extension Font {
    /// Stands in for the app's Nunito Black.
    static func display(_ size: CGFloat) -> Font { .system(size: size, weight: .black, design: .rounded) }
}

func secs(_ s: Double?) -> String { s.map { String(format: "%.1f s", $0) } ?? "–" }

struct RootView: View {
    @Environment(MakeModel.self) private var model
    var body: some View {
        @Bindable var model = model
        TabView(selection: $model.tab) {
            Tab("Make", systemImage: "film", value: LabTab.make) { MakeView() }
            Tab("Result", systemImage: "play.rectangle", value: LabTab.result) { ResultView(folder: model.lastFolder) }
            Tab("Device", systemImage: "iphone", value: LabTab.device) { DeviceView() }
            Tab("History", systemImage: "clock", value: LabTab.history) { HistoryView() }
        }
    }
}

struct Page<Content: View>: View {
    let title: String
    @ViewBuilder var content: Content
    init(_ title: String, @ViewBuilder content: () -> Content) { self.title = title; self.content = content() }
    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Text(title).font(.display(44))
                    content
                }
                .padding(20)
            }
            .task { // `-scroll <card title>`: screenshots of a long page without taps (after the page's own .task has loaded it)
                guard let id = UserDefaults.standard.string(forKey: "scroll") else { return }
                try? await Task.sleep(for: .seconds(1))
                proxy.scrollTo(id, anchor: .top)
            }
        }
        .foregroundStyle(Color.cream)
        .background(Color.ink.ignoresSafeArea())
    }
}

struct Card<Content: View>: View {
    let title: String
    @ViewBuilder var content: Content
    init(_ title: String, @ViewBuilder content: () -> Content) { self.title = title; self.content = content() }
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(title.uppercased()).font(.caption.weight(.bold)).foregroundStyle(Color.muted)
            content
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.surface, in: RoundedRectangle(cornerRadius: 16))
        .id(title)
    }
}

struct Row: View {
    let key: String, value: String
    var color = Color.cream
    init(_ key: String, _ value: String, color: Color = .cream) { self.key = key; self.value = value; self.color = color }
    var body: some View {
        Group {
            if value.count > 32 { // a long value reads better left-aligned under its key than squeezed to the right
                VStack(alignment: .leading, spacing: 2) {
                    Text(key).foregroundStyle(Color.muted)
                    Text(value).foregroundStyle(color).textSelection(.enabled)
                }
            } else {
                HStack(alignment: .firstTextBaseline) {
                    Text(key).foregroundStyle(Color.muted)
                    Spacer(minLength: 12)
                    Text(value).foregroundStyle(color).multilineTextAlignment(.trailing).textSelection(.enabled).layoutPriority(1)
                }
            }
        }
        .font(.subheadline).fixedSize(horizontal: false, vertical: true)
    }
}

struct Choice: View {
    let label: String
    @Binding var value: String
    let options: [String]
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(label).font(.subheadline).foregroundStyle(Color.muted)
            Picker(label, selection: $value) { ForEach(options, id: \.self) { Text($0).tag($0) } }.pickerStyle(.segmented)
        }
    }
}

// MARK: - Make

struct MakeView: View {
    @Environment(MakeModel.self) private var model
    @State private var items: [PhotosPickerItem] = []

    var body: some View {
        @Bindable var model = model
        Page("Make") {
            if model.running { Card("Making") { StagesView() } }
            Card("Media") {
                PhotosPicker(selection: $items, matching: .any(of: [.images, .videos]), preferredItemEncoding: .current) {
                    Label("Choose photos and videos", systemImage: "photo.on.rectangle.angled").font(.headline)
                }
                .onChange(of: items) { Task { await model.importPicked(items) } }
                Picker("Roll", selection: $model.roll) {
                    Text("Picked (\(model.picked.count))").tag("picked")
                    Text("Test roll (\(Store.testRoll.count))").tag("test")
                    if !["picked", "test"].contains(model.roll) { Text("\(model.roll) (\(model.files.count))").tag(model.roll) }
                }
                .pickerStyle(.segmented)
                if model.importing { ProgressView("Copying originals…") }
                Text("\(model.files.count) files, \(Store.bytes(model.files.reduce(0) { $0 + Store.size($1) }))").foregroundStyle(Color.muted)
            }
            Card("Settings") {
                Choice(label: "Genre", value: $model.settings.genre, options: ["recap", "roast"])
                Choice(label: "Notes", value: $model.settings.notes, options: ["auto", "labels", "apple", "llama", "gemma"])
                Choice(label: "Writer", value: $model.settings.writer, options: ["auto", "bank", "apple", "llama"])
                Choice(label: "Voice", value: $model.settings.voice, options: ["auto", "fish", "offline"])
                    .disabled(!model.settings.voiced).opacity(model.settings.voiced ? 1 : 0.4)
            }
            .disabled(model.running)
            if !model.running {
                Button { model.start(files: model.files, roll: model.roll, base: Store.makes) } label: {
                    Text("Make").font(.display(28)).frame(maxWidth: .infinity).padding(.vertical, 10)
                }
                .buttonStyle(.borderedProminent).tint(.cue).foregroundStyle(Color.ink)
                .disabled(model.importing || model.files.isEmpty)
            }
            if let s = model.status { Text(s).foregroundStyle(Color.alarm) }
            if !model.running && !model.stages.isEmpty { Card("Last make") { StagesView() } }
            if !Store.missing.isEmpty {
                Card("Not in this build") { ForEach(Store.missing, id: \.self) { Text($0).font(.subheadline).foregroundStyle(Color.bulb) } }
            }
        }
    }
}

struct StagesView: View {
    @Environment(MakeModel.self) private var model

    var body: some View {
        let first = model.stages.compactMap(\.start).min()
        let last = model.running ? model.now : (model.stages.compactMap(\.end).max() ?? model.now)
        let current = model.stages.last { $0.start != nil && $0.end == nil }
        VStack(alignment: .leading, spacing: 8) {
            if let c = current { // only render reports its own progress; a bar over all stages would run far ahead of the time left
                Text(c.name == "render" ? "render \(Int(model.renderFraction * 100)) %" : c.name).font(.display(28)).foregroundStyle(Color.cue)
                if c.name == "render" { ProgressView(value: model.renderFraction).tint(.cue) }
            }
            ForEach(model.stages) { s in
                HStack {
                    Image(systemName: s.end != nil ? "checkmark.circle.fill" : s.start != nil ? "circle.dotted" : "circle")
                        .foregroundStyle(s.end != nil ? Color.cue : s.start != nil ? Color.bulb : Color.muted)
                    Text(s.name)
                    Spacer()
                    Text(s.start.map { secs((s.end ?? model.now).timeIntervalSince($0)) } ?? "–").monospacedDigit().foregroundStyle(Color.muted)
                }
                .font(.subheadline)
            }
            Divider()
            Row("Total", secs(first.map { last.timeIntervalSince($0) }))
            Row("Memory", String(format: "%.0f MB (peak %.0f)", model.memory.footprintMB, model.memory.peakMB))
            Row("Available", Memory.available(model.memory.availableMB))
            Row("Thermal", Probe.thermal(model.thermal), color: model.thermal.rawValue >= 2 ? .alarm : .cream)
        }
    }
}

// MARK: - Result

final class Looper {
    let player = AVQueuePlayer()
    private let looper: AVPlayerLooper
    init(_ url: URL) { looper = AVPlayerLooper(player: player, templateItem: AVPlayerItem(url: url)) }
}

struct ResultView: View {
    let folder: URL?
    @State private var looper: Looper?
    @State private var report: LabReport?
    @State private var saved: String?
    private var reel: URL? {
        guard let u = folder?.appendingPathComponent("reel.mp4"), FileManager.default.fileExists(atPath: u.path) else { return nil }
        return u
    }

    var body: some View {
        Page("Result") {
            if let folder {
                HStack(alignment: .top, spacing: 14) {
                    if let reel {
                        VideoPlayer(player: looper?.player).frame(width: 170, height: 302).clipShape(RoundedRectangle(cornerRadius: 12))
                    }
                    VStack(alignment: .leading, spacing: 8) {
                        if let report { Summary(report: report) } else { Text("No report in \(folder.lastPathComponent)") }
                        if let reel {
                            Button { save(reel) } label: { Label("Save to Photos", systemImage: "square.and.arrow.down") }
                            ShareLink(item: reel)
                        }
                        if let saved { Text(saved).font(.caption).foregroundStyle(Color.muted) }
                    }
                    .buttonStyle(.bordered).font(.subheadline)
                }
                if let report { ReportView(report: report, folder: folder) }
            } else {
                Text("No reel yet. Make one on the Make tab.").foregroundStyle(Color.muted)
            }
        }
        .task(id: folder) {
            report = folder.flatMap(LabReport.read)
            looper = reel.map(Looper.init)
            looper?.player.play()
        }
        .onAppear { looper?.player.play() }
        .onDisappear { looper?.player.pause() }
    }

    private func save(_ url: URL) {
        Task {
            let status = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
            guard status == .authorized || status == .limited else { saved = "Not saved: no permission to add to Photos"; return }
            do {
                try await PHPhotoLibrary.shared().performChanges { _ = PHAssetChangeRequest.creationRequestForAssetFromVideo(atFileURL: url) }
                saved = "Saved to Photos"
            } catch {
                saved = "Not saved: \(error.localizedDescription)"
            }
        }
    }
}

/// Beside the reel: what was made, how long it took, with what.
struct Summary: View {
    let report: LabReport
    var body: some View {
        let app = report.app, ok = app?.ok == true
        VStack(alignment: .leading, spacing: 4) {
            Text(ok ? "Reel made" : "Failed").font(.display(24)).foregroundStyle(ok ? Color.cream : Color.alarm)
            if let e = app?.error ?? report.error { Text(e).font(.caption).foregroundStyle(Color.alarm).textSelection(.enabled) }
            if let s = report.extra?.reel?.seconds { Text(String(format: "%.1f s reel", s)) }
            Text("made in \(secs(report.totalSeconds ?? app?.seconds))")
            let writer = report.writer ?? app?.settings.writer ?? "–", asked = app?.settings.writer.replacingOccurrences(of: "auto", with: writer) ?? writer
            Text("\(report.genre ?? app?.settings.genre ?? "–") · \(writer)" + (asked == writer ? "" : " (asked \(asked))"))
            Text("notes: \(report.notesMaker ?? app?.settings.notes ?? "–")")
            Text("voice: \(report.voice.flatMap { $0.isEmpty ? nil : $0 } ?? "none")").lineLimit(2)
            if let app { Text("\(app.roll): \(app.files) files, \(Store.bytes(app.bytes))") }
        }
        .font(.subheadline).foregroundStyle(Color.cream)
    }
}

struct ReportView: View {
    let report: LabReport
    let folder: URL

    var body: some View {
        let app = report.app
        let net = report.network ?? []
        let strangers = Set(net.compactMap(\.host).filter { $0 != "api.fish.audio" })
        let refusals = (report.fallbacks ?? []) + (app?.calls ?? []).compactMap { c in c.error.map { "\(c.kind): \($0)" } }
        Card("Lines") {
            if let t = app?.title, !t.isEmpty { Text(t).font(.display(22)) }
            let worded = (app?.lines ?? []).filter { !$0.hasSuffix("(no line)") } // beats with words, numbered by beat
            ForEach(worded, id: \.self) { Text($0).font(.subheadline).textSelection(.enabled) }
            if let e = app?.endCard, !e.isEmpty { Row("End card", e) }
            if worded.isEmpty {
                Text(app?.lines.isEmpty == false ? "No words in this reel (see the fallbacks)." : "No lines (the make stopped before the story).")
                    .font(.subheadline).foregroundStyle(Color.muted)
            }
        }
        Card("Stages") {
            ForEach(Array((report.stages ?? []).enumerated()), id: \.offset) { _, s in Row(s.stage, secs(s.seconds)) }
            if report.stages == nil { Text("The package wrote no stage timings.").font(.subheadline).foregroundStyle(Color.muted) }
        }
        Card("Fallbacks and refusals") {
            if refusals.isEmpty { Text("None").font(.subheadline) }
            ForEach(refusals, id: \.self) { Text($0).font(.subheadline).foregroundStyle(Color.bulb).textSelection(.enabled) }
        }
        Card("Model calls") {
            if (app?.calls ?? []).isEmpty { Text("None").font(.subheadline) }
            ForEach(Array((app?.calls ?? []).enumerated()), id: \.offset) { _, c in
                Row(c.kind, c.error == nil ? secs(c.seconds) : "\(secs(c.seconds)) failed", color: c.error == nil ? .cream : .alarm)
            }
        }
        Card("Network") {
            Text(net.isEmpty ? "Nothing sent" : strangers.isEmpty ? "Only api.fish.audio (\(net.count) requests)" : "UNEXPECTED HOSTS: \(strangers.sorted().joined(separator: ", "))")
                .font(.headline).foregroundStyle(strangers.isEmpty ? Color.cream : Color.alarm)
            ForEach(Array(net.enumerated()), id: \.offset) { _, n in
                Row("\(n.method ?? "?") \(n.host ?? "?")\(n.path ?? "")",
                    "\(n.allowed == false ? "refused" : n.status.map(String.init) ?? "no answer") · \(n.bytesOut ?? 0) B out · \(n.bytesIn ?? 0) B in")
            }
        }
        Card("Memory and heat") {
            Row("Peak footprint (make)", String(format: "%.0f MB", app?.footprintPeakMB ?? 0))
            Row("Peak footprint (app)", String(format: "%.0f MB", app?.footprintLifetimePeakMB ?? 0))
            Row("Least available", Memory.available(app?.availableMinMB ?? 0))
            Row("Peak resident (package)", report.memoryPeakMB.map { String(format: "%.0f MB", $0) } ?? "–")
            Row("Thermal, worst", app?.thermalWorst ?? "–")
        }
        Card("Device") {
            Row("Model", app?.device ?? report.device ?? "–")
            Row("OS", app?.os ?? "–")
            Row("RAM", String(format: "%.1f GB", app?.ramGB ?? 0))
            Row("Package", app?.package ?? "–")
            Row("Keep-alive", app?.keepAlive ?? "–")
            ForEach(app?.missing ?? [], id: \.self) { Row("Missing", $0, color: .bulb) }
            Row("Folder", folder.lastPathComponent)
        }
        Card("Log") {
            DisclosureGroup("log.txt") {
                Text((try? String(contentsOf: folder.appendingPathComponent("log.txt"), encoding: .utf8)) ?? "no log")
                    .font(.caption.monospaced()).textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }
}

// MARK: - Device

struct DeviceView: View {
    @State private var rows: [(String, String)] = []
    var body: some View {
        Page("Device") {
            Card("This iPhone") {
                if rows.isEmpty { ProgressView() }
                ForEach(rows.indices, id: \.self) { i in Row(rows[i].0, rows[i].1) }
            }
            Button("Check again") { Task { rows = await Probe.rows() } }.buttonStyle(.bordered)
        }
        .task { if rows.isEmpty { rows = await Probe.rows() } }
    }
}

// MARK: - History

struct HistoryView: View {
    @State private var folders: [URL] = []
    var body: some View {
        NavigationStack {
            List(folders, id: \.self) { f in
                NavigationLink { ResultView(folder: f) } label: {
                    let r = LabReport.read(f)
                    VStack(alignment: .leading, spacing: 4) {
                        Text("\(r?.app?.settings.genre ?? "?") · \(r?.app?.settings.writer ?? "?") · \(r?.app?.settings.notes ?? "?")").font(.headline)
                        Text("\(f.deletingLastPathComponent().lastPathComponent)/\(f.lastPathComponent) · \(r?.app?.ok == true ? secs(r?.totalSeconds ?? r?.app?.seconds) : "failed")")
                            .font(.subheadline).foregroundStyle(r?.app?.ok == true ? Color.muted : Color.alarm)
                    }
                }
                .listRowBackground(Color.surface)
            }
            .scrollContentBackground(.hidden)
            .background(Color.ink.ignoresSafeArea())
            .navigationTitle("History")
            .overlay { if folders.isEmpty { ContentUnavailableView("No makes yet", systemImage: "film") } }
            .onAppear { folders = Store.history }
        }
    }
}
