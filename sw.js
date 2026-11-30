// Service worker : permet de rouvrir l'application hors ligne (lecture seule).
// Réseau d'abord pour les fichiers de l'app (mises à jour immédiates), cache en secours.
// Les appels Supabase (API, Realtime, Auth) ne sont jamais mis en cache.
const CACHE = 'fafe-trip-v3';
const SHELL = [
  './', './index.html', './style.css', './app.js', './config.js', './supabase.js', './auth.js', './manifest.webmanifest',
  './data/defaults.json', './assets/icons/icon.svg', './assets/images/route.svg',
  './js/money.js', './js/finance.js', './js/transport.js', './js/ledger.js', './js/menus.js', './js/snapshot.js',
  './js/store.js', './js/local.js', './js/ui.js', './js/charts.js', './js/derive.js', './js/fx.js', './js/effects.js',
  './js/views/dashboard.js', './js/views/budget.js', './js/views/simulator.js', './js/views/pot.js', './js/views/expenses.js',
  './js/views/transport.js', './js/views/organisation.js', './js/views/checklists.js', './js/views/planning.js',
  './js/views/menus.js', './js/views/guide.js', './js/views/settings.js', './js/views/common.js',
];
const CDN = /^https:\/\/(cdn\.jsdelivr\.net|unpkg\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)\//;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  if (!sameOrigin && !CDN.test(req.url)) return; // Supabase et autres : jamais en cache
  e.respondWith(
    (sameOrigin ? fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }) : fetch(req))
      .then((res) => {
        if (res && (res.ok || res.type === 'opaque')) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: sameOrigin }).then((hit) => hit || (req.mode === 'navigate' ? caches.match('./index.html') : Response.error()))),
  );
});
