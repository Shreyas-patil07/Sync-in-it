// SPDX-License-Identifier: Apache-2.0
import XCTest
@testable import SyncInIt

final class NativeProtocolTests: XCTestCase {
    func testHelloAdvertisesIOSAndProtocolV1() {
        let packet = NativeProtocol.hello(appVersion: "0.1.0", requestID: "hello-test")
        XCTAssertEqual(packet["type"] as? String, "hello")
        XCTAssertEqual(packet["requestId"] as? String, "hello-test")
        XCTAssertEqual(packet["protocolVersion"] as? Int, 1)
        XCTAssertEqual(packet["platform"] as? String, "ios")
    }

    func testRoomCodeNormalizationMatchesSharedServerAlphabet() {
        XCTAssertEqual(NativeProtocol.normalizeRoomCode("ab-cd 2345"), "ABCD2345")
        XCTAssertTrue(NativeProtocol.isValidRoomCode("ABCDEFG2"))
        XCTAssertFalse(NativeProtocol.isValidRoomCode("ABCDEFG0"))
        XCTAssertFalse(NativeProtocol.isValidRoomCode("ABCDEFG"))
    }

    func testCreateAndJoinUseServerWireNames() {
        let create = NativeProtocol.createRoom(username: "  Host  ")
        XCTAssertEqual(create["type"] as? String, "create-room")
        XCTAssertEqual(create["username"] as? String, "Host")

        let join = NativeProtocol.joinRoom(roomCode: "abcdefgh", username: " Speaker ")
        XCTAssertEqual(join["type"] as? String, "join-room")
        XCTAssertEqual(join["roomCode"] as? String, "ABCDEFGH")
        XCTAssertEqual(join["username"] as? String, "Speaker")
    }

    func testClockEstimatorRejectsImpossibleOrHighLatencySamples() {
        let valid = NativeProtocol.clockSample(t0: 1_000, t1: 1_010, t2: 1_011, t3: 1_021)
        XCTAssertNotNil(valid)
        XCTAssertEqual(valid?.roundTripMs, 20)
        XCTAssertEqual(valid?.serverMinusClientOffsetMs, 0)

        XCTAssertNil(NativeProtocol.clockSample(t0: 2_000, t1: 2_001, t2: 2_002, t3: 1_999))
        XCTAssertNil(NativeProtocol.clockSample(t0: 0, t1: 0, t2: 0, t3: 700))
    }

    func testClockOffsetUsesServerMinusClientConvention() {
        let sample = NativeProtocol.clockSample(t0: 10_000, t1: 10_030, t2: 10_031, t3: 10_001)
        XCTAssertNotNil(sample)
        XCTAssertEqual(sample?.serverMinusClientOffsetMs, 30)
    }

    func testEventParserRequiresType() {
        let valid = Data("{\"type\":\"hello-ack\",\"protocolVersion\":1}".utf8)
        XCTAssertEqual(NativeProtocol.parseEvent(valid)?["type"] as? String, "hello-ack")

        let invalid = Data("{\"message\":\"missing type\"}".utf8)
        XCTAssertNil(NativeProtocol.parseEvent(invalid))
    }
}
