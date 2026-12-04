// Mothra service worker: caches the app so it opens instantly and works offline,
// caches the OCR engine on first use, and receives screenshots shared from
// the Android share sheet. Firefly API calls are never cached or touched.
//
// Updates (no build step, so no version stamps): when the app starts or comes
// back to the foreground it asks us to CHECK_UPDATE. We re-download every
// shell file, and if any changed we save a complete new copy in NEXT and tell
// the app, which offers "Update". The switch happens all at once, on Update or
// on the next launch, so the app never runs a mix of old and new files.

const SHELL = 'mothra-shell'; // the copy the app runs from
const NEXT = 'mothra-shell-next'; // a complete newer copy, waiting to be switched to
const OCR = 'mothra-ocr-tesseract-7.0.0'; // rename when upgrading Tesseract.js
// Every file the app needs to start offline. test/unit/service-worker.test.js
// fails if a file in docs/js or docs/css is missing here.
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
  './js/tag-input.js',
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

const MARKER = new URL('./__complete__', self.registration.scope).href;

async function downloadShell() {
  const out = [];
  for (const u of SHELL_FILES) {
    const res = await fetch(new Request(u, { cache: 'no-cache' }));
    if (!res.ok) throw new Error(`${u}: HTTP ${res.status}`);
    out.push([new URL(u, self.registration.scope).href, res]);
  }
  return out;
}

async function digest(res) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', await res.arrayBuffer())).join(',');
}

async function stage(files) {
  await caches.delete(NEXT);
  const next = await caches.open(NEXT);
  for (const [url, res] of files) await next.put(url, res);
  await next.put(MARKER, new Response('ok')); // written last: NEXT is complete
}

let checking = null;
function checkForUpdate() {
  checking ||= (async () => {
    const cur = await caches.open(SHELL);
    const files = await downloadShell();
    let changed = false;
    for (const [url, res] of files) {
      const old = await cur.match(url);
      if (!old || (await digest(old)) !== (await digest(res.clone()))) { changed = true; break; }
    }
    if (changed) await stage(files);
    return changed || !!(await (await caches.open(NEXT)).match(MARKER));
  })().catch(() => false).finally(() => { checking = null; });
  return checking;
}

async function applyUpdate() {
  if (!(await caches.has(NEXT))) return false;
  const next = await caches.open(NEXT);
  if (!(await next.match(MARKER))) return false;
  const cur = await caches.open(SHELL);
  const keys = (await next.keys()).filter((r) => r.url !== MARKER);
  for (const r of keys) await cur.put(r, await next.match(r));
  const keep = new Set(keys.map((r) => r.url));
  for (const r of await cur.keys()) if (!keep.has(r.url)) await cur.delete(r);
  await caches.delete(NEXT);
  return true;
}

async function tellClients(msg) {
  for (const c of await self.clients.matchAll({ type: 'window' })) c.postMessage(msg);
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const files = await downloadShell();
    const cur = await caches.open(SHELL);
    if ((await cur.keys()).length === 0) {
      for (const [url, res] of files) await cur.put(url, res); // first install
    } else {
      await stage(files); // a new sw.js: stage its files, switch on Update / next launch
    }
    await self.skipWaiting(); // safe: running pages keep using SHELL until the switch
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // Caches from older versions of this service worker
    for (const k of await caches.keys()) {
      if (k.startsWith('mothra-shell-') && k !== NEXT) await caches.delete(k);
    }
    await self.clients.claim();
    if (await (await caches.open(NEXT)).match(MARKER)) await tellClients({ type: 'UPDATE_READY' });
  })());
});

self.addEventListener('message', (event) => {
  const type = event.data?.type;
  if (type === 'CHECK_UPDATE') {
    event.waitUntil(checkForUpdate().then((ready) => { if (ready) event.source?.postMessage({ type: 'UPDATE_READY' }); }));
  } else if (type === 'APPLY_UPDATE') {
    event.waitUntil(applyUpdate().then(() => event.source?.postMessage({ type: 'UPDATE_APPLIED' })));
  }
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
    event.respondWith((async () => {
      await applyUpdate(); // a fresh launch: nothing is loaded yet, so switch now
      return (await (await caches.open(SHELL)).match('./index.html')) || fetch(req);
    })());
    return;
  }
  event.respondWith((async () => (await (await caches.open(SHELL)).match(req, { ignoreSearch: true })) || fetch(req))());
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
