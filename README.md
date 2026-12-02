# Sync In It

<p align="center">
  <img src="frontend/public/images/sync_in_it.png" alt="Sync In It logo" width="260" />
</p>

> A multi-device listening experience. Browser Studio is the current product; native Android and iOS apps are the next development stream.

**Website:** https://syncmp3.vercel.app  
**Browser Studio:** https://syncmp3.vercel.app/browser  
**Repository:** https://github.com/Shreyas-patil07/Sync-in-it

## Product direction

| Stream | Status | Scope |
|---|---|---|
| **Browser Studio** | **Current primary product** | BeatSync-based browser rooms, shared audio queue, per-device decoding, clock probing, scheduled playback, chat and room controls |
| **Native Android + iOS** | **Next primary development stream** | Kotlin + Jetpack Compose and Swift + SwiftUI, using native audio, scheduling, networking, storage and QR APIs |
| Python/FastAPI + LiveKit Android cloud system | **Retired** | Removed from the active product and deployment path |

The native application direction is documented in [Native Android and iOS Apps](docs/future/Native_Android_iOS_Apps.md). It is a planned stream, not an implemented app. Its backend/protocol integration with Browser Studio remains an architecture decision; do not assume the current Browser Studio server is already a mobile API.

## Current architecture

- **Frontend:** React, TypeScript and Vite. Browser Studio is served at `/browser`.
- **Room service:** Node.js in `browser-signaling/`, deployed to Render at `https://sync-in-it.onrender.com`.
- **WebSocket:** `wss://sync-in-it.onrender.com/signal`.
- **Audio plane:** the Host uploads the selected audio once; each browser client downloads and decodes the same source locally, then schedules local Web Audio playback using the room clock model.
- **Deployment:** Vercel serves the frontend; Render runs the Node room service.

The active service does **not** expose the retired FastAPI session API or LiveKit media ingress. No LiveKit credentials are required by the current Browser Studio service.

## Run and test

Requirements: Node.js 22+ and npm.

```bash
cd browser-signaling
npm install
npm test

cd ../frontend
npm ci
npm run build
```

For local Browser Studio development, run the room service on port 8787 and set the frontend environment variable:

```bash
VITE_SIGNALING_URL=ws://localhost:8787/signal
```

## Important limitations

- Render Free keeps room state and uploaded audio in process memory. A restart or suspension clears active rooms and uploads.
- Provider-backed music search requires an optional compatible `PROVIDER_URL`.
- Clock-based scheduling does not by itself prove sample-accurate acoustic alignment across different devices. No acoustic tolerance should be claimed without repeatable physical-device measurements.
- Native Android and iOS support is not implemented yet.

## Repository map

- `frontend/` — active website and Browser Studio UI.
- `browser-signaling/` — active Node.js room/signaling and media service.
- `docs/Browser_Studio.md` — current architecture, deployment and validation notes.
- `docs/future/Native_Android_iOS_Apps.md` — next mobile development stream.
- `android/` — retired Android/LiveKit prototype retained as historical reference only; it is not part of the active build or release pipeline.
- `sim/`, `core/`, and `tools/` — engineering/simulation material; the Python simulator is not a server backend and is not deployed.

## Project records

- [Current product direction](docs/00_Project_Direction.md)
- [Browser Studio architecture and deployment](docs/Browser_Studio.md)
- [Native Android and iOS app direction](docs/future/Native_Android_iOS_Apps.md)
- [Archived Android/LiveKit implementation notes](docs/11_Current_Implementation_Status.md)
- [Historical test results](docs/Test_Results.md)
- [Architecture decision records](docs/ADR/Architecture_Decisions.md)
