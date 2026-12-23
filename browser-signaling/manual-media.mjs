// SPDX-License-Identifier: Apache-2.0
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

export const MAX_MANUAL_MEDIA_BYTES = 40 * 1024 * 1024;
export const MAX_MANUAL_DURATION_SECONDS = 600;
const run = promisify(execFile);
const inputOptions = [
  '-protocol_whitelist', 'file,pipe',
  '-format_whitelist', 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,mp3,wav,ogg,flac,aac',
  '-max_alloc', '67108864',
];

export class MediaConversionError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function mediaCommand(tool, args, timeout, signal) {
  try {
    return await run(tool, args, {
      timeout, signal, killSignal: 'SIGKILL', maxBuffer: 64 * 1024, windowsHide: true,
    });
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new MediaConversionError(503, 'converter_unavailable', 'The server audio converter is unavailable.');
    }
    if (error.name === 'AbortError') throw new MediaConversionError(499, 'conversion_cancelled', 'Import cancelled.');
    if (error.killed) throw new MediaConversionError(504, 'conversion_timeout', 'Conversion took too long. Try a shorter file.');
    throw new MediaConversionError(422, 'invalid_media', 'This file could not be decoded as supported audio or video.');
  }
}

// Only local, user-uploaded bytes are accepted. No URL inputs or playlist demuxers.
export async function convertManualMedia(bytes, { title, artist = '', signal } = {}) {
  if (!Buffer.isBuffer(bytes) || !bytes.length) {
    throw new MediaConversionError(400, 'empty_media', 'Choose a non-empty media file.');
  }
  if (bytes.length > MAX_MANUAL_MEDIA_BYTES) {
    throw new MediaConversionError(413, 'media_too_large', 'The maximum input size is 40 MB.');
  }
  const directory = await mkdtemp(join(tmpdir(), 'sync-manual-'));
  try {
    const source = join(directory, 'source.media');
    const target = join(directory, 'converted.mp3');
    await writeFile(source, bytes, { mode: 0o600 });
    const { stdout } = await mediaCommand(process.env.FFPROBE_PATH || 'ffprobe', [
      '-v', 'error', ...inputOptions, '-select_streams', 'a:0',
      '-show_entries', 'stream=codec_type,duration:format=duration', '-of', 'json', source,
    ], 15_000, signal);
    let info;
    try { info = JSON.parse(stdout); } catch { /* reject malformed probe output below */ }
    const audioStream = info?.streams?.find((entry) => entry.codec_type === 'audio');
    const duration = Number(info?.format?.duration);
    const audioDuration = Number(audioStream?.duration);
    if (!audioStream || !Number.isFinite(duration) || duration <= 0) {
      throw new MediaConversionError(422, 'missing_audio', 'Choose a media file with a decodable audio stream and known duration.');
    }
    if (duration > MAX_MANUAL_DURATION_SECONDS) {
      throw new MediaConversionError(413, 'media_too_long', 'Choose a file no longer than 10 minutes.');
    }
    await mediaCommand(process.env.FFMPEG_PATH || 'ffmpeg', [
      '-nostdin', '-hide_banner', '-loglevel', 'error', '-xerror', ...inputOptions,
      '-threads', '1', '-i', source, '-map', '0:a:0', '-vn', '-sn', '-dn',
      '-t', String(MAX_MANUAL_DURATION_SECONDS), '-map_metadata', '-1',
      '-metadata', 'title=' + String(title || '').slice(0, 140),
      '-metadata', 'artist=' + String(artist || '').slice(0, 140),
      '-ar', '44100', '-ac', '2', '-c:a', 'libmp3lame', '-b:a', '128k',
      '-threads', '1', '-y', target,
    ], 120_000, signal);
    const output = await stat(target);
    if (!output.size || output.size > MAX_MANUAL_MEDIA_BYTES) {
      throw new MediaConversionError(422, 'invalid_output', 'Conversion produced an invalid audio file.');
    }
    const inspected = await mediaCommand(process.env.FFPROBE_PATH || 'ffprobe', [
      '-v', 'error', ...inputOptions, '-select_streams', 'a:0',
      '-show_entries', 'stream=codec_name:format=duration', '-of', 'json', target,
    ], 15_000, signal);
    const converted = JSON.parse(inspected.stdout);
    const convertedDuration = Number(converted.format?.duration);
    if (converted.streams?.[0]?.codec_name !== 'mp3'
      || !Number.isFinite(convertedDuration) || convertedDuration <= 0
      || (Number.isFinite(audioDuration) && audioDuration > 0 && convertedDuration < audioDuration - 1)
      || convertedDuration > MAX_MANUAL_DURATION_SECONDS + 1) {
      throw new MediaConversionError(422, 'invalid_output', 'Conversion did not produce the expected audio.');
    }
    return await readFile(target);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
