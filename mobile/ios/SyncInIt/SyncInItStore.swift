// SPDX-License-Identifier: Apache-2.0
import Foundation
import Combine
import AVFoundation

@MainActor
final class SyncInItStore: ObservableObject {
    @Published private(set) var connectionState: NativeConnectionState = .disconnected
    @Published var username = "Listener"
    @Published var roomCodeInput = ""
    @Published private(set) var activeRoomCode: String?
    @Published private(set) var role: String?
    @Published private(set) var peerID: String?
    @Published private(set) var message = "Connect to the native signaling service to get started."
    @Published private(set) var tracks: [NativeTrack] = []
    @Published private(set) var trackStatuses: [String: String] = [:]
    @Published private(set) var locallyReadyTrackIDs: Set<String> = []
    @Published private(set) var readyPeerCounts: [String: (ready: Int, total: Int)] = [:]
    @Published private(set) var activeTrackID: String?
    @Published private(set) var hostToken: String?
    @Published private(set) var isUploading = false
    @Published private(set) var isPlaying = false
    @Published private(set) var playbackPosition: Double = 0
    @Published private(set) var playbackDuration: Double = 0
    @Published private(set) var clockRTT: Double?
    @Published private(set) var clockOffset: Double?
    @Published private(set) var catalogTracks: [CatalogTrack] = []
    @Published var catalogQuery = ""
    @Published private(set) var isSearchingCatalog = false
    @Published private(set) var preparingCatalogTrackID: String?
    @Published private(set) var chatMessages: [RoomChatMessage] = []
    @Published private(set) var timingOffsetMs = UserDefaults.standard.integer(forKey: "syncinit_timing_offset_ms")
    @Published private(set) var loopPlaylistEnabled = false

    private let signaling = NativeSignalingClient()
    private let audio = NativeAudioEngine()
    private let mediaTransfer = MediaTransferService()
    private let catalog = InternetArchiveCatalog()
    private var hostClockOffset: Double?
    private var bestClockRTT = Double.infinity
    private var serverReadyTrackIDs: Set<String> = []
    private var preloadedTrackURLs: [String: URL] = [:]
    private var readyRetryTasks: [String: Task<Void, Never>] = [:]
    private var clockProbeTask: Task<Void, Never>?
    private var progressTask: Task<Void, Never>?
    private var scheduledActionTask: Task<Void, Never>?
    private var selectionGeneration = 0

    init() {
        signaling.onStateChange = { [weak self] state in
            self?.connectionState = state
        }
        signaling.onEvent = { [weak self] event in
            self?.handle(event)
        }
    }

    var isHost: Bool { role == "Host" }
    var canStartPlayback: Bool {
        guard isHost, let activeTrackID, clockOffset != nil,
              locallyReadyTrackIDs.contains(activeTrackID),
              serverReadyTrackIDs.contains(activeTrackID),
              let counts = readyPeerCounts[activeTrackID] else { return false }
        return counts.total > 0 && counts.ready >= counts.total
    }

    func connect() {
        signaling.connect()
        message = "Connecting to Sync In It…"
    }

    func disconnect() {
        signaling.disconnect()
        clearRoomState()
        peerID = nil
        hostToken = nil
        message = "Session ended."
        audio.releaseAudioSession()
    }

    func updateUsername(_ value: String) {
        username = String(value.prefix(32))
    }

    func updateRoomCode(_ value: String) {
        roomCodeInput = NativeProtocol.normalizeRoomCode(value)
    }

    func createRoom() {
        guard connectionState == .ready else {
            message = "Connect before creating a room."
            return
        }
        signaling.createRoom(username: username)
        message = "Room creation requested…"
    }

    func joinRoom() {
        joinRoom(code: roomCodeInput)
    }

    func joinRoom(code: String) {
        guard connectionState == .ready else {
            message = "Connect before joining a room."
            return
        }
        let normalized = NativeProtocol.normalizeRoomCode(code)
        guard normalized.count == 8 else {
            message = "Enter a valid eight-character room code."
            return
        }
        roomCodeInput = normalized
        if signaling.joinRoom(roomCode: normalized, username: username) {
            message = "Joining room…"
        } else {
            message = "The room code is invalid."
        }
    }

