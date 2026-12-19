// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import WebSocket from 'ws';

const port = 20_000 + Math.floor(Math.random() * 10_000);
const origin = 'http://localhost:5173';
const baseUrl = 'http://127.0.0.1:' + port;
const server = spawn(process.execPath, ['server.mjs'], {
  cwd: new URL('.', import.meta.url),
  env: { ...process.env, PORT: String(port), PUBLIC_URL: baseUrl, NODE_ENV: 'test' },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let serverOutput = '';
server.stdout.on('data', (chunk) => { serverOutput += chunk.toString(); });
server.stderr.on('data', (chunk) => { serverOutput += chunk.toString(); });

async function waitForServer() {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(baseUrl + '/healthz');
      if (response.ok) return;
    } catch {
      await delay(50);
    }
  }
  throw new Error('Room service did not start. ' + serverOutput);
}

function connect() {
  const socket = new WebSocket('ws://127.0.0.1:' + port + '/signal', { origin });
  const messages = [];
  socket.on('message', (raw) => {
    try { messages.push(JSON.parse(raw.toString())); } catch { /* assertions expose invalid payloads */ }
  });
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('WebSocket connection timed out')), 5_000);
    socket.once('open', () => {
      clearTimeout(timeout);
      resolve({ socket, messages });
    });
    socket.once('error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
  });
}

function connectNative(nativeOrigin) {
  const url = 'ws://127.0.0.1:' + port + '/signal/native/v1';
  const socket = nativeOrigin
    ? new WebSocket(url, { origin: nativeOrigin })
    : new WebSocket(url);
  const messages = [];
  socket.on('message', (raw) => {
    try { messages.push(JSON.parse(raw.toString())); } catch { /* assertions expose invalid payloads */ }
  });
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Native WebSocket connection timed out')), 5_000);
    socket.once('open', () => {
      clearTimeout(timeout);
      resolve({ socket, messages });
    });
    socket.once('error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
  });
}

async function nextMessage(client, type, predicate = () => true) {
  const existing = client.messages.find((message) => message.type === type && predicate(message));
  if (existing) return existing;
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error('Timed out waiting for ' + type + '. Received: ' + JSON.stringify(client.messages)));
    }, 4_000);
    const listener = (raw) => {
      let message;
      try { message = JSON.parse(raw.toString()); } catch { return; }
      if (message.type === type && predicate(message)) {
        cleanup();
        resolve(message);
      }
    };
    const cleanup = () => {
      clearTimeout(timeout);
      client.socket.off('message', listener);
    };
    client.socket.on('message', listener);
  });
}

function send(client, message) {
  client.socket.send(JSON.stringify(message));
}

async function close(client) {
  if (!client || client.socket.readyState === WebSocket.CLOSED) return;
  client.socket.close();
  await Promise.race([once(client.socket, 'close'), delay(1_000)]);
}

test.before(async () => { await waitForServer(); });

test.after(async () => {
  server.kill('SIGTERM');
  await Promise.race([once(server, 'exit'), delay(2_000)]);
  if (server.exitCode === null) server.kill('SIGKILL');
});

test('health endpoint identifies the shared-source media transport', async () => {
  const response = await fetch(baseUrl + '/healthz');
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.status, 'ok');
  assert.equal(payload.transport, 'shared-audio-buffer');
  assert.equal(payload.activeRooms, 0);
});

test('health endpoint responds to HEAD requests for uptime monitors', async () => {
  const response = await fetch(baseUrl + '/healthz', { method: 'HEAD' });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal(await response.text(), '');
});

test('native endpoint requires protocol v1 negotiation before room commands', async (t) => {
  const native = await connectNative();
  t.after(async () => close(native));

  send(native, { type: 'create-room', username: 'Native Host' });
  const required = await nextMessage(native, 'error', (message) => message.code === 'hello_required');
  assert.match(required.message, /protocol v1/i);

  send(native, {
    type: 'hello',
    requestId: 'hello-1',
    protocolVersion: 1,
    platform: 'android',
    appVersion: '0.1.0',
  });
  const hello = await nextMessage(native, 'hello-ack', (message) => message.requestId === 'hello-1');
  assert.equal(hello.protocolVersion, 1);
  assert.equal(hello.platform, 'android');
  assert.ok(hello.peerId);
  assert.ok(hello.serverTime > 0);
  assert.ok(hello.capabilities.includes('scheduled-playback'));
  assert.equal(hello.limits.maxSpeakers, 8);
  assert.equal(hello.limits.maxTrackBytes, 40 * 1024 * 1024);

  send(native, { type: 'create-room', requestId: 'create-1', username: 'Native Host' });
  const created = await nextMessage(native, 'room-created', (message) => message.requestId === 'create-1');
  assert.match(created.snapshot.roomCode, /^[A-Z2-9]{8}$/);
  assert.equal(typeof created.hostToken, 'string');
});

