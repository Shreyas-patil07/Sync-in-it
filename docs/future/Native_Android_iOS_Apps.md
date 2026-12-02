# Native Android and iOS Applications

**Status:** Native Android foundation started; native iOS implementation not started.  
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
| Audio decoding | MediaCodec | AVFoundation |
| Audio output | Oboe (AAudio; OpenSL ES fallback) | AVAudioEngine + AVAudioPlayerNode |
| Audio scheduling | Oboe stream timestamps + sample-frame scheduling | AVAudioTime host-clock scheduling |
| Networking | OkHttp / WebSocket | URLSession |
| Local cache | App cache | FileManager |
| QR scanner | CameraX / ML Kit | Vision / AVFoundation |

## Implemented Android foundation

Source: [mobile/android](../../mobile/android/README.md)  
Wire contract: [Native Protocol v1](../../protocol/native-v1.md)

Implemented:
- Standalone Gradle project isolated from the retired Android/LiveKit code.
- Kotlin + Jetpack Compose launch screen.
- OkHttp WebSocket connection to /signal/native/v1.
- Mandatory hello handshake and protocol/capability checks.
- Host room creation, Speaker room joining and leave-room.
- Basic server error handling, connection state and protocol parser unit tests.
- Android GitHub Actions job to run unit tests and assemble the debug APK.

Not implemented: audio file selection or transfer, decoding, Oboe output, clock estimation, audio-clock mapping, scheduled native playback, invitations, reconnect/resume and iOS.

## Design constraints

- Keep protocol/session state independent of audio output.
- Keep network, file I/O, decoding, logging and allocations out of the real-time audio callback.
- Use callback-driven, bounded audio buffers; do not poll continuously or hold unnecessary wake locks.
- Treat server time and device audio-host time as different clock domains. Measure and maintain a mapping; never pass Unix epoch milliseconds directly to Oboe or AVAudioTime.
- A client reports a track ready only when both decoding and its output pipeline are prepared.
- Do not claim acoustic synchronization from a successful connection, matching timestamp or room join.

## Remaining decisions before audio implementation

1. Supported formats/codecs, sample rates, channel layouts and maximum locally cached bytes.
2. Whether both platforms expose identical Host and Speaker capabilities.
3. Clock-offset filtering and the mapping from server epoch time to each audio engine's monotonic clock.
4. Minimum supported Android/iOS versions and background playback policy.
5. Scoped room-join credentials, token lifetime, reconnect and abuse protection. The current no-Origin WebSocket routing rule is not authentication.
6. LAN/offline behavior versus cloud-only session behavior.
7. Physical-device acceptance criteria for acoustic skew, drift, underruns, battery use and thermals.

## Delivery order

1. **Android networking and room lifecycle** — implemented as the initial foundation; verify with the CI build and real devices.
2. **Android audio vertical slice** — upload/download one supported file, decode locally, report genuine readiness, estimate clock offset, map to the audio clock, and schedule play/pause.
3. **Cross-device validation** — Android Host + Android Speaker, then cross-platform Android/iOS interoperability.
4. **Native iOS client** — SwiftUI, URLSession and AVFoundation, using the same protocol fixtures.
5. **Reliability and efficiency** — reconnect policy, cache limits, battery/thermal profiling and longer-duration drift tests.
6. Expand to queue controls and multi-Speaker behavior after the basic Host/Speaker path passes.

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
