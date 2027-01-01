// The agent's local file system, one per site: a copy of the site under /site and its own code under /mods.
// What the user gave it in a chat is under /files, and stays with that chat on every site it goes to.
// Files live in IndexedDB; a Rust shell searches them in memory.
import type { Files as Native } from '../runtime/pkg/anybot_shell';

export type Entry = { path: string; text?: string; bytes?: Uint8Array; type?: string; /** Where a library file was downloaded from. */ from?: string; /** Its original sources are in the copy too. */ mapped?: boolean };
/** `at` is when the site was copied, `code` that only its code was. */
export type FileStats = { count: number; bytes: number; at?: number; code?: boolean; unpacked?: boolean };
export type Workspace = {
  shell(origin: string, command: string): Promise<string>;
  read(origin: string, path: string): Promise<Entry | undefined>;
  write(origin: string, entries: Entry[]): Promise<void>;
  /** Removes a file, or a folder with everything in it. */
  remove(origin: string, path: string): Promise<void>;
  below(origin: string, folder: string): Promise<Entry[]>;
  /** Puts these files in place of everything in the folder, all at once: a failed copy leaves the old one. */
  replace(origin: string, folder: string, entries: Entry[], about?: Partial<FileStats>): Promise<void>;
  stats(origin: string): Promise<FileStats>;
  /** Adds to what is known about the copy. */
  mark(origin: string, about: Partial<FileStats>): Promise<void>;
};

export const tidy = (path: string) => {
  const parts: string[] = [];
  for (const part of path.trim().split('/')) if (part === '..') parts.pop(); else if (part && part !== '.') parts.push(part);
  return `/${parts.join('/')}`;
};

let connection: Promise<IDBDatabase> | undefined;
function open() {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('anybot-files', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('files');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch(error => { connection = undefined; throw error; });
  return connection;
}
async function transact<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T> | void) {
  const tx = (await open()).transaction('files', mode);
  const request = work(tx.objectStore('files'));
  return new Promise<T>((resolve, reject) => {
    tx.oncomplete = () => resolve(request?.result as T);
    tx.onabort = tx.onerror = () => reject(tx.error?.name === 'QuotaExceededError' ? new Error('The browser has no room left for files.') : tx.error);
  });
}
/** Whose files these are: what the user gave belongs to no site. */
const given = (path: string) => /^\/files(\/|$)/.test(path);
/** Beside the files: no path starts like this. */
const aboutKey = (origin: string) => `${origin}\n#site`;
const sizes = (list: Entry[]): FileStats => ({ count: list.length, bytes: list.reduce((sum, item) => sum + (item.bytes?.length ?? item.text?.length ?? 0), 0) });

/** `fixed` files come with Perch: they are the same on every site and cannot be changed. */
export function workspace(native: () => Promise<{ Files: new () => Native }>, fixed: Entry[] = []): Workspace & { /** The same files, with those that were given in one chat. */ for(owner: string): Workspace } {
  // One site at a time is held in native memory.
  let loaded: { origin: string; owner: string; files: Promise<Native> } | undefined;
  const shared = (owner: string): Workspace => {
    const home = (origin: string, path: string) => given(path) ? owner : origin;
    const key = (origin: string, path: string) => `${home(origin, path)}\n${path}`;
    const under = (origin: string, folder: string) => { const start = key(origin, folder === '/' ? '/' : `${folder}/`); return IDBKeyRange.bound(start, `${start}\uffff`); };
    const put = (files: Native, entry: Entry) => { if (entry.text !== undefined) files.put(entry.path, entry.text); else files.put_binary(entry.path, entry.bytes?.length ?? 0); };
    const all = (origin: string, folder: string) => transact<Entry[]>('readonly', store => store.getAll(under(origin, folder)));
    function load(origin: string) {
      if (loaded?.origin !== origin || loaded.owner !== owner) {
        const old = loaded;
        void old?.files.then(files => files.free(), () => {});
        const files = (async () => { const made = new (await native()).Files(); for (const entry of [...await all(origin, '/'), ...await all(origin, '/files'), ...fixed]) put(made, entry); return made; })();
        loaded = { origin, owner, files };
        files.catch(() => { if (loaded?.files === files) loaded = undefined; });
      }
      return loaded!.files;
    }
    /** Whether what is in memory now includes this place. */
    const holds = (origin: string, path: string) => given(path) ? loaded?.owner === owner : loaded?.origin === origin;
    return {
      // The native side reports a problem by throwing a string.
      shell: async (origin, command) => { const files = await load(origin); try { return files.run(command); } catch (error) { throw new Error(String((error as Error)?.message ?? error)); } },
      read: async (origin, path) => fixed.find(entry => entry.path === tidy(path)) ?? transact<Entry | undefined>('readonly', store => store.get(key(origin, tidy(path)))),
      async write(origin, entries) {
        await transact('readwrite', store => { for (const entry of entries) store.put(entry, key(origin, entry.path)); });
        if (loaded && entries.some(entry => holds(origin, entry.path))) { const files = await loaded.files; for (const entry of entries) put(files, entry); }
      },
      async remove(origin, path) {
        const target = tidy(path);
        await transact('readwrite', store => { store.delete(key(origin, target)); store.delete(under(origin, target)); if (target === '/site') store.delete(aboutKey(origin)); });
        if (loaded && holds(origin, target)) (await loaded.files).remove(target);
      },
      async replace(origin, folder, entries, about) {
        const target = tidy(folder);
        await transact('readwrite', store => { store.delete(under(origin, target)); for (const entry of entries) store.put(entry, key(origin, entry.path)); if (target === '/site') store.put({ ...sizes(entries), at: Date.now(), ...about }, aboutKey(origin)); });
        if (loaded?.origin === origin) { const files = await loaded.files; files.remove(target); for (const entry of entries) put(files, entry); }
      },
      below: (origin, folder) => all(origin, tidy(folder)),
      async stats(origin) {
        let site = await transact<FileStats | undefined>('readonly', store => store.get(aboutKey(origin)) as IDBRequest<any>);
        // Copies from before this was written down are counted once.
        if (!site) {
          const count = await transact<number>('readonly', store => store.count(under(origin, '/site')));
          site = count ? sizes(await all(origin, '/site')) : { count: 0, bytes: 0 };
          if (count) await transact('readwrite', store => { store.put(site, aboutKey(origin)); });
        }
        const libraries = sizes(await all(origin, '/libs'));
        return { ...site, count: site.count + libraries.count, bytes: site.bytes + libraries.bytes };
      },
      async mark(origin, about) {
        const site = await transact<FileStats | undefined>('readonly', store => store.get(aboutKey(origin)) as IDBRequest<any>);
        if (site) await transact('readwrite', store => { store.put({ ...site, ...about }, aboutKey(origin)); });
      },
    };
  };
  return { ...shared('the user'), for: shared };
}