test('native endpoint rejects unsupported protocol versions and platforms', async (t) => {
  for (const hello of [
    { protocolVersion: 2, platform: 'android', appVersion: '0.1.0' },
    { protocolVersion: 1, platform: 'web', appVersion: '0.1.0' },
    { protocolVersion: 1, platform: 'ios', appVersion: '' },
  ]) {
    const native = await connectNative();
    t.after(async () => close(native));
    send(native, { type: 'hello', requestId: 'invalid-hello', ...hello });
    const rejected = await nextMessage(native, 'error', (message) =>
      message.code === 'protocol_version_unsupported');
    assert.equal(rejected.requestId, 'invalid-hello');
    assert.deepEqual(rejected.supportedVersions, [1]);
    await Promise.race([once(native.socket, 'close'), delay(1_000)]);
    assert.equal(native.socket.readyState, WebSocket.CLOSED);
  }
});

test('native Android Host and iOS Speaker complete the v1 shared-audio path', async (t) => {
  const host = await connectNative();
  const speaker = await connectNative();
  t.after(async () => Promise.all([close(host), close(speaker)]));

  send(host, {
    type: 'hello',
    requestId: 'host-hello',
    protocolVersion: 1,
    platform: 'android',
    appVersion: '0.1.0',
  });
  const hostHello = await nextMessage(host, 'hello-ack');
  assert.equal(hostHello.platform, 'android');

  send(speaker, {
    type: 'hello',
    requestId: 'speaker-hello',
    protocolVersion: 1,
    platform: 'ios',
    appVersion: '0.1.0',
  });
  const speakerHello = await nextMessage(speaker, 'hello-ack');
  assert.equal(speakerHello.platform, 'ios');

  send(host, { type: 'create-room', requestId: 'native-create', username: 'Android Host' });
  const created = await nextMessage(host, 'room-created');
  send(speaker, {
    type: 'join-room',
    requestId: 'native-join',
    roomCode: created.snapshot.roomCode,
    username: 'iOS Speaker',
  });
  const joined = await nextMessage(speaker, 'room-joined');
  assert.equal(joined.snapshot.roomCode, created.snapshot.roomCode);
  await nextMessage(host, 'peer-joined');

  const bytes = Buffer.from('RIFF-NATIVE-V1-TEST');
  const uploaded = await fetch(baseUrl + '/upload/' + created.snapshot.roomCode, {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + created.hostToken,
      'content-type': 'audio/wav',
      'x-file-name': encodeURIComponent('native-test.wav'),
    },
    body: bytes,
  });
  assert.equal(uploaded.status, 201);
  const { track } = await uploaded.json();
  await nextMessage(speaker, 'track-added', (message) => message.track?.id === track.id);

  const downloaded = await fetch(track.url);
  assert.equal(downloaded.status, 200);
  assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), bytes);

  send(host, { type: 'track-ready', trackId: track.id });
  send(speaker, { type: 'track-ready', trackId: track.id });
  const ready = (message) => message.trackId === track.id &&
    message.peers?.length === 2 &&
    message.peers.every((peer) => peer.readyTrackIds.includes(track.id));
  await Promise.all([
    nextMessage(host, 'track-readiness', ready),
    nextMessage(speaker, 'track-readiness', ready),
  ]);

  send(host, {
    type: 'play-request',
    requestId: 'native-play',
    trackId: track.id,
    trackPositionSeconds: 0,
  });
  const [hostScheduled, speakerScheduled, hostAck] = await Promise.all([
    nextMessage(host, 'schedule-play', (message) => message.trackId === track.id),
    nextMessage(speaker, 'schedule-play', (message) => message.trackId === track.id),
    nextMessage(host, 'play-scheduled', (message) => message.requestId === 'native-play'),
  ]);
  assert.equal(hostScheduled.serverTimeToExecute, speakerScheduled.serverTimeToExecute);
  assert.equal(hostAck.serverTimeToExecute, speakerScheduled.serverTimeToExecute);
});

