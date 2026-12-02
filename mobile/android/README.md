# Sync In It — Native Android

**Status:** Initial Android client foundation.  
**Package:** com.syncinit.mobile  
**Minimum Android:** API 26  
**UI:** Kotlin + Jetpack Compose  
**Signaling:** OkHttp WebSocket, Native Protocol v1

This is a fresh native client, separate from the retired prototype in /android. It has no Python, FastAPI or LiveKit dependency.

## Current milestone

Implemented:
- Native WebSocket connection to /signal/native/v1.
- Protocol v1 hello negotiation and required-capability validation.
- Host room creation and Speaker room joining.
- Room leave and basic connection/error state.
- Protocol message parsing and unit tests.

Not implemented yet:
- Audio file picker, upload/download and local cache.
- Audio decoding or Oboe output.
- Clock estimation and mapping to the audio hardware clock.
- Scheduled native playback, reconnect/resume credentials or iOS client.
- QR invitations.

## Build

Open this directory as a standalone Gradle project in Android Studio, or use Gradle 8.13 with JDK 17:

    gradle testDebugUnitTest assembleDebug

The APK is produced at app/build/outputs/apk/debug/app-debug.apk.

The signaling URL defaults to wss://sync-in-it.onrender.com/signal/native/v1. Override it for local testing with:

    gradle -PsyncInItSignalingUrl=wss://your-host/signal/native/v1 assembleDebug

The native endpoint routes clients by requiring the WebSocket upgrade to omit Origin. This is not authentication. Do not use the client-supplied platform string as proof of app identity. Room access currently relies on the room code and Host upload token.

## Architecture

- protocol/NativeProtocol.kt: v1 message construction and event parsing.
- network/NativeSignalingClient.kt: WebSocket lifecycle, handshake and room commands.
- ui/SyncInItViewModel.kt: app/session state and event handling.
- ui/SyncInItApp.kt: Compose UI.

The audio engine will be a separate layer. Network callbacks, JSON parsing, file I/O and decoding must never run on the real-time audio callback.
