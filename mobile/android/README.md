# Sync In It — Native Android

**Status:** Native Android audio vertical slice with background media service.  
**Package:** com.syncinit.mobile  
**Minimum Android:** API 26  
**UI:** Kotlin + Jetpack Compose  
**Signaling:** OkHttp WebSocket, Native Protocol v1  
**Playback:** AndroidX Media3 ExoPlayer in a foreground service

This is a fresh native client, separate from the retired prototype in /android. It has no Python, FastAPI or LiveKit dependency.

## Implemented

- Native WebSocket connection to /signal/native/v1 and protocol v1 negotiation.
- Host room creation, Speaker room joining and room leave.
- System audio document picker; no broad storage permission.
- Host upload to POST /upload/{roomCode} using the room Host token.
- Speaker download from the server-provided track URL into the app cache.
- Local audio decoding/output through Media3 ExoPlayer and Android's platform audio stack.
- Readiness is reported only after the local player reaches STATE_READY.
- Eight NTP-style clock probes, lowest-RTT sample selection and server clock quality reporting.
- Host play/pause requests and local execution of schedule-play/schedule-pause events.
- A started media foreground service owns the WebSocket, ExoPlayer, scheduled commands and room state independently of the Activity.
- An ongoing notification while the service is active, plus a notification action to end the session.
- Media3 WAKE_MODE_LOCAL during playback and a 20-second WebSocket ping interval.
- Android 13+ notification permission request and app battery-settings shortcut.
- Unit tests for protocol parsing and clock-offset calculations.

## Background behavior and limits

- Dismissing the app from Recents does not stop the explicitly started room service.
- ExoPlayer acquires its local playback wake lock while playing/buffering with playWhenReady. The lock is not held while paused.
- Android 13+ notification permission is requested before connection. A foreground service can technically start without it, but its notification may be hidden from the notification drawer when denied.
- In App info, users can set Battery usage to Unrestricted. Xiaomi/Redmi builds may also require Autostart and Battery saver > No restrictions; vendor menu names vary.
- Android does not provide a permission that guarantees an app can never be stopped. Force-stop, OEM task killers, process death, network loss and service/backend restarts can still interrupt a room.
- Native Protocol v1 has no resumable session credentials. After process death or lost room connection, users must reopen and reconnect; an active Host room may be lost when its Host connection disappears.
- The room service keeps room metadata and uploaded media in process memory. A Render restart/deploy clears active rooms and files.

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
- network/NativeSignalingClient.kt: WebSocket lifecycle, 20-second ping, clock probes, readiness and playback requests.
- network/ServerClockEstimator.kt: four-timestamp round-trip and clock-offset estimate.
- media/MediaTransferClient.kt: bounded HTTP upload/download and app-local cache.
- service/NativePlaybackService.kt: foreground service owning session, networking, player, scheduler and notification.
- ui/SyncInItViewModel.kt: binds to the long-lived service; destroying the Activity does not release the room player.
- ui/SyncInItApp.kt: Compose interface, notification permission and battery-settings entry point.

Network transfer runs off the UI thread. Media3 owns local decoding and output; no network or file I/O runs in an audio callback.
