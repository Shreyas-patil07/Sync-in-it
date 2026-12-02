# Native Android and iOS Applications

**Status:** Next primary development stream — planned; implementation has not started.  
**Relationship:** Follows Browser Studio as the current primary product.  
**Scope:** Native Android and iOS clients.

## Goal

Build dedicated native Sync In It applications on both Android and iOS. Each platform should use its native UI, audio decoding/output, scheduling, networking, local storage and QR-scanning APIs while following one versioned session and playback protocol.

The retired Python/FastAPI + LiveKit system is not a foundation or dependency for this work. The current Browser Studio remains the active product and is the behavior/reference implementation to study. Mobile clients must not be assumed compatible with the current Node Browser Studio server until the shared protocol and API contract are explicitly designed and implemented.

## Proposed platform stack

| Component | Android | iOS |
|---|---|---|
| Language | Kotlin | Swift |
| UI | Jetpack Compose | SwiftUI |
| Audio decoding | MediaCodec | AVFoundation |
| Audio output | AudioTrack | AVAudioEngine |
| Audio scheduling | Audio timestamps | AVAudioTime |
| Networking | OkHttp / WebSocket | URLSession |
| Local cache | App cache | FileManager |
| QR scanner | CameraX / ML Kit | Vision / AVFoundation |

## Design direction

- Prefer native platform APIs for latency-sensitive audio work rather than routing playback through a web view.
- Keep session protocol and playback-state semantics compatible across Android and iOS.
- Treat output timestamps as platform clock observations that require validation; do not equate an API timestamp with acoustic arrival at the listener.
- Separate decoding, buffering, output and scheduling so each stage can be profiled independently.
- Cache supported audio files locally where appropriate, with explicit storage limits and cleanup behavior.
- Use QR codes for session invitations or pairing, with a reviewed token lifetime and join-authorization flow.
- Preserve the Browser Studio shared-source user experience where appropriate, but do not assume browser APIs or implementation details translate directly to native audio stacks.

## Decisions required before implementation

1. Whether Android and iOS both support Host and Speaker roles, or whether role capabilities differ by platform.
2. Whether the timing/protocol core is shared or independently implemented against common specifications and test vectors.
3. The LAN/cloud connectivity model and whether sessions must work without internet access.
4. Whether mobile clients use the existing Browser Studio Node service, a new versioned mobile API, or a redesigned shared service. This must be decided before coding the mobile networking layer.
5. Supported codecs, sample rates, channel layouts, cache limits and file-size limits.
6. Minimum Android/iOS versions and background-playback behavior.
7. Pairing security, session-token handling, reconnect behavior and protocol versioning.
8. Physical-device acceptance criteria for clock stability, underruns, drift, acoustic skew, battery use and thermal behavior.

## Delivery order

1. Freeze and document Browser Studio's observable room, queue, invitation, permission and timing semantics.
2. Write a transport-independent protocol and shared test vectors.
3. Decide the mobile/backend contract and security model.
4. Build Android and iOS vertical slices against that contract, starting with one Host and one Speaker.
5. Validate output scheduling, drift, recovery, battery and thermal performance on physical devices.
6. Expand to multi-Speaker groups only after the single-Speaker path passes.

## Validation gate

Do not claim synchronized playback from successful builds, network connections or QR joins alone. Validate on physical Android and iOS devices using repeatable multi-device recordings and report measured acoustic skew, dropout/underrun rate, long-run drift, resource use and reconnect behavior. Battery and thermal tests must use a defined playback workload and sustained duration.

## Relationship to existing repository code

- `frontend/` and `browser-signaling/` are the current active Browser Studio implementation.
- `android/` contains the retired Android/LiveKit prototype. It is retained only as historical reference and is not the starting implementation or an active release target.
- The Python simulator under `sim/` is an offline engineering tool, not an application backend.
- No iOS app, native cross-platform protocol implementation or mobile backend contract is currently complete.
