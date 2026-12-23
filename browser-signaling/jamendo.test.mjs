import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchJamendoAudio, jamendoItem, jamendoDownloadUrl } from './jamendo.mjs';
const url = 'https://prod-1.storage.jamendo.com/download/track/123/mp32/';
const bytes = Buffer.from('ID3fixture');
const item = { id: '123', title: 'Fixture', creator: 'Artist', provider: 'jamendo', license: 'by',
  license_url: 'https://creativecommons.org/licenses/by/4.0/', download_allowed: true, download_url: url };
test('Jamendo normalization enforces permission and safe URL', () => {
  assert.equal(jamendoItem(item).download_url, url);
  assert.equal(jamendoItem({...item, download_allowed: false}).download_url, null);
  assert.equal(jamendoItem({...item, download_url: 'https://example.com/audio'}).download_url, null);
  assert.equal(jamendoDownloadUrl('https://prod-1.storage.jamendo.com/?client_id=secret'), null);
  assert.equal(jamendoItem({...item, license_url: 'https://example.com/license'}), null);
});
test('MP3 bytes returned even if Jamendo labels file text/html', async () => {
  const actual = await fetchJamendoAudio(url, 100, async (target, options) => {
    assert.equal(target.href, url); assert.equal(options.redirect, 'manual');
    assert.equal(options.headers.authorization, undefined);
    return new Response(bytes, { headers: { 'content-type': 'text/html', 'content-length': String(bytes.length) } });
  });
  assert.deepEqual(actual, bytes);
});
test('reject HTML, excessive bytes and unsafe redirects', async () => {
  await assert.rejects(fetchJamendoAudio(url, 100, async () => new Response('<html>error</html>')), /complete MP3/);
  await assert.rejects(fetchJamendoAudio(url, 3, async () => new Response(bytes)), /limit/);
  await assert.rejects(fetchJamendoAudio(url, 100, async () => new Response(null, { status: 302, headers: { location: 'https://example.com' } })), /redirect/);
});
