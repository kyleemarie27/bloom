/**
 * The last data this phone saw, kept on the phone so Bloom can draw Today at once and refresh behind
 * it. Same data the server already sent this login (the partner's copy is the partner's filtered
 * view), kept in IndexedDB, and cleared on logout or whenever the server says the login has ended.
 */

const DB = "bloom";
const STORE = "kv";
const KEY = "snapshot";
/** Bump when the shape changes so an old copy is ignored rather than misread. */
const VERSION = 1;

export interface Snapshot<T> {
  v: number;
  savedAt: number;
  value: T;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function tx<R>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<R>): Promise<R> {
  const db = await open();
  try {
    return await new Promise<R>((resolve, reject) => {
      const req = run(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

/** The saved copy, or null (none, an old shape, or storage unavailable as in some private modes). */
export async function readSnapshot<T>(): Promise<T | null> {
  try {
    const s = (await tx("readonly", (st) => st.get(KEY))) as Snapshot<T> | undefined;
    return s && s.v === VERSION ? s.value : null;
  } catch {
    return null;
  }
}

export async function writeSnapshot<T>(value: T): Promise<void> {
  try {
    await tx("readwrite", (st) => st.put({ v: VERSION, savedAt: Date.now(), value } satisfies Snapshot<T>, KEY));
  } catch {
    /* storage full or unavailable: Bloom just loads from the server next time */
  }
}

export async function clearSnapshot(): Promise<void> {
  try { localStorage.removeItem("bloom-care"); } catch { /* private mode */ }
  try {
    await tx("readwrite", (st) => st.delete(KEY));
  } catch {
    /* nothing to clear */
  }
}
