# Native Android and iOS Applications

**Status:** Next primary development stream — planned; implementation has not started.  
**Relationship:** Follows Lite (formerly Browser Studio) as the current primary product.  
**Scope:** Native Android and iOS clients.

## Goal

Build dedicated native Sync In It applications on both Android and iOS. Each platform should use its native UI, audio decoding/output, scheduling, networking, local storage and QR-scanning APIs while following one versioned session and playback protocol.

The retired Python/FastAPI + LiveKit system is not a foundation or dependency for this work. The current Lite product remains the active product and is the behavior/reference implementation to study. A native v1 signaling entry point and initial wire contract now exist, but end-to-end native compatibility is not yet proven; clients must follow the documented contract and pass physical-device validation.

## Proposed platform stack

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

## Design direction

- Prefer native platform APIs for latency-sensitive audio work rather than routing playback through a web view. On Android, use Oboe over AAudio where available, with Oboe's OpenSL ES fallback for older supported devices; keep AudioTrack as a compatibility fallback, not the primary low-latency engine. On iOS, schedule prepared PCM through AVAudioPlayerNode at a future AVAudioTime.
- Keep session protocol and playback-state semantics compatible across Android and iOS.
- Treat output timestamps as platform clock observations that require validation; do not equate an API timestamp with acoustic arrival at the listener.
- Separate decoding, buffering, output and scheduling so each stage can be profiled independently.
- Keep low-latency output streams active only while playback is required; avoid continuous polling and unnecessary wake locks. Prefer callback-driven audio, bounded buffers and a defined cache policy to control CPU and battery cost.
- Cache supported audio files locally where appropriate, with explicit storage limits and cleanup behavior.
- Use QR codes for session invitations or pairing, with a reviewed token lifetime and join-authorization flow.
- Preserve the Lite shared-source user experience where appropriate, but do not assume browser APIs or implementation details translate directly to native audio stacks.

## Decisions required before implementation

1. Whether Android and iOS both support Host and Speaker roles, or whether role capabilities differ by platform.
2. Whether the timing/protocol core is shared or independently implemented against common specifications and test vectors.
3. The LAN/cloud connectivity model and whether sessions must work without internet access.
4. Whether mobile clients use the existing Lite Node service, a new versioned mobile API, or a redesigned shared service. This must be decided before coding the mobile networking layer.
5. Supported codecs, sample rates, channel layouts, cache limits and file-size limits.
6. Minimum Android/iOS versions and background-playback behavior.
7. Pairing security, session-token handling, reconnect behavior and protocol versioning.
8. Physical-device acceptance criteria for clock stability, underruns, drift, acoustic skew, battery use and thermal behavior.

## Delivery order

1. Freeze and document Lite's observable room, queue, invitation, permission and timing semantics.
2. Write a transport-independent protocol and shared test vectors.
3. Decide the mobile/backend contract and security model.
4. Build Android and iOS vertical slices against that contract, starting with one Host and one Speaker.
5. Validate output scheduling, drift, recovery, battery and thermal performance on physical devices.
6. Expand to multi-Speaker groups only after the single-Speaker path passes.

## Validation gate

Do not claim synchronized playback from successful builds, network connections or QR joins alone. Validate on physical Android and iOS devices using repeatable multi-device recordings and report measured acoustic skew, dropout/underrun rate, long-run drift, resource use and reconnect behavior. Battery and thermal tests must use a defined playback workload and sustained duration.

## Relationship to existing repository code

- `frontend/` and `browser-signaling/` are the current active Lite implementation.
- `android/` contains the retired Android/LiveKit prototype. It is retained only as historical reference and is not the starting implementation or an active release target.
- The Python simulator under `sim/` is an offline engineering tool, not an application backend.
- No iOS app, native cross-platform protocol implementation or mobile backend contract is currently complete.


## Verified Lite server contract (2 December 2026)

This section records what the current code actually implements. It is an implementation audit, not a promise of mobile compatibility.

### Transport and room lifecycle

- WebSocket endpoint: `wss://sync-in-it.onrender.com/signal`.
- The first server event is `connected`, containing a server-generated `peerId`.
- Clients create a room with `create-room` and join with `join-room` using the eight-character room code. The creator is the Host; joiners are Speakers.
- Current capacity is one Host plus up to eight Speakers.
- `room-created` returns a Host upload token and room snapshot. `room-joined` returns a room snapshot. `leave-room` leaves the room; a Host leaving closes the room.
- The room snapshot contains the room code, Host peer ID, track queue, playback state, permissions, peer list, chat history and current server epoch time.
- Room state and uploaded audio are held in process memory. Restart or service suspension/redeployment loses active rooms and media.

### Existing WebSocket command/event surface

Commands currently handled by the server include:

- Lifecycle: `create-room`, `join-room`, `leave-room`.
- Clock and readiness: `ntp-probe`, `ntp-quality`, `track-ready`.
- Playback and queue: `play-request`, `pause-request`, `seek-paused`, `select-track`, `remove-track`, `reorder-tracks`.
- Room settings: `set-permissions`, `set-global-volume`, `set-low-pass`, `set-metronome`, `set-listener-position`, `set-spatial-enabled`.
- Per-client settings and communication: `set-position`, `set-nudge`, `chat-message`.

