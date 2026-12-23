// Durable outbox: actions this device made but the shared service has not confirmed yet.
// Kept in IndexedDB (photos can be large), with a localStorage fallback, so a report made offline
// survives closing the app and is replayed on the next connection. No Background Sync needed:
// persist.js retries on 'online', when the app comes back to the foreground, and on a timer.
const DB = 'dg-outbox', STORE = 'kv', KEY = 'items', LS = 'dg-outbox-fallback';

function open() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('no indexedDB')); return; }
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

let db = null;
const dbReady = () => (db ??= open().catch(() => null));

export async function loadOutbox() {
  const d = await dbReady();
  if (d) {
    try {
      const v = await new Promise((res, rej) => { const q = d.transaction(STORE).objectStore(STORE).get(KEY); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
      if (Array.isArray(v)) return v;
    } catch { /* fall through */ }
  }
  try { return JSON.parse(localStorage.getItem(LS) ?? '[]'); } catch { return []; }
}

let chain = Promise.resolve();
/** Writes are serialised so an older copy never lands after a newer one. */
export function saveOutbox(items) {
  const copy = items.map((x) => ({ action: x.action, now: x.now, userId: x.userId ?? null }));
  chain = chain.then(async () => {
    const d = await dbReady();
    if (d) {
      try {
        await new Promise((res, rej) => { const tx = d.transaction(STORE, 'readwrite'); tx.objectStore(STORE).put(copy, KEY); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
        return;
      } catch { /* fall back */ }
    }
    try { if (copy.length) localStorage.setItem(LS, JSON.stringify(copy)); else localStorage.removeItem(LS); } catch { /* full: the in-memory queue still retries */ }
  });
  return chain;
}
