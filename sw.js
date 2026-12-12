// Offline support: the app files are kept on the phone so it opens without internet.
// Data changes made offline wait in the app's own queue and are sent when internet is back.
const VERSION = 'mxk99g57';
const CACHE = 'fm-' + VERSION;
const BUILT = ["dist/app.js","dist/c-23CE27BT.js","dist/c-427Z5ASM.js","dist/c-JQAHT65L.js","dist/c-OPT5BY63.js","dist/c-PCRYEWJS.js","dist/c-XJNZ5CF3.js"];
const FILES = ['./', 'index.html', 'styles.css', 'config.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'].concat(BUILT);

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.indexOf('fm-') === 0 && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin && url.pathname.indexOf('/api/') === 0) return; // live data: never cached
  if (url.origin === location.origin) {
    // own files: network first (so updates arrive), cache when offline
    e.respondWith(fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))));
  } else if (url.hostname.indexOf('fonts.g') === 0) {
    // Google Fonts: cache first
    e.respondWith(caches.match(req).then((r) => r || fetch(req).then((res) => {
      const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); return res;
    })));
  }
  // Server calls are not cached here: the app keeps its own copy of the data.
});
