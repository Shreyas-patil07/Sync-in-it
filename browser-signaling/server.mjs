// SPDX-License-Identifier: Apache-2.0
import { createServer } from 'node:http';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT ?? 8787);
const HOST = '0.0.0.0';
const MAX_SPEAKERS = 8;
const MAX_MESSAGE_BYTES = 32 * 1024;
const MAX_TRACK_BYTES = 40 * 1024 * 1024;
const MAX_ROOM_BYTES = 140 * 1024 * 1024;
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PUBLIC_URL = (process.env.PUBLIC_URL ?? 'https://sync-in-it.onrender.com').replace(/\/+$/, '');
const ALLOWED_ORIGINS = new Set((process.env.ALLOWED_ORIGINS ?? '')
  .split(',').map((value) => value.trim()).filter(Boolean));
const rooms = new Map();
const clients = new Map();
const audioObjects = new Map();
const joinAttempts = new Map();
const chatAttempts = new Map();

function allowedOrigin(origin) {
  if (ALLOWED_ORIGINS.size > 0) return ALLOWED_ORIGINS.has(origin ?? '');
  if (process.env.NODE_ENV === 'production') return false;
  try {
    const host = new URL(origin ?? '').hostname;
    return host === 'localhost' || host === '127.0.0.1' ||
      /^10\./.test(host) || /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host);
  } catch { return false; }
}

function corsHeaders(origin) {
  const permitted = allowedOrigin(origin);
  return {
    'access-control-allow-origin': permitted ? origin : 'null',
    'access-control-allow-methods': 'GET,HEAD,POST,OPTIONS',
    'access-control-allow-headers': 'content-type,authorization,x-file-name',
    'access-control-max-age': '600',
    vary: 'Origin',
  };
}

function json(response, status, value, origin) {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...corsHeaders(origin),
  });
  response.end(JSON.stringify(value));
}

function send(socket, value) {
  if (socket.readyState !== WebSocket.OPEN) return false;
  socket.send(JSON.stringify(value));
  return true;
}

function sendError(socket, code, message, requestId) {
  send(socket, { type: 'error', code, message, requestId });
}

function makeRoomCode() {
  let code = '';
  for (let index = 0; index < 8; index += 1) code += ROOM_ALPHABET[randomInt(ROOM_ALPHABET.length)];
  return code;
}

function roomMembers(room) {
  return Array.from(room.members).filter((socket) => clients.has(socket));
}

function roomPeers(room) {
  return roomMembers(room).map((socket) => {
    const client = clients.get(socket);
    return {
      peerId: client.peerId,
      username: client.username,
      role: client.role,
      readyTrackIds: Array.from(client.loadedTracks),
      rttMs: client.rttMs,
      offsetMs: client.offsetMs,
      position: client.position,
      nudgeMs: client.nudgeMs,
      connectedAt: client.connectedAt,
    };
  });
}

function snapshot(room) {
  return {
    roomCode: room.code,
    hostPeerId: clients.get(room.host)?.peerId ?? null,
    tracks: room.tracks,
    playback: room.playback,
    permissions: room.permissions,
    globalVolume: room.globalVolume,
    lowPassFrequency: room.lowPassFrequency,
    metronome: room.metronome,
    spatialEnabled: room.spatialEnabled,
    listenerPosition: room.listenerPosition,
    peers: roomPeers(room),
    chat: room.chat.slice(-80),
    serverTime: Date.now(),
  };
}

function broadcast(room, message, exclude = null) {
  for (const socket of roomMembers(room)) {
    if (socket !== exclude) send(socket, message);
  }
}

function broadcastPeers(room) {
  broadcast(room, { type: 'peers-updated', peers: roomPeers(room) });
}

function getRoomFor(client) {
  if (!client?.roomCode) return null;
  return rooms.get(client.roomCode) ?? null;
}

function isHost(client, room) {
  return Boolean(client && room && client.role === 'host' && room.host === client.socket);
}

function canMutate(client, room) {
  return isHost(client, room) || room?.permissions === 'everyone';
}

function requireRoom(socket) {
  const client = clients.get(socket);
  const room = getRoomFor(client);
  if (!client || !room || !client.role) {
    sendError(socket, 'not_in_room', 'Join a room before using room controls.');
    return null;
  }
  return { client, room };
}

function requireMutation(socket) {
  const result = requireRoom(socket);
  if (!result) return null;
  if (!canMutate(result.client, result.room)) {
    sendError(socket, 'permission_denied', 'Only the Host can control playback in this room.');
    return null;
  }
  return result;
}

