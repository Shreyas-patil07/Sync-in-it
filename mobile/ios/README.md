# Sync In It — Native iOS

> Temporary migration build: uses the secondary Render room server. The original production branch remains unchanged.

**Status:** Native iOS implementation started. Android is the behavior and feature-parity reference.  
**Platform:** iOS 17+  
**UI:** SwiftUI + Geist  
**Signaling:** URLSessionWebSocketTask + Native Protocol v1  
**Audio:** AVAudioEngine + AVAudioPlayerNode + AVAudioSession  
**Catalogue:** Internet Archive, using the same conservative licence allowlist as Jam Track on Android.

## Product behavior

The iOS app follows the Android app's room workflow and interaction model:

- Branded intro transition and Geist wordmark.
- Persistent Light/Dark theme with a 750 ms animated, draggable sun/moon switch.
- Connect, create Host room, join Speaker room and leave.
- Eight-character room codes, QR generation and QR scanning with the shared SYNCINIT:JOIN room payload.
- Host-only local audio upload and Internet Archive catalogue search.
- Licence review and revalidation before catalogue audio is prepared and uploaded.
- Speaker download, local cache, decoder preparation and track readiness.
- Synchronized play/pause/seek requests, queue selection/reordering, shuffle and loop.
- Local timing calibration from -250 ms to +250 ms in 10 ms steps.
- Room chat sheet with a 500-character message limit.
- Background audio session configuration and native iOS audio routing.

## Architecture

- SyncInItStore.swift — shared app state, room workflow, playback readiness and server event handling.
- Networking/NativeSignalingClient.swift — URLSession WebSocket, protocol negotiation and heartbeat.
- Audio/NativeAudioEngine.swift — AVAudioEngine/AVAudioPlayerNode playback scheduling.
- Media/MediaTransferService.swift — bounded upload/download and app-local cache.
- Media/InternetArchiveCatalog.swift — Internet Archive search, licence allowlist and fresh-metadata checks.
- NativeProtocol.swift — version 1 packets, room-code validation, NTP estimation and audio-host-clock conversion.
- ContentView.swift — SwiftUI screens and Android-aligned interaction design.
- QRScannerView.swift / SessionQRCode.swift — camera scanner and shared QR payload.
- Tests/NativeProtocolTests.swift — wire-format, room-code and clock-estimator tests.

No separate iOS backend is introduced. The app connects to:

- WebSocket: wss://sync-in-it-temp.onrender.com/signal/native/v1
- Media API: https://sync-in-it-temp.onrender.com

## Build from Windows

Swift source can be edited on Windows with VS Code. The Apple application target must be built with Xcode on macOS; this repository uses GitHub Actions macOS runners for simulator builds and tests.

Install XcodeGen on macOS:

    brew install xcodegen

Generate the project and build:

    cd mobile/ios
    xcodegen generate
    xcodebuild -project SyncInIt.xcodeproj -scheme SyncInIt \
      -destination 'generic/platform=iOS Simulator' \
      CODE_SIGNING_ALLOWED=NO build

Run tests:

    xcodebuild test -project SyncInIt.xcodeproj -scheme SyncInIt \
      -destination 'platform=iOS Simulator,name=iPhone 16' \
      CODE_SIGNING_ALLOWED=NO

## Platform-specific differences

- iOS app updates are delivered through TestFlight/App Store, not an in-app APK installer.
- iOS background audio is enabled using the audio background mode and AVAudioSession. This does not guarantee that a WebSocket remains alive after suspension.
- QR scanning requests camera permission only when the user opens the scanner.
- Real acoustic synchronization, AirPlay/Bluetooth behavior, interruption handling and long-duration drift require physical iPhone testing.

## Current limitations

This is an initial native implementation, not a release candidate. The existing native protocol has no secure room-resume token and the Host leaving or disconnecting closes the room. Background network continuity therefore requires a coordinated server/Android protocol enhancement.

Simulator success does not verify acoustic synchronization. Before TestFlight release, validate iPhone-to-iPhone and Android-to-iPhone playback, clock drift, audio-route changes, interruptions, dropouts, battery use and thermal behavior on physical devices.

## Brand assets

The Geist fonts are bundled from the same Android app resources and are distributed under the SIL Open Font License. The licence is included in SyncInIt/Resources/Fonts/OFL.txt. The existing Sync In It logo asset is reused.
