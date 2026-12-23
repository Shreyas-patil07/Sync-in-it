// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import WebSocket from 'ws';

const serviceToken = 'test-tune-fetcher-service-token';
const origin = 'http://localhost:5173';
const audioBytes = Buffer.from('ID3-TUNE-FETCHER-PHASE-5-FIXTURE');

let fetcherServer;
let roomServer;
let fetcherUrl;
let roomBaseUrl;
let roomPort;
let serverOutput = '';
let jobCounter = 0;
const jobs = new Map();
const idempotencyKeys = new Map();
const requests = [];

function json(response, status, value) {
  const body = JSON.stringify(value);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  });
  response.end(body);
}

async function readJson(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function createFetcherServer() {
  return createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const authorization = request.headers.authorization ?? '';
    requests.push({ method: request.method, path: url.pathname, authorization, key: request.headers['idempotency-key'] });

    if (authorization !== 'Bearer ' + serviceToken) {
      json(response, 401, { error: { code: 'authentication_required', message: 'A service token is required.' } });
      return;
    }

    if (request.method === 'GET' && url.pathname === '/api/audio/jamendo/search') {
      json(response, 200, { provider: 'jamendo', items: [{
        id: '123', title: 'Jamendo Fixture', creator: 'Fixture Artist', provider: 'jamendo',
        license: 'by', license_url: 'https://creativecommons.org/licenses/by/4.0/',
        download_allowed: false, download_url: 'https://prod-1.storage.jamendo.com/download/track/123/mp32/',
      }] });
      return;
    }

    if (request.method === 'GET' && url.pathname === '/api/search') {
      json(response, 200, {
        data: {
          tracks: {
            items: [{
              id: 1234567890123,
              title: 'Integration Fixture',
              name: 'Integration Fixture',
              artist: 'Fixture Artist',
              performer: { name: 'Fixture Artist' },
              album: { name: 'Fixture Album' },
              duration: 42_000,
            }],
          },
        },
        query: url.searchParams.get('q'),
        offset: Number(url.searchParams.get('offset') ?? 0),
        limit: Number(url.searchParams.get('limit') ?? 10),
        total: 1,
      });
      return;
    }

    if (request.method === 'POST' && url.pathname === '/v1/downloads') {
      const body = await readJson(request);
      const idempotencyKey = String(request.headers['idempotency-key'] ?? '');
      if (body.result_id === 222 && body.confirm_probable !== true) {
        json(response, 409, {
          error: {
            code: 'recording_confirmation_required',
            message: 'OMMR returned a probable match. Confirm before continuing.',
          },
        });
        return;
      }

      const existingId = idempotencyKeys.get(idempotencyKey);
      if (existingId) {
        json(response, 202, { job_id: existingId, status: 'queued', status_url: '/v1/downloads/' + existingId });
        return;
      }

      jobCounter += 1;
      const jobId = String(jobCounter).padStart(32, '0');
      jobs.set(jobId, {
        body,
        polls: 0,
        fileMode: body.result_id === 777 ? 'wrong-content-type'
          : body.result_id === 888 ? 'unsafe-redirect'
            : body.result_id === 999 ? 'oversized'
              : 'valid',
      });
      idempotencyKeys.set(idempotencyKey, jobId);
      json(response, 202, { job_id: jobId, status: 'queued', status_url: '/v1/downloads/' + jobId });
      return;
    }

    const statusMatch = /^\/v1\/downloads\/([a-f0-9]{32})$/.exec(url.pathname);
    if (request.method === 'GET' && statusMatch) {
      const job = jobs.get(statusMatch[1]);
      if (!job) {
        json(response, 404, { error: { code: 'job_not_found', message: 'Not found.' } });
        return;
      }

      job.polls += 1;
      if (job.body.result_id === 666) {
        json(response, 200, {
          job_id: statusMatch[1],
          status: 'failed',
          error: { code: 'download_failed', message: 'The source could not be processed.' },
        });
        return;
      }

      if (job.polls === 1) {
        json(response, 200, { job_id: statusMatch[1], status: 'running', progress: 35 });
        return;
      }

      const size = job.fileMode === 'oversized' ? 50 * 1024 * 1024 : audioBytes.length;
      json(response, 200, {
        job_id: statusMatch[1],
        status: 'completed',
        progress: 100,
        artifact: {
          format: 'mp3',
          content_type: 'audio/mpeg',
          size_bytes: size,
          duration_seconds: 12,
          expires_at: '2099-01-01T00:00:00Z',
        },
        file_url: '/v1/downloads/' + statusMatch[1] + '/file',
      });
      return;
    }

    const fileMatch = /^\/v1\/downloads\/([a-f0-9]{32})\/file$/.exec(url.pathname);
    if (request.method === 'GET' && fileMatch) {
      const job = jobs.get(fileMatch[1]);
      if (!job) {
        json(response, 404, { error: { code: 'artifact_not_found', message: 'Not found.' } });
      } else if (job.fileMode === 'unsafe-redirect') {
        response.writeHead(307, { location: 'https://untrusted.invalid/audio.mp3' });
        response.end();
      } else if (job.fileMode === 'wrong-content-type') {
        response.writeHead(200, {
          'content-type': 'audio/wav',
          'content-length': audioBytes.length,
        });
        response.end(audioBytes);
      } else if (job.fileMode === 'oversized') {
        response.writeHead(200, {
          'content-type': 'audio/mpeg',
          'content-length': String(50 * 1024 * 1024),
        });
        response.end();
      } else {
        response.writeHead(200, {
          'content-type': 'audio/mpeg',
          'content-length': audioBytes.length,
        });
        response.end(audioBytes);
      }
      return;
    }

    json(response, 404, { error: { code: 'not_found', message: 'No matching fake Tune Fetcher route.' } });
  });
}