function requireHost(socket, requestId) {
  const result = requireRoom(socket);
  if (!result) return null;
  if (!isHost(result.client, result.room)) {
    sendError(socket, 'permission_denied', 'Only the Host can control playback in this room.', requestId);
    return null;
  }
  return result;
}

function takeAttempt(map, key, limit, windowMs) {
  const now = Date.now();
  const recent = (map.get(key) ?? []).filter((timestamp) => now - timestamp < windowMs);
  if (recent.length >= limit) {
    map.set(key, recent);
    return false;
  }
  recent.push(now);
  map.set(key, recent);
  return true;
}

function currentTrackPosition(room, at = Date.now()) {
  const playback = room.playback;
  if (!playback) return 0;
  const base = Number(playback.trackPositionSeconds) || 0;
  if (playback.status !== 'playing') return base;
  const elapsed = Math.max(0, at - Number(playback.serverTimeToExecute));
  return base + elapsed / 1000;
}

function scheduleDelay(room) {
  const peers = roomPeers(room);
  const maximumRtt = peers.reduce((maximum, peer) => Math.max(maximum, peer.rttMs || 0), 0);
  return Math.min(3000, Math.max(400, maximumRtt * 1.5 + 200));
}

function schedulePlay(room, socket, trackId, trackPositionSeconds, requestId) {
  const track = room.tracks.find((item) => item.id === trackId);
  if (!track) {
    sendError(socket, 'track_not_found', 'The selected audio source is no longer in this room.', requestId);
    return;
  }

  const missing = roomMembers(room).filter((member) => !clients.get(member).loadedTracks.has(trackId));
  if (missing.length > 0) {
    sendError(socket, 'track_not_ready', 'Waiting for every connected browser to finish decoding this track.', requestId);
    broadcast(room, { type: 'track-readiness', trackId, ready: roomMembers(room).length - missing.length, total: roomMembers(room).length });
    return;
  }

  const target = Date.now() + scheduleDelay(room);
  const position = Math.max(0, Number(trackPositionSeconds) || 0);
  room.playback = {
    status: 'playing',
    trackId,
    trackPositionSeconds: position,
    serverTimeToExecute: target,
  };
  const payload = {
    type: 'schedule-play',
    actionId: randomUUID(),
    trackId,
    trackPositionSeconds: position,
    serverTimeToExecute: target,
    delayMs: target - Date.now(),
  };
  broadcast(room, payload);
  send(socket, { ...payload, type: 'play-scheduled', requestId });
}

function schedulePause(room, socket, requestId) {
  if (!room.playback?.trackId) {
    sendError(socket, 'nothing_playing', 'There is no active track to pause.', requestId);
    return;
  }
  const target = Date.now() + scheduleDelay(room);
  const position = currentTrackPosition(room, target);
  room.playback = {
    status: 'paused',
    trackId: room.playback.trackId,
    trackPositionSeconds: position,
    serverTimeToExecute: target,
  };
  const payload = {
    type: 'schedule-pause',
    actionId: randomUUID(),
    trackId: room.playback.trackId,
    trackPositionSeconds: position,
    serverTimeToExecute: target,
  };
  broadcast(room, payload);
  send(socket, { ...payload, type: 'pause-scheduled', requestId });
}

function createTrack(room, file, contentType, filename) {
  const id = randomUUID();
  const track = {
    id,
    name: filename,
    url: PUBLIC_URL + '/media/' + room.code + '/' + id,
    contentType,
    size: file.length,
    addedAt: Date.now(),
  };
  audioObjects.set(id, { roomCode: room.code, buffer: file, contentType, name: filename });
  room.tracks.push(track);
  return track;
}

function removeRoom(code) {
  const room = rooms.get(code);
  if (!room) return;
  for (const track of room.tracks) audioObjects.delete(track.id);
  for (const socket of roomMembers(room)) {
    const client = clients.get(socket);
    if (client) {
      client.roomCode = null;
      client.role = null;
      client.loadedTracks.clear();
    }
  }
  rooms.delete(code);
}

function leaveRoom(socket, notify = true) {
  const client = clients.get(socket);
  if (!client?.roomCode) return;
  const room = rooms.get(client.roomCode);
  const previousCode = client.roomCode;
  client.roomCode = null;
  client.role = null;
  client.loadedTracks.clear();
  if (!room) return;

  if (room.host === socket) {
    broadcast(room, { type: 'room-closed', roomCode: previousCode, reason: 'host-left' }, socket);
    removeRoom(previousCode);
    return;
  }

  room.members.delete(socket);
  if (notify) {
    broadcast(room, { type: 'peer-left', peerId: client.peerId });
    broadcastPeers(room);
  }
  if (room.members.size === 0) removeRoom(previousCode);
}