    func uploadFile(_ url: URL) {
        guard isHost, let activeRoomCode, let hostToken else {
            message = "Only the Host can upload an audio file."
            return
        }
        guard !isUploading else { return }
        let hasAccess = url.startAccessingSecurityScopedResource()
        isUploading = true
        message = "Uploading audio to the room…"
        Task {
            defer {
                if hasAccess { url.stopAccessingSecurityScopedResource() }
                isUploading = false
            }
            do {
                let track = try await mediaTransfer.upload(
                    fileURL: url,
                    roomCode: activeRoomCode,
                    hostToken: hostToken
                )
                message = "Uploaded \(track.name) to the room queue. Current playback was left unchanged."
            } catch {
                message = error.localizedDescription
            }
        }
    }

    func searchCatalog() {
        guard isHost else {
            message = "Only the Host can search for music."
            return
        }
        let query = catalogQuery.trimmingCharacters(in: .whitespacesAndNewlines)
        guard query.count >= 2 else {
            message = "Enter at least two characters to search."
            return
        }
        guard !isSearchingCatalog, !isUploading else { return }
        isSearchingCatalog = true
        catalogTracks = []
        message = "Searching Internet Archive…"
        Task {
            defer { isSearchingCatalog = false }
            do {
                let results = try await catalog.search(query, limit: 30)
                catalogTracks = results
                if results.isEmpty {
                    message = "No tracks with supported redistribution licences were found."
                } else {
                    message = "Found \(results.count) eligible tracks. Review the source and licence before adding."
                }
            } catch {
                message = error.localizedDescription
            }
        }
    }

    func addCatalogTrack(_ track: CatalogTrack) {
        guard isHost, let roomCode = activeRoomCode, let token = hostToken else {
            message = "Only the Host can add catalogue tracks."
            return
        }
        guard !isUploading, preparingCatalogTrackID == nil else { return }
        isUploading = true
        preparingCatalogTrackID = track.id
        message = "Preparing \(track.title)…"
        Task {
            defer {
                isUploading = false
                preparingCatalogTrackID = nil
            }
            do {
                let fileURL = try await catalog.prepareForSession(track)
                guard role == "Host", activeRoomCode == roomCode, hostToken == token else {
                    throw NSError(domain: "SyncInIt.Catalog", code: 2, userInfo: [NSLocalizedDescriptionKey: "The room changed while the catalogue track was being prepared. Search and add it again."])
                }
                let uploaded = try await mediaTransfer.upload(
                    fileURL: fileURL,
                    roomCode: roomCode,
                    hostToken: token,
                    fileName: track.fileName,
                    contentType: track.contentType
                )
                message = "Uploaded \(uploaded.name) to the room queue. Current playback was left unchanged."
            } catch {
                message = error.localizedDescription
            }
        }
    }

    func selectTrack(_ track: NativeTrack) {
        guard isHost else { return }
        guard tracks.contains(where: { $0.id == track.id }) else {
            message = "That track is no longer in this room."
            return
        }
        guard activeTrackID != track.id else { return }
        signaling.selectTrack(track.id)
        message = "Switching everyone to \(track.name)…"
    }

    func play() {
        guard isHost, let activeTrackID else { return }
        guard canStartPlayback else {
            message = clockOffset == nil
                ? "Still measuring the server clock. Try again in a moment."
                : "Waiting for every device to finish preparing the selected audio."
            return
        }
        signaling.requestPlay(trackID: activeTrackID, position: audio.currentPosition)
        message = "Waiting for every device to become ready…"
    }

    func pause() {
        guard isHost else { return }
        signaling.requestPause()
        message = "Pause scheduled for every device…"
    }

    func seekTo(_ seconds: Double) {
        guard isHost, let activeTrackID else { return }
        signaling.requestSeek(trackID: activeTrackID, position: max(0, min(seconds, playbackDuration)))
        message = "Synchronizing playback position…"
    }

    func seekBy(_ seconds: Double) {
        seekTo(audio.currentPosition + seconds)
    }

