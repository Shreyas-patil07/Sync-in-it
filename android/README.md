# Legacy Android prototype — retired

**Status:** Retired. This Android application is not part of the current product, deployment, CI or release stream.

The app in this directory is the previous Kotlin Android client built around the Python/FastAPI session backend and LiveKit Cloud media delivery. That backend has been removed from the active Render deployment. The primary Render service now runs the Node.js Browser Studio room server and does not provide the old Android API routes.

**Do not build, publish, deploy or install new releases from this project.** Previously published APKs are historical artifacts and are not supported by the current product architecture.

## Current product and next stream

- **Current:** [Browser Studio](../docs/Browser_Studio.md) — React/TypeScript frontend with the Node.js BeatSync room service.
- **Next:** [Native Android and iOS apps](../docs/future/Native_Android_iOS_Apps.md) — a fresh native implementation using Kotlin/Jetpack Compose and Swift/SwiftUI with native audio APIs.

The old Android source is retained temporarily as a reference for UI, audio-source handling and diagnostics. It is not the base architecture for the next native apps. The new mobile protocol, backend contract and role model must be decided first.