async function readLimitedBody(request, maximum) {
  const chunks = [];
  let total = 0;
  for await (const chunk of request) {
    total += chunk.length;
    if (total > maximum) throw Object.assign(new Error('File exceeds the upload size limit.'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, total);
}

async function handleHttp(request, response) {
  const origin = request.headers.origin;
  const url = new URL(request.url ?? '/', 'http://localhost');
  if (request.method === 'OPTIONS') {
    response.writeHead(204, corsHeaders(origin));
    response.end();
    return;
  }

  if ((request.method === 'GET' || request.method === 'HEAD') && url.pathname === '/healthz') {
    json(response, 200, {
      status: 'ok',
      service: 'sync-in-it-beatsync-room',
      activeRooms: rooms.size,
      connectedPeers: clients.size,
      storedAudioBytes: Array.from(audioObjects.values()).reduce((sum, item) => sum + item.buffer.length, 0),
      transport: 'shared-audio-buffer',
    }, origin);
    return;
  }

  if (request.method === 'GET' && url.pathname === '/active-rooms') {
    const result = Array.from(rooms.values())
      .filter((room) => roomMembers(room).length > 0)
      .map((room) => ({
        roomCode: room.code,
        listeners: Math.max(0, roomMembers(room).length - 1),
        trackCount: room.tracks.length,
        playbackStatus: room.playback?.status ?? 'paused',
        createdAt: room.createdAt,
      }))
      .sort((left, right) => right.listeners - left.listeners);
    json(response, 200, { rooms: result }, origin);
    return;
  }

  const mediaMatch = /^\/media\/([A-Z2-9]{8})\/([0-9a-f-]{36})$/i.exec(url.pathname);
  if (request.method === 'GET' && mediaMatch) {
    const roomCode = mediaMatch[1].toUpperCase();
    const audio = audioObjects.get(mediaMatch[2]);
    if (!audio || audio.roomCode !== roomCode || !rooms.has(roomCode)) {
      json(response, 404, { error: 'audio_not_found' }, origin);
      return;
    }
    response.writeHead(200, {
      'content-type': audio.contentType,
      'content-length': audio.buffer.length,
      'cache-control': 'private, max-age=300',
      'accept-ranges': 'bytes',
      ...corsHeaders(origin),
    });
    response.end(audio.buffer);
    return;
  }

  const uploadMatch = /^\/upload\/([A-Z2-9]{8})$/i.exec(url.pathname);
  if (request.method === 'POST' && uploadMatch) {
    const roomCode = uploadMatch[1].toUpperCase();
    const room = rooms.get(roomCode);
    const auth = String(request.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
    if (!room || auth.length < 24 || auth !== room.hostToken) {
      json(response, 403, { error: 'host_authorization_required' }, origin);
      return;
    }
    const contentType = String(request.headers['content-type'] ?? 'application/octet-stream');
    if (!contentType.startsWith('audio/')) {
      json(response, 415, { error: 'audio_content_type_required' }, origin);
      return;
    }
    const used = room.tracks.reduce((sum, track) => sum + track.size, 0);
    const body = await readLimitedBody(request, Math.min(MAX_TRACK_BYTES, MAX_ROOM_BYTES - used));
    if (body.length === 0) {
      json(response, 400, { error: 'empty_audio_file' }, origin);
      return;
    }
    let encodedName = String(request.headers['x-file-name'] ?? 'Audio track');
    try { encodedName = decodeURIComponent(encodedName); } catch { /* retain raw header */ }
    const originalName = encodedName.replace(/[\/\\\u0000-\u001f]/g, '-').trim().slice(0, 140) || 'Audio track';
    const track = createTrack(room, body, contentType, originalName);
    const selectAsInitialTrack = !room.playback?.trackId;
    if (selectAsInitialTrack) {
      room.playback = {
        status: 'paused',
        trackId: track.id,
        trackPositionSeconds: 0,
        serverTimeToExecute: Date.now(),
      };
    }
    broadcast(room, { type: 'track-added', track });
    if (selectAsInitialTrack) broadcast(room, { type: 'track-selected', trackId: track.id });
    json(response, 201, { track }, origin);
    return;
  }

  const musicAddMatch = /^\/music\/add\/([A-Z2-9]{8})$/i.exec(url.pathname);
  if (request.method === 'POST' && musicAddMatch) {
    const roomCode = musicAddMatch[1].toUpperCase();
    const room = rooms.get(roomCode);
    const auth = String(request.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
    if (!room || auth.length < 24 || auth !== room.hostToken) {
      json(response, 403, { error: 'host_authorization_required' }, origin);
      return;
    }
    if (!process.env.PROVIDER_URL) {
      json(response, 503, { error: 'music_provider_not_configured', message: 'Set PROVIDER_URL to enable provider search and streaming.' }, origin);
      return;
    }
    const body = await readLimitedBody(request, 16 * 1024);
    const data = JSON.parse(body.toString('utf8'));
    const trackId = Number(data.trackId);
    if (!Number.isSafeInteger(trackId) || trackId <= 0) {
      json(response, 400, { error: 'invalid_track_id' }, origin);
      return;
    }
    const providerUrl = new URL('/api/track', process.env.PROVIDER_URL);
    providerUrl.searchParams.set('id', String(trackId));
    const providerResponse = await fetch(providerUrl);
    if (!providerResponse.ok) {
      json(response, 502, { error: 'provider_track_failed', message: 'The music provider could not resolve this track.' }, origin);
      return;
    }
    const providerData = await providerResponse.json();
    const streamUrl = providerData?.data?.url ?? providerData?.url;
    if (typeof streamUrl !== 'string') {
      json(response, 502, { error: 'provider_stream_missing' }, origin);
      return;
    }
    const audioResponse = await fetch(streamUrl);
    if (!audioResponse.ok) {
      json(response, 502, { error: 'provider_download_failed' }, origin);
      return;
    }
    const audio = Buffer.from(await audioResponse.arrayBuffer());
    const used = room.tracks.reduce((sum, track) => sum + track.size, 0);
    if (!audio.length || audio.length > MAX_TRACK_BYTES || used + audio.length > MAX_ROOM_BYTES) {
      json(response, 413, { error: 'provider_audio_size_invalid' }, origin);
      return;
    }
    const contentType = audioResponse.headers.get('content-type')?.split(';')[0] || 'audio/mpeg';
    const name = String(data.trackName ?? ('Track ' + trackId)).slice(0, 140);
    const track = createTrack(room, audio, contentType, name);
    const selectAsInitialTrack = !room.playback?.trackId;
    if (selectAsInitialTrack) {
      room.playback = {
        status: 'paused',
        trackId: track.id,
        trackPositionSeconds: 0,
        serverTimeToExecute: Date.now(),
      };
    }
    broadcast(room, { type: 'track-added', track });
    if (selectAsInitialTrack) broadcast(room, { type: 'track-selected', trackId: track.id });
    json(response, 201, { track }, origin);
    return;
  }

  if (request.method === 'GET' && url.pathname === '/music/search') {
    if (!process.env.PROVIDER_URL) {
      json(response, 503, { error: 'music_provider_not_configured', message: 'Set PROVIDER_URL to enable provider search and streaming.' }, origin);
      return;
    }
    const query = (url.searchParams.get('q') ?? '').trim().slice(0, 120);
    if (!query) {
      json(response, 400, { error: 'query_required' }, origin);
      return;
    }
    const upstream = new URL('/api/search', process.env.PROVIDER_URL);
    upstream.searchParams.set('q', query);
    upstream.searchParams.set('offset', String(Math.max(0, Number(url.searchParams.get('offset') ?? 0) || 0)));
    const responseFromProvider = await fetch(upstream);
    const payload = await responseFromProvider.text();
    response.writeHead(responseFromProvider.status, {
      'content-type': responseFromProvider.headers.get('content-type') ?? 'application/json',
      'cache-control': 'no-store',
      ...corsHeaders(origin),
    });
    response.end(payload);
    return;
  }

  json(response, 404, { error: 'not_found' }, origin);
}

const server = createServer((request, response) => {
  void handleHttp(request, response).catch((error) => {
    const status = Number(error?.status) || 500;
    json(response, status, { error: status === 413 ? 'upload_too_large' : 'internal_error', message: error instanceof Error ? error.message : 'Request failed.' }, request.headers.origin);
  });
});

const webSocketServer = new WebSocketServer({
  noServer: true,
  maxPayload: MAX_MESSAGE_BYTES,
  perMessageDeflate: false,
});

function handleChatMessage(socket, message, requestId) {
  const result = requireRoom(socket);
  if (!result) return;
  const { client, room } = result;
  const body = typeof message.message === 'string' ? message.message.trim().slice(0, 500) : '';
  if (!body) {
    sendError(socket, 'invalid_chat_message', 'Enter a message before sending.', requestId);
    return;
  }
  if (!takeAttempt(chatAttempts, socket, 8, 10_000)) {
    sendError(socket, 'chat_rate_limited', 'You are sending messages too quickly.', requestId);
    return;
  }
  const chat = {
    id: randomUUID(),
    peerId: client.peerId,
    username: client.username,
    message: body,
    sentAt: Date.now(),
  };
  room.chat.push(chat);
  if (room.chat.length > 100) room.chat.shift();
  broadcast(room, { type: 'chat-message', chat });
  if (requestId) send(socket, { type: 'ack', requestId });
}

function handleMessage(socket, message) {
  const client = clients.get(socket);
  if (!client || !message || typeof message !== 'object' || typeof message.type !== 'string') {
    sendError(socket, 'invalid_message', 'The message must be a JSON object with a type.');
    return;
  }
  const requestId = typeof message.requestId === 'string' ? message.requestId : undefined;

  if (client.transport === 'native-v1') {
    if (!client.handshakeComplete) {
      if (message.type !== 'hello') {
        sendError(socket, 'hello_required', 'Negotiate protocol v1 before sending room commands.', requestId);
        return;
      }
      const platform = message.platform;
      const appVersion = typeof message.appVersion === 'string' ? message.appVersion.trim().slice(0, 64) : '';
      if (message.protocolVersion !== 1 || !['android', 'ios'].includes(platform) || !appVersion) {
        send(socket, {
          type: 'error',
          code: 'protocol_version_unsupported',
          message: 'This client must use protocol v1 and identify as Android or iOS.',
          supportedVersions: [1],
          requestId,
        });
        socket.close(1002, 'Unsupported native protocol');
        return;
      }

      client.handshakeComplete = true;
      client.platform = platform;
      client.appVersion = appVersion;
      send(socket, {
        type: 'hello-ack',
        requestId,
        protocolVersion: 1,
        platform,
        peerId: client.peerId,
        serverTime: Date.now(),
        capabilities: ['rooms', 'shared-audio', 'scheduled-playback', 'ntp-clock', 'chat'],
        limits: {
          maxSpeakers: MAX_SPEAKERS,
          maxTrackBytes: MAX_TRACK_BYTES,
          maxRoomBytes: MAX_ROOM_BYTES,
          maxMessageBytes: MAX_MESSAGE_BYTES,
        },
      });
      return;
    }
    if (message.type === 'hello') {
      sendError(socket, 'already_negotiated', 'Protocol v1 has already been negotiated.', requestId);
      return;
    }
  }

  if (message.type === 'create-room') {
    if (client.roomCode) {
      sendError(socket, 'already_in_room', 'Leave the current room before creating another.', requestId);
      return;
    }
    let roomCode = makeRoomCode();
    while (rooms.has(roomCode)) roomCode = makeRoomCode();
    client.username = sanitizeName(message.username);
    const token = randomBytes(24).toString('hex');
    const room = {
      code: roomCode,
      host: socket,
      members: new Set([socket]),
      hostToken: token,
      createdAt: Date.now(),
      tracks: [],
      playback: { status: 'paused', trackId: null, trackPositionSeconds: 0, serverTimeToExecute: Date.now() },
      permissions: 'host',
      globalVolume: 1,
      lowPassFrequency: 20_000,
      metronome: { enabled: false, bpm: 120, startAt: null },
      spatialEnabled: false,
      listenerPosition: { x: 50, y: 50 },
      chat: [],
    };
    rooms.set(roomCode, room);
    client.roomCode = roomCode;
    client.role = 'host';
    client.loadedTracks.clear();
    send(socket, { type: 'room-created', requestId, hostToken: token, snapshot: snapshot(room), peerId: client.peerId });
    broadcastPeers(room);
    return;
  }

  if (message.type === 'join-room') {
    if (client.roomCode) {
      sendError(socket, 'already_in_room', 'Leave the current room before joining another.', requestId);
      return;
    }
    if (!takeAttempt(joinAttempts, client.ip, 20, 60_000)) {
      sendError(socket, 'rate_limited', 'Too many join attempts. Wait a minute and try again.', requestId);
      return;
    }
    const roomCode = typeof message.roomCode === 'string' ? message.roomCode.trim().toUpperCase() : '';
    const room = rooms.get(roomCode);
    if (!/^[A-Z2-9]{8}$/.test(roomCode) || !room || room.host.readyState !== WebSocket.OPEN) {
      sendError(socket, 'room_not_found', 'That room code is invalid or the Host is offline.', requestId);
      return;
    }
    if (room.members.size >= MAX_SPEAKERS + 1) {
      sendError(socket, 'room_full', 'This room supports up to ' + MAX_SPEAKERS + ' Speakers.', requestId);
      return;
    }
    client.roomCode = roomCode;
    client.role = 'speaker';
    client.username = sanitizeName(message.username);
    client.loadedTracks.clear();
    room.members.add(socket);
    send(socket, { type: 'room-joined', requestId, snapshot: snapshot(room), peerId: client.peerId });
    broadcast(room, { type: 'peer-joined', peer: roomPeers(room).find((peer) => peer.peerId === client.peerId) }, socket);
    broadcastPeers(room);
    return;
  }

  if (message.type === 'leave-room') {
    leaveRoom(socket);
    send(socket, { type: 'left-room', requestId });
    return;
  }

  const result = requireRoom(socket);
  if (!result) return;
  const { client: currentClient, room } = result;

  if (message.type === 'ntp-probe') {
    const t0 = Number(message.t0);
    if (!Number.isFinite(t0)) return;
    const t1 = Date.now();
    const t2 = Date.now();
    send(socket, { type: 'ntp-response', requestId, t0, t1, t2 });
    return;
  }

  if (message.type === 'ntp-quality') {
    const rtt = Number(message.rttMs);
    const offset = Number(message.offsetMs);
    if (Number.isFinite(rtt) && rtt >= 0 && rtt <= 500 && Number.isFinite(offset)) {
      currentClient.rttMs = rtt;
      currentClient.offsetMs = offset;
      broadcastPeers(room);
    }
    return;
  }

  if (message.type === 'seek-paused') {
    const context = requireHost(socket, requestId);
    if (!context) return;
    const trackId = String(message.trackId ?? '');
    if (!room.tracks.some((track) => track.id === trackId)) {
      sendError(socket, 'track_not_found', 'The selected track is no longer in this room.', requestId);
      return;
    }
    const target = Date.now() + scheduleDelay(room);
    const position = Math.max(0, Number(message.trackPositionSeconds) || 0);
    room.playback = { status: 'paused', trackId, trackPositionSeconds: position, serverTimeToExecute: target };
    const payload = { type: 'schedule-pause', actionId: randomUUID(), trackId, trackPositionSeconds: position, serverTimeToExecute: target };
    broadcast(room, payload);
    send(socket, { ...payload, type: 'pause-scheduled', requestId });
    return;
  }

  if (message.type === 'remove-track') {
    if (!requireMutation(socket)) return;
    const trackId = String(message.trackId ?? '');
    const trackIndex = room.tracks.findIndex((track) => track.id === trackId);
    if (trackIndex < 0) {
      sendError(socket, 'track_not_found', 'That track is not in this room.', requestId);
      return;
    }
    if (room.playback?.trackId === trackId && room.playback.status === 'playing') {
      const target = Date.now() + scheduleDelay(room);
      const position = currentTrackPosition(room, target);
      room.playback = { status: 'paused', trackId, trackPositionSeconds: position, serverTimeToExecute: target };
      broadcast(room, { type: 'schedule-pause', actionId: randomUUID(), trackId, trackPositionSeconds: position, serverTimeToExecute: target });
    }
    room.tracks.splice(trackIndex, 1);
    audioObjects.delete(trackId);
    for (const member of room.members) clients.get(member)?.loadedTracks.delete(trackId);
    if (!room.tracks.some((track) => track.id === room.playback?.trackId)) {
      room.playback = { status: 'paused', trackId: null, trackPositionSeconds: 0, serverTimeToExecute: Date.now() };
    }
    broadcast(room, { type: 'tracks-updated', tracks: room.tracks, removedTrackId: trackId });
    send(socket, { type: 'ack', requestId });
    return;
  }

  if (message.type === 'track-ready') {
    const trackId = String(message.trackId ?? '');
    if (!room.tracks.some((track) => track.id === trackId)) return;
    currentClient.loadedTracks.add(trackId);
    broadcast(room, {
      type: 'track-readiness',
      trackId,
      peers: roomPeers(room),
    });
    if (room.playback?.status === 'playing' && room.playback.trackId === trackId) {
      const target = Date.now() + scheduleDelay(room) + 500;
      const offset = currentTrackPosition(room, target);
      send(socket, {
        type: 'schedule-play',
        actionId: randomUUID(),
        trackId,
        trackPositionSeconds: offset,
        serverTimeToExecute: target,
      });
    }
    return;
  }

  if (message.type === 'seek-request') {
    const context = requireRoom(socket);
    if (!context) return;
    if (!isHost(context.client, context.room)) {
      sendError(socket, 'permission_denied', 'Only the Host can change the playback position.', requestId);
      return;
    }
    const trackId = String(message.trackId ?? '');
    if (!context.room.playback?.trackId || context.room.playback.trackId !== trackId ||
        !context.room.tracks.some((track) => track.id === trackId)) {
      sendError(socket, 'track_not_active', 'Only the active track can be repositioned.', requestId);
      return;
    }
    const position = Math.max(0, Number(message.trackPositionSeconds) || 0);
    const resumePlayback = context.room.playback.status === 'playing';
    const target = Date.now() + scheduleDelay(context.room);
    context.room.playback = {
      status: resumePlayback ? 'playing' : 'paused',
      trackId,
      trackPositionSeconds: position,
      serverTimeToExecute: target,
    };
    const payload = {
      type: resumePlayback ? 'schedule-play' : 'schedule-pause',
      actionId: randomUUID(),
      trackId,
      trackPositionSeconds: position,
      serverTimeToExecute: target,
      resumePlayback,
    };
    broadcast(context.room, payload);
    send(socket, {
      ...payload,
      type: 'seek-scheduled',
      requestId,
    });
    return;
  }

  if (message.type === 'play-request') {
    const context = requireHost(socket, requestId);
    if (!context) return;
    schedulePlay(context.room, socket, String(message.trackId ?? ''), Number(message.trackPositionSeconds ?? 0), requestId);
    return;
  }

  if (message.type === 'pause-request') {
    const context = requireHost(socket, requestId);
    if (!context) return;
    schedulePause(context.room, socket, requestId);
    return;
  }

  if (message.type === 'set-permissions') {
    if (!isHost(currentClient, room)) {
      sendError(socket, 'host_required', 'Only the Host can change playback permissions.', requestId);
      return;
    }
    room.permissions = message.permissions === 'everyone' ? 'everyone' : 'host';
    broadcast(room, { type: 'permissions-updated', permissions: room.permissions });
    send(socket, { type: 'ack', requestId });
    return;
  }

  if (message.type === 'set-global-volume') {
    if (!requireMutation(socket)) return;
    room.globalVolume = Math.max(0, Math.min(1, Number(message.volume) || 0));
    broadcast(room, { type: 'global-volume', volume: room.globalVolume });
    return;
  }

  if (message.type === 'set-low-pass') {
    if (!requireMutation(socket)) return;
    room.lowPassFrequency = Math.max(500, Math.min(20_000, Number(message.frequency) || 20_000));
    broadcast(room, { type: 'low-pass', frequency: room.lowPassFrequency });
    return;
  }

  if (message.type === 'set-metronome') {
    if (!requireMutation(socket)) return;
    const enabled = Boolean(message.enabled);
    room.metronome = {
      enabled,
      bpm: Math.max(30, Math.min(240, Number(message.bpm) || 120)),
      startAt: enabled ? Date.now() + scheduleDelay(room) : null,
    };
    broadcast(room, { type: 'metronome', config: room.metronome });
    return;
  }

  if (message.type === 'set-listener-position') {
    if (!requireMutation(socket)) return;
    room.listenerPosition = {
      x: Math.max(0, Math.min(100, Number(message.x) || 0)),
      y: Math.max(0, Math.min(100, Number(message.y) || 0)),
    };
    broadcast(room, { type: 'spatial-config', config: spatialConfig(room) });
    return;
  }

  if (message.type === 'set-spatial-enabled') {
    if (!requireMutation(socket)) return;
    room.spatialEnabled = Boolean(message.enabled);
    broadcast(room, { type: 'spatial-config', config: spatialConfig(room) });
    return;
  }

  if (message.type === 'set-position') {
    currentClient.position = {
      x: Math.max(0, Math.min(100, Number(message.x) || 0)),
      y: Math.max(0, Math.min(100, Number(message.y) || 0)),
    };
    broadcast(room, { type: 'spatial-config', config: spatialConfig(room) });
    broadcastPeers(room);
    return;
  }

  if (message.type === 'set-nudge') {
    currentClient.nudgeMs = Math.max(-500, Math.min(500, Number(message.nudgeMs) || 0));
    send(socket, { type: 'nudge', nudgeMs: currentClient.nudgeMs });
    return;
  }

  if (message.type === 'reorder-tracks') {
    if (!requireMutation(socket)) return;
    const ids = Array.isArray(message.trackIds) ? message.trackIds.map(String) : [];
    if (ids.length !== room.tracks.length || new Set(ids).size !== ids.length || ids.some((id) => !room.tracks.some((track) => track.id === id))) {
      sendError(socket, 'invalid_track_order', 'The new queue order does not match the room queue.', requestId);
      return;
    }
    room.tracks.sort((left, right) => ids.indexOf(left.id) - ids.indexOf(right.id));
    broadcast(room, { type: 'tracks-updated', tracks: room.tracks });
    return;
  }

  if (message.type === 'select-track') {
    const context = requireHost(socket, requestId);
    if (!context) return;
    if (!isHost(context.client, context.room)) {
      sendError(socket, 'permission_denied', 'Only the Host can change the active track.', requestId);
      return;
    }
    const trackId = String(message.trackId ?? '');
    if (!context.room.tracks.some((track) => track.id === trackId)) {
      sendError(socket, 'track_not_found', 'That track is not in this queue.', requestId);
      return;
    }
    if (context.room.playback?.trackId === trackId) {
      send(socket, { type: 'ack', requestId });
      return;
    }
    context.room.playback = {
      status: 'paused',
      trackId,
      trackPositionSeconds: 0,
      serverTimeToExecute: Date.now(),
    };
    for (const member of roomMembers(context.room)) {
      clients.get(member)?.loadedTracks.delete(trackId);
    }
    broadcast(context.room, {
      type: 'track-readiness',
      trackId,
      peers: roomPeers(context.room),
    });
    broadcast(context.room, { type: 'track-selected', trackId });
    send(socket, { type: 'ack', requestId });
    return;
  }

  if (message.type === 'chat-message') {
    handleChatMessage(socket, message, requestId);
    return;
  }

  sendError(socket, 'unknown_message', 'That room message type is not supported.', requestId);
}

function sanitizeName(value) {
  const name = typeof value === 'string' ? value.trim().replace(/[\u0000-\u001f]/g, '').slice(0, 32) : '';
  return name || 'Listener';
}

function spatialConfig(room) {
  const peers = roomPeers(room);
  const gains = {};
  for (const peer of peers) {
    const distance = Math.hypot(peer.position.x - room.listenerPosition.x, peer.position.y - room.listenerPosition.y);
    const normalized = Math.min(1, distance / 70);
    gains[peer.peerId] = {
      gain: room.spatialEnabled ? Math.max(0.05, 1 - normalized) : 1,
      pan: room.spatialEnabled ? Math.max(-1, Math.min(1, (peer.position.x - room.listenerPosition.x) / 50)) : 0,
    };
  }
  return { enabled: room.spatialEnabled, listenerPosition: room.listenerPosition, gains };
}

function shutdown() {
  for (const socket of clients.keys()) socket.close(1001, 'server-shutdown');
  for (const code of rooms.keys()) removeRoom(code);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5_000).unref();
}

server.on('upgrade', (request, socket, head) => {
  const pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
  const browserEndpoint = pathname === '/signal' && allowedOrigin(request.headers.origin);
  const nativeEndpoint = pathname === '/signal/native/v1' && !request.headers.origin;
  if (!browserEndpoint && !nativeEndpoint) {
    socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }
  webSocketServer.handleUpgrade(request, socket, head, (webSocket) => webSocketServer.emit('connection', webSocket, request));
});

webSocketServer.on('connection', (socket, request) => {
  const requestPath = new URL(request.url ?? '/', 'http://localhost').pathname;
  const transport = requestPath === '/signal/native/v1' ? 'native-v1' : 'browser';
  const client = {
    socket,
    transport,
    handshakeComplete: transport === 'browser',
    platform: transport === 'browser' ? 'web' : null,
    appVersion: null,
    peerId: randomUUID(),
    roomCode: null,
    role: null,
    username: 'Listener',
    ip: request.socket.remoteAddress ?? 'unknown',
    connectedAt: Date.now(),
    loadedTracks: new Set(),
    rttMs: 0,
    offsetMs: 0,
    nudgeMs: 0,
    position: { x: 50, y: 50 },
  };
  client.alive = true;
  clients.set(socket, client);
  socket.on('pong', () => { client.alive = true; });
  if (transport === 'browser') send(socket, { type: 'connected', peerId: client.peerId });
  socket.on('message', (raw) => {
    try { handleMessage(socket, JSON.parse(raw.toString())); }
    catch { sendError(socket, 'invalid_json', 'The signaling message must contain valid JSON.'); }
  });
  socket.on('close', () => {
    leaveRoom(socket);
    clients.delete(socket);
    joinAttempts.delete(client.ip);
    chatAttempts.delete(socket);
  });
  socket.on('error', () => {
    leaveRoom(socket);
    clients.delete(socket);
    chatAttempts.delete(socket);
  });
});

const heartbeat = setInterval(() => {
  for (const [socket, client] of clients) {
    if (client.alive === false) {
      socket.terminate();
      leaveRoom(socket);
      clients.delete(socket);
      continue;
    }
    client.alive = false;
    socket.ping();
  }
}, 30_000);
heartbeat.unref();

server.listen(PORT, HOST, () => {
  process.stdout.write('Sync In It BeatSync room server listening on ' + HOST + ':' + PORT + '\n');
});

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
