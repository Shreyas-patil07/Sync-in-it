// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { convertManualMedia, MediaConversionError } from './manual-media.mjs';

const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg';
const ffprobe = process.env.FFPROBE_PATH || 'ffprobe';

async function fixture(t, video = false, duration = 0.5) {
  const directory = await mkdtemp(join(tmpdir(), 'sync-fixture-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, video ? 'generated.mp4' : 'generated.wav');
  const audio = ['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=8000'];
  const videoInput = video ? ['-f', 'lavfi', '-i', 'color=c=blue:s=64x64:r=10'] : [];
  execFileSync(ffmpeg, ['-v', 'error', ...videoInput, ...audio, '-t', String(duration),
    ...(video ? ['-c:v', 'mpeg4', '-c:a', 'aac'] : ['-c:a', 'pcm_s16le']), '-y', path]);
  return { bytes: await readFile(path), directory };
}

for (const video of [false, true]) {
  test('manual file conversion produces tagged MP3 from ' + (video ? 'video' : 'audio'), async (t) => {
    const { bytes, directory } = await fixture(t, video);
    const result = await convertManualMedia(bytes, { title: 'Test recording', artist: 'Generated fixture' });
    const path = join(directory, 'result.mp3');
    await writeFile(path, result);
    const info = JSON.parse(execFileSync(ffprobe, [
      '-v', 'error', '-show_streams', '-show_format', '-of', 'json', path,
    ], { encoding: 'utf8' }));
    assert.equal(info.streams[0].codec_name, 'mp3');
    assert.equal(info.format.tags.title, 'Test recording');
    assert.equal(info.format.tags.artist, 'Generated fixture');
    assert.ok(Number(info.format.duration) >= 0.45);
  });
}

test('manual converter rejects invalid bytes and playlists without fetching URLs', async () => {
  for (const body of [Buffer.from('not media'), Buffer.from('#EXTM3U\nhttps://invalid.example/media.mp3\n')]) {
    await assert.rejects(convertManualMedia(body), (error) => error instanceof MediaConversionError && error.code === 'invalid_media');
  }
});

test('manual converter rejects duration over ten minutes', async (t) => {
  const { bytes } = await fixture(t, false, 601);
  await assert.rejects(convertManualMedia(bytes), (error) => error.code === 'media_too_long');
});

test('manual converter rejects empty input', async () => {
  await assert.rejects(convertManualMedia(Buffer.alloc(0)), (error) => error.code === 'empty_media');
});
