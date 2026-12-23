# Sync In It

<p align="center">
  <img src="frontend/public/images/sync_in_it.png" alt="Sync In It logo" width="260" />
</p>

> A multi-device listening experience. Lite is the current browser product; the fresh native Android client is now under development, with iOS to follow.

**Website:** https://syncmp3.vercel.app  
**Lite:** https://syncmp3.vercel.app/lite  
**Repository:** https://github.com/Shreyas-patil07/Sync-in-it

## Product direction

| Stream | Status | Scope |
|---|---|---|
| **Lite** | **Current browser product** | BeatSync-based browser rooms, shared audio queue, per-device decoding, clock probing, scheduled playback and room controls |
| **Native Android** | **Implementation started** | Kotlin + Jetpack Compose, Native Protocol v1, native room creation/joining |
| **Native iOS** | **Planned next** | Swift + SwiftUI, implementing the same versioned protocol and native audio stack |
| Python/FastAPI + LiveKit Android cloud system | **Retired** | Removed from the active product and deployment path |

The mobile roadmap is in [Native Android and iOS Apps](docs/future/Native_Android_iOS_Apps.md). The cross-platform WebSocket contract is [Native Protocol v1](protocol/native-v1.md). Android's first connection/room milestone is in [mobile/android](mobile/android/README.md).

## Current architecture

- **Browser frontend:** React, TypeScript and Vite. Lite is served at /lite; /browser permanently redirects there.
- **Room service:** Node.js in browser-signaling/, deployed to Render at https://sync-in-it.onrender.com.
- **Browser WebSocket:** wss://sync-in-it.onrender.com/signal.
- **Native WebSocket:** wss://sync-in-it.onrender.com/signal/native/v1, with protocol v1 negotiation.
- **Audio plane:** Lite's Host uploads local audio, discovers songs with Tune Fetcher and imports authorized local audio/video (converted to MP3), or imports an artist-approved Jamendo track. Each browser client downloads and decodes the same room-owned source locally, then schedules local Web Audio playback. Tune Fetcher credentials stay on the Node room service.
- **Deployment:** Vercel serves the frontend; Render runs the Node room service. Tune Fetcher is a separate server-to-server dependency for metadata discovery and Jamendo search.

The active service does **not** expose the retired FastAPI session API or LiveKit media ingress. No LiveKit credentials are required by Lite or the fresh native Android app.

## Run and test

Requirements for Lite: Node.js 22+, npm, FFmpeg and FFprobe on the room server's PATH.

    cd browser-signaling
    npm install
    npm test

    cd ../frontend
    npm ci
    npm run build

For native Android, open mobile/android as a standalone Gradle project in Android Studio, or use Gradle 8.13 and JDK 17:

    cd mobile/android
    gradle testDebugUnitTest assembleDebug

The debug APK is generated at mobile/android/app/build/outputs/apk/debug/app-debug.apk.

## Native Android milestone status

Implemented:
- Native WebSocket connect and protocol v1 hello negotiation.
- Required capability and protocol-version validation.
- Host room creation, Speaker room joining and leave.
- Basic Compose UI, connection state and server error display.
- Protocol parser unit tests and Android CI workflow.

Not implemented yet: audio file picker/upload/download, local audio cache, codec decoding, Oboe output, clock mapping to the audio device, scheduled playback, QR invitations, reconnect credentials and the iOS app. A successful room join is not proof of synchronized sound.

## Important limitations

- Render Free keeps room state and uploaded audio in process memory. A restart or suspension clears active rooms and uploads.
- The native endpoint's no-Origin routing rule is not app authentication. The protocol platform field is client-supplied and spoofable; scoped join credentials and stronger abuse controls are still needed.
- Clock-based scheduling does not by itself prove acoustic alignment. No acoustic tolerance should be claimed without repeatable physical-device measurements.

## Repository map

- frontend/ — active website and Lite UI.
- browser-signaling/ — active Node.js room/signaling and media service.
- mobile/android/ — fresh Kotlin/Compose native client.
- protocol/native-v1.md — shared native WebSocket contract.
- docs/Lite.md — current product architecture and deployment notes.
- docs/future/Native_Android_iOS_Apps.md — native roadmap.
- android/ — retired Android/LiveKit prototype retained as historical reference only.
- sim/, core/, and tools/ — engineering/simulation material; the Python simulator is not a server backend and is not deployed.

## Project records

- [Current product direction](docs/00_Project_Direction.md)
- [Lite architecture and deployment](docs/Lite.md)
- [Native protocol v1](protocol/native-v1.md)
- [Native Android and iOS roadmap](docs/future/Native_Android_iOS_Apps.md)
- [Archived Android/LiveKit implementation notes](docs/11_Current_Implementation_Status.md)
- [Architecture decision records](docs/ADR/Architecture_Decisions.md)
