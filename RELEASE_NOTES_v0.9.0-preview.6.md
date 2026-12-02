> **RETIRED LEGACY ANDROID RELEASE NOTE — 2 December 2026.** This note describes the retired Python/FastAPI + LiveKit Android stream. Any APK from this release is a historical artifact and is not supported by the current product. The active product is [Browser Studio](docs/Browser_Studio.md); the next planned client stream is [native Android and iOS](docs/future/Native_Android_iOS_Apps.md).

# Sync In It Android v0.9.0-preview.6 — Indexed Audio Synchronization Preview

**Release channel:** Engineering preview / installable test build — not a stable release  
**Android package:** `com.syncinit.app.debug`  
**Source branch:** `feat/indexed-pcm-timeline`  
**Purpose:** Validate indexed cloud PCM delivery and scheduled multi-phone playout on physical Android devices.

## Included in this preview

- First-ready startup: the Host schedules playback as soon as the first connected Speaker reports READY. Other joined Speakers no longer block the initial start.
- Source-indexed PCM: every 20 ms, 48 kHz stereo PCM16 packet carries its source sample index.
- LiveKit reliable data-channel transport: Speakers receive indexed PCM and use the LiveKit audio track only as a subscription/readiness signal.
- Bounded sample-indexed buffering: Android discards stale/duplicate frames and writes only contiguous source samples to AudioTrack. Pre-schedule buffering is bounded to avoid filling a non-playing AudioTrack indefinitely.
- Late-Speaker scheduling: a Speaker joining during playback is scheduled against the current source timeline, including the Host stream startup delay.
- Clock synchronization: paired four-timestamp NTP probes reject inconsistent network-delay pairs and select the lower-RTT samples.
- Output-route calibration: Android probes AudioTrack timestamps using muted silence and applies the estimated presentation delay to the local playback trigger. Devices without a usable timestamp fall back to uncompensated timing.
- Queue-depth playback-rate correction to reduce steady-state drift.

## Important transport cost

Each PCM packet contains 3,840 bytes of audio plus a 16-byte header, sent 50 times per second. That is approximately **1.54 Mbit/s per Speaker before transport overhead**, with additional sender egress as the number of Speakers increases.

This preview prioritizes exact source-sample identity and late-join correctness over bandwidth efficiency. Packet loss, congestion and higher device counts still need measurement.

## Installation and matching devices

1. Install this exact preview on the Host and every Speaker used in a test session.
2. Use the same preview signing certificate and package ID on every device.
3. Start with the diagnostic tone, then test a local audio file.
4. For late-join validation, start one Speaker first and join another after playback has begun.

The preview build uses the persistent preview signing key and package ID `com.syncinit.app.debug`, so it should update an existing preview installation only when the signing key matches. Do not uninstall an existing preview unless a package/signature change is intended.

## Validation status and limitations

- The backend API suite previously passed on Python 3.11, 3.12 and 3.13 on the preceding code revision. This release workflow reruns backend tests on Python 3.13 and Android debug unit tests/build on the release source.
- A successful build verifies compilation and artifact signature only. It does not prove real LiveKit delivery, audible output or acoustic synchronization.
- No physical multi-phone acoustic measurements have yet established startup skew, late-join skew, long-run drift or route-latency accuracy.
- AudioTimestamp availability and accuracy vary by Android device and output route. The calibration fallback is not a guarantee of route compensation.
- Reliable raw PCM over the LiveKit data channel is bandwidth-heavy and must be tested under real network congestion and packet loss.
- Reconnection after playback has started currently degrades the affected Speaker rather than guaranteeing seamless recovery.
- Render session persistence and multi-instance coordination remain separate backend operational limitations.

**Do not treat this as a stable release or advertise a specific acoustic-skew guarantee.** Capture synchronized recordings from at least two physical phones and measure initial skew, late-join skew and drift over 60 seconds and 10 minutes before making that claim.

## Stable-release decision

**v0.9.0 remains NO-GO for stable publication.** The preview is for engineering validation only. Stable publication still requires completed Android/backend CI on the exact release commit, real Render/LiveKit integration evidence, multi-device physical measurements, production signing and explicit release sign-off.
