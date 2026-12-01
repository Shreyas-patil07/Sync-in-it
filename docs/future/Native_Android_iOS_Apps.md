# Future Idea: Native Android and iOS Applications

**Status:** Future proposal — not implemented or approved as the active architecture  
**Scope:** Native mobile clients for Android and iOS

## Goal

Explore dedicated native Sync In It applications on both Android and iOS. Each platform should use its native UI, audio decoding/output, scheduling, networking, local storage and QR-scanning APIs while following one compatible Sync In It session and playback protocol.

This proposal is a future direction, not a claim that either native client or the listed integrations currently exist. It does not require the previous Python/FastAPI or LiveKit design. The final backend, transport topology, shared-core strategy and offline/LAN behavior remain open for a separate architecture decision.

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
- Keep the session protocol and playback-state semantics compatible across Android and iOS.
- Treat output timestamps as platform clock observations that require validation; do not equate an API timestamp with acoustic arrival at the listener.
- Keep audio decoding, buffering, output and scheduling separate enough to measure each stage independently.
- Cache supported audio files locally where appropriate, with explicit storage limits and cleanup behavior.
- Use QR codes for session invitations or pairing, with a reviewed token lifetime and join-authorization flow.

## Decisions still required

1. Whether Android and iOS both support Host and Speaker roles, or whether role capabilities differ by platform.
2. Whether the core timing/protocol logic is shared (and by what mechanism) or independently implemented against common specifications and test vectors.
3. The LAN/cloud connectivity model and whether the product must operate without internet access.
4. Supported codecs, sample rates, channel layouts, cache limits and file-size limits.
5. Minimum Android/iOS versions and background-playback behavior.
6. Pairing security, session-token handling, reconnect behavior and protocol versioning.
7. Physical-device acceptance criteria for clock stability, underruns, drift, acoustic skew, battery use and thermal behavior.

## Validation gate

Do not claim synchronized playback from successful builds, network connections or successful QR joins alone. Validate on physical Android and iOS devices using repeatable multi-device recordings and report measured acoustic skew, dropout/underrun rate, long-run drift, resource use and reconnect behavior.

## Relationship to current implementation

This document records a future idea only. It does not change the current Browser Studio engine, deployed services, Android source, existing ADRs or release status. Promote this proposal to an implementation plan only after the open decisions above are reviewed and recorded in new or amended ADRs.
