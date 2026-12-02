# Native Android and iOS Applications

**Status:** Android audio vertical slice in active development; native iOS implementation not started.  
**Relationship:** Lite remains the active browser product. Android is the current native implementation stream; iOS follows against the same protocol.  
**Scope:** Dedicated native Android and iOS clients.

## Goal

Build native Sync In It applications with platform-native UI, audio decoding/output, scheduling, networking, local storage and QR scanning. Both clients must implement one versioned session/playback contract.

The retired Python/FastAPI + LiveKit system is not a foundation or dependency. The new Android app lives in mobile/android; the old android/ project remains historical reference only.

## Platform stack

| Component | Android | iOS |
|---|---|---|
| Language | Kotlin | Swift |
| UI | Jetpack Compose | SwiftUI |
| Audio decoding | Android platform codecs through Media3 | AVFoundation |
| Audio output | Android Media3 / platform audio output; native Oboe comparison remains a later measured experiment | AVAudioEngine + AVAudioPlayerNode |
| Audio scheduling | Server-clock mapping and scheduled ExoPlayer commands; hardware timestamp accuracy still unverified | AVAudioTime host-clock scheduling |
| Networking | OkHttp / WebSocket | URLSession |
| Local cache | App cache | FileManager |
| QR scanner | CameraX / ML Kit | Vision / AVFoundation |

## Implemented Android foundation and first audio slice

Source: [mobile/android](../../mobile/android/README.md)  
Wire contract: [Native Protocol v1](../../protocol/native-v1.md)

Implemented:
- Standalone Gradle project isolated from the retired Android/LiveKit code.
- Kotlin + Jetpack Compose application and Native Protocol v1 handshake.
- Host room creation, Speaker room joining and leave-room.
- System document picker for selecting an audio file without broad storage permissions.
- Host HTTP upload using the room Host token and Speaker download into an app-local cache.
- Local Media3/Android codec playback preparation.
- Readiness notification only after the local media player reports STATE_READY.
- Four-timestamp clock probes, selected RTT/offset and server clock quality reports.
- Host play/pause requests and per-device scheduled event handling.
- Android GitHub Actions tests and debug APK assembly.

Not implemented: full multi-track queue/seek, background playback service, lock-screen/media-session integration, invitations, robust reconnect/resume, physical acoustic validation and iOS.

## Design constraints

- Keep protocol/session state independent of audio output.
- Keep network and file I/O off the UI thread and out of any real-time audio callback.
- Use the OS audio stack; do not add a custom PCM engine or Oboe bridge before a measured need exists.
- Treat server wall-clock time and device monotonic/audio-host time as different clock domains. Maintain a mapping and never pass Unix epoch milliseconds directly into a native audio scheduling API.
- A client reports a track ready only after local decoder/player preparation completes.
- Do not claim acoustic synchronization from a successful connection, matching schedule timestamp or player state.
- Keep test runs foregrounded with the screen awake until a foreground playback service and power lifecycle are implemented.

## Remaining decisions

1. Whether the one-active-track vertical slice meets the first physical two-device acceptance gate.
2. Clock-offset filtering and a higher-resolution mapping from server wall time to the Android audio presentation clock.
3. Whether Media3/AudioTrack meets the required p95 acoustic skew and drift targets before evaluating Oboe/AAudio.
4. Background audio, foreground-service, wake-lock and media-session lifecycle.
5. Scoped room-join credentials, token lifetime, reconnect and abuse protection.
6. Media cache retention, maximum cached bytes and multi-track queue semantics.
7. Cross-platform Host/Speaker feature parity and physical-device acceptance criteria.

## Delivery order

1. **Android networking and room lifecycle** — implemented and CI-verified.
2. **Android audio vertical slice** — implemented as the current first pass; physical validation and timing refinement remain.
3. **Cross-device validation** — Android Host + Android Speaker, then cross-platform Android/iOS interoperability.
4. **Native iOS client** — SwiftUI, URLSession and AVFoundation, using the same protocol fixtures.
5. **Reliability and efficiency** — reconnect policy, cache limits, foreground audio lifecycle, battery/thermal profiling and longer-duration drift tests.
6. Expand to queue controls and multi-Speaker behavior after the first Host/Speaker playback gate passes.

## Validation gate

Run repeatable tests on physical devices. Report measured acoustic skew, dropout/underrun rate, long-run drift, reconnect behavior, CPU, battery and thermal behavior under a defined workload. A passing CI build is necessary, not sufficient.

## Repository boundaries

- frontend/ and browser-signaling/ — active Lite implementation.
- mobile/android/ — new native Android application.
- android/ — retired LiveKit/FastAPI-era app, kept as a reference only; do not build or release it.
- protocol/native-v1.md — current native wire contract.
- sim/ — offline engineering simulator, not a deployed backend.
- No iOS application exists yet.

## Native server contract

The Node room service exposes wss://sync-in-it.onrender.com/signal/native/v1. It accepts an upgrade without an Origin header; the browser endpoint /signal retains its exact ALLOWED_ORIGINS validation. The native client must negotiate protocol version 1 with a hello message before room commands.

The server advertises rooms, shared-audio, scheduled-playback, ntp-clock and chat. The Android app currently requires the first four capabilities before it enables room operations.

This handshake is **not app authentication**. Any non-browser client can omit Origin and claim an Android platform. A production release needs scoped join credentials and appropriate abuse controls. The current protocol also has no resumable peer token; disconnect/rejoin creates a new identity.

The full message contract, including room lifecycle, media transfer limits, clock exchange, scheduled playback and current persistence limitations, is in [protocol/native-v1.md](../../protocol/native-v1.md).
