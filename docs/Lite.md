# Sync In It Lite

**Former name:** Browser Studio  
**Status:** Current primary product and active development stream.

Lite is Sync In It's browser-based, multi-device listening experience, built from the shared-source, local-playback architecture in BeatSync and presented with Sync In It branding. It is the active product while native Android and iOS applications are planned as the next development stream.

## Product name and URL compatibility

The canonical product route is now **`/lite`**. The previous `/browser` route permanently redirects to `/lite` (HTTP 308), preserving existing bookmarks and shared links. The internal `frontend/src/browser/` source directory and `browser-signaling/` service name are implementation identifiers, not the public product name. The internal `frontend/src/browser/` source directory and `browser-signaling/` service name are implementation identifiers, not the public product name.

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

The upstream BeatSync implementation is MIT-licensed. Its license and copyright notice are retained in `licenses/BEATSYNC-MIT.txt`.

## Architecture

The Host browser uploads once to the room service. The service stores the encoded audio file and shares its URL with room members. Each Speaker downloads and decodes the same file locally. All clients use a clock fit, report decode readiness, and schedule local Web Audio playback against one future server timestamp.

Audio is shared-source, not live Host-to-Speaker RTP. The room service stores the uploaded encoded file. Each device downloads the same URL, decodes it to an AudioBuffer, and reports `track-ready`. The server waits for all current room members, then broadcasts one future execution timestamp. Each browser maps that timestamp through its NTP-style clock offset and AudioContext output timestamp, then schedules an AudioBufferSourceNode locally. WebSocket carries room state, clock probes, playback commands and chat; HTTP carries uploads and audio downloads.

## Production deployment

The primary Render service **Sync-in-it** runs the Node room server:

- Public origin: `https://sync-in-it.onrender.com`
- WebSocket endpoint: `wss://sync-in-it.onrender.com/signal`
- Root directory: repository root.
- Build command: `cd browser-signaling && npm install --omit=dev`.
- Start command: `cd browser-signaling && npm start`.
- Health check: `/healthz`.

The frontend is deployed on Vercel. Lite uses `wss://sync-in-it.onrender.com/signal` by default. Set Vercel's build-time `VITE_SIGNALING_URL` only when intentionally overriding the room-service endpoint.

Required Render environment:

| Variable | Purpose |
| --- | --- |
| `NODE_ENV` | Set to `production` so the exact origin allowlist is enforced. |
| `ALLOWED_ORIGINS` | Comma-separated frontend origins, without paths or trailing slashes. |
| `PUBLIC_URL` | Set to `https://sync-in-it.onrender.com`; used to create uploaded-audio URLs. |
| `PROVIDER_URL` | Optional BeatSync-compatible provider base URL exposing `/api/search?q=...` and `/api/track?id=...`. |
| `PORT` | Supplied by Render. |

**Retired backend:** the previous Python/FastAPI service, Android cloud-session API and LiveKit media ingress are no longer part of this deployment. The primary Render service runs Node.js only; it does not expose the old Android API routes. Do not restore the old LiveKit environment variables or point current clients at the retired API.

## Validation

From the repository root:

```bash
cd browser-signaling
npm install
npm test

cd ../frontend
npm ci
npm run build
```

The signaling tests cover room creation/join, authenticated upload, HTTP media retrieval, NTP response, per-device readiness, common future play/pause times, seek, chat, queue removal, room teardown and WebSocket-origin checks. They validate the service contract; they do not prove acoustic synchronization.

## Operational limitations

- Uploaded audio and room state currently live in the signaling process's memory. Render Free can suspend an idle service, and restarts/redeployments erase rooms and uploaded tracks. A production persistent setup should store media in Cloudflare R2 or another S3-compatible object store.
- Provider search/import requires an external service that implements the BeatSync provider API. It remains unavailable until `PROVIDER_URL` is configured.
- Each device decodes and plays locally. This avoids Host upload streaming, but browsers, operating systems, DACs and speakers have different output paths. NTP scheduling aligns the target start time; it does not guarantee sample-accurate acoustic synchronization.
- No microphone-based acoustic calibration or automatic long-duration drift controller is implemented. Measure real skew with simultaneous recordings from at least two physical devices before claiming a specific synchronization tolerance.
- Direct file delivery works across ordinary HTTPS networks; no TURN server is needed for the audio plane because it no longer uses peer-to-peer WebRTC.

## Next development stream

The next planned major stream is native Android and iOS clients. See [Native Android and iOS Apps](future/Native_Android_iOS_Apps.md). The client stack is proposed; the mobile protocol contract, Host/Speaker role matrix, cross-platform session compatibility and physical acceptance gates must be decided before implementation.
