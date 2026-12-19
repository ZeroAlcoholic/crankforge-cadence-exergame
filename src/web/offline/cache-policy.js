/**
 * What the service worker does with each request. Pure functions, shared by the worker and
 * its tests.
 *
 *  - asset:   big files under assets/ (models, textures, skies, music). Kept on the phone and
 *             served from there until asset-manifest.json gives the file a new fingerprint.
 *  - library: versioned library URLs on the CDN (three.js, Tone.js). The URL names the version,
 *             so its content never changes: kept on the phone for good.
 *  - code:    the game's own pages and scripts. The network first, so a deploy shows up at
 *             once; the phone's copy only when offline. This is what keeps a phone from being
 *             stuck on an old version.
 *  - pass:    everything else (other origins, non-GET): not touched.
 */
export const CACHE_NAMES = Object.freeze({
  asset: 'crankforge-assets-v1',
  library: 'crankforge-libraries-v1',
  code: 'crankforge-code-v1',
});
export const LIBRARY_HOSTS = Object.freeze(['esm.sh', 'unpkg.com', 'cdn.jsdelivr.net', 'www.gstatic.com']);
export const MANIFEST_FILE = 'asset-manifest.json';

/** @param {string} method @param {string} url absolute @param {string} scope absolute, ends with / */
export function classify(method, url, scope) {
  if (method !== 'GET') return 'pass';
  const u = new URL(url);
  if (!url.startsWith(scope)) {
    return LIBRARY_HOSTS.includes(u.hostname) && isVersionedPath(u.pathname) ? 'library' : 'pass';
  }
  const rel = assetPath(url, scope);
  if (rel === MANIFEST_FILE) return 'code';
  return rel.startsWith('assets/') ? 'asset' : 'code';
}

/** A path that names its version (name@1.2.3, or /versioned/.../1.5.7/ as the Draco decoder does). */
function isVersionedPath(pathname) {
  return /@\d/.test(pathname) || /\/versioned\/(?:[^/]+\/)*\d+\.\d+(?:\.\d+)?\//.test(pathname);
}

/** Path of a same-scope URL relative to the scope, without query or hash. */
export function assetPath(url, scope) {
  const u = new URL(url);
  return decodeURIComponent(u.pathname.slice(new URL(scope).pathname.length));
}

/**
 * Whether a stored copy of an asset may be served. Without a fingerprint list (offline on
 * first start of the worker) the stored copy is the best there is.
 */
export function storedAssetIsCurrent(storedHash, manifest, rel) {
  if (!manifest) return true;
  const want = manifest.files?.[rel];
  if (!want) return false; // not a known asset: ask the network
  return storedHash === want;
}

/**
 * "bytes=a-b" against a body of `size` bytes -> { start, end } (inclusive), or null when the
 * header cannot be satisfied. Audio streaming asks for byte ranges; a whole-file answer to a
 * range request breaks seeking in some players.
 */
export function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec((header || '').trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let start;
  let end;
  if (m[1] === '') {
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start > end || start >= size) return null;
  return { start, end };
}
