// Pocket Splitter offline cache.
// Page files: network first, so updates arrive; cached copy when offline.
// Runtime and models: cache first, since they never change at the same address.
const SHELL = 'ps-shell-v1', BIG = 'ps-big-v1';
const SHELL_FILES = ['./', 'index.html', 'dsp.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];
const RUNTIME_FILES = ['vendor/ort.min.js', 'vendor/lame.min.js', 'vendor/ort-wasm-simd-threaded.jsep.mjs', 'vendor/ort-wasm-simd-threaded.jsep.wasm'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    await (await caches.open(SHELL)).addAll(SHELL_FILES);
    await (await caches.open(BIG)).addAll(RUNTIME_FILES);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== SHELL && k !== BIG) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const big = url.pathname.includes('/vendor/') || url.pathname.includes('/models/');
  e.respondWith(big ? cacheFirst(e.request) : networkFirst(e.request));
});

async function cacheFirst(req) {
  const cache = await caches.open(BIG);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) await cache.put(req, res.clone());
  return res;
}

async function networkFirst(req) {
  const cache = await caches.open(SHELL);
  try {
    const res = await fetch(req);
    if (res.ok) await cache.put(req, res.clone());
    return res;
  } catch (err) {
    return (await cache.match(req)) || (await cache.match('index.html')) || Response.error();
  }
}
