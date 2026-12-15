// Service worker for the Dhafra Guard field app (field.html).
// Lives at the repo root so its scope covers field.html. It only answers
// requests made by the field app; the desktop command centre (index.html)
// always goes straight to the network.
//
// Strategy
// - Pages (field.html): network first, cached copy when offline.
// - Scripts, styles, manifest: network first, cached copy when offline.
// - Fonts, icons, images: cache first.
// App state lives in localStorage and syncs with scripts/serve.py when it is reachable.

const VERSION = 'dg-field-v6';
const SHELL = [
  'field.html',
  'manifest.webmanifest',
  'src/field/field.js',
  'src/field/field.css',
  'src/brand/tokens.css',
  'src/brand/brand.css',
  'src/brand/logo.js',
  'src/ui/persist.js',
  'src/ui/dom.js',
  'src/ui/components.js',
  'src/ui/scene.js',
  'src/ui/auth.js',
  'src/ui/map.js',
  'src/ui/detector.js',
  'src/field/nav.js',
  'src/domain/attention.js',
  'src/domain/route.js',
  'src/domain/fleet.js',
  'src/domain/store.js',
  'src/domain/lifecycle.js',
  'src/domain/permissions.js',
  'src/domain/priority.js',
  'src/domain/geo.js',
  'data/fixtures/al-mirfa.js',
  'vendor/fonts/poppins/poppins-400.woff2',
  'vendor/fonts/poppins/poppins-500.woff2',
  'vendor/fonts/poppins/poppins-600.woff2',
  'vendor/fonts/poppins/poppins-700.woff2',
  'assets/brand/kit/emblem-transparent.png',
  'assets/brand/kit/horizontal-transparent.png',
  'assets/brand/icons/favicon-32.png',
  'assets/brand/icons/icon-192.png',
  'assets/brand/icons/icon-512.png',
  'assets/brand/icons/maskable-512.png',
  'assets/brand/icons/apple-touch-icon-180.png',
  'assets/media/stills/beach-tideline-a.jpg',
  'assets/media/stills/beach-tideline-b.jpg',
  'assets/media/stills/coast-golden-a.jpg',
  'assets/media/stills/coast-golden-b.jpg',
  'assets/media/stills/corniche-a.jpg',
  'assets/media/stills/corniche-b.jpg',
  'assets/media/stills/crew-cleanup-a.jpg',
  'assets/media/stills/crew-cleanup-b.jpg',
  'assets/media/stills/mangrove-edge-a.jpg',
  'assets/media/stills/mangrove-edge-b.jpg',
];

const scopeUrl = (path) => new URL(path, self.registration.scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    // Add one by one so a single missing file does not block the install.
    await Promise.all(SHELL.map((p) => cache.add(new Request(scopeUrl(p), { cache: 'reload' })).catch(() => null)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('dg-field-') && k !== VERSION).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'cache-status') {
    event.waitUntil((async () => {
      const cache = await caches.open(VERSION);
      const keys = await cache.keys();
      event.source?.postMessage({ type: 'cache-status', version: VERSION, entries: keys.length, shell: SHELL.length });
    })());
  }
});

const isFieldPage = (url) => /\/field\.html$/.test(url.pathname);

async function fromFieldApp(event, url) {
  if (event.request.mode === 'navigate') return isFieldPage(url);
  const id = event.clientId || event.resultingClientId;
  if (!id) return false;
  const client = await self.clients.get(id);
  return !!client && isFieldPage(new URL(client.url));
}

async function networkFirst(request) {
  const cache = await caches.open(VERSION);
  try {
    const res = await fetch(request);
    if (res.ok) cache.put(request, res.clone());
    return res;
  } catch {
    const hit = (await cache.match(request, { ignoreSearch: true })) || (await cache.match(scopeUrl('field.html')));
    return hit || new Response('<!doctype html><meta charset="utf-8"><title>Offline</title><p style="font-family:system-ui;padding:24px">You are offline and this page is not saved on the device yet.</p>', { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(VERSION);
  const hit = await cache.match(request, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) cache.put(request, res.clone());
  return res;
}

async function staleWhileRevalidate(event) {
  const cache = await caches.open(VERSION);
  const hit = await cache.match(event.request, { ignoreSearch: true });
  const refresh = fetch(event.request)
    .then((res) => { if (res.ok) cache.put(event.request, res.clone()); return res; })
    .catch(() => null);
  if (hit) {
    event.waitUntil(refresh);
    return hit;
  }
  return (await refresh) || new Response('', { status: 504, statusText: 'Offline' });
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/sw.js')) return;
  if (url.pathname.includes('/api/')) return; // shared state service: always live, never cached

  event.respondWith((async () => {
    if (!(await fromFieldApp(event, url))) return fetch(request);
    if (request.mode === 'navigate' || request.destination === 'document') return networkFirst(request);
    if (/\.(woff2?|png|jpe?g|webp|svg|ico)$/i.test(url.pathname)) return cacheFirst(request);
    // Code and styles: fresh from the network when online so testers always run the latest build; cached copy offline.
    return networkFirst(request);
  })());
});
