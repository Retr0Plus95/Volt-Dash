// Volt Dash offline support. Same-origin GET requests only; nothing is ever sent anywhere.
// The page and code are fetched fresh when online (so updates arrive) and served from the cache offline.
const CACHE = 'voltdash-__VERSION__';
const FILES = ['./', 'index.html', 'style.css', 'game.js', 'manifest.webmanifest',
  'fonts/chakra-petch-500.woff2', 'fonts/chakra-petch-600.woff2', 'fonts/chakra-petch-700.woff2',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('voltdash-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  const fresh = /\.(woff2|png)$/.test(url.pathname) ? null : fetch(req).then(res => { if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); } return res; });
  e.respondWith(fresh ? fresh.catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('index.html'))) : caches.match(req).then(r => r || fetch(req)));
});