    func skipTrack(_ direction: Int) {
        guard isHost, direction != 0,
              let index = tracks.firstIndex(where: { $0.id == activeTrackID }) else { return }
        let next = index + (direction < 0 ? -1 : 1)
        let targetIndex: Int
        if next < 0 || next >= tracks.count {
            guard loopPlaylistEnabled, !tracks.isEmpty else { return }
            targetIndex = next < 0 ? tracks.count - 1 : 0
        } else {
            targetIndex = next
        }
        selectTrack(tracks[targetIndex])
    }

    func reorderTracks(_ ids: [String]) {
        guard isHost else { return }
        let current = tracks.map(\.id)
        guard ids.count == current.count, Set(ids).count == current.count, Set(ids) == Set(current) else {
            message = "The new playlist order is invalid."
            return
        }
        guard ids != current else { return }
        signaling.reorderTracks(ids)
        let lookup = Dictionary(uniqueKeysWithValues: tracks.map { ($0.id, $0) })
        tracks = ids.compactMap { lookup[$0] }
        message = "Session playlist order updated for everyone."
    }

    func moveTrack(_ track: NativeTrack, by offset: Int) {
        guard let index = tracks.firstIndex(where: { $0.id == track.id }) else { return }
        let target = index + offset
        guard tracks.indices.contains(target) else { return }
        var ids = tracks.map(\.id)
        ids.swapAt(index, target)
        reorderTracks(ids)
    }

    func shuffleTracks() {
        guard isHost, tracks.count > 1 else { return }
        var shuffled = tracks.map(\.id).shuffled()
        if shuffled == tracks.map(\.id), let first = shuffled.first {
            shuffled.removeFirst()
            shuffled.append(first)
        }
        reorderTracks(shuffled)
    }

    func setLoopPlaylistEnabled(_ enabled: Bool) {
        guard isHost else { return }
        loopPlaylistEnabled = enabled
        message = enabled ? "Playlist loop enabled. Tracks will advance together." : "Playlist loop disabled."
    }

    func setTimingOffsetMs(_ value: Int) {
        let next = min(250, max(-250, value))
        let adjustment = next - timingOffsetMs
        timingOffsetMs = next
        UserDefaults.standard.set(next, forKey: "syncinit_timing_offset_ms")
        if adjustment != 0, isPlaying {
            let adjusted = max(0, audio.currentPosition - Double(adjustment) / 1_000)
            try? audio.seek(to: adjusted, resume: true)
            playbackPosition = adjusted
        }
    }

    func sendChatMessage(_ value: String) -> Bool {
        let body = String(value.trimmingCharacters(in: .whitespacesAndNewlines).prefix(500))
        guard !body.isEmpty, activeRoomCode != nil else { return false }
        signaling.sendChat(body)
        return true
    }

    func leaveRoom() {
        signaling.leaveRoom()
        clearRoomState()
        message = "You are no longer in a room."
    }

    func copyRoomCode() -> String? { activeRoomCode }

    func presentMessage(_ value: String) {
        message = value
    }

    private func handle(_ event: [String: Any]) {
        guard let type = event["type"] as? String else { return }
        switch type {
        case "hello-ack":
            peerID = event["peerId"] as? String
            message = "Protocol v1 negotiated. Create a room or join as a Speaker."
        case "room-created":
            hostToken = event["hostToken"] as? String
            enterRoom(event, roomRole: "Host")
            message = "Room created. Share the code and add a song."
        case "room-joined":
            hostToken = nil
            enterRoom(event, roomRole: "Speaker")
            message = tracks.isEmpty ? "Joined room. Waiting for a song." : "Joined room. Preparing the queue…"
        case "track-added":
            if let object = event["track"] as? [String: Any], let track = NativeTrack(json: object) {
                upsertTrack(track, status: "Waiting")
                preload(track)
            }
        case "track-selected":
            if let id = event["trackId"] as? String, let track = tracks.first(where: { $0.id == id }) {
                prepareSelectedTrack(track)
            } else {
                message = "The selected track is no longer available."
            }
        case "tracks-updated":
            if let incoming = event["tracks"] as? [[String: Any]] {
                let updated = incoming.compactMap(NativeTrack.init(json:))
                let updatedIDs = Set(updated.map(\.id))
                if let activeTrackID, !updatedIDs.contains(activeTrackID) {
                    selectionGeneration += 1
                    audio.stop()
                    self.activeTrackID = nil
                    playbackPosition = 0
                    playbackDuration = 0
                    isPlaying = false
                    locallyReadyTrackIDs.removeAll()
                }
                let old = Dictionary(uniqueKeysWithValues: tracks.map { ($0.id, $0) })
                tracks = updated
                for track in updated where old[track.id] == nil { preload(track) }
            }
        case "track-readiness":
            handleReadiness(event)
        case "chat-message":
            if let object = event["chat"] as? [String: Any], let chat = RoomChatMessage(json: object) {
                appendChatMessage(chat)
            }
        case "ntp-response":
            handleClockResponse(event)
        case "schedule-play":
            schedulePlay(event)
        case "schedule-pause":
            schedulePause(event)
        case "schedule-seek":
            scheduleSeek(event)
        case "play-scheduled":
            message = "All devices are ready. Playback start is scheduled."
        case "pause-scheduled":
            message = "Playback pause is scheduled."
        case "seek-scheduled":
            message = "Playback position updated across the room."
        case "left-room", "room-closed":
            clearRoomState()
            message = "You are no longer in a room."
        case "peer-joined":
            message = "A Speaker joined the room."
        case "error":
            message = event["message"] as? String ?? event["code"] as? String ?? "Signaling error."
        default:
            break
        }
    }

