// SPDX-License-Identifier: Apache-2.0
import Foundation

enum NativeConnectionState: Equatable {
    case disconnected
    case connecting
    case negotiating
    case ready
    case inRoom
    case failed

    var label: String {
        switch self {
        case .disconnected: "Offline"
        case .connecting, .negotiating: "Connecting"
        case .ready: "Connected"
        case .inRoom: "In room"
        case .failed: "Connection failed"
        }
    }

    var isActive: Bool {
        self == .connecting || self == .negotiating || self == .ready || self == .inRoom
    }
}

struct NativeTrack: Identifiable, Hashable, Sendable {
    let id: String
    var name: String
    var url: String
    var contentType: String
    var sizeBytes: Int64

    init(id: String, name: String, url: String, contentType: String = "audio/octet-stream", sizeBytes: Int64 = 0) {
        self.id = id
        self.name = name
        self.url = url
        self.contentType = contentType
        self.sizeBytes = sizeBytes
    }

    init?(json: [String: Any]) {
        guard let id = json["id"] as? String,
              let url = json["url"] as? String else { return nil }
        self.init(
            id: id,
            name: json["name"] as? String ?? "Audio track",
            url: url,
            contentType: json["contentType"] as? String ?? "audio/octet-stream",
            sizeBytes: (json["size"] as? NSNumber)?.int64Value ?? 0
        )
    }
}

struct CatalogTrack: Identifiable, Hashable, Sendable {
    let id: String
    let title: String
    let artist: String
    let sourcePageURL: URL
    let archiveIdentifier: String
    let fileName: String
    let contentType: String
    let sizeBytes: Int64
    let licenseName: String
    let licenseURL: URL
    let attributionRequired: Bool
    let attributionText: String?

    var licenseSummary: String {
        "\(licenseName) · " + (attributionRequired ? "Attribution required" : "No attribution requirement recorded")
    }
}

struct RoomChatMessage: Identifiable, Hashable, Sendable {
    let id: String
    let peerID: String
    let username: String
    let message: String
    let sentAt: Date

    init?(json: [String: Any]) {
        guard let id = json["id"] as? String,
              let message = json["message"] as? String else { return nil }
        self.id = id
        self.peerID = json["peerId"] as? String ?? ""
        self.username = json["username"] as? String ?? "Listener"
        self.message = message
        let timestamp = (json["sentAt"] as? NSNumber)?.doubleValue ?? 0
        self.sentAt = Date(timeIntervalSince1970: timestamp / 1_000)
    }
}

struct ClockSample: Equatable, Sendable {
    let roundTripMs: Double
    let serverMinusClientOffsetMs: Double
}
