# Sync In It Browser Studio

The Browser Studio is Sync In It's browser-based, multi-device music player. Open it at /browser from the project website. It retains Sync In It's branded UI while using the shared-source, local-playback design from BeatSync. It is separate from the Android Host/Speaker flow and does not route audio through the FastAPI/LiveKit Android backend.

## Implemented browser features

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
- Optional provider-backed music search and queue import when a compatible PROVIDER_URL is configured.

The upstream BeatSync implementation is MIT-licensed. Its license and copyright notice are retained in licenses/BEATSYNC-MIT.txt. The Browser Studio UI and existing site navigation remain Sync In It-branded.

## Architecture

Host browser uploads once to the room service.
The room service stores the encoded audio file and shares its URL with room members.
Each Speaker downloads and decodes the same file locally.
All clients use a clock fit, report decode readiness, and schedule local Web Audio playback against one future server timestamp.

Audio is shared-source, not live Host-to-Speaker RTP. The room service stores the uploaded encoded file. Each browser downloads the same URL, decodes it to an AudioBuffer, and reports track-ready. The server waits for all current room members, then broadcasts one future execution timestamp. Each browser maps that timestamp through its NTP-style clock offset and AudioContext output timestamp, then schedules an AudioBufferSourceNode locally. WebSocket carries room state, clock probes, playback commands and chat; HTTP carries uploads and audio downloads.

## Render deployment

Deploy browser-signaling as a separate Node web service connected to this repository.

- Runtime: Node.js 20 or newer.
- Root directory: repository root.
- Build command: cd browser-signaling && npm install --omit=dev.
- Start command: cd browser-signaling && npm start.
- Health check path: /healthz.

Service environment:

| Variable | Required | Purpose |
| --- | --- | --- |
| NODE_ENV | Yes | Use production to enforce the exact origin allowlist. |
| ALLOWED_ORIGINS | Yes | Comma-separated exact origins, e.g. https://sync-in-it.vercel.app; no path or trailing slash. |
| PUBLIC_URL | No | Public HTTPS origin used to generate uploaded-audio URLs. Defaults to the current Render service URL. |
| PROVIDER_URL | No | Optional BeatSync-compatible provider base URL exposing /api/search?q=... and /api/track?id=.... |
| PORT | No | Supplied by Render; defaults to 8787. |

The frontend uses wss://sync-in-it-browser-signaling.onrender.com/signal by default. Set VITE_SIGNALING_URL only when using a different room service. For local development, run the signaling service on port 8787, then start the frontend with VITE_SIGNALING_URL=ws://localhost:8787/signal.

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
- Provider search/import requires an external service that implements the BeatSync provider API. It is not enabled on the current deployment until PROVIDER_URL is configured.
- Each device decodes and plays locally. This avoids Host upload streaming, but browsers, operating systems, DACs and speakers have different output paths. NTP scheduling aligns the target start time; it does not guarantee sample-accurate acoustic synchronization.
- No microphone-based acoustic calibration or automatic long-duration drift controller is implemented. Measure real skew with simultaneous recordings from at least two physical devices before claiming a specific synchronization tolerance.
- Direct file delivery works across ordinary HTTPS networks; no TURN server is needed for the audio plane because it no longer uses peer-to-peer WebRTC.
