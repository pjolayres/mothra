// Mothra service worker: caches the app so it opens instantly and works offline,
// caches the OCR engine on first use, and receives screenshots shared from
// the Android share sheet. Firefly API calls are never cached or touched.

// BUILD is replaced with the commit SHA when deploying (see .github/workflows/pages.yml),
// so every deploy installs a fresh copy of the app shell.
const BUILD = 'dev';
const SHELL = `mothra-shell-${BUILD}`;
const OCR = 'mothra-ocr-tesseract-7.0.0';
// Every file the app needs to start offline. test/unit/service-worker.test.js
// fails if a file in app/js or app/css is missing here.
const SHELL_FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/api.js',
  './js/app.js',
  './js/backup.js',
  './js/db.js',
  './js/drafts.js',
  './js/form.js',
  './js/icons.js',
  './js/ocr.js',
  './js/ocr-params.js',
  './js/secure-store.js',
  './js/util.js',
  './js/version.js',
  './js/recognition/index.js',
  './js/recognition/draft-builders.js',
  './js/recognition/lines.js',
  './js/recognition/shops.js',
  './js/recognition/text.js',
  './js/recognition/blocks/labeled-fields.js',
  './js/recognition/blocks/order-cards.js',
  './js/recognition/profiles/payment-confirmation.js',
  './js/recognition/profiles/shopee-order-list.js',
  './js/recognition/profiles/unrecognized.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon.png',
  './vendor/tesseract/tesseract.min.js',
];

const SCOPE = new URL(self.registration.scope);

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES.map((u) => new Request(u, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('mothra-shell-') && k !== SHELL).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // Only handle this app's own files. Everything else (including the Firefly
  // API, even on the same domain) goes straight to the network.
  if (url.origin !== SCOPE.origin || !url.pathname.startsWith(SCOPE.pathname)) return;

  if (req.method === 'POST' && url.pathname.endsWith('/share-target')) {
    event.respondWith(receiveShare(req));
    return;
  }
  if (req.method !== 'GET') return;

  if (url.pathname.includes('/vendor/tesseract/')) {
    event.respondWith(cacheFirst(req, OCR));
    return;
  }
  if (req.mode === 'navigate') {
    event.respondWith((async () => (await caches.match('./index.html', { ignoreSearch: true })) || fetch(req))());
    return;
  }
  event.respondWith((async () => (await caches.match(req, { ignoreSearch: true })) || fetch(req))());
});

async function cacheFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

// --- Android share target: stash the images, then open the scan screen.

function openDb() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('mothra', 1);
    r.onupgradeneeded = () => {
      const db = r.result;
      for (const s of ['kv', 'templates', 'outbox', 'shared']) {
        if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, s === 'kv' ? undefined : { keyPath: 'id' });
      }
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function receiveShare(req) {
  try {
    const form = await req.formData();
    const files = form.getAll('images').filter((f) => f && typeof f !== 'string');
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const t = db.transaction('shared', 'readwrite');
      t.objectStore('shared').put({ id: 'pending', files, at: Date.now() });
      t.oncomplete = resolve;
      t.onerror = () => reject(t.error);
    });
  } catch (e) {
    // fall through to the app; it will show the picker
  }
  return Response.redirect(new URL('./#/scan?shared=1', SCOPE).href, 303);
}