test('native endpoint rejects browser-origin connections', async () => {
  const socket = await connectNative(origin).catch((error) => ({ error }));
  assert.ok(socket.error || socket.socket.readyState === WebSocket.CLOSED);
  if (socket.socket) await close(socket);
});

test('upload, shared readiness and scheduled playback work end-to-end', async (t) => {
  const host = await connect();
  const speaker = await connect();
  t.after(async () => Promise.all([close(host), close(speaker)]));

  send(host, { type: 'create-room', username: 'Host laptop' });
  const created = await nextMessage(host, 'room-created');
  assert.match(created.snapshot.roomCode, /^[A-Z2-9]{8}$/);
  assert.equal(typeof created.hostToken, 'string');

  send(speaker, { type: 'join-room', roomCode: created.snapshot.roomCode, username: 'Speaker phone' });
  const joined = await nextMessage(speaker, 'room-joined');
  assert.equal(joined.snapshot.roomCode, created.snapshot.roomCode);
  await nextMessage(host, 'peer-joined');

  const unauthorized = await fetch(baseUrl + '/upload/' + created.snapshot.roomCode, {
    method: 'POST',
    headers: { 'content-type': 'audio/wav', origin },
    body: Buffer.from('invalid'),
  });
  assert.equal(unauthorized.status, 403);

  const audioBytes = Buffer.from('RIFF-SYNC-IN-IT-TEST-AUDIO');
  const upload = await fetch(baseUrl + '/upload/' + created.snapshot.roomCode, {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + created.hostToken,
      'content-type': 'audio/wav',
      'x-file-name': encodeURIComponent('shared test.wav'),
      origin,
    },
    body: audioBytes,
  });
  assert.equal(upload.status, 201);
  const { track } = await upload.json();
  assert.equal(track.name, 'shared test.wav');
  await nextMessage(speaker, 'track-added', (message) => message.track?.id === track.id);

  const download = await fetch(track.url, { headers: { origin } });
  assert.equal(download.status, 200);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), audioBytes);

  send(host, { type: 'ntp-probe', t0: 1234 });
  const ntp = await nextMessage(host, 'ntp-response');
  assert.equal(ntp.t0, 1234);
  assert.equal(typeof ntp.t1, 'number');
  assert.equal(typeof ntp.t2, 'number');

  send(host, { type: 'set-metronome', enabled: true, bpm: 100 });
  const [hostMetronome, speakerMetronome] = await Promise.all([
    nextMessage(host, 'metronome'),
    nextMessage(speaker, 'metronome'),
  ]);
  assert.equal(hostMetronome.config.bpm, 100);
  assert.equal(hostMetronome.config.startAt, speakerMetronome.config.startAt);
  assert.ok(hostMetronome.config.startAt > Date.now());

  send(host, { type: 'track-ready', trackId: track.id });
  send(speaker, { type: 'track-ready', trackId: track.id });
  const allReady = (message) => message.trackId === track.id &&
    message.peers?.length === 2 &&
    message.peers.every((peer) => peer.readyTrackIds.includes(track.id));
  await Promise.all([
    nextMessage(host, 'track-readiness', allReady),
    nextMessage(speaker, 'track-readiness', allReady),
  ]);

  send(host, { type: 'play-request', requestId: 'play-1', trackId: track.id, trackPositionSeconds: 1.25 });
  const [hostPlay, speakerPlay, playAck] = await Promise.all([
    nextMessage(host, 'schedule-play', (message) => message.trackId === track.id),
    nextMessage(speaker, 'schedule-play', (message) => message.trackId === track.id),
    nextMessage(host, 'play-scheduled', (message) => message.requestId === 'play-1'),
  ]);
  assert.equal(hostPlay.serverTimeToExecute, speakerPlay.serverTimeToExecute);
  assert.equal(hostPlay.trackPositionSeconds, 1.25);
  assert.ok(hostPlay.serverTimeToExecute > Date.now());
  assert.equal(playAck.type, 'play-scheduled');

  send(speaker, { type: 'chat-message', message: 'Audio is loaded.' });
  const chat = await nextMessage(host, 'chat-message');
  assert.equal(chat.chat.message, 'Audio is loaded.');
  assert.equal(chat.chat.username, 'Speaker phone');

  send(host, { type: 'pause-request', requestId: 'pause-1' });
  const [hostPause, speakerPause, pauseAck] = await Promise.all([
    nextMessage(host, 'schedule-pause'),
    nextMessage(speaker, 'schedule-pause'),
    nextMessage(host, 'pause-scheduled', (message) => message.requestId === 'pause-1'),
  ]);
  assert.equal(hostPause.serverTimeToExecute, speakerPause.serverTimeToExecute);
  assert.equal(pauseAck.type, 'pause-scheduled');

  send(host, { type: 'seek-paused', requestId: 'seek-1', trackId: track.id, trackPositionSeconds: 42 });
  const seek = await nextMessage(speaker, 'schedule-pause', (message) => message.trackPositionSeconds === 42);
  assert.ok(seek.serverTimeToExecute > Date.now());

  send(host, { type: 'remove-track', requestId: 'remove-1', trackId: track.id });
  await nextMessage(host, 'ack', (message) => message.requestId === 'remove-1');
  await nextMessage(speaker, 'tracks-updated', (message) => message.removedTrackId === track.id);
  const removed = await fetch(track.url, { headers: { origin } });
  assert.equal(removed.status, 404);
});

