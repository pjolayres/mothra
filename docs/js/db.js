// Tiny IndexedDB wrapper. Everything the app keeps lives on this device.
// Keep DB_NAME / VERSION / stores in sync with sw.js.

const DB_NAME = 'mothra'; // unique: other GitHub Pages sites of the same user share this origin
const VERSION = 1;
let dbp;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of ['kv', 'templates', 'outbox', 'shared']) {
        if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, s === 'kv' ? undefined : { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let result;
    Promise.resolve(fn(s)).then((r) => { result = r; });
    t.oncomplete = () => resolve(result instanceof IDBRequest ? result.result : result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const kv = {
  get: (key) => tx('kv', 'readonly', (s) => s.get(key)),
  set: (key, val) => tx('kv', 'readwrite', (s) => { s.put(val, key); }),
  del: (key) => tx('kv', 'readwrite', (s) => { s.delete(key); }),
};

function table(name) {
  return {
    all: () => tx(name, 'readonly', (s) => s.getAll()),
    get: (id) => tx(name, 'readonly', (s) => s.get(id)),
    put: (obj) => tx(name, 'readwrite', (s) => { s.put(obj); }),
    del: (id) => tx(name, 'readwrite', (s) => { s.delete(id); }),
    clear: () => tx(name, 'readwrite', (s) => { s.clear(); }),
  };
}

export const templates = table('templates');
export const outbox = table('outbox');
export const shared = table('shared');

export async function wipeAll() {
  for (const t of [templates, outbox, shared]) await t.clear();
  await tx('kv', 'readwrite', (s) => { s.clear(); });
}
