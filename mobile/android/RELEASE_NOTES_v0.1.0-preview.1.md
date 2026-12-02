# Sync In It Native Android 0.1.0-preview.1

**Pre-release.** Early Android-native connection and room-lifecycle preview. This is not a stable release.

## Included
- Native WebSocket connection to `/signal/native/v1`.
- Native Protocol v1 hello negotiation and required-capability validation.
- Create a room as Host.
- Join a room as Speaker.
- Leave a room.
- Basic connection state and error reporting.

## Not included
- Audio file selection, upload, download or local cache.
- Audio decoding or Oboe output.
- Clock estimation or audio-clock mapping.
- Scheduled playback or synchronized audio.
- QR invitations, reconnect/resume credentials or iOS support.

## Compatibility and validation
- Android 8.0 (API 26) or newer.
- Debug APK; not signed with a production release key.
- GitHub Actions runs Android unit tests and assembles the APK.
- No physical-device audio synchronization results are claimed.

This preview validates native networking and room lifecycle only. Do not use it to assess audio synchronization. The server's no-Origin routing rule is not app authentication; room security remains limited by the current v1 room-code and Host-token model.
