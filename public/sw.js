// Service Worker for LC Boutique PWA (Production App Shell + Push Notifications)
const CACHE_NAME = 'lc-store-shell-v10';
const IS_DEV_HOST =
  self.location.hostname.startsWith('ais-dev-') ||
  self.location.hostname === 'localhost' ||
  self.location.hostname === '127.0.0.1';

const APP_SHELL_ASSETS = [
  '/manifest.json',
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  if (IS_DEV_HOST) return;
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(APP_SHELL_ASSETS).catch(() => {});
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      await self.clients.claim();

      const keys = await caches.keys();
      const deletedAny = keys.some((k) => IS_DEV_HOST || k !== CACHE_NAME);
      await Promise.all(
        keys.map((key) => {
          if (IS_DEV_HOST || key !== CACHE_NAME) {
            return caches.delete(key);
          }
          return Promise.resolve(false);
        })
      );

      if (IS_DEV_HOST) {
        if (deletedAny) {
          const clientsList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
          await Promise.all(
            clientsList.map((client) =>
              'navigate' in client ? client.navigate(client.url).catch(() => {}) : Promise.resolve()
            )
          );
        }
        return;
      }

      if (self.registration.navigationPreload) {
        await self.registration.navigationPreload.enable().catch(() => {});
      }
    })()
  );
});

self.addEventListener('fetch', (event) => {
  if (IS_DEV_HOST) return;

  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // Skip cross-origin requests, Vite dev paths, and backend API routes
  if (
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/@') ||
    url.pathname.startsWith('/node_modules/')
  ) {
    return;
  }

  // Network-First with fast fallback to cache for HTML navigation so new deploys never load stale chunk hashes
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        try {
          const preloadResponse = await event.preloadResponse;
          if (preloadResponse && preloadResponse.ok) {
            cache.put('/index.html', preloadResponse.clone());
            return preloadResponse;
          }
          const networkResponse = await Promise.race([
            fetch(request),
            new Promise((_, reject) => setTimeout(() => reject(new Error('nav-timeout')), 2500)),
          ]);
          if (networkResponse && networkResponse.ok) {
            cache.put('/index.html', networkResponse.clone());
            return networkResponse;
          }
        } catch {
          // Fall through to cached shell when offline or timed out
        }
        return (await cache.match('/index.html')) || (await cache.match('/')) || fetch(request);
      })()
    );
    return;
  }

  // Static hashed assets & icons: Stale-While-Revalidate
  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(request, { ignoreSearch: true });
      const fetchPromise = fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.ok) {
            cache.put(request, networkResponse.clone());
          }
          return networkResponse;
        })
        .catch(() => cached || Response.error());

      return cached || fetchPromise;
    })
  );
});

// Listen to message events from the main window to trigger notifications directly through SW
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SHOW_NOTIFICATION') {
    const { title, options } = event.data;
    self.registration.showNotification(title, {
      ...options,
      renotify: true,
      requireInteraction: false,
    });
  }
});

// Handle incoming Web Push
self.addEventListener('push', (event) => {
  let data = { title: 'متجر LC', body: 'تحديث جديد لطلبك' };
  try {
    if (event.data) {
      data = event.data.json();
    }
  } catch (e) {
    if (event.data) {
      data.body = event.data.text();
    }
  }

  const options = {
    body: data.body || 'لديك تنبيه جديد من متجر LC',
    icon: data.icon || '/pwa-192x192.png',
    badge: '/icon.svg',
    vibrate: [200, 100, 200],
    data: data.data || { url: '/' },
    renotify: true,
    tag: data.tag || `lc-push-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
  };

  event.waitUntil(self.registration.showNotification(data.title || 'متجر LC', options));
});

// Handle Notification Click (Focus or Open App Window)
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl =
    event.notification.data && event.notification.data.url ? event.notification.data.url : '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url && 'focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
