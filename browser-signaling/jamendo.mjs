// SPDX-License-Identifier: Apache-2.0
const MAX_REDIRECTS = 3;

export function jamendoDownloadUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || !url.hostname.endsWith('.storage.jamendo.com')
      || url.username || url.password || url.hash || (url.port && url.port !== '443')
      || [...url.searchParams.keys()].some((key) => key.toLowerCase() === 'client_id')) return null;
    return url;
  } catch { return null; }
}

export function jamendoItem(item) {
  if (!item || item.provider !== 'jamendo' || !/^[0-9]{1,20}$/.test(item.id)
    || typeof item.title !== 'string' || !item.title.trim()
    || typeof item.creator !== 'string' || !item.creator.trim()) return null;
  const sourcePage = 'https://www.jamendo.com/track/' + item.id;
  let license;
  try {
    license = new URL(item.license_url);
    if (license.origin !== 'https://creativecommons.org' || license.username || license.password
      || license.search || license.hash
      || !/^\/licenses\/(by|by-sa|by-nd|by-nc|by-nc-sa|by-nc-nd)\/(?:[1-4]\.0|2\.5)\/?$/.test(license.pathname)) return null;
  } catch { return null; }
  const downloadUrl = item.download_allowed === true ? jamendoDownloadUrl(item.download_url) : null;
  return {
    id: String(item.id), title: item.title.trim().slice(0, 140), creator: item.creator.trim().slice(0, 140),
    provider: 'jamendo', license: String(item.license ?? '').slice(0, 40),
    license_url: license.href, source_page_url: sourcePage,
    download_allowed: Boolean(downloadUrl), download_url: downloadUrl?.href ?? null,
    duration_ms: Number.isSafeInteger(item.duration_ms) ? item.duration_ms : null,
  };
}

export async function fetchJamendoAudio(value, maximumBytes, fetchImpl = fetch) {
  let target = jamendoDownloadUrl(value);
  if (!target) throw new Error('The authorized audio URL is invalid.');
  const signal = AbortSignal.timeout(60_000);
  let response;
  for (let count = 0; count <= MAX_REDIRECTS; count++) {
    response = await fetchImpl(target, { redirect: 'manual', signal, headers: { 'accept-encoding': 'identity' } });
    if (![301, 302, 303, 307, 308].includes(response.status)) break;
    const location = response.headers.get('location');
    await response.body?.cancel();
    target = location ? jamendoDownloadUrl(new URL(location, target).href) : null;
    if (!target || count === MAX_REDIRECTS) throw new Error('The audio redirect was rejected.');
  }
  if (response.status !== 200 || !response.body) {
    await response.body?.cancel();
    throw new Error('The authorized MP3 is unavailable.');
  }
  const lengthHeader = response.headers.get('content-length');
  const length = lengthHeader === null ? null : Number(lengthHeader);
  if (length !== null && (!Number.isSafeInteger(length) || length <= 0 || length > maximumBytes)) {
    await response.body.cancel();
    throw Object.assign(new Error('The audio exceeds the room file limit or has an invalid size.'), { status: 413 });
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of response.body) {
    total += chunk.length;
    if (total > maximumBytes) throw Object.assign(new Error('The audio exceeds the room file limit.'), { status: 413 });
    chunks.push(Buffer.from(chunk));
  }
  const audio = Buffer.concat(chunks, total);
  if (!total || (length !== null && total !== length)
    || !(audio.subarray(0, 3).equals(Buffer.from('ID3')) || (total >= 2 && audio[0] === 0xff && (audio[1] & 0xe0) === 0xe0))) {
    throw new Error('Jamendo did not return a complete MP3 file.');
  }
  return audio;
}
