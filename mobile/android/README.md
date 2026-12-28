# Sync In It — Native Android

> Temporary migration build: uses the secondary Render room server. The original production branch remains unchanged.

**Status:** Native Android audio client with background playback and room chat.  
**Package:** com.syncinit.mobile  
**Minimum Android:** API 26  
**UI:** Kotlin + Jetpack Compose, Geist  
**Signaling:** OkHttp WebSocket, Native Protocol v1  
**Playback:** AndroidX Media3 ExoPlayer in a foreground service

The Android app shares the official Sync In It website logo, Geist typography and brand palette. It supports persistent Light and Dark appearance modes with an animated, draggable theme switch in the header. User screens focus on room setup, shared audio, playback and chat. Protocol IDs, clock measurements and transport diagnostics are internal.

## User features

- Connect to the Native Protocol v1 room service.
- Create a Host room or join with an eight-character code.
- Copy the room code.
- Select a local audio file and upload it as Host.
- Search Internet Archive's catalogue as Host through Jam Track, review source/licence metadata, prepare eligible audio locally and upload it through the same room endpoint.
- Download and prepare the shared file as a Speaker.
- Coordinate play and pause from the Host.
- Open a compact room-chat bottom sheet with recent messages and lazy message rendering.
- Keep the room session in a media foreground service while the app is backgrounded.
- Open Android app settings for background/battery policy.

## Background behavior

- The media foreground service owns the room WebSocket, ExoPlayer, scheduled playback and room state.
- Media3 WAKE_MODE_LOCAL is used while playback is active/buffering.
- The WebSocket sends a ping every 20 seconds.
- Android 13+ notification permission is requested before connection.
- Android does not guarantee that an app can never be force-stopped or killed by device/OEM policy. Native v1 does not yet provide session resume credentials.

## Brand assets and licenses

- The app uses the official website image at frontend/public/images/sync_in_it.png.
- Geist Sans and Geist Mono static fonts are bundled from the official Vercel Geist repository under SIL Open Font License 1.1. The license is at third_party/GEIST_OFL.txt.
- Brand logo and product naming remain Sync In It project assets; see ADR-017.

## Build

Use Gradle 8.13 with JDK 17:

    gradle lintRelease testDebugUnitTest assembleDebug

The APK is produced at app/build/outputs/apk/debug/app-debug.apk.

The signaling URL defaults to wss://sync-in-it-temp.onrender.com/signal/native/v1. Override it with:

    gradle -PsyncInItSignalingUrl=wss://your-host/signal/native/v1 assembleDebug

The media base URL defaults to https://sync-in-it-temp.onrender.com. Override it with:

    gradle -PsyncInItMediaBaseUrl=https://your-host assembleDebug

## Architecture

- protocol/NativeProtocol.kt — wire messages, chat payloads and event parsing.
- network/NativeSignalingClient.kt — WebSocket lifecycle, ping, clock probes and room messages.
- service/NativePlaybackService.kt — foreground session, audio player, schedule, notifications and room chat.
- media/MediaTransferClient.kt — bounded HTTP upload/download and app-local cache.
- Jam Track — catalogue search, licence filtering, temporary audio preparation and cache integrity; room authentication remains in Sync In It.
- ui/SyncInItViewModel.kt — binds to the long-lived service.
- ui/SyncInItApp.kt — branded Compose UI and room-chat bottom sheet.

No Python, FastAPI or LiveKit dependency exists in the active native app.
