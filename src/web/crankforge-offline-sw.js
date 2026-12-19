/**
 * Service worker: keeps the game's big files on the phone (see offline/cache-policy.js).
 *
 * Errors are not hidden: a request the worker cannot answer from the network or the phone
 * fails as a normal network error, and the page reports it like any failed load.
 */
import {
  CACHE_NAMES, MANIFEST_FILE, classify, assetPath, storedAssetIsCurrent, parseRange,
} from './offline/cache-policy.js';

const SCOPE = self.registration.scope;
const HASH_HEADER = 'x-crankforge-asset-hash';
let manifest = null;
let manifestLoad = null;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = new Set(Object.values(CACHE_NAMES));
    for (const name of await caches.keys()) {
      if (name.startsWith('crankforge-') && !keep.has(name)) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const kind = classify(req.method, req.url, SCOPE);
  if (kind === 'pass') return;
  if (kind === 'asset') event.respondWith(serveAsset(req, event));
  else if (kind === 'library') event.respondWith(serveLibrary(req));
  else event.respondWith(serveCode(req, event));
});

self.addEventListener('message', (event) => {
  if (event.data?.type !== 'keep-loaded' || !Array.isArray(event.data.urls)) return;
  event.waitUntil(keepLoaded(event.data.urls));
});

/** Store files the page loaded before this worker controlled it (they are in the HTTP cache). */
async function keepLoaded(urls) {
  let failed = 0;
  for (const url of new Set(urls)) {
    const req = new Request(url);
    const kind = classify('GET', url, SCOPE);
    try {
      if (kind === 'asset') await serveAsset(req);
      else if (kind === 'library') await serveLibrary(req);
      else if (kind === 'code') {
        const cache = await caches.open(CACHE_NAMES.code);
        if (!(await cache.match(req))) {
          const res = await fetch(req);
          if (res.ok) await cache.put(req, res);
        }
      }
    } catch (err) {
      failed += 1;
      console.warn(`[offline] could not keep ${url}:`, err?.message || err);
    }
  }
  if (failed) console.warn(`[offline] ${failed} loaded files were not kept; they load from the network next time`);
}

/** The fingerprint list: fetched again each time a page of the game is opened. */
async function loadManifest(fromNetwork) {
  if (fromNetwork || !manifestLoad) {
    manifestLoad = (async () => {
      const url = new URL(MANIFEST_FILE, SCOPE).href;
      try {
        const res = await fetch(url, { cache: 'no-cache' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        (await caches.open(CACHE_NAMES.code)).put(url, res.clone());
        manifest = await res.json();
      } catch (err) {
        const stored = await caches.match(url);
        manifest = stored ? await stored.json() : null;
        console.warn('[offline] fingerprint list from the network failed; using the stored one:', err?.message || err);
      }
      return manifest;
    })();
  }
  return manifestLoad;
}

async function serveAsset(req, event = null) {
  const rel = assetPath(req.url, SCOPE);
  const current = await loadManifest(false);
  const cache = await caches.open(CACHE_NAMES.asset);
  const key = new URL(rel, SCOPE).href;
  let stored = await cache.match(key);
  const fresh = stored && storedAssetIsCurrent(stored.headers.get(HASH_HEADER), current, rel);
  if (!fresh && event && req.headers.has('range')) {
    // Streaming audio asks for parts: answer from the network at once so the music starts
    // without waiting for the whole file, and store the whole file in the background.
    event.waitUntil(storeAsset(cache, key, rel, current).catch((err) => {
      console.warn(`[offline] ${rel} could not be stored:`, err?.message || err);
    }));
    try {
      return await fetch(req);
    } catch (err) {
      if (!stored) throw err;
      return withRange(req, stored);
    }
  }
  if (!fresh) {
    try {
      // The whole file, even when the page asked for a part: the part is cut from it below.
      stored = await storeAsset(cache, key, rel, current);
    } catch (err) {
      if (!stored) throw err; // nothing on the phone either: a real failure
      console.warn(`[offline] ${rel}: network failed, serving the stored copy:`, err?.message || err);
    }
  }
  return withRange(req, stored);
}

/** Download the whole file and keep it, tagged with its fingerprint. */
async function storeAsset(cache, key, rel, current) {
  const res = await fetch(key, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = await res.arrayBuffer();
  const headers = new Headers(res.headers);
  headers.set(HASH_HEADER, current?.files?.[rel] || '');
  headers.set('content-length', String(body.byteLength));
  const stored = new Response(body, { status: 200, headers });
  await cache.put(key, stored.clone());
  return stored;
}

async function withRange(req, res) {
  const range = req.headers.get('range');
  if (!range) return res;
  const body = await res.arrayBuffer();
  const r = parseRange(range, body.byteLength);
  const headers = new Headers(res.headers);
  if (!r) {
    headers.set('content-range', `bytes */${body.byteLength}`);
    return new Response(null, { status: 416, headers });
  }
  headers.set('content-range', `bytes ${r.start}-${r.end}/${body.byteLength}`);
  headers.set('content-length', String(r.end - r.start + 1));
  return new Response(body.slice(r.start, r.end + 1), { status: 206, headers });
}

async function serveLibrary(req) {
  const cache = await caches.open(CACHE_NAMES.library);
  const stored = await cache.match(req);
  if (stored) return stored;
  const res = await fetch(req);
  if (res.ok) await cache.put(req, res.clone());
  return res;
}

async function serveCode(req, event) {
  if (req.mode === 'navigate') event.waitUntil(loadManifest(true));
  const cache = await caches.open(CACHE_NAMES.code);
  try {
    // A page request cannot be re-sent with options; its URL can.
    const res = await fetch(req.mode === 'navigate' ? req.url : req, { cache: 'no-cache' });
    if (res.ok) await cache.put(req, res.clone());
    return res;
  } catch (err) {
    const stored = await cache.match(req, { ignoreSearch: req.mode === 'navigate' });
    if (stored) return stored;
    throw err;
  }
}
