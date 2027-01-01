const CACHE = 'spoti-swipe-v10';
const BASE_URL = new URL('./', self.registration.scope);
const CORE = ['./', './index.html', './manifest.webmanifest', './icon.svg'].map(path => new URL(path, BASE_URL).href);

self.addEventListener('install', event => {
  event.waitUntil(Promise.all([caches.open(CACHE).then(cache => cache.addAll(CORE)), self.skipWaiting()]));
});

self.addEventListener('activate', event => {
  event.waitUntil(Promise.all([
    caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('spoti-swipe-') && key !== CACHE).map(key => caches.delete(key)))),
    self.clients.claim(),
  ]));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then(response => {
      if (response.ok && !new URL(request.url).searchParams.has('code')) { const copy = response.clone(); caches.open(CACHE).then(cache => cache.put(BASE_URL.href, copy)); }
      return response;
    }).catch(async () => (await caches.match(BASE_URL.href)) || caches.match(new URL('./index.html', BASE_URL))));
    return;
  }

  event.respondWith(fetch(request).then(response => {
    if (response.ok) { const copy = response.clone(); caches.open(CACHE).then(cache => cache.put(request, copy)); }
    return response;
  }).catch(() => caches.match(request)));
});
