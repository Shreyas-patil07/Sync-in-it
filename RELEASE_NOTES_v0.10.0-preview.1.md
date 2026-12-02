> **RETIRED LEGACY ANDROID RELEASE NOTE — 2 December 2026.** This note describes the retired Python/FastAPI + LiveKit Android stream. Any APK from this release is a historical artifact and is not supported by the current product. The active product is [Browser Studio](docs/Browser_Studio.md); the next planned client stream is [native Android and iOS](docs/future/Native_Android_iOS_Apps.md).

# Sync In It Android v0.10.0-preview.1 — Indexed Audio Synchronization Preview

**Release channel:** Engineering preview / installable test build — not a stable release  
**Version:** `0.10.0-preview.1`  
**Android package:** `com.syncinit.app.debug`  
**Purpose:** Validate indexed cloud PCM delivery and scheduled multi-phone playout on physical Android devices.

## Included

- **First-ready startup:** the Host schedules playback as soon as the first connected Speaker reports READY. Other joined Speakers do not block the initial start.
- **Source-indexed PCM:** every 20 ms, 48 kHz stereo PCM16 packet carries its source sample index.
- **LiveKit data-channel transport:** Speakers receive indexed PCM; the LiveKit audio track is retained as a subscription/readiness signal.
- **Bounded sample-indexed buffering:** Android drops stale and duplicate frames, writes only contiguous source samples to AudioTrack, and bounds pre-schedule buffering.
- **Late-Speaker scheduling:** a Speaker joining during playback is anchored to the current source timeline, including Host stream startup delay.
- **Clock synchronization:** paired four-timestamp NTP probes reject inconsistent network-delay pairs and select low-RTT measurements.
- **Output-route calibration:** Android probes AudioTrack timestamps using muted silence and applies the measured presentation delay to the local playback trigger. Unsupported routes use a safe uncompensated fallback.
- **Drift correction:** queue-depth-based playback-rate correction reduces long-run buffer drift.

## Transport cost

Each 20 ms packet contains 3,840 bytes of PCM plus a 16-byte header, approximately **1.54 Mbit/s per Speaker before transport overhead**. This is a correctness-first implementation that prioritizes source-sample identity over bandwidth efficiency. Test network load as Speaker count increases.

## Test procedure

1. Install this exact preview on the Host and every Speaker.
2. Use the same persistent preview signing certificate and package ID on all devices.
3. Start with the diagnostic tone, then test a local audio file.
4. Start one Speaker first; join another after playback begins to test late joining.
5. Record two phones together using a third device. Measure initial start skew, late-join skew, and drift after 60 seconds and 10 minutes.
6. Repeat with different output routes and under Wi-Fi congestion.

## Validation status and limitations

- Backend API tests and Android unit/debug build are run by the release workflow for this source.
- A successful build verifies compilation and APK signature, not real LiveKit delivery, audible output or acoustic synchronization.
- No physical multi-phone acoustic measurements have yet established startup skew, late-join skew, long-run drift or route-latency accuracy.
- AudioTimestamp availability and accuracy vary by Android device and output route. Calibration is not a guarantee of acoustic alignment.
- Reliable raw PCM over LiveKit's data channel is bandwidth-heavy and must be tested under real congestion and packet loss.
- Reconnection after playback starts may degrade the affected Speaker; seamless recovery is not guaranteed.
- Backend session persistence and multi-instance coordination remain separate operational limitations.

## Installation and signing

This preview uses the persistent preview signing key and package ID `com.syncinit.app.debug`. It should update an existing preview only if its signing certificate matches. Do not uninstall an existing preview unless a package/signature change is intended.

## Stable-release decision

**This is not a stable release.** Do not claim an acoustic-skew guarantee or BeatSync-level performance until physical multi-device tests demonstrate it. Stable release still requires completed CI on the exact release commit, real Render/LiveKit integration evidence, acoustic measurements, production signing and explicit sign-off.
