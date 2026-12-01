# Sync In It Browser Studio

The Browser Studio is Sync In It's browser-based, multi-device music player. Open it at /browser from the project website. It retains Sync In It's branded UI while using the shared-source, local-playback design from BeatSync. Its browser room protocol is separate from the Android Host/Speaker media flow.

## Implemented features

- Host-created rooms with eight-character room codes, Speaker joins, active-room discovery and up to eight Speakers.
- Shared audio queue: the Host uploads audio once and each connected browser downloads and decodes the same file.
- Readiness gating: Play is enabled after every connected browser has decoded the selected track and reached stable clock fit.
- NTP-style clock probing with offset, RTT, skew and residual diagnostics.
- Scheduled local Web Audio playback, pause and seek against a common future server timestamp.
- Queue selection, previous/next, shuffle, repeat and track removal.
- Room chat and Host-only / everyone playback permissions.
- Per-device timing nudge, local output volume and low-pass filtering.
- Virtual listening point and per-device spatial gain/stereo pan.
- Shared metronome settings and local LRC lyric loading with playback-position display.
- Optional provider-backed music search and queue import when a compatible `PROVIDER_URL` is configured.

The upstream BeatSync implementation is MIT-licensed. Its license and copyright notice are retained in `licenses/BEATSYNC-MIT.txt`. The Browser Studio UI and existing site navigation remain Sync In It-branded.

## Architecture

The Host browser uploads once to the room service. The service stores the encoded audio file and shares its URL with room members. Each Speaker downloads and decodes the same file locally. All clients use a clock fit, report decode readiness, and schedule local Web Audio playback against one future server timestamp.

Audio is shared-source, not live Host-to-Speaker RTP. The room service stores the uploaded encoded file. Each browser downloads the same URL, decodes it to an AudioBuffer, and reports `track-ready`. The server waits for all current room members, then broadcasts one future execution timestamp. Each browser maps that timestamp through its NTP-style clock offset and AudioContext output timestamp, then schedules an AudioBufferSourceNode locally. WebSocket carries room state, clock probes, playback commands and chat; HTTP carries uploads and audio downloads.

## Render deployment

The Browser Studio room server is deployed on the existing Render web service **Sync-in-it**:

- Public origin: `https://sync-in-it.onrender.com`
- WebSocket endpoint: `wss://sync-in-it.onrender.com/signal`
- Root directory: repository root.
- Build command: `cd browser-signaling && npm install --omit=dev`.
- Start command: `cd browser-signaling && npm start`.
- Health check: `/healthz`.

Required Render environment:

| Variable | Purpose |
| --- | --- |
| `NODE_ENV` | Set to `production` so the exact origin allowlist is enforced. |
| `ALLOWED_ORIGINS` | Comma-separated frontend origins, without paths or trailing slashes. Include `https://syncmp3.vercel.app` and any other production frontend domains. |
| `PUBLIC_URL` | Set to `https://sync-in-it.onrender.com`; the service uses it to create uploaded-audio URLs. |
| `PROVIDER_URL` | Optional BeatSync-compatible provider base URL exposing `/api/search?q=...` and `/api/track?id=...`. |
| `PORT` | Supplied by Render. |

The active frontend uses `wss://sync-in-it.onrender.com/signal` by default. Set Vercel's build-time `VITE_SIGNALING_URL` only when intentionally overriding the room-service endpoint. For local development, run the Node room service on port 8787, then start the frontend with `VITE_SIGNALING_URL=ws://localhost:8787/signal`.

**Deployment boundary:** this Render service is currently configured to run the Node Browser Studio room server. That replaces the previous FastAPI process at this hostname. The previous Android FastAPI routes are not served by this Node process; keep them on a separate service or behind an explicit reverse proxy if the Android cloud backend still needs them.

## Validation

From the repository root:

    cd browser-signaling
    npm test
    cd ../frontend
    npm ci
    npm run build

The signaling tests cover room creation/join, authenticated upload, HTTP media retrieval, NTP response, per-device readiness, common future play/pause times, seek, chat, queue removal, room teardown and WebSocket-origin checks. They validate the service contract; they do not prove acoustic synchronization.

## Operational limitations

- Uploaded audio and room state currently live in the signaling process's memory. Render Free can suspend an idle service, and restarts/redeployments erase rooms and uploaded tracks. A production persistent setup should store media in Cloudflare R2 or another S3-compatible object store.
- Provider search/import requires an external service that implements the BeatSync provider API. It remains unavailable until `PROVIDER_URL` is configured.
- Each device decodes and plays locally. This avoids Host upload streaming, but browsers, operating systems, DACs and speakers have different output paths. NTP scheduling aligns the target start time; it does not guarantee sample-accurate acoustic synchronization.
- No microphone-based acoustic calibration or automatic long-duration drift controller is implemented. Measure real skew with simultaneous recordings from at least two physical devices before claiming a specific synchronization tolerance.
- Direct file delivery works across ordinary HTTPS networks; no TURN server is needed for the audio plane because it no longer uses peer-to-peer WebRTC.
