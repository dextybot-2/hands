const CACHE_NAME = 'handflow-studio-v1';
const APP_ROOT = new URL('./', self.registration.scope);
const APP_SHELL = new URL('index.html', APP_ROOT);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        cache.addAll([
          APP_SHELL,
          new URL('manifest.webmanifest', APP_ROOT),
          new URL('icons/icon-192.png', APP_ROOT),
          new URL('icons/icon-512.png', APP_ROOT),
        ]),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key.startsWith('handflow-studio-') && key !== CACHE_NAME).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      if (request.mode === 'navigate') {
        try {
          const response = await fetch(request);
          if (response.ok) {
            await cache.put(APP_SHELL, response.clone()).catch((error) => console.warn('Unable to update app shell:', error));
          }
          return response;
        } catch (error) {
          const shell = await cache.match(APP_SHELL);
          if (shell) return shell;
          throw error;
        }
      }

      const cached = await cache.match(request);
      if (cached) return cached;

      const response = await fetch(request);
      if (response.ok) {
        await cache.put(request, response.clone()).catch((error) => {
          console.warn('Unable to cache app resource:', error);
        });
      }
      return response;
    }),
  );
});
