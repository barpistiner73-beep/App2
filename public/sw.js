/**
 * CoachMe / FitPulse PWA Service Worker
 * Caches only static shell assets; never caches /api/** or Firebase Auth/Firestore requests.
 */
const SHELL_CACHE = 'fitpulse-shell-v3';
const SHELL_ASSETS = [
  '/',
  '/index.html',
  '/style.css',
  '/app.js',
  '/firebase-config.js',
  '/data.js',
  '/src/domainSchema.js',
  '/src/foodRecord.js',
  '/src/foodCategories.js',
  '/src/foodDatabaseManager.js',
  '/src/foodsDatabase.js',
  '/src/index.js',
  '/src/exerciseDatasetCatalog.js',
  '/manifest.json',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
  '/icons/icon.svg'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then(cache => cache.addAll(SHELL_ASSETS).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(key => key !== SHELL_CACHE).map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Never intercept cross-origin requests (Firebase, Google Auth, OpenFoodFacts, CDNs)
  if (url.origin !== self.location.origin) return;
  // Never intercept or cache API calls or Firebase Auth handler routes
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/__/')) return;

  event.respondWith(
    fetch(req)
      .then(networkRes => {
        if (networkRes && networkRes.ok && networkRes.type === 'basic') {
          const clone = networkRes.clone();
          caches.open(SHELL_CACHE).then(cache => cache.put(req, clone)).catch(() => {});
        }
        return networkRes;
      })
      .catch(() => caches.match(req).then(cached => cached || (req.mode === 'navigate' ? caches.match('/index.html') : undefined)))
  );
});
