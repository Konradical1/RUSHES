// Shared by the extension (PhotosUpload.swift) and its check (eligible-check.swift): constants, the rule for what may go
// before the tap, and R2's time of an upload.
import Foundation

/// The App Group the app and this extension share; plugins/with-photos-upload.js writes it into both Info.plists.
let GROUP = Bundle.main.object(forInfoDictionaryKey: "RushesSyncGroup") as? String
let LONG_CLIP_S = 45.0 // rules.ts LONG_CLIP_S: longer clips wait for the tap, where the app exports them smaller
let MAX_BYTES: Int64 = 150 * 1024 * 1024 // the server's per-item limit
let DAY_CAP = 60 // items a day at most, so a 400-photo day does not send 1 GB

/// A blind PUT from POST /media/inbox-slots: its inbox row id, the link, and when the link runs out.
struct Slot: Codable { let id: String; let url: URL; let until: Date }
/// One asset given a slot. state: sent (job made), ok (PhotoKit says it went up), failed (`error` says why).
/// sent: when the job was made; uploaded: R2's Date header on its answer to the PUT; done: when this extension saw it
/// finished (a run after the upload). url, until: the slot's link and when it runs out, for a retry.
struct Sent: Codable {
  let slot: String; let kind: String; let uti: String; let bytes: Int64?; let taken: Date; let mod: Date?; let sent: Date
  var url: URL?; var until: Date?
  var state: String; var uploaded: Date?; var done: Date?; var error: String?
}

/// When the link a job was handed runs out, from the ledger: the app drops spent slots when it tops them up.
func linkEnds(_ url: URL, _ ledger: [String: Sent]) -> Date? { ledger.values.first { $0.url == url }?.until }

/// What may go before the tap, decided from facts alone (checked by eligible-check.swift).
func eligible(video: Bool, seconds: Double, bytes: Int64?, screenshot: Bool, slowMo: Bool) -> Bool {
  if screenshot { return false } // often chats or private screens: they go only if picked at the tap
  if !video { return bytes.map { $0 <= MAX_BYTES } ?? true }
  // A slow-motion original has no ramp rendered in (the app's export does that), and a clip of unknown size could be huge.
  guard !slowMo, seconds <= LONG_CLIP_S, let bytes else { return false }
  return bytes <= MAX_BYTES
}

/// The Date header of R2's answer (any case), e.g. "Sat, 05 Dec 2026 10:00:00 GMT": when the upload landed, by R2's clock.
func serverDate(_ headers: [String: String]?) -> Date? {
  guard let value = headers?.first(where: { $0.key.lowercased() == "date" })?.value else { return nil }
  let f = DateFormatter()
  f.locale = Locale(identifier: "en_US_POSIX")
  f.dateFormat = "EEE, dd MMM yyyy HH:mm:ss zzz"
  return f.date(from: value)
}
