// Runs on the Mac (mobile/plugins/check-photos-upload.sh does): swiftc -parse-as-library Eligible.swift eligible-check.swift
import Foundation

@main
struct Check {
  static func main() {
    let mb: Int64 = 1024 * 1024
    assert(eligible(video: false, seconds: 0, bytes: 2 * mb, screenshot: false, slowMo: false), "a photo goes")
    assert(eligible(video: false, seconds: 0, bytes: nil, screenshot: false, slowMo: false), "a photo of unknown size goes")
    assert(!eligible(video: false, seconds: 0, bytes: 1 * mb, screenshot: true, slowMo: false), "a screenshot waits for the tap")
    assert(eligible(video: true, seconds: 20, bytes: 35 * mb, screenshot: false, slowMo: false), "a short clip goes")
    assert(!eligible(video: true, seconds: 112, bytes: 274 * mb, screenshot: false, slowMo: false), "a long clip waits")
    assert(!eligible(video: true, seconds: 45.1, bytes: 60 * mb, screenshot: false, slowMo: false), "just over LONG_CLIP_S waits")
    assert(eligible(video: true, seconds: 45, bytes: 60 * mb, screenshot: false, slowMo: false), "exactly LONG_CLIP_S goes")
    assert(!eligible(video: true, seconds: 10, bytes: nil, screenshot: false, slowMo: false), "a clip of unknown size waits")
    assert(!eligible(video: true, seconds: 10, bytes: 151 * mb, screenshot: false, slowMo: false), "over the item limit waits")
    assert(!eligible(video: true, seconds: 8, bytes: 20 * mb, screenshot: false, slowMo: true), "slow motion waits for the export")
    assert(serverDate(["Date": "Sat, 05 Dec 2026 10:00:00 GMT"])?.timeIntervalSince1970 == 1_796_464_800, "R2's Date header")
    assert(serverDate(["date": "Sat, 05 Dec 2026 10:00:00 GMT"]) != nil, "in any case")
    assert(serverDate(["etag": "x"]) == nil && serverDate(nil) == nil, "no Date header, no time")
    let link = URL(string: "https://example.r2.cloudflarestorage.com/inbox/one")!, ends = Date(timeIntervalSince1970: 1_796_464_800)
    let sent = Sent(slot: "s1", kind: "photo", uti: "public.heic", bytes: nil, taken: ends, mod: nil, sent: ends, url: link, until: ends, state: "sent")
    assert(linkEnds(link, ["a1": sent]) == ends, "a failed job's link is found in the ledger, after the app dropped the spent slot")
    assert(linkEnds(URL(string: "https://example.r2.cloudflarestorage.com/inbox/two")!, ["a1": sent]) == nil, "a link no item was given")
    print("eligible: 15 checks passed")
  }
}
