// Caches every game file so the whole collection works offline after one visit.
// When you add a game, list its files here and bump CACHE.
const CACHE = 'phone-games-v12';
const FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon.svg',
  './games/pickup-jam/index.html',
  './games/pickup-jam/logic.js',
  './games/pickup-jam/game.js',
  './games/sand-jars/index.html',
  './games/sand-jars/logic.js',
  './games/sand-jars/game.js',
  './games/harvest-hustle/index.html',
  './games/harvest-hustle/logic.js',
  './games/harvest-hustle/game.js',
  './games/bubble-reef/index.html',
  './games/bubble-reef/logic.js',
  './games/bubble-reef/game.js',
  './games/arrow-exit/index.html',
  './games/arrow-exit/logic.js',
  './games/arrow-exit/game.js',
  './games/pixel-sift/index.html',
  './games/pixel-sift/logic.js',
  './games/pixel-sift/game.js'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Serve from cache first; refresh the cache in the background when online.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((hit) => {
      const net = fetch(e.request)
        .then((res) => {
          if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
          return res;
        })
        .catch(() => hit);
      return hit || net;
    })
  );
});