async function reservePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function waitForRoomService() {
  const deadline = Date.now() + 8_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(roomBaseUrl + '/healthz');
      if (response.ok) return;
    } catch {
      await delay(50);
    }
  }
  throw new Error('Room service did not start. ' + serverOutput);
}

function connect() {
  const socket = new WebSocket('ws://127.0.0.1:' + roomPort + '/signal', { origin });
  const messages = [];
  socket.on('message', (raw) => {
    try { messages.push(JSON.parse(raw.toString())); } catch { /* assertions catch malformed messages */ }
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

function send(client, message) {
  client.socket.send(JSON.stringify(message));
}

async function nextMessage(client, type, predicate = () => true) {
  const existing = client.messages.find((message) => message.type === type && predicate(message));
  if (existing) return existing;
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error('Timed out waiting for ' + type + '. Messages: ' + JSON.stringify(client.messages)));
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

async function close(client) {
  if (!client || client.socket.readyState === WebSocket.CLOSED) return;
  client.socket.close();
  await Promise.race([once(client.socket, 'close'), delay(1_000)]);
}

async function createHostRoom(t) {
  const host = await connect();
  t.after(async () => close(host));
  send(host, { type: 'create-room', requestId: 'music-create-' + Math.random(), username: 'Music Host' });
  const created = await nextMessage(host, 'room-created');
  return { host, roomCode: created.snapshot.roomCode, hostToken: created.hostToken };
}

async function startImport(room, trackId = 123, idempotencyKey = 'music-import-test-key', overrides = {}) {
  return fetch(roomBaseUrl + '/music/add/' + room.roomCode, {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + room.hostToken,
      'content-type': 'application/json',
      'idempotency-key': idempotencyKey,
    },
    body: JSON.stringify({
      trackId,
      trackName: 'Fixture ' + trackId,
      authorizedUse: true,
      confirmProbable: false,
      ...overrides,
    }),
  });
}

test.before(async () => {
  fetcherServer = createFetcherServer();
  await new Promise((resolve, reject) => {
    fetcherServer.once('error', reject);
    fetcherServer.listen(0, '127.0.0.1', resolve);
  });
  const fetcherAddress = fetcherServer.address();
  fetcherUrl = 'http://127.0.0.1:' + fetcherAddress.port;

  roomPort = await reservePort();
  roomBaseUrl = 'http://127.0.0.1:' + roomPort;
  roomServer = spawn(process.execPath, ['server.mjs'], {
    cwd: new URL('.', import.meta.url),
    env: {
      ...process.env,
      PORT: String(roomPort),
      PUBLIC_URL: roomBaseUrl,
      NODE_ENV: 'test',
      TUNE_FETCHER_URL: fetcherUrl,
      TUNE_FETCHER_SERVICE_TOKEN: serviceToken,
      TUNE_FETCHER_ARTIFACT_HOSTS: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  roomServer.stdout.on('data', (chunk) => { serverOutput += chunk.toString(); });
  roomServer.stderr.on('data', (chunk) => { serverOutput += chunk.toString(); });
  await waitForRoomService();
});

test.after(async () => {
  if (roomServer) {
    roomServer.kill('SIGTERM');
    await Promise.race([once(roomServer, 'exit'), delay(2_000)]);
    if (roomServer.exitCode === null) roomServer.kill('SIGKILL');
  }
  if (fetcherServer?.listening) {
    await new Promise((resolve) => fetcherServer.close(resolve));
  }
});

test('music search forwards the service bearer token and preserves Tune Fetcher results', async () => {
  const response = await fetch(roomBaseUrl + '/music/search?q=' + encodeURIComponent('Integration Fixture'));
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.data.tracks.items[0].id, 1234567890123);
  assert.equal(payload.query, 'Integration Fixture');
  assert.ok(requests.some((item) => item.path === '/api/search' && item.authorization === 'Bearer ' + serviceToken));
});

test('music import is asynchronous and adds the completed MP3 through the existing queue path', async (t) => {
  const room = await createHostRoom(t);
  const speaker = await connect();
  t.after(async () => close(speaker));
  send(speaker, {
    type: 'join-room',
    requestId: 'music-speaker-join',
    roomCode: room.roomCode,
    username: 'Music Speaker',
  });
  await nextMessage(speaker, 'room-joined');
  await nextMessage(room.host, 'peer-joined');

  const started = await startImport(room, 123, 'music-import-success-001');
  assert.equal(started.status, 202);
  const accepted = await started.json();
  assert.equal(accepted.status, 'queued');
  assert.equal(typeof accepted.importId, 'string');
  assert.equal('track' in accepted, false);

  const unauthorizedStatus = await fetch(roomBaseUrl + accepted.statusUrl, {
    headers: { authorization: 'Bearer wrong-host-token-long-enough' },
  });
  assert.equal(unauthorizedStatus.status, 403);

  const statusUrl = roomBaseUrl + accepted.statusUrl;
  const runningResponse = await fetch(statusUrl, {
    headers: { authorization: 'Bearer ' + room.hostToken },
  });
  assert.equal(runningResponse.status, 200);
  assert.equal((await runningResponse.json()).status, 'running');

  const completedResponse = await fetch(statusUrl, {
    headers: { authorization: 'Bearer ' + room.hostToken },
  });
  assert.equal(completedResponse.status, 200);
  const completed = await completedResponse.json();
  assert.equal(completed.status, 'completed');
  assert.equal(completed.track.name, 'Fixture 123');
  assert.equal(completed.track.contentType, 'audio/mpeg');
  assert.equal(completed.track.size, audioBytes.length);

  await Promise.all([
    nextMessage(room.host, 'track-added', (message) => message.track?.id === completed.track.id),
    nextMessage(speaker, 'track-added', (message) => message.track?.id === completed.track.id),
    nextMessage(room.host, 'track-selected', (message) => message.trackId === completed.track.id),
    nextMessage(speaker, 'track-selected', (message) => message.trackId === completed.track.id),
  ]);

  const downloaded = await fetch(completed.track.url);
  assert.equal(downloaded.status, 200);
  assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), audioBytes);

  send(room.host, { type: 'track-ready', trackId: completed.track.id });
  send(speaker, { type: 'track-ready', trackId: completed.track.id });
  await Promise.all([
    nextMessage(room.host, 'track-readiness', (message) => message.trackId === completed.track.id && message.peers?.length === 2 && message.peers.every((peer) => peer.readyTrackIds.includes(completed.track.id))),
    nextMessage(speaker, 'track-readiness', (message) => message.trackId === completed.track.id && message.peers?.length === 2 && message.peers.every((peer) => peer.readyTrackIds.includes(completed.track.id))),
  ]);

  send(room.host, {
    type: 'play-request',
    requestId: 'music-play-regression',
    trackId: completed.track.id,
    trackPositionSeconds: 0,
  });
  const [hostPlay, speakerPlay] = await Promise.all([
    nextMessage(room.host, 'schedule-play', (message) => message.trackId === completed.track.id),
    nextMessage(speaker, 'schedule-play', (message) => message.trackId === completed.track.id),
  ]);
  assert.equal(hostPlay.serverTimeToExecute, speakerPlay.serverTimeToExecute);
});

test('probable match requires a second explicit confirmation before a job is accepted', async (t) => {
  const room = await createHostRoom(t);
  const key = 'probable-confirmation-001';

  const rejected = await startImport(room, 222, key);
  assert.equal(rejected.status, 409);
  assert.equal((await rejected.json()).error, 'recording_confirmation_required');

  const confirmed = await startImport(room, 222, key, { confirmProbable: true });
  assert.equal(confirmed.status, 202);
  assert.equal((await confirmed.json()).status, 'queued');

  const post = requests.filter((item) => item.method === 'POST' && item.path === '/v1/downloads').at(-1);
  assert.equal(post.key, key);
});

test('music import requires explicit authorized-use attestation', async (t) => {
  const room = await createHostRoom(t);
  const response = await startImport(room, 123, 'missing-attestation-001', { authorizedUse: false });

  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, 'authorized_use_required');
});

test('same idempotency key returns the existing import instead of creating a second job', async (t) => {
  const room = await createHostRoom(t);
  const key = 'duplicate-import-key-001';

  const first = await startImport(room, 123, key);
  const retry = await startImport(room, 123, key);
  const firstPayload = await first.json();
  const retryPayload = await retry.json();

  assert.equal(first.status, 202);
  assert.equal(retry.status, 202);
  assert.equal(retryPayload.importId, firstPayload.importId);
  assert.equal(retryPayload.statusUrl, firstPayload.statusUrl);
});

test('failed Tune Fetcher jobs do not create a room track', async (t) => {
  const room = await createHostRoom(t);
  const started = await startImport(room, 666, 'failed-import-001');
  const accepted = await started.json();

  const response = await fetch(roomBaseUrl + accepted.statusUrl, {
    headers: { authorization: 'Bearer ' + room.hostToken },
  });
  const status = await response.json();
  assert.equal(status.status, 'failed');
  assert.equal(status.error.code, 'download_failed');
  assert.equal(status.track, undefined);
});

test('room rejects unapproved storage redirects before following them', async (t) => {
  const room = await createHostRoom(t);
  const started = await startImport(room, 888, 'redirect-import-001');
  const accepted = await started.json();

  await fetch(roomBaseUrl + accepted.statusUrl, {
    headers: { authorization: 'Bearer ' + room.hostToken },
  });
  const response = await fetch(roomBaseUrl + accepted.statusUrl, {
    headers: { authorization: 'Bearer ' + room.hostToken },
  });
  const status = await response.json();
  assert.equal(status.status, 'failed');
  assert.equal(status.error.code, 'artifact_redirect_rejected');
});

test('room rejects non-MP3 artifact content types and artifacts exceeding room limits', async (t) => {
  for (const [trackId, key, expectedCode] of [
    [777, 'wrong-content-type-001', 'invalid_audio_content_type'],
    [999, 'oversized-artifact-001', 'audio_size_limit_exceeded'],
  ]) {
    const room = await createHostRoom(t);
    const started = await startImport(room, trackId, key);
    const accepted = await started.json();

    await fetch(roomBaseUrl + accepted.statusUrl, {
      headers: { authorization: 'Bearer ' + room.hostToken },
    });
    const response = await fetch(roomBaseUrl + accepted.statusUrl, {
      headers: { authorization: 'Bearer ' + room.hostToken },
    });
    const status = await response.json();
    assert.equal(status.status, 'failed');
    assert.equal(status.error.code, expectedCode);
    assert.equal(status.track, undefined);
  }
});

test('Jamendo search is host-protected and rechecks download permission on import', async (t) => {
  const room = await createHostRoom(t);
  const searchUrl = roomBaseUrl + '/music/jamendo/search/' + room.roomCode + '?q=fixture';
  assert.equal((await fetch(searchUrl)).status, 403);
  const search = await fetch(searchUrl, { headers: { authorization: 'Bearer ' + room.hostToken } });
  assert.equal(search.status, 200);
  const result = await search.json();
  assert.equal(result.items[0].download_allowed, false);
  assert.equal(result.items[0].download_url, undefined);
  const added = await fetch(roomBaseUrl + '/music/jamendo/add/' + room.roomCode, {
    method: 'POST', headers: { authorization: 'Bearer ' + room.hostToken, 'content-type': 'application/json' },
    body: JSON.stringify({ query: 'fixture', trackId: '123', authorizedUse: true }),
  });
  assert.equal(added.status, 403);
  assert.equal((await added.json()).error, 'download_not_allowed');
  assert.ok(requests.some((item) => item.path === '/api/audio/jamendo/search' && item.authorization === 'Bearer ' + serviceToken));
});

test('manual song discovery and import are Host-only, preserve selected metadata and never request an upstream download', async (t) => {
  const room = await createHostRoom(t);
  const start = requests.length;
  const discoverUrl = roomBaseUrl + '/music/catalog/search/' + room.roomCode + '?q=fixture';
  assert.equal((await fetch(discoverUrl)).status, 403);
  const headers = { authorization: 'Bearer ' + room.hostToken };
  const discovery = await fetch(discoverUrl, { headers });
  assert.equal(discovery.status, 200);
  const found = (await discovery.json()).items[0];
  assert.equal(found.title, 'Integration Fixture');
  assert.equal(found.artist, 'Fixture Artist');
  assert.equal(found.download_url, undefined);
  const directory = await mkdtemp(join(tmpdir(), 'sync-import-fixture-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const fixturePath = join(directory, 'fixture.wav');
  execFileSync(process.env.FFMPEG_PATH || 'ffmpeg', [
    '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=8000',
    '-t', '0.5', '-y', fixturePath,
  ]);
  const fixtureAudio = await readFile(fixturePath);
  const url = roomBaseUrl + '/music/manual/import/' + room.roomCode;
  const meta = {
    ...headers, 'content-type': 'audio/wav',
    'x-track-title': encodeURIComponent(found.title),
    'x-track-artist': encodeURIComponent(found.artist),
  };
  assert.equal((await fetch(url, { method: 'POST', body: fixtureAudio })).status, 403);
  assert.equal((await fetch(url, { method: 'POST', headers: meta, body: fixtureAudio })).status, 400);
  const authorized = { ...meta, 'x-authorized-use': 'true' };
  const rejected = await fetch(url, { method: 'POST', headers: authorized, body: Buffer.from('not media') });
  assert.equal(rejected.status, 422);
  const imported = await fetch(url, { method: 'POST', headers: authorized, body: fixtureAudio });
  assert.equal(imported.status, 201, await imported.clone().text());
  const { track } = await imported.json();
  assert.equal(track.name, found.title);
  assert.equal(track.artist, found.artist);
  assert.equal(track.provider, 'manual');
  assert.equal(track.contentType, 'audio/mpeg');
  const update = await nextMessage(room.host, 'track-added', (event) => event.track.id === track.id);
  assert.equal(update.track.id, track.id);
  assert.equal(room.host.messages.filter((event) => event.type === 'track-added').length, 1);
  const media = await fetch(track.url);
  assert.equal(media.status, 200);
  assert.equal(media.headers.get('content-type'), 'audio/mpeg');
  const bytes = Buffer.from(await media.arrayBuffer());
  assert.equal(bytes.length, track.size);
  assert.equal(bytes.subarray(0, 3).toString(), 'ID3');
  assert.deepEqual(requests.slice(start).map((entry) => entry.path), ['/api/search']);
});