    private func enterRoom(_ event: [String: Any], roomRole: String) {
        let snapshot = event["snapshot"] as? [String: Any] ?? [:]
        let code = snapshot["roomCode"] as? String ?? event["roomCode"] as? String
        let parsedTracks = (snapshot["tracks"] as? [[String: Any]] ?? []).compactMap(NativeTrack.init(json:))
        let playback = snapshot["playback"] as? [String: Any] ?? [:]
        let selectedID = playback["trackId"] as? String
        let chats = (snapshot["chat"] as? [[String: Any]] ?? []).compactMap(RoomChatMessage.init(json:))

        activeRoomCode = code
        role = roomRole
        tracks = parsedTracks
        chatMessages = Array(chats.suffix(100))
        activeTrackID = nil
        serverReadyTrackIDs.removeAll()
        locallyReadyTrackIDs.removeAll()
        trackStatuses = Dictionary(uniqueKeysWithValues: parsedTracks.map { ($0.id, "Waiting") })
        readyPeerCounts = [:]
        playbackPosition = 0
        playbackDuration = 0
        isPlaying = false
        loopPlaylistEnabled = false

        startClockSync()
        if let selectedID, let selectedTrack = parsedTracks.first(where: { $0.id == selectedID }) {
            prepareSelectedTrack(selectedTrack)
        }
        for track in parsedTracks where track.id != selectedID { preload(track) }
        startProgressUpdates()
    }

    private func startClockSync() {
        clockProbeTask?.cancel()
        hostClockOffset = nil
        bestClockRTT = .infinity
        clockRTT = nil
        clockOffset = nil
        clockProbeTask = Task { [weak self] in
            for _ in 0..<8 {
                guard let self, self.connectionState == .inRoom else { return }
                self.signaling.probeClock()
                try? await Task.sleep(for: .milliseconds(180))
            }
        }
    }

    private func handleClockResponse(_ event: [String: Any]) {
        guard let t0 = number(event["t0"]), let t1 = number(event["t1"]), let t2 = number(event["t2"]) else { return }
        let t3 = Int64(Date().timeIntervalSince1970 * 1_000)
        guard let sample = NativeProtocol.clockSample(t0: t0, t1: t1, t2: t2, t3: t3),
              sample.roundTripMs < bestClockRTT else { return }
        bestClockRTT = sample.roundTripMs
        hostClockOffset = sample.serverMinusClientOffsetMs
        clockRTT = sample.roundTripMs
        clockOffset = sample.serverMinusClientOffsetMs
        signaling.reportClockQuality(sample)
        message = "Clock synchronized. Audio can be scheduled when every device is ready."
    }

