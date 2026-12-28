// SPDX-License-Identifier: Apache-2.0
import Foundation
import Darwin

enum NativeProtocol {
    static let version = 1
    static let platform = "ios"
    static let signalingURL = URL(string: "wss://sync-in-it-temp.onrender.com/signal/native/v1")!
    static let mediaBaseURL = URL(string: "https://sync-in-it-temp.onrender.com")!
    static let requiredCapabilities: Set<String> = [
        "rooms", "shared-audio", "scheduled-playback", "ntp-clock", "chat"
    ]
    static let roomCodeCharacters = Set("ABCDEFGHJKLMNPQRSTUVWXYZ23456789")

    static func hello(appVersion: String, requestID: String = UUID().uuidString) -> [String: Any] {
        [
            "type": "hello",
            "requestId": requestID,
            "protocolVersion": version,
            "platform": platform,
            "appVersion": appVersion
        ]
    }

    static func createRoom(username: String) -> [String: Any] {
        [
            "type": "create-room",
            "requestId": UUID().uuidString,
            "username": normalizedName(username, fallback: "Host")
        ]
    }

    static func joinRoom(roomCode: String, username: String) -> [String: Any] {
        [
            "type": "join-room",
            "requestId": UUID().uuidString,
            "roomCode": normalizeRoomCode(roomCode),
            "username": normalizedName(username, fallback: "Listener")
        ]
    }

    static func leaveRoom() -> [String: Any] {
        ["type": "leave-room", "requestId": UUID().uuidString]
    }

    static func chatMessage(_ message: String) -> [String: Any] {
        [
            "type": "chat-message",
            "requestId": UUID().uuidString,
            "message": String(message.trimmingCharacters(in: .whitespacesAndNewlines).prefix(500))
        ]
    }

    static func trackReady(_ trackID: String) -> [String: Any] {
        ["type": "track-ready", "trackId": trackID]
    }

    static func selectTrack(_ trackID: String) -> [String: Any] {
        ["type": "select-track", "requestId": UUID().uuidString, "trackId": trackID]
    }

    static func reorderTracks(_ trackIDs: [String]) -> [String: Any] {
        ["type": "reorder-tracks", "requestId": UUID().uuidString, "trackIds": trackIDs]
    }

    static func playRequest(trackID: String, positionSeconds: Double) -> [String: Any] {
        [
            "type": "play-request",
            "requestId": UUID().uuidString,
            "trackId": trackID,
            "trackPositionSeconds": max(0, positionSeconds)
        ]
    }

    static func pauseRequest() -> [String: Any] {
        ["type": "pause-request", "requestId": UUID().uuidString]
    }

    static func seekRequest(trackID: String, positionSeconds: Double) -> [String: Any] {
        [
            "type": "seek-request",
            "requestId": UUID().uuidString,
            "trackId": trackID,
            "trackPositionSeconds": max(0, positionSeconds)
        ]
    }

    static func ntpProbe(t0: Int64) -> [String: Any] {
        ["type": "ntp-probe", "requestId": UUID().uuidString, "t0": t0]
    }

    static func ntpQuality(_ sample: ClockSample) -> [String: Any] {
        [
            "type": "ntp-quality",
            "rttMs": sample.roundTripMs,
            "offsetMs": sample.serverMinusClientOffsetMs
        ]
    }

    static func parseEvent(_ data: Data) -> [String: Any]? {
        guard let object = try? JSONSerialization.jsonObject(with: data),
              let dictionary = object as? [String: Any],
              dictionary["type"] is String else { return nil }
        return dictionary
    }

    static func normalizeRoomCode(_ value: String) -> String {
        String(value.uppercased().filter { roomCodeCharacters.contains($0) }.prefix(8))
    }

    static func isValidRoomCode(_ value: String) -> Bool {
        let code = normalizeRoomCode(value)
        return code.count == 8 && code == value.uppercased()
    }

    static func normalizedName(_ value: String, fallback: String) -> String {
        let name = String(value.trimmingCharacters(in: .whitespacesAndNewlines).prefix(32))
        return name.isEmpty ? fallback : name
    }

    static func clockSample(t0: Int64, t1: Int64, t2: Int64, t3: Int64) -> ClockSample? {
        guard t3 >= t0, t2 >= t1 else { return nil }
        let rtt = Double((t3 - t0) - (t2 - t1))
        guard rtt.isFinite, rtt >= 0, rtt <= 500 else { return nil }
        let offset = Double((t1 - t0) + (t2 - t3)) / 2
        guard offset.isFinite else { return nil }
        return ClockSample(roundTripMs: rtt, serverMinusClientOffsetMs: offset)
    }

    static func hostTime(serverEpochMilliseconds: Int64, offsetMilliseconds: Double, timingOffsetMilliseconds: Int) -> UInt64 {
        let localTargetMilliseconds = Double(serverEpochMilliseconds) - offsetMilliseconds + Double(timingOffsetMilliseconds)
        let delaySeconds = max(0, (localTargetMilliseconds - Date().timeIntervalSince1970 * 1_000) / 1_000)
        var timebase = mach_timebase_info_data_t()
        mach_timebase_info(&timebase)
        let ticksPerSecond = 1_000_000_000.0 * Double(timebase.denom) / Double(timebase.numer)
        return mach_absolute_time() &+ UInt64(delaySeconds * ticksPerSecond)
    }
}
