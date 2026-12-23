# Sync In It Lite

**Former name:** Browser Studio  
**Status:** Current primary product and active development stream.

Lite is Sync In It's browser-based, multi-device listening experience, built from the shared-source, local-playback architecture in BeatSync and presented with Sync In It branding. It is the active product while native Android and iOS applications are planned as the next development stream.

## Product name and URL compatibility

The canonical product route is now **`/lite`**. The previous `/browser` route permanently redirects to `/lite` (HTTP 308), preserving existing bookmarks and shared links. The internal `frontend/src/browser/` source directory and `browser-signaling/` service name are implementation identifiers, not the public product name.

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
- Tune Fetcher-backed metadata discovery and manual imports. The Host locates a source, obtains an authorized local audio/video file and selects it; the room service converts it to MP3 and adds it to the shared queue. Jamendo remains available for artist-approved downloads.

The upstream BeatSync implementation is MIT-licensed. Its license and copyright notice are retained in `licenses/BEATSYNC-MIT.txt`.

## Architecture

The Host browser can upload local audio or choose Song discovery (Tune Fetcher metadata) or Jamendo downloads. Song discovery searches titles and artists; its Find source link opens a YouTube Music search and does not download or assert that the recording is playable. The Host selects a local file they have permission to share, confirms authorized use and imports it under the chosen catalog title and artist. The room server uses FFprobe and FFmpeg on the uploaded bytes only, strips original embedded metadata, tags the resulting MP3 with the selected title and artist, and adds the MP3 to the existing queue. Audio identity is user-confirmed, not fingerprint-verified. Jamendo adds only artist-approved downloads via its existing flow. Each Speaker downloads and decodes the same file locally. All clients use a clock fit, report decode readiness, and schedule local Web Audio playback against one future server timestamp.

### Manual import HTTP contract

- `GET /music/catalog/search/{roomCode}?q=...`: Host bearer token; metadata results only, no download job. 20 results per request.
- `POST /music/manual/import/{roomCode}`: Host bearer token, binary local audio/video file body, `X-Authorized-Use: true`, URL-encoded `X-Track-Title` and optional `X-Track-Artist`. Returns `201 { track }` after conversion. Input limit 40 MiB, duration at most 10 minutes, one conversion at a time per room-server process; the existing queue's count and byte limits still apply. Invalid or unsupported files, room closure, conversion failure/timeout, and authorization errors do not create a queue item. No remote URLs, playlists or remote media-fetching endpoints are used for this workflow.

Audio is shared-source, not live Host-to-Speaker RTP. The room service stores the uploaded encoded file. Each device downloads the same URL, decodes it to an AudioBuffer, and reports `track-ready`. The server waits for all current room members, then broadcasts one future execution timestamp. Each browser maps that timestamp through its NTP-style clock offset and AudioContext output timestamp, then schedules an AudioBufferSourceNode locally. WebSocket carries room state, clock probes, playback commands and chat; HTTP carries uploads and audio downloads.

## Production deployment

The primary Render service **Sync-in-it** runs the Node room server:

- Public origin: `https://sync-in-it.onrender.com`
- WebSocket endpoint: `wss://sync-in-it.onrender.com/signal`
- Root directory: repository root.
- Build command: `cd browser-signaling && npm install --omit=dev`.
- Start command: `cd browser-signaling && npm start`.
- Health check: `/healthz`.
- Runtime requires `ffmpeg` (with libmp3lame) and `ffprobe` on PATH. Render's native runtime provides FFmpeg; optional `FFMPEG_PATH` and `FFPROBE_PATH` override the executables for local testing.

The frontend is deployed on Vercel. Lite uses `wss://sync-in-it.onrender.com/signal` by default. Set Vercel's build-time `VITE_SIGNALING_URL` only when intentionally overriding the room-service endpoint.

Required Render environment:

| Variable | Purpose |
| --- | --- |
| `NODE_ENV` | Set to `production` so the exact origin allowlist is enforced. |
| `ALLOWED_ORIGINS` | Comma-separated frontend origins, without paths or trailing slashes. |
| `PUBLIC_URL` | Set to `https://sync-in-it.onrender.com`; used to create uploaded-audio URLs. |
| `TUNE_FETCHER_URL` | HTTPS base URL of the Tune Fetcher API, for example `https://tune-fetcher.example.com`. |
| `TUNE_FETCHER_SERVICE_TOKEN` | Server-only bearer token matching `SYNCINIT_SERVICE_TOKEN` in Tune Fetcher. Never expose it to Vite or the browser. |
| `TUNE_FETCHER_ARTIFACT_HOSTS` | Comma-separated exact hostnames allowed for signed artifact redirects. In R2 mode, include the exact account hostname, such as `<ACCOUNT_ID>.r2.cloudflarestorage.com`, without a scheme. Leave empty for local filesystem storage. |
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

The signaling tests cover Jamendo permission, MP3 signature and redirect validation, host-protected discovery, room creation/join, authenticated upload, HTTP media retrieval, asynchronous Tune Fetcher job creation/status polling, explicit probable-match confirmation, signed-redirect destination checks, audio size/content-type rejection, NTP response, per-device readiness, common future play/pause times, seek, chat, queue removal, room teardown and WebSocket-origin checks. They validate the service contract; they do not prove acoustic synchronization.

## Operational limitations

- Uploaded audio and room state currently live in the signaling process's memory. Render Free can suspend an idle service, and restarts/redeployments erase rooms and uploaded tracks. A production persistent setup should store media in Cloudflare R2 or another S3-compatible object store.
- Jamendo music search/import requires a reachable Tune Fetcher service with Jamendo configured and a matching service bearer token. The host chooses a result and confirms authorized use; the room service rechecks the artist download permission, downloads the official MP3 into the temporary room buffer, and serves it only for synchronized playback. No persistent Jamendo cache or offline library is created. Artist, provider, source page and individual licence are shown in the queue. Commercial use requires appropriate Jamendo clearance. The legacy Tune Fetcher worker route remains separate; the Song discovery UI never creates automated download jobs. Search and download credentials remain server-side.
- Song discovery is metadata only. Manual file acquisition requires user action and appropriate rights; YouTube offline playback files are not transferable audio files. Browser file selection is explicit. Conversion on the free instance may take time or return a busy/timeout error; raw input and temporary output are removed after conversion, and only the resulting MP3 is held for the active room.
- Each device decodes and plays locally. This avoids Host upload streaming, but browsers, operating systems, DACs and speakers have different output paths. NTP scheduling aligns the target start time; it does not guarantee sample-accurate acoustic synchronization.
- No microphone-based acoustic calibration or automatic long-duration drift controller is implemented. Measure real skew with simultaneous recordings from at least two physical devices before claiming a specific synchronization tolerance.
- Direct file delivery works across ordinary HTTPS networks; no TURN server is needed for the audio plane because it no longer uses peer-to-peer WebRTC.

## Next development stream

The next planned major stream is native Android and iOS clients. See [Native Android and iOS Apps](future/Native_Android_iOS_Apps.md). The client stack is proposed; the mobile protocol contract, Host/Speaker role matrix, cross-platform session compatibility and physical acceptance gates must be decided before implementation.