    private func handleReadiness(_ event: [String: Any]) {
        guard let trackID = event["trackId"] as? String else { return }
        let peers = event["peers"] as? [[String: Any]] ?? []
        let readyIDs = Set(peers.compactMap { peer -> String? in
            let ready = (peer["readyTrackIds"] as? [String] ?? []).contains(trackID)
            return ready ? peer["peerId"] as? String : nil
        })
        let localReady = peerID.map { readyIDs.contains($0) } ?? false
        if localReady {
            serverReadyTrackIDs.insert(trackID)
            readyRetryTasks[trackID]?.cancel()
            readyRetryTasks[trackID] = nil
        } else if locallyReadyTrackIDs.contains(trackID) {
            registerTrackReadyUntilAcknowledged(trackID)
        }
        let readyCount = (event["readyPeers"] as? NSNumber)?.intValue ?? readyIDs.count
        let totalCount = (event["totalPeers"] as? NSNumber)?.intValue ?? peers.count
        readyPeerCounts[trackID] = (readyCount, totalCount)
        if localReady && readyCount >= totalCount {
            message = "Every device is ready for synchronized playback."
        }
    }

    private func registerTrackReadyUntilAcknowledged(_ trackID: String) {
        guard readyRetryTasks[trackID] == nil else { return }
        readyRetryTasks[trackID] = Task { [weak self] in
            for _ in 0..<8 {
                guard let self, self.activeTrackID == trackID,
                      self.locallyReadyTrackIDs.contains(trackID),
                      !self.serverReadyTrackIDs.contains(trackID) else { break }
                self.signaling.reportTrackReady(trackID)
                try? await Task.sleep(for: .milliseconds(650))
            }
            self?.readyRetryTasks[trackID] = nil
            if let self, self.activeTrackID == trackID, !self.serverReadyTrackIDs.contains(trackID) {
                self.message = "This device loaded the audio, but the room did not confirm readiness. Check the connection."
            }
        }
    }

    private func preload(_ track: NativeTrack) {
        guard preloadedTrackURLs[track.id] == nil, !locallyReadyTrackIDs.contains(track.id) else { return }
        trackStatuses[track.id] = "Downloading…"
        Task {
            do {
                let url = try await mediaTransfer.download(track)
                preloadedTrackURLs[track.id] = url
                if activeTrackID != track.id { trackStatuses[track.id] = "Downloaded · waiting" }
            } catch {
                if activeTrackID != track.id { trackStatuses[track.id] = "Download failed" }
            }
        }
    }

    private func prepareSelectedTrack(_ track: NativeTrack) {
        selectionGeneration += 1
        let generation = selectionGeneration
        scheduledActionTask?.cancel()
        activeTrackID = track.id
        isPlaying = false
        playbackPosition = 0
        playbackDuration = 0
        locallyReadyTrackIDs.remove(track.id)
        serverReadyTrackIDs.remove(track.id)
        readyRetryTasks[track.id]?.cancel()
        trackStatuses[track.id] = "Preparing on this device…"
        message = "Preparing \(track.name) on this device…"

        Task {
            do {
                let fileURL = try await mediaTransfer.download(track)
                guard generation == selectionGeneration else { return }
                preloadedTrackURLs[track.id] = fileURL
                trackStatuses[track.id] = "Preparing decoder…"
                try audio.prepare(fileURL: fileURL)
                guard generation == selectionGeneration else { return }
                playbackDuration = audio.duration
                playbackPosition = 0
                locallyReadyTrackIDs.insert(track.id)
                trackStatuses[track.id] = "Ready on this device"
                message = "Ready · waiting for the Host to start."
                registerTrackReadyUntilAcknowledged(track.id)
            } catch {
                guard generation == selectionGeneration else { return }
                trackStatuses[track.id] = "Preparation failed"
                message = error.localizedDescription
            }
        }
    }

    private func schedulePlay(_ event: [String: Any]) {
        guard let trackID = event["trackId"] as? String,
              let serverTarget = number(event["serverTimeToExecute"]),
              let offset = hostClockOffset,
              activeTrackID == trackID,
              locallyReadyTrackIDs.contains(trackID) else {
            message = "Playback start received before this device was ready or clock-synchronized."
            return
        }
        let hostTime = NativeProtocol.hostTime(
            serverEpochMilliseconds: serverTarget,
            offsetMilliseconds: offset,
            timingOffsetMilliseconds: timingOffsetMs
        )
        let position = (event["trackPositionSeconds"] as? NSNumber)?.doubleValue ?? 0
        do {
            try audio.schedulePlayback(positionSeconds: position, hostTime: hostTime)
            let delay = max(0, (Double(serverTarget) - offset + Double(timingOffsetMs) - Date().timeIntervalSince1970 * 1_000) / 1_000)
            scheduledActionTask?.cancel()
            scheduledActionTask = Task { [weak self] in
                if delay > 0 { try? await Task.sleep(for: .seconds(delay)) }
                self?.isPlaying = true
                self?.message = "Synchronized play command executed."
                self?.startProgressUpdates()
            }
        } catch {
            message = error.localizedDescription
        }
    }

