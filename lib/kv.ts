// A small key-value store in IndexedDB, private to the extension (or to the embedding site).
let connection: Promise<IDBDatabase> | undefined;
function open() {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('anybot', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('kv');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch(error => { connection = undefined; throw error; });
  return connection;
}

/** Unlike crypto.randomUUID, this also works on plain http pages. */
export const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), byte => byte.toString(16).padStart(2, '0')).join('');

/** Settles with `late()` when the work takes too long. */
export async function within<T>(ms: number, work: Promise<T>, late: () => T): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  try { return await Promise.race([work, new Promise<T>((done, fail) => { timer = setTimeout(() => { try { done(late()); } catch (error) { fail(error); } }, ms); })]); }
  finally { clearTimeout(timer!); }
}

export type Store = { get<T>(key: string): Promise<T | undefined>; set(key: string, value: unknown): Promise<void> };
export const kv: Store = {
  async get<T>(key: string) {
    const db = await open();
    return new Promise<T | undefined>((resolve, reject) => {
      const request = db.transaction('kv').objectStore('kv').get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  },
  async set(key, value) {
    const db = await open();
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction('kv', 'readwrite');
      if (value === undefined) tx.objectStore('kv').delete(key);
      else tx.objectStore('kv').put(value, key);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
  },
};
