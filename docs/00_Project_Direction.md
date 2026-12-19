# Current Product Direction

**Last updated:** 19 December 2026

This is the canonical workstream decision for Sync In It.

## Workstream priority

### 1. Current primary stream — Lite

- Frontend: React + TypeScript + Vite.
- Engine: BeatSync-derived browser room and local playback model.
- Backend: Node.js room/signaling/media service in `browser-signaling/`.
- Hosting: Vercel frontend and Render Node.js service.
- Production endpoints:
  - Website: https://syncinit-beta.vercel.app
  - Lite: https://syncinit-beta.vercel.app/lite
  - Room server: https://sync-in-it.onrender.com
  - WebSocket: wss://sync-in-it.onrender.com/signal

The current server is not a Python API and does not depend on LiveKit. It does not provide the retired Android session API.

### 2. Next primary stream — Native Android and iOS

The next major product implementation is two native clients:

| Component | Android | iOS |
|---|---|---|
| Language | Kotlin | Swift |
| UI | Jetpack Compose | SwiftUI |
| Audio decoding | MediaCodec | AVFoundation |
| Audio output | Oboe (AAudio; OpenSL ES fallback) | AVAudioEngine + AVAudioPlayerNode |
| Audio scheduling | Oboe stream timestamps + sample-frame scheduling | AVAudioTime host-clock scheduling |
| Networking | OkHttp / WebSocket | URLSession |
| Local cache | App cache | FileManager |
| QR scanner | CameraX / ML Kit | Vision / AVFoundation |

This is planned, not implemented. Before mobile networking begins, define whether clients share the existing Node room service or require a versioned mobile API. Lite protocol semantics are the reference, not a guarantee that its server is already a mobile backend.

### Retired stream — Python/FastAPI + LiveKit Android cloud client

- No longer an active product architecture.
- No longer deployed on the primary Render service.
- Its LiveKit credentials are not part of the primary service environment.
- No new builds, releases, features or CI should target this stack.
- Legacy Android source and historical test/release records may remain for reference; they are not supported.

## Engineering boundaries

- Keep the Python simulator under `sim/` only as an offline engineering tool. It is not a web service or deployment dependency.
- Do not reintroduce Python/FastAPI, LiveKit SDKs, old Android session endpoints or LiveKit secrets into the active Lite path.
- Do not claim synchronized acoustic output without physical multi-device measurements. Browser clock scheduling aligns targets but does not prove sound arrival.
- Keep the new mobile implementation separate from the retired Android project until the mobile protocol and backend contract are approved.

## Links

- [Lite architecture and deployment](Lite.md)
- [Native Android and iOS next stream](future/Native_Android_iOS_Apps.md)
- [Retired Android prototype](../android/README.md)
- [Historical Android implementation notes](11_Current_Implementation_Status.md)
