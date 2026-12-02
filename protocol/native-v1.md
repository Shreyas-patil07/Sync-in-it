# Native WebSocket Protocol v1

**Status:** Initial contract for Android and iOS implementation  
**Transport:** WebSocket + HTTP media transfer  
**WebSocket endpoint:** `wss://sync-in-it.onrender.com/signal/native/v1`  
**Protocol version:** `1`

This contract describes the native entry point currently implemented by `browser-signaling/server.mjs`. It deliberately covers the first Host/Speaker playback slice. Optional room controls are outside the initial mobile milestone.

## 1. Transport and connection

- Connect using TLS WebSocket to `/signal/native/v1`.
- Native connections must omit the browser `Origin` header. The server rejects requests to this path that include an Origin.
- The browser client continues to connect to `/signal`; its exact allow-listed Origin validation is unchanged.
- Messages are UTF-8 JSON objects with a string `type`.
- The current server WebSocket message limit is 32 KiB.
- The server assigns a `peerId` when the WebSocket is accepted. Native clients receive it in `hello-ack`.
- A native connection must complete the hello exchange before sending any room command.

**Security warning:** absence of an Origin header is transport routing, not client authentication. A non-browser client can omit Origin. The hello platform and appVersion are client-supplied metadata and are not proof of an official app. Room codes are join secrets; the Host upload token authorizes uploads. Do not treat protocol negotiation as authentication.

## 2. Hello negotiation

Client request:

```json
{
  "type": "hello",
  "requestId": "hello-1",
  "protocolVersion": 1,
  "platform": "android",
  "appVersion": "0.1.0"
}
```

- `protocolVersion` must equal integer `1`.
- `platform` must be `android` or `ios`.
- `appVersion` must be a non-empty string.
- `requestId` is optional, but clients should supply one.

Successful response:

```json
{
  "type": "hello-ack",
  "requestId": "hello-1",
  "protocolVersion": 1,
  "platform": "android",
  "peerId": "server-generated-uuid",
  "serverTime": 1796220000000,
  "capabilities": [
    "rooms",
    "shared-audio",
    "scheduled-playback",
    "ntp-clock",
    "chat"
  ],
  "limits": {
    "maxSpeakers": 8,
    "maxTrackBytes": 41943040,
    "maxRoomBytes": 146800640,
    "maxMessageBytes": 32768
  }
}
```

An unsupported version, platform or empty appVersion produces `error` with code `protocol_version_unsupported` and closes the connection with WebSocket code 1002. Any non-hello message before negotiation produces `hello_required`. A second hello after success produces `already_negotiated`.

Clients must check the negotiated protocol version and required capabilities. They must fail closed if a required capability is absent; they must not silently assume support.

## 3. Request correlation and errors

- Requests may include a caller-generated string `requestId`.
- Responses that acknowledge a request echo its `requestId`.
- Unsolicited room events do not necessarily contain a requestId.
- Error envelope:

```json
{
  "type": "error",
  "code": "room_not_found",
  "message": "That room code is invalid or the Host is offline.",
  "requestId": "join-1"
}
```

Clients should branch on `code`, not localized or mutable message text. Unknown event types should be ignored safely; unknown request types should be surfaced as unsupported.

## 4. Room lifecycle

### Create room (Host)

Request:

```json
{ "type": "create-room", "requestId": "create-1", "username": "Host" }
```

Response:

```json
{
  "type": "room-created",
  "requestId": "create-1",
  "hostToken": "opaque-secret",
  "peerId": "server-generated-uuid",
  "snapshot": {
    "roomCode": "ABCDEFG2",
    "hostPeerId": "server-generated-uuid",
    "tracks": [],
    "playback": {
      "status": "paused",
      "trackId": null,
      "trackPositionSeconds": 0,
      "serverTimeToExecute": 1796220000000
    },
    "permissions": "host",
    "globalVolume": 1,
    "lowPassFrequency": 20000,
    "metronome": { "enabled": false, "bpm": 120, "startAt": null },
    "spatialEnabled": false,
    "listenerPosition": { "x": 50, "y": 50 },
    "peers": [],
    "chat": [],
    "serverTime": 1796220000000
  }
}
```

