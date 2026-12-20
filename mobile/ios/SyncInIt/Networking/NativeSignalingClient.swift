// SPDX-License-Identifier: Apache-2.0
import Foundation
import Combine

@MainActor
final class NativeSignalingClient: ObservableObject {
    @Published private(set) var connectionState: NativeConnectionState = .disconnected
    @Published private(set) var lastError: String?

    var onEvent: (([String: Any]) -> Void)?
    var onStateChange: ((NativeConnectionState) -> Void)?

    private let endpoint: URL
    private let appVersion: String
    private let session: URLSession
    private var socket: URLSessionWebSocketTask?
    private var receiveTask: Task<Void, Never>?
    private var heartbeatTask: Task<Void, Never>?

    init(
        endpoint: URL = NativeProtocol.signalingURL,
        appVersion: String = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0.1.0",
        session: URLSession = .shared
    ) {
        self.endpoint = endpoint
        self.appVersion = appVersion
        self.session = session
    }

    func connect() {
        guard connectionState == .disconnected || connectionState == .failed else { return }
        lastError = nil
        updateState(.connecting)

        var request = URLRequest(url: endpoint)
        request.timeoutInterval = 20
        // URLSessionWebSocketTask is a native client. Do not add an Origin header:
        // the server's native-v1 route intentionally distinguishes native clients by its absence.
        let newSocket = session.webSocketTask(with: request)
        socket = newSocket
        newSocket.resume()
        updateState(.negotiating)

        receiveTask?.cancel()
        receiveTask = Task { [weak self] in
            await self?.receiveLoop(newSocket)
        }
        heartbeatTask?.cancel()
        heartbeatTask = Task { [weak self] in
            await self?.heartbeatLoop(newSocket)
        }
        Task { [weak self] in
            await self?.sendHandshake(on: newSocket)
        }
    }

    func disconnect() {
        receiveTask?.cancel()
        heartbeatTask?.cancel()
        receiveTask = nil
        heartbeatTask = nil
        socket?.cancel(with: .goingAway, reason: Data("user-disconnect".utf8))
        socket = nil
        updateState(.disconnected)
    }

    @discardableResult
    func send(_ packet: [String: Any]) -> Bool {
        guard connectionState == .ready || connectionState == .inRoom,
              let socket else {
            lastError = "Connect and negotiate Native Protocol v1 first."
            return false
        }
        Task { [weak self] in
            await self?.sendPacket(packet, on: socket)
        }
        return true
    }

    func createRoom(username: String) {
        _ = send(NativeProtocol.createRoom(username: username))
    }

    func joinRoom(roomCode: String, username: String) -> Bool {
        let normalized = NativeProtocol.normalizeRoomCode(roomCode)
        guard NativeProtocol.isValidRoomCode(normalized) else {
            lastError = "Room codes must contain eight valid characters."
            return false
        }
        return send(NativeProtocol.joinRoom(roomCode: normalized, username: username))
    }

    func leaveRoom() { _ = send(NativeProtocol.leaveRoom()) }
    func sendChat(_ message: String) { _ = send(NativeProtocol.chatMessage(message)) }
    func reportTrackReady(_ trackID: String) { _ = send(NativeProtocol.trackReady(trackID)) }
    func selectTrack(_ trackID: String) { _ = send(NativeProtocol.selectTrack(trackID)) }
    func reorderTracks(_ ids: [String]) { _ = send(NativeProtocol.reorderTracks(ids)) }
    func requestPlay(trackID: String, position: Double) { _ = send(NativeProtocol.playRequest(trackID: trackID, positionSeconds: position)) }
    func requestPause() { _ = send(NativeProtocol.pauseRequest()) }
    func requestSeek(trackID: String, position: Double) { _ = send(NativeProtocol.seekRequest(trackID: trackID, positionSeconds: position)) }
    func probeClock() { _ = send(NativeProtocol.ntpProbe(t0: Self.nowMilliseconds())) }
    func reportClockQuality(_ sample: ClockSample) { _ = send(NativeProtocol.ntpQuality(sample)) }

    private func sendHandshake(on socket: URLSessionWebSocketTask) async {
        await sendPacket(NativeProtocol.hello(appVersion: appVersion), on: socket)
    }

    private func sendPacket(_ packet: [String: Any], on socket: URLSessionWebSocketTask) async {
        do {
            let data = try JSONSerialization.data(withJSONObject: packet, options: [.sortedKeys])
            try await socket.send(.data(data))
        } catch {
            guard self.socket === socket else { return }
            lastError = error.localizedDescription
            if connectionState == .negotiating { updateState(.failed) }
        }
    }

    private func receiveLoop(_ socket: URLSessionWebSocketTask) async {
        do {
            while !Task.isCancelled {
                let message = try await socket.receive()
                let data: Data
                switch message {
                case .data(let value): data = value
                case .string(let value): data = Data(value.utf8)
                @unknown default: continue
                }

                guard let event = NativeProtocol.parseEvent(data) else {
                    lastError = "The server sent an invalid message."
                    continue
                }
                processConnectionEvent(event, socket: socket)
                onEvent?(event)
            }
        } catch {
            guard !Task.isCancelled, self.socket === socket else { return }
            lastError = error.localizedDescription
            socket.cancel(with: .abnormalClosure, reason: nil)
            self.socket = nil
            heartbeatTask?.cancel()
            updateState(.failed)
        }
    }

    private func processConnectionEvent(_ event: [String: Any], socket: URLSessionWebSocketTask) {
        switch event["type"] as? String {
        case "hello-ack":
            let version = (event["protocolVersion"] as? NSNumber)?.intValue
            let platform = event["platform"] as? String
            let capabilities = Set(event["capabilities"] as? [String] ?? [])
            let missing = NativeProtocol.requiredCapabilities.subtracting(capabilities)
            guard version == NativeProtocol.version, platform == NativeProtocol.platform, missing.isEmpty else {
                lastError = "The server does not support the required iOS protocol capabilities."
                socket.cancel(with: .protocolError, reason: Data("incompatible-server".utf8))
                self.socket = nil
                updateState(.failed)
                return
            }
            updateState(.ready)
        case "room-created", "room-joined":
            updateState(.inRoom)
        case "left-room", "room-closed":
            updateState(.ready)
        case "error":
            if connectionState == .negotiating {
                lastError = event["message"] as? String ?? event["code"] as? String ?? "Protocol negotiation failed."
                updateState(.failed)
            }
        default:
            break
        }
    }

    private func heartbeatLoop(_ socket: URLSessionWebSocketTask) async {
        while !Task.isCancelled {
            do {
                try await Task.sleep(for: .seconds(20))
            } catch {
                return
            }
            guard !Task.isCancelled, self.socket === socket else { return }
            await withCheckedContinuation { continuation in
                socket.sendPing { [weak self] error in
                    if let error {
                        Task { @MainActor in
                            guard self?.socket === socket else { return }
                            self?.lastError = error.localizedDescription
                        }
                    }
                    continuation.resume()
                }
            }
        }
    }

    private func updateState(_ next: NativeConnectionState) {
        connectionState = next
        onStateChange?(next)
    }

    private static func nowMilliseconds() -> Int64 {
        Int64(Date().timeIntervalSince1970 * 1_000)
    }
}