The server emits events including `connected`, `room-created`, `room-joined`, `left-room`, `room-closed`, `peers-updated`, `peer-joined`, `peer-left`, `track-added`, `tracks-updated`, `track-readiness`, `ntp-response`, `schedule-play`, `schedule-pause`, `play-scheduled`, `pause-scheduled`, `track-selected`, `permissions-updated`, `global-volume`, `low-pass`, `metronome`, `spatial-config`, `nudge`, `chat-message`, `ack` and `error`.

Messages are JSON and can carry a `requestId` for correlating responses. There is currently no negotiated protocol version or capability handshake. The exact payload shapes must be captured in shared fixtures before native implementation; this list alone is not a complete schema.


### Native v1 WebSocket entry point

The signaling service now exposes a dedicated native transport entry point:

- Browser clients continue to use `/signal` with the existing exact `ALLOWED_ORIGINS` validation.
- Native Android/iOS clients use `/signal/native/v1`. This endpoint accepts a connection only when the HTTP upgrade has no `Origin` header; browser WebSocket clients cannot suppress their browser-generated Origin.
- Before any room command, the native client must send:
  ```json
  {
    "type": "hello",
    "protocolVersion": 1,
    "platform": "android",
    "appVersion": "0.1.0",
    "requestId": "hello-1"
  }
  ```
- The server replies with `hello-ack`, including protocol version, assigned peer ID, server epoch time, supported core capabilities and operational limits. An unsupported version or platform is rejected.
- Protocol v1 currently advertises `rooms`, `shared-audio`, `scheduled-playback`, `ntp-clock` and `chat`.

This is transport/version negotiation, **not app authentication**. The platform string and app version are client-supplied metadata. Room access still uses the invite code and the Host upload token; do not treat the handshake as proof that a client is an official app. The full message payload schema and cross-platform test fixtures must be frozen before native playback implementation.

### HTTP media operations

- `GET /active-rooms`: lists active public room metadata.
- `POST /upload/{roomCode}`: uploads audio with the Host token in the `Authorization: Bearer` header.
- `GET /media/{roomCode}/{trackId}`: downloads the encoded audio track for local decoding.
- Optional provider operations: `GET /music/search?q=...` and authenticated `POST /music/add/{roomCode}`, only when `PROVIDER_URL` is configured.
- Current limits: 40 MiB per track, 140 MiB of stored tracks per room and 32 KiB per WebSocket message.

The audio plane is file transfer plus local playback. The server does not stream decoded PCM to Speakers, and the native clients must not introduce a hidden RTP/LiveKit dependency.

### Native integration blockers and required decisions

1. **WebSocket Origin policy:** the production upgrade accepts only an exact Origin in `ALLOWED_ORIGINS`. A native WebSocket client with no Origin is currently rejected. Do not weaken the check globally or treat a spoofable Origin header as app authentication. Define a deliberate native-client handshake/authorization policy and test it on both platforms.
2. **Protocol versioning:** add an explicit protocol version and capability negotiation before shipping native clients. Unknown required capabilities must fail clearly rather than silently desynchronizing clients.
3. **Join and reconnect identity:** room joining currently relies on the room code; a reconnect creates a new peer identity and there is no resumable member token. Decide whether this is acceptable for v1 or introduce expiring, scoped join credentials.
4. **Clock contract:** clients exchange `ntp-probe` / `ntp-response` samples and report RTT/offset. Scheduled execution timestamps are Unix epoch milliseconds. Native audio engines use monotonic/audio-host clocks, so each client needs a measured mapping from the server clock to its audio scheduling clock.
5. **Readiness contract:** a client sends `track-ready` after the selected file is downloaded and decoded. The server schedules playback only when every current room member is marked ready for that track. Native readiness must mean the decoder and output pipeline are genuinely prepared, not merely that the file download completed.
6. **Operational persistence:** active room state and media are process-local. This is acceptable for initial device testing only; reliable sessions require an explicit persistence/object-storage and reconnect strategy.

### Recommended first implementation slice

Build a native Android Host/Speaker vertical slice against a frozen, versioned contract: connect, create/join, upload/download one supported audio file, decode locally, report readiness, perform NTP clock probes, then schedule play/pause. Keep all optional controls out of the first slice. Once this passes on physical devices, implement the same contract in Swift/AVFoundation for iOS. The contract is platform-neutral; shared machine-readable fixtures and cross-platform integration tests are still required.

### Audio API rationale

Android's official low-latency guidance recommends Oboe, requesting low-latency performance mode, using data callbacks, avoiding blocking work in the callback, and using the device's natural sample rate (commonly 48 kHz). Oboe uses AAudio on Android 8.1/API 27 and newer, with OpenSL ES on older supported versions. Exclusive sharing is a best-effort optimization, not a guarantee, so the app must fall back cleanly when unavailable. See [Android low-latency audio guidance](https://developer.android.com/games/sdk/oboe/low-latency-audio).

On iOS, AVAudioPlayerNode can schedule a prepared buffer at a specified AVAudioTime, giving the app an explicit host-clock scheduling point. See [Apple AVAudioPlayerNode documentation](https://developer.apple.com/documentation/avfaudio/avaudioplayernode).
