// The connection to the model, and the only place where its key is written or read.
// Every page of the extension can save a key or ask what is connected. Only the background opens one, for the request it is about to make.
import type { Settings } from './model';

let database: Promise<IDBDatabase> | undefined;
const key = 'provider', lockKey = 'lock';
export const settingsChanged = 'providerRevision';

type Secrets = { secret: string; refresh?: string };
type Sealed = { iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer };
type Open = Omit<Extract<Settings, { provider: 'codex' }>, 'secret' | 'refresh'> | Omit<Extract<Settings, { provider: 'api' }>, 'secret'> | Omit<Extract<Settings, { provider: 'openrouter' }>, 'secret'>;
/** What is on disk: everything but the keys can be read, and `rev` changes with every new key. */
type Stored = Open & { sealed: Sealed; rev: string; keyed: boolean };
/** What the extension's pages may know about the connection. `keyed`: a key is saved with it. */
export type Connection = Open & { keyed?: boolean };

async function storage() {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('anybot-settings', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('settings');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch(error => { database = undefined; throw error; });
  return database;
}

async function load<T>(name: string): Promise<T | undefined> {
  const db = await storage();
  return new Promise((resolve, reject) => {
    const request = db.transaction('settings').objectStore('settings').get(name);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Puts what `change` makes of the current value. `undefined` leaves it as it is. Resolves with what is there afterwards. */
async function swap<T>(name: string, change: (current: any) => T | undefined): Promise<{ value: T; written: boolean }> {
  const db = await storage();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('settings', 'readwrite'), store = tx.objectStore('settings');
    let result: { value: T; written: boolean };
    const request = store.get(name);
    request.onsuccess = () => {
      const next = change(request.result);
      if (next !== undefined) store.put(next, name);
      result = { value: next === undefined ? request.result : next, written: next !== undefined };
    };
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(tx.error);
  });
}

/** Made in the browser and marked as not extractable: code can use it, but nothing can read it out, this extension included. */
async function lock(make: boolean): Promise<CryptoKey | undefined> {
  const known = await load<CryptoKey>(lockKey);
  if (known || !make) return known;
  const made = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  // Two pages may get here at once: the first one wins.
  return (await swap<CryptoKey>(lockKey, current => current ? undefined : made)).value;
}

/** Where a key belongs. It is part of the seal, so a key cannot be opened for another provider or address. */
const place = (settings: Open) => new TextEncoder().encode(JSON.stringify(settings.provider === 'api' ? [settings.provider, settings.via, settings.baseUrl ?? ''] : [settings.provider]));
const samePlace = (a: Open, b: Open) => new TextDecoder().decode(place(a)) === new TextDecoder().decode(place(b));

function split(settings: Settings): { open: Open; secrets: Secrets } {
  if (settings.provider === 'codex') { const { secret, refresh, ...open } = settings; return { open, secrets: { secret, refresh } }; }
  const { secret, ...open } = settings;
  return { open, secrets: { secret } };
}
async function seal(settings: Settings): Promise<Stored> {
  const { open, secrets } = split(settings), iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: place(open) }, (await lock(true))!, new TextEncoder().encode(JSON.stringify(secrets)));
  return { ...open, sealed: { iv, data }, rev: crypto.randomUUID(), keyed: !!secrets.secret };
}
async function unseal({ sealed, rev, keyed, ...open }: Stored): Promise<Settings> {
  const opener = await lock(false);
  if (!opener) throw new DOMException('The lock is gone.', 'OperationError');
  const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.iv, additionalData: place(open) }, opener, sealed.data);
  return { ...open, ...JSON.parse(new TextDecoder().decode(data)) as Secrets } as Settings;
}

/** The record, with a key from before 1.3 sealed on the way. */
async function record(): Promise<Stored | Settings | undefined> {
  let current = await load<Stored | Settings | null>(key);
  // A null record marks an intentional disconnect and prevents re-import.
  if (current === null) return;
  if (current === undefined) {
    const legacy = await browser.storage.session?.get('settings').catch(() => undefined);
    current = legacy?.settings as Settings | undefined;
    if (!current) return;
    const old = current;
    current = (await swap<Settings | null>(key, now => now === undefined ? old : undefined)).value ?? undefined;
    await browser.storage.session.remove('settings').catch(() => {});
    if (!current) return;
  }
  if ('sealed' in current) return current;
  const plain = current;
  try {
    const next = await seal(plain);
    // Unless something was saved meanwhile.
    return (await swap<Stored | Settings | null>(key, now => now && !('sealed' in now) && now.secret === plain.secret && now.model === plain.model ? next : undefined)).value ?? undefined;
  } catch { return plain; }
}

const isSealed = (value: Stored | Settings): value is Stored => 'sealed' in value;

/** With the key, for the background alone. */
export async function openSettings(): Promise<Settings | undefined> {
  const current = await record();
  if (!current || !isSealed(current)) return current;
  try { return await unseal(current); }
  catch (error) {
    if ((error as Error)?.name !== 'OperationError') throw error;
    // It can never be opened again, for example in a copied profile: ask for the key once more.
    await swap(key, now => now?.rev === current.rev ? null : undefined);
    return;
  }
}

/** What is connected, without the key. */
export async function getConnection(): Promise<Connection | undefined> {
  const current = await record();
  if (!current) return;
  if (!isSealed(current)) return { ...split(current).open, keyed: !!current.secret };
  const { sealed, rev, ...open } = current;
  return open;
}

// Only a change notification is visible via WebExtension storage.
const tell = () => browser.storage.local.set({ [settingsChanged]: crypto.randomUUID() });

export async function saveSettings(settings: Settings | null) {
  const next = settings && await seal(settings);
  await swap(key, () => next);
  await tell();
}

/** Another model with the key that is already saved. False when that key belongs to another provider or address. */
export async function changeModel(connection: Connection, model: string): Promise<boolean> {
  await record();
  const { written } = await swap<Stored>(key, now => now && samePlace(now, connection) ? { ...now, model } : undefined);
  if (written) await tell();
  return written;
}

/** Fresh tokens for the same sign-in. The model may have been changed while they were on their way. */
export async function replaceCredentials(previous: Settings, settings: Settings) {
  const now = await load<Stored | Settings | null>(key);
  if (!now) return false;
  if (!isSealed(now)) return (await swap<Settings>(key, current => current?.secret === previous.secret ? { ...settings, model: current.model } : undefined)).written;
  if ((await unseal(now)).secret !== previous.secret) return false;
  const next = await seal(settings);
  return (await swap<Stored>(key, current => current?.rev === now.rev ? { ...next, model: current.model } as Stored : undefined)).written;
}
