// 每次更新任何檔案後,都要改呢個版本號
const CACHE_VERSION = 'v5';
const CACHE_NAME = 'ledger-' + CACHE_VERSION;

// 快取檔案清單(新增檔案時要加落去)
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './ui.js',
  './calc.js',
  './stocks.js',
  './db.js',
  './dexie.min.js',
  './manifest.webmanifest',
  './icon/icon-180.png',
  './icon/icon-192.png',
  './icon/icon-512.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE_NAME).then(c => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// cache-first:先攞快取,冇先上網
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(hit => hit || fetch(req))
  );
});

self.addEventListener('message', e => {
  if (e.data === 'getVersion' && e.source) e.source.postMessage({ version: CACHE_VERSION });
});
