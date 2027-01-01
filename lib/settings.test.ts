import 'fake-indexeddb/auto';
import { beforeEach, expect, test, vi } from 'vitest';
import type { Settings } from './model';

const raw = (work: (store: IDBObjectStore) => IDBRequest) => new Promise<any>((resolve, reject) => {
  const open = indexedDB.open('anybot-settings', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('settings');
  open.onsuccess = () => { const tx = open.result.transaction('settings', 'readwrite'), request = work(tx.objectStore('settings')); tx.oncomplete = () => { open.result.close(); resolve(request.result); }; tx.onabort = () => reject(tx.error); };
});
const onDisk = () => raw(store => store.get('provider'));
/** Everything in the record as text, bytes included. */
const dump = (value: any): string => value instanceof ArrayBuffer ? new TextDecoder('latin1').decode(value) : ArrayBuffer.isView(value) ? new TextDecoder('latin1').decode(value as Uint8Array) : value && typeof value === 'object' ? Object.entries(value).map(([name, item]) => `${name}=${dump(item)}`).join(';') : String(value);
let settings: typeof import('./settings');
const local: Record<string, unknown> = {};
beforeEach(async () => {
  await raw(store => store.clear());
  vi.stubGlobal('browser', { storage: { local: { set: async (values: object) => void Object.assign(local, values) }, session: { get: async () => ({}), remove: async () => {} } } });
  vi.resetModules();
  settings = await import('./settings');
});
const openrouter: Settings = { provider: 'openrouter', secret: 'sk-or-very-secret', model: 'a/b' };
const codex: Settings = { provider: 'codex', secret: 'access-token-1', refresh: 'refresh-token-1', model: 'gpt', expires: 5, account: 'acc' };

test('a saved key is unreadable on disk and in what pages get, and opens again', async () => {
  for (const one of [openrouter, codex, { provider: 'api', via: 'openai', secret: 'sk-openai-secret', model: 'm', baseUrl: 'https://x.test' } as Settings]) {
    await settings.saveSettings(one);
    const texts = [dump(await onDisk()), dump(await settings.getConnection()), JSON.stringify(local)];
    for (const text of texts) expect(text).not.toMatch(/secret|token-1/);
    expect(await settings.openSettings()).toEqual(one);
  }
});
test('the lock cannot be taken out', async () => {
  await settings.saveSettings(openrouter);
  const lock = await raw(store => store.get('lock')) as CryptoKey;
  expect(lock.extractable).toBe(false);
  await expect(crypto.subtle.exportKey('raw', lock)).rejects.toThrow();
});
test.each([openrouter, codex])('a key saved by 1.2 keeps working and is sealed at the first look', async old => {
  await raw(store => store.put(old, 'provider'));
  expect(await settings.openSettings()).toEqual(old);
  expect(dump(await onDisk())).not.toContain(old.secret);
  expect(await settings.openSettings()).toEqual(old);
});
test('the model changes without the key, and never for another provider or address', async () => {
  const mine: Settings = { provider: 'api', via: 'custom', secret: 'sk-1234567', model: 'one', baseUrl: 'https://a.test' };
  await settings.saveSettings(mine);
  expect(await settings.changeModel({ provider: 'api', via: 'custom', model: '', baseUrl: 'https://evil.test' }, 'two')).toBe(false);
  expect(await settings.changeModel({ provider: 'openrouter', model: '' }, 'two')).toBe(false);
  expect(await settings.changeModel({ provider: 'api', via: 'custom', model: '', baseUrl: 'https://a.test' }, 'two')).toBe(true);
  expect(await settings.openSettings()).toEqual({ ...mine, model: 'two' });
});
test('a key moved to another address on disk does not open, and is asked for again', async () => {
  await settings.saveSettings({ provider: 'api', via: 'custom', secret: 'sk-1234567', model: 'one', baseUrl: 'https://a.test' });
  const stored = await onDisk();
  await raw(store => store.put({ ...stored, baseUrl: 'https://evil.test' }, 'provider'));
  expect(await settings.openSettings()).toBeUndefined();
  expect(await settings.getConnection()).toBeUndefined();
});
test('fresh tokens replace only the ones they came from, and keep a model chosen meanwhile', async () => {
  await settings.saveSettings(codex);
  await settings.changeModel({ provider: 'codex', model: '', expires: 0 }, 'newer');
  const next = { ...codex, secret: 'access-token-2', refresh: 'refresh-token-2', expires: 9 } as Settings;
  expect(await settings.replaceCredentials(codex, next)).toBe(true);
  expect(await settings.openSettings()).toEqual({ ...next, model: 'newer' });
  expect(await settings.replaceCredentials(codex, next)).toBe(false);
  await settings.saveSettings(null);
  expect(await settings.replaceCredentials(next, next)).toBe(false);
  expect(await settings.openSettings()).toBeUndefined();
});
