import Foundation
import XCTest
@testable import ReelCore

final class ReelCoreTests: XCTestCase {
    func testOpenKeepsUnknownKeysAndNulls() throws {
        let json = #"{"kind":"card","item":null,"t0":0,"dur":1.5,"b":0,"hook":false,"payoff":true,"newKey":{"a":[1,"x"]},"effects":[{"kind":"freeze","at":0.2,"hold":"Infinity"}]}"#
        var shot = try ReelJSON.decoder().decode(Shot.self, from: Data(json.utf8))
        XCTAssertEqual(shot.extra["newKey"]?["a"]?[1]?.string, "x")
        XCTAssertNil(shot.item)
        XCTAssertEqual(shot.extra["item"], .null)
        XCTAssertEqual(shot.effects?.first?.hold, .infinity)
        let back = try JSONSerialization.jsonObject(with: ReelJSON.encoder().encode(shot)) as! [String: Any]
        XCTAssertTrue(back["item"] is NSNull)
        XCTAssertEqual((back["effects"] as! [[String: Any]])[0]["hold"] as? String, "Infinity")
        XCTAssertNotNil(back["newKey"])
        XCTAssertEqual(extraKeys(in: shot), ["Shot.newKey": 1])
        // a declared key set in Swift wins over the null kept for it
        shot.item = "c01"
        shot.dur = 2
        let set = try JSONSerialization.jsonObject(with: ReelJSON.encoder().encode(shot)) as! [String: Any]
        XCTAssertEqual(set["item"] as? String, "c01")
        XCTAssertEqual(set["dur"] as? Double, 2)
    }

    func testFramesFromTimes() {
        XCTAssertEqual(Reel.frameCount(t0: 0, dur: 2.873923), 86)
        XCTAssertEqual(Reel.frame(15.458), 464) // roast-dec1's 464 frames
    }

    func testNetGuardRefusesOtherHosts() async throws {
        let net = NetGuard()
        XCTAssertThrowsError(try net.check(URLRequest(url: URL(string: "https://api.anthropic.com/v1/messages")!)))
        XCTAssertThrowsError(try net.check(URLRequest(url: URL(string: "http://api.fish.audio/v1/tts")!)))
        XCTAssertNoThrow(try net.check(URLRequest(url: URL(string: "https://api.fish.audio/v1/tts")!)))
        XCTAssertEqual(net.log.map(\.allowed), [false, false])
    }

    func testWriterRequestKinds() {
        let body: JSONValue = ["system": [["type": "text", "text": "rules"]], "max_tokens": 1500,
                               "messages": [["role": "user", "content": [["type": "text", "text": "brief"], ["type": "text", "text": "THIS STEP: THE STORY ONLY. ..."]]]]]
        let r = WriterRequest(body: body)
        XCTAssertEqual(r.kind, .pick)
        XCTAssertEqual(r.system, ["rules"])
        XCTAssertEqual(r.context, ["brief"])
        XCTAssertEqual(r.maxTokens, 1500)
        XCTAssertEqual(WriterRequest.kind(of: "THIS STEP: THE CAPTIONS ONLY."), .lines)
        XCTAssertEqual(WriterRequest.kind(of: "YOUR DRAFT"), .patch)
    }
}
