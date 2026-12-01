# Sync In It Browser Studio

The Browser Studio is the second product surface in Sync In It. Open it at `/browser` from the project website. It is separate from the Android Host/Speaker flow and does not route its media through the FastAPI/LiveKit Android backend.

## Implemented in this branch

- Browser Host and Speaker roles with an eight-character room code.
- Local audio-file queue, previous/next, shuffle and repeat.
- Microphone capture and browser-tab audio capture where supported by the browser.
- One-to-one WebRTC audio tracks with Opus preference, ICE negotiation and RTP/RTCP statistics.
- Up to eight Speaker peers per Host in the signaling service.
- NTP-inspired clock probes, a readiness gate, and one future-time output-release deadline shared by the Host's local monitor and every ready Speaker.
- The Host's local-file monitor remains muted while peers join and prepare; it is released on the same AudioContext output-timestamp mapping used for the scheduled start.
- Early Host offers/candidates are queued by the Speaker until its peer connection is initialized, avoiding the room-join signaling race.
- Host controls for per-Speaker trim, virtual listening-source position, distance-based gain, low-pass cutoff and per-Speaker timing nudge.
- Room chat with message-length validation and per-connection rate limiting.
- Secure-context checks and an explicit signaling-origin allowlist.

The browser page uses Sync In It branding and the existing website's design system. BeatSync was used as a functional reference: https://github.com/freeman-jiang/beatsync. This feature branch does not copy BeatSync source files or redistribute its sample audio/assets.

## Architecture

```text
Browser Host
  ├── WebSocket ── Browser signaling service
  └── WebRTC audio tracks (one peer connection per Speaker)
           ├── Speaker 1
           ├── Speaker 2
           └── ... up to Speaker 8
```

The signaling service only brokers room creation, join/leave notifications, peer signaling, and chat. Audio travels directly over WebRTC between the Host and each Speaker. The signaling process keeps rooms in memory; restarting or redeploying it closes active rooms. The current deployment is on Render Free, so it can spin down after inactivity; the browser connection timeout allows for the cold start, but the first join after idle can take up to about a minute.

## Deploy the signaling service

Deploy `browser-signaling` as a separate Node web service. It must have a public HTTPS/WSS endpoint.

- Runtime: Node.js 20 or newer.
- Root directory: `browser-signaling`.
- Build command: `npm install --omit=dev`.
- Start command: `npm start`.
- Health check path: `/healthz`.

Set these environment variables on the signaling service:

| Variable | Required | Purpose |
| --- | --- | --- |
| `NODE_ENV` | Yes | Set to `production` to require an explicit origin allowlist. |
| `ALLOWED_ORIGINS` | Yes | Comma-separated exact web origins, e.g. `https://your-site.example`. Do not include paths or trailing slashes. |
| `PORT` | No | Supplied by most hosting platforms; defaults to `8787`. |

On the frontend hosting service, set:

| Variable | Required | Purpose |
| --- | --- | --- |
| `VITE_SIGNALING_URL` | No | Overrides the built-in Sync In It signaling URL (`wss://sync-in-it-browser-signaling.onrender.com/signal`) when using another deployment. |
| `VITE_ICE_SERVERS` | No | JSON array of ICE servers. If omitted, the client uses Google's public STUN server. Add a TURN service for networks where direct peer-to-peer connectivity is blocked. |

Example `VITE_ICE_SERVERS` value:

```json
[
  { "urls": "stun:stun.l.google.com:19302" },
  {
    "urls": "turn:turn.example.com:3478",
    "username": "YOUR_TURN_USERNAME",
    "credential": "YOUR_TURN_CREDENTIAL"
  }
]
```

Do not commit TURN credentials to the repository. Use your hosting provider's environment-variable controls.

## Local development

Terminal 1:

```powershell
cd browser-signaling
npm install
$env:PORT = "8787"
$env:NODE_ENV = "development"
npm start
```

Terminal 2:

```powershell
cd frontend
npm ci
$env:VITE_SIGNALING_URL = "ws://localhost:8787/signal"
npm run dev
```

Open `http://localhost:5173/browser`. For microphone and tab capture testing on phones, use an HTTPS deployment; browsers restrict these APIs on insecure origins.

## Validation

From the repository root:

```bash
cd browser-signaling
npm test
cd ../frontend
npm ci
npm run build
```

These checks validate the signaling contract and frontend build. They do not prove real-world browser compatibility, cross-network connectivity, or acoustic synchronization. Test with at least two physical devices and at least two different network paths, and configure TURN before testing restrictive NATs.

## Known limitations versus full BeatSync feature parity

This is a browser-audio mode with the capabilities listed above, not a claim of feature-for-feature equivalence with the upstream BeatSync application.

- No provider-backed music search or catalogue browsing is implemented; playback uses user-selected local audio, microphone, or shared-tab audio.
- No lyric synchronization or provider integration is implemented.
- No metronome control is implemented in this browser mode yet.
- No persistent room, playlist, or chat history exists; signaling rooms and messages are process-local.
- The media topology is Host-to-each-Speaker peer-to-peer. Host upload bandwidth grows with every Speaker.
- Browser-owned WebRTC jitter buffers and operating-system audio output are not sample-addressable. Coordinated Host/Speaker output release improves start alignment, but does not guarantee sample-accurate or acoustically aligned playback. Per-device jitter-buffer and output-path latency still require physical measurement and calibration.
- The timing nudge is a manual per-Speaker adjustment, not an automatic drift controller or acoustic calibration.
- The eight-Speaker limit is a prototype cap, not a measured capacity guarantee.

Do not advertise the Browser Studio as acoustically synchronized until repeatable recordings on physical devices demonstrate an adopted skew target under realistic network and device conditions.
