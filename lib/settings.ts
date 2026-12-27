import type { Settings } from './model';

let database: Promise<IDBDatabase> | undefined;
const key = 'provider';
export const settingsChanged = 'providerRevision';

async function storage() {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('anybot-settings', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('settings');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch(error => { database = undefined; throw error; });
  return database;
}

async function write(value: Settings | null, expected?: (current: Settings | null | undefined) => boolean) {
  const db = await storage();
  return new Promise<boolean>((resolve, reject) => {
    const tx = db.transaction('settings', 'readwrite');
    const store = tx.objectStore('settings');
    let saved = false;
    const request = store.get(key);
    request.onsuccess = () => {
      if (expected && !expected(request.result)) return;
      store.put(value, key);
      saved = true;
    };
    tx.oncomplete = () => resolve(saved);
    tx.onabort = () => reject(tx.error);
  });
}

export async function getSettings(): Promise<Settings | undefined> {
  const db = await storage();
  const current = await new Promise<Settings | null | undefined>((resolve, reject) => {
    const request = db.transaction('settings').objectStore('settings').get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  // A null record marks an intentional disconnect and prevents re-import.
  if (current !== undefined) return current ?? undefined;
  const legacy = await browser.storage.session?.get('settings').catch(() => undefined);
  const settings = legacy?.settings as Settings | undefined;
  if (!settings) return;
  const migrated = await write(settings, value => value === undefined);
  await browser.storage.session.remove('settings').catch(() => {});
  return migrated ? settings : getSettings();
}

export async function saveSettings(settings: Settings | null) {
  await write(settings);
  // Only a change notification is visible via WebExtension storage.
  await browser.storage.local.set({ [settingsChanged]: crypto.randomUUID() });
}

export function replaceCredentials(previous: Settings, settings: Settings) {
  return write(settings, current => current?.provider === previous.provider &&
    current.secret === previous.secret && current.model === previous.model);
}