The real snapshot includes the Host in `peers`. The room code is eight characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`. The Host token is a 48-character hex secret; keep it in secure app storage and never log or expose it to Speakers.

### Join room (Speaker)

Request:

```json
{ "type": "join-room", "requestId": "join-1", "roomCode": "ABCDEFG2", "username": "Speaker" }
```

Success response is `room-joined` with `requestId`, `peerId` and the same room snapshot shape. The Host receives `peer-joined`; room members receive `peers-updated`.

Current capacity is one Host plus up to eight Speakers. Join attempts are rate-limited. Invalid or unavailable room codes return `room_not_found`; a full room returns `room_full`.

### Leave

Send `{ "type": "leave-room", "requestId": "leave-1" }`. The sender receives `left-room`. When the Host leaves, the room closes and Speakers receive `room-closed` with reason `host-left`.

## 5. Audio transfer

Audio is transferred as an encoded file; the server does not relay decoded PCM.

### Host upload

- HTTP: `POST /upload/{roomCode}`
- Header: `Authorization: Bearer {hostToken}`
- Header: `Content-Type: audio/*`
- Optional header: `X-File-Name` (URL-encoded UTF-8 filename)
- Maximum encoded file size: 40 MiB per track.
- Maximum stored audio per room: 140 MiB.

Success is HTTP 201 with `{ "track": track }`. Track fields are `id`, `name`, `url`, `contentType`, `size`, and `addedAt`. The room receives `track-added`.

### Speaker download

- HTTP GET the `track.url` supplied by the server.
- Download the complete encoded file, validate its size and content type, then decode locally.
- Do not send `track-ready` merely because the download completed.

A client sends `{ "type": "track-ready", "trackId": "..." }` only after the file is decoded and its output pipeline is prepared to begin at the requested position. The server broadcasts `track-readiness` with the current peer list. Playback is rejected with `track_not_ready` until every connected room member has marked that track ready.

## 6. Clock synchronization

Client sends:

```json
{ "type": "ntp-probe", "requestId": "clock-1", "t0": 1796220000000 }
```

Server responds:

```json
{
  "type": "ntp-response",
  "requestId": "clock-1",
  "t0": 1796220000000,
  "t1": 1796220000004,
  "t2": 1796220000005
}
```

The client records its receive time as `t3`. Use the standard four-timestamp estimate:

- RTT = (t3 - t0) - (t2 - t1)
- server-minus-client offset = ((t1 - t0) + (t2 - t3)) / 2

Send `ntp-quality` with `rttMs` and `offsetMs` after selecting a stable estimate. The server currently accepts finite RTT values from 0 through 500 ms. Collect multiple samples and prefer low-RTT samples; do not rely on a single probe.

The server schedules actions using Unix epoch milliseconds. Native audio APIs generally schedule against a monotonic or audio-host clock. Each client must continuously maintain and validate a mapping between the estimated server clock and its audio scheduling clock. Do not pass server epoch milliseconds directly to Oboe or AVAudioTime.

## 7. Scheduled playback

Host sends:

```json
{
  "type": "play-request",
  "requestId": "play-1",
  "trackId": "track-uuid",
  "trackPositionSeconds": 0
}
```

If every connected member is ready, the server broadcasts `schedule-play` to all room members and responds to the Host with `play-scheduled`. Both contain `actionId`, `trackId`, `trackPositionSeconds`, and `serverTimeToExecute`; the Host response also echoes `requestId`. The execution timestamp is Unix epoch milliseconds. The server chooses a future target based on observed peer RTT, with a current minimum lead of 400 ms and maximum of 3000 ms.

Host sends `pause-request` with a requestId. Members receive `schedule-pause`; Host receives `pause-scheduled`. The event contains `actionId`, `trackId`, `trackPositionSeconds`, and `serverTimeToExecute`.

The first native milestone must implement play and pause only. Seek, queue changes, metronome, chat and spatial controls are not required for the initial playback acceptance test.

## 8. Reconnection and lifecycle limitations

- Peer identity is tied to the WebSocket connection. Reconnecting creates a new peer identity.
- There is no resume token or room-member session recovery in v1.
- Room state and audio objects are process-local memory. Server restart, redeploy or process loss destroys active rooms and uploaded tracks.
- Clients must treat unexpected disconnect as session loss, clear stale readiness state, and require an explicit rejoin. Do not claim durable sessions.
- A Host disconnect closes the room.

## 9. Required client state machine

Minimum state progression:

1. `DISCONNECTED`
2. `CONNECTING`
3. `NEGOTIATING` — send hello and await hello-ack.
4. `IDLE` — negotiated, not in a room.
5. `HOSTING` or `JOINED` — room lifecycle complete.
6. `DOWNLOADING` / `DECODING` / `PREPARED` — Speaker media pipeline.
7. `READY` — report track-ready after decoder and output preparation.
8. `SCHEDULED` — retain pending action and execute against mapped audio clock.
9. `PLAYING` / `PAUSED`.
10. `DISCONNECTED` on transport loss; invalidate room and readiness state.

All network, file I/O and decoding work must stay off the real-time audio callback. Audio callbacks must not allocate, block, log synchronously or perform network operations.

## 10. Acceptance gate for native v1

- Android Host + Android Speaker: create/join, upload/download one supported file, decode, readiness, clock probes, scheduled play/pause.
- Android Host + iOS Speaker and iOS Host + Android Speaker: same contract and test vectors.
- Record physical-device acoustic skew and long-run drift; a successful handshake or matching schedule timestamp is not proof of acoustic synchronization.
- Measure underruns, reconnect behavior, CPU, battery and thermal behavior under a defined playback workload.
- Keep the browser `/signal` behavior and Lite user experience unchanged.
