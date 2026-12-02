# Sync In It — Native Android

**Status:** Android audio vertical slice in active development.  
**Package:** com.syncinit.mobile  
**Minimum Android:** API 26  
**UI:** Kotlin + Jetpack Compose  
**Signaling:** OkHttp WebSocket, Native Protocol v1  
**Playback:** AndroidX Media3 ExoPlayer

This is a fresh native client, separate from the retired prototype in /android. It has no Python, FastAPI or LiveKit dependency.

## Implemented

- Native WebSocket connection to /signal/native/v1 and protocol v1 negotiation.
- Host room creation, Speaker room joining and room leave.
- System audio document picker; no broad storage permission.
- Host upload to POST /upload/{roomCode} using the room Host token.
- Speaker download from the server-provided track URL into the app cache.
- Local audio decoding/output through Media3 ExoPlayer and Android's platform audio stack.
- Readiness is reported only after the local player reaches STATE_READY.
- Eight NTP-style probes, lowest-RTT sample selection and server clock quality reporting.
- Host play/pause requests and local execution of schedule-play/schedule-pause events.
- Unit tests for protocol parsing and clock-offset calculations.

## Current limitations

- The current vertical slice is intended for one active shared track per room; full queue selection, seek and track replacement controls are not complete.
- Playback scheduling currently triggers ExoPlayer against an estimated server-to-device wall-clock mapping. It is not a hardware presentation-time guarantee or evidence of acoustic synchronization.
- Keep tests foregrounded with the screen awake. A media foreground service, lock-screen controls, robust reconnect/resume, QR invitations and iOS are not implemented.
- The room service keeps room metadata and uploaded audio in process memory. A Render restart/deploy clears active rooms and uploaded tracks.
- Host upload limit is 40 MiB per encoded audio track; server room storage is limited to 140 MiB.

## Build

Open this directory as a standalone Gradle project in Android Studio, or use Gradle 8.13 with JDK 17:

    gradle testDebugUnitTest assembleDebug

The APK is produced at app/build/outputs/apk/debug/app-debug.apk.

The signaling URL defaults to wss://sync-in-it.onrender.com/signal/native/v1. Override it for local testing with:

    gradle -PsyncInItSignalingUrl=wss://your-host/signal/native/v1 assembleDebug

The media base URL defaults to https://sync-in-it.onrender.com. Override it for local testing with:

    gradle -PsyncInItMediaBaseUrl=https://your-host assembleDebug

The native endpoint routes clients by requiring the WebSocket upgrade to omit Origin. This is not authentication. Do not use the client-supplied platform string as proof of app identity. Room access currently relies on the room code and Host upload token.

## Architecture

- protocol/NativeProtocol.kt: v1 message construction and event parsing.
- network/NativeSignalingClient.kt: WebSocket lifecycle, clock probes, readiness and playback requests.
- network/ServerClockEstimator.kt: four-timestamp round-trip and clock-offset estimate.
- media/MediaTransferClient.kt: bounded HTTP upload/download and app-local cache.
- ui/SyncInItViewModel.kt: session, media, readiness and playback state.
- ui/SyncInItApp.kt: Compose interface and system audio picker.

Network transfer runs off the UI thread. Media3 owns local decoding and output; no network or file I/O runs in an audio callback.
