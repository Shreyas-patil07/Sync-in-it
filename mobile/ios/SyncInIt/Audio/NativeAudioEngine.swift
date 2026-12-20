// SPDX-License-Identifier: Apache-2.0
import AVFoundation
import Darwin

@MainActor
final class NativeAudioEngine {
    private let engine = AVAudioEngine()
    private let player = AVAudioPlayerNode()
    private var audioFile: AVAudioFile?
    private var preparedURL: URL?

    init() {
        engine.attach(player)
        engine.connect(player, to: engine.mainMixerNode, format: nil)
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleAudioInterruption(_:)),
            name: AVAudioSession.interruptionNotification,
            object: AVAudioSession.sharedInstance()
        )
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    var duration: Double {
        guard let file = audioFile, file.processingFormat.sampleRate > 0 else { return 0 }
        return Double(file.length) / file.processingFormat.sampleRate
    }

    var currentPosition: Double {
        guard let nodeTime = player.lastRenderTime,
              let playerTime = player.playerTime(forNodeTime: nodeTime),
              playerTime.sampleRate > 0 else { return 0 }
        return max(0, Double(playerTime.sampleTime) / playerTime.sampleRate)
    }

    var isPlaying: Bool { player.isPlaying }

    func prepare(fileURL: URL) throws {
        try configureAudioSession()
        player.stop()
        if engine.isRunning { engine.stop() }

        let file = try AVAudioFile(forReading: fileURL)
        guard file.length > 0, file.processingFormat.sampleRate > 0 else {
            throw NSError(domain: "SyncInIt.Audio", code: 1, userInfo: [NSLocalizedDescriptionKey: "The selected audio file is empty or unsupported."])
        }
        audioFile = file
        preparedURL = fileURL
        engine.prepare()
        try engine.start()
    }

    func schedulePlayback(positionSeconds: Double, hostTime: UInt64) throws {
        guard let file = audioFile else {
            throw NSError(domain: "SyncInIt.Audio", code: 2, userInfo: [NSLocalizedDescriptionKey: "No prepared audio is available."])
        }
        guard engine.isRunning else { try engine.start() }
        player.stop()

        let sampleRate = file.processingFormat.sampleRate
        let requestedFrame = AVAudioFramePosition(max(0, positionSeconds) * sampleRate)
        let startFrame = min(max(0, requestedFrame), max(0, file.length - 1))
        let remainingFrames = file.length - startFrame
        guard remainingFrames > 0 else { return }

        player.scheduleSegment(
            file,
            startingFrame: startFrame,
            frameCount: AVAudioFrameCount(min(Int64(UInt32.max), remainingFrames)),
            at: nil,
            completionHandler: nil
        )
        player.play(at: AVAudioTime(hostTime: hostTime))
    }

    func playImmediately(from positionSeconds: Double = 0) throws {
        try schedulePlayback(positionSeconds: positionSeconds, hostTime: mach_absolute_time())
    }

    func pause() {
        player.pause()
    }

    func pause(after delaySeconds: Double) {
        let delay = max(0, delaySeconds)
        Task { [weak self] in
            if delay > 0 {
                try? await Task.sleep(for: .milliseconds(Int64(delay * 1_000)))
            }
            self?.player.pause()
        }
    }

    func seek(to positionSeconds: Double, resume: Bool) throws {
        guard audioFile != nil else { return }
        if resume {
            try playImmediately(from: positionSeconds)
        } else {
            player.stop()
            guard let file = audioFile else { return }
            let sampleRate = file.processingFormat.sampleRate
            let frame = min(max(0, AVAudioFramePosition(max(0, positionSeconds) * sampleRate)), max(0, file.length - 1))
            let count = file.length - frame
            if count > 0 {
                player.scheduleSegment(file, startingFrame: frame, frameCount: AVAudioFrameCount(min(Int64(UInt32.max), count)), at: nil, completionHandler: nil)
            }
        }
    }

    func stop() {
        player.stop()
        audioFile = nil
        preparedURL = nil
        if engine.isRunning { engine.stop() }
    }

    func releaseAudioSession() {
        player.stop()
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    private func configureAudioSession() throws {
        let audioSession = AVAudioSession.sharedInstance()
        try audioSession.setCategory(.playback, mode: .default, options: [.allowAirPlay, .allowBluetoothA2DP])
        try audioSession.setActive(true)
    }

    @objc private func handleAudioInterruption(_ notification: Notification) {
        guard let raw = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: raw) else { return }
        if type == .began {
            player.pause()
        }
    }
}