    private func schedulePause(_ event: [String: Any]) {
        guard let target = number(event["serverTimeToExecute"]), let offset = hostClockOffset else {
            message = "Pause received before clock synchronization completed."
            return
        }
        let delay = max(0, (Double(target) - offset + Double(timingOffsetMs) - Date().timeIntervalSince1970 * 1_000) / 1_000)
        let position = (event["trackPositionSeconds"] as? NSNumber)?.doubleValue ?? audio.currentPosition
        scheduledActionTask?.cancel()
        audio.pause(after: delay)
        scheduledActionTask = Task { [weak self] in
            if delay > 0 { try? await Task.sleep(for: .seconds(delay)) }
            self?.isPlaying = false
            self?.playbackPosition = position
            self?.message = "Synchronized pause command executed."
        }
    }

    private func scheduleSeek(_ event: [String: Any]) {
        guard let target = number(event["serverTimeToExecute"]),
              let offset = hostClockOffset else { return }
        let delay = max(0, (Double(target) - offset + Double(timingOffsetMs) - Date().timeIntervalSince1970 * 1_000) / 1_000)
        let position = (event["trackPositionSeconds"] as? NSNumber)?.doubleValue ?? 0
        scheduledActionTask?.cancel()
        scheduledActionTask = Task { [weak self] in
            if delay > 0 { try? await Task.sleep(for: .seconds(delay)) }
            guard let self else { return }
            try? self.audio.seek(to: position, resume: self.isPlaying)
            self.playbackPosition = position
        }
    }

    private func startProgressUpdates() {
        progressTask?.cancel()
        progressTask = Task { [weak self] in
            while !Task.isCancelled {
                guard let self, self.connectionState == .inRoom else { return }
                self.playbackPosition = self.audio.currentPosition
                if self.isPlaying, self.isHost, self.loopPlaylistEnabled,
                   self.playbackDuration > 0, self.playbackPosition >= self.playbackDuration - 0.25 {
                    self.skipTrack(1)
                }
                try? await Task.sleep(for: .milliseconds(250))
            }
        }
    }

    private func upsertTrack(_ track: NativeTrack, status: String) {
        if let index = tracks.firstIndex(where: { $0.id == track.id }) {
            tracks[index] = track
        } else {
            tracks.append(track)
        }
        trackStatuses[track.id] = status
    }

    private func appendChatMessage(_ message: RoomChatMessage) {
        guard !chatMessages.contains(where: { $0.id == message.id }) else { return }
        chatMessages.append(message)
        if chatMessages.count > 100 { chatMessages.removeFirst(chatMessages.count - 100) }
    }

    private func clearRoomState() {
        clockProbeTask?.cancel()
        progressTask?.cancel()
        scheduledActionTask?.cancel()
        readyRetryTasks.values.forEach { $0.cancel() }
        readyRetryTasks.removeAll()
        selectionGeneration += 1
        audio.stop()
        activeRoomCode = nil
        role = nil
        hostToken = nil
        activeTrackID = nil
        tracks.removeAll()
        trackStatuses.removeAll()
        locallyReadyTrackIDs.removeAll()
        serverReadyTrackIDs.removeAll()
        readyPeerCounts.removeAll()
        preloadedTrackURLs.removeAll()
        chatMessages.removeAll()
        catalogTracks.removeAll()
        playbackPosition = 0
        playbackDuration = 0
        isPlaying = false
        isUploading = false
        isSearchingCatalog = false
        preparingCatalogTrackID = nil
        hostClockOffset = nil
        clockOffset = nil
        clockRTT = nil
        bestClockRTT = .infinity
        loopPlaylistEnabled = false
    }

    private func number(_ value: Any?) -> Int64? {
        (value as? NSNumber)?.int64Value
    }
}