test('queue uploads preserve active playback and only the Host controls tracks and seeking', async (t) => {
  const host = await connect();
  const speaker = await connect();
  t.after(async () => Promise.all([close(host), close(speaker)]));

  send(host, { type: 'create-room', requestId: 'queue-create', username: 'Host' });
  const created = await nextMessage(host, 'room-created');
  send(speaker, {
    type: 'join-room',
    requestId: 'queue-join',
    roomCode: created.snapshot.roomCode,
    username: 'Speaker',
  });
  await nextMessage(speaker, 'room-joined');
  await nextMessage(host, 'peer-joined');

  const uploadTrack = async (name) => {
    const response = await fetch(baseUrl + '/upload/' + created.snapshot.roomCode, {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + created.hostToken,
        'content-type': 'audio/wav',
        'x-file-name': encodeURIComponent(name),
      },
      body: Buffer.from('RIFF-' + name),
    });
    assert.equal(response.status, 201);
    return (await response.json()).track;
  };

  const first = await uploadTrack('first.wav');
  await Promise.all([
    nextMessage(host, 'track-added', (message) => message.track?.id === first.id),
    nextMessage(speaker, 'track-added', (message) => message.track?.id === first.id),
    nextMessage(host, 'track-selected', (message) => message.trackId === first.id),
    nextMessage(speaker, 'track-selected', (message) => message.trackId === first.id),
  ]);

  for (const client of [host, speaker]) send(client, { type: 'track-ready', trackId: first.id });
  await Promise.all([
    nextMessage(host, 'track-readiness', (message) =>
      message.trackId === first.id && message.peers?.length === 2 &&
      message.peers.every((peer) => peer.readyTrackIds.includes(first.id))),
    nextMessage(speaker, 'track-readiness', (message) =>
      message.trackId === first.id && message.peers?.length === 2 &&
      message.peers.every((peer) => peer.readyTrackIds.includes(first.id))),
  ]);

  send(host, { type: 'play-request', requestId: 'queue-play', trackId: first.id, trackPositionSeconds: 12 });
  await Promise.all([
    nextMessage(host, 'schedule-play', (message) => message.trackId === first.id),
    nextMessage(speaker, 'schedule-play', (message) => message.trackId === first.id),
    nextMessage(host, 'play-scheduled', (message) => message.requestId === 'queue-play'),
  ]);

  const second = await uploadTrack('second.wav');
  await Promise.all([
    nextMessage(host, 'track-added', (message) => message.track?.id === second.id),
    nextMessage(speaker, 'track-added', (message) => message.track?.id === second.id),
  ]);
  assert.equal(
    host.messages.some((message) => message.type === 'track-selected' && message.trackId === second.id),
    false,
    'uploading a second track must not select it automatically',
  );
  assert.equal(
    speaker.messages.some((message) => message.type === 'track-selected' && message.trackId === second.id),
    false,
    'listeners must keep the active track when a queue item is added',
  );

  const lateSpeaker = await connect();
  t.after(async () => close(lateSpeaker));
  send(lateSpeaker, {
    type: 'join-room',
    requestId: 'late-join',
    roomCode: created.snapshot.roomCode,
    username: 'Late speaker',
  });
  const snapshot = await nextMessage(lateSpeaker, 'room-joined');
  assert.equal(snapshot.snapshot.playback.trackId, first.id);
  assert.equal(snapshot.snapshot.playback.status, 'playing');
  assert.deepEqual(snapshot.snapshot.tracks.map((track) => track.id), [first.id, second.id]);

  send(speaker, { type: 'pause-request', requestId: 'speaker-pause' });
  await nextMessage(speaker, 'error', (message) =>
    message.requestId === 'speaker-pause' && message.code === 'permission_denied');
  send(speaker, { type: 'seek-request', requestId: 'speaker-seek', trackId: first.id, trackPositionSeconds: 30 });
  await nextMessage(speaker, 'error', (message) =>
    message.requestId === 'speaker-seek' && message.code === 'permission_denied');
  send(speaker, { type: 'select-track', requestId: 'speaker-select', trackId: second.id });
  await nextMessage(speaker, 'error', (message) =>
    message.requestId === 'speaker-select' && message.code === 'permission_denied');

  send(host, { type: 'seek-request', requestId: 'host-seek-playing', trackId: first.id, trackPositionSeconds: 42 });
  const [hostSeekPlay, speakerSeekPlay, seekAck] = await Promise.all([
    nextMessage(host, 'schedule-play', (message) => message.trackId === first.id && message.trackPositionSeconds === 42),
    nextMessage(speaker, 'schedule-play', (message) => message.trackId === first.id && message.trackPositionSeconds === 42),
    nextMessage(host, 'seek-scheduled', (message) => message.requestId === 'host-seek-playing'),
  ]);
  assert.equal(hostSeekPlay.resumePlayback, true);
  assert.equal(speakerSeekPlay.resumePlayback, true);
  assert.equal(seekAck.resumePlayback, true);

  send(host, { type: 'select-track', requestId: 'host-select-next', trackId: second.id });
  await Promise.all([
    nextMessage(host, 'track-selected', (message) => message.trackId === second.id),
    nextMessage(speaker, 'track-selected', (message) => message.trackId === second.id),
    nextMessage(host, 'ack', (message) => message.requestId === 'host-select-next'),
  ]);

  send(host, { type: 'seek-request', requestId: 'host-seek-paused', trackId: second.id, trackPositionSeconds: 8 });
  const [hostSeekPause, speakerSeekPause, pausedSeekAck] = await Promise.all([
    nextMessage(host, 'schedule-pause', (message) => message.trackId === second.id && message.trackPositionSeconds === 8),
    nextMessage(speaker, 'schedule-pause', (message) => message.trackId === second.id && message.trackPositionSeconds === 8),
    nextMessage(host, 'seek-scheduled', (message) => message.requestId === 'host-seek-paused'),
  ]);
  assert.equal(hostSeekPause.resumePlayback, false);
  assert.equal(speakerSeekPause.resumePlayback, false);
  assert.equal(pausedSeekAck.resumePlayback, false);
});

test('Host departure closes the room and frees joined clients', async (t) => {
  const host = await connect();
  const speaker = await connect();
  t.after(async () => Promise.all([close(host), close(speaker)]));
  send(host, { type: 'create-room', username: 'Host' });
  const created = await nextMessage(host, 'room-created');
  send(speaker, { type: 'join-room', roomCode: created.snapshot.roomCode });
  await nextMessage(speaker, 'room-joined');
  await close(host);
  const closed = await nextMessage(speaker, 'room-closed');
  assert.equal(closed.reason, 'host-left');
  send(speaker, { type: 'create-room', username: 'New host' });
  const recreated = await nextMessage(speaker, 'room-created');
  assert.match(recreated.snapshot.roomCode, /^[A-Z2-9]{8}$/);
});

test('rejects untrusted WebSocket origins', async () => {
  const socket = new WebSocket('ws://127.0.0.1:' + port + '/signal', { origin: 'https://attacker.invalid' });
  const [error] = await Promise.race([
    once(socket, 'error'),
    delay(2_000).then(() => { throw new Error('Expected origin rejection'); }),
  ]);
  assert.ok(error);
  assert.ok(socket.readyState === WebSocket.CLOSED || socket.readyState === WebSocket.CLOSING);
});
