// The user's own code for a site: scripts that change how it behaves, and functions that give it a new API.
// The browser runs it in the page itself, so it can use everything the site's own code can.
import { covers, live, slug, withFiles, type Asset, type Change, type SiteFunction } from './site';
import type { Entry } from './files';

type Mod = { name: string; [helper: string]: unknown };
type Loaded = { id: string; name: string; path: string; at: number; main?: (mod: Mod) => unknown;
  functions: Record<string, (args: object, mod: Mod, site: object) => unknown> };

/** Sent to the page as source text: it must not use anything from outside itself. */
function pageRuntime(origin: string, list: Loaded[]) {
  const w = window as any;
  if (location.origin !== origin || w.top !== w) return;
  const key = Symbol.for('anybot.mods');
  if (!w[key]) {
    type Running = { at: number; name: string; errors: string[]; logs: string[]; functions: string[]; mod: Mod; undo: (() => void)[] };
    const running = new Map<string, Running>();
    const api: Record<string, (args?: object) => Promise<unknown>> = {};
    let mods: Loaded[] = [];
    const covered = (mod: Loaded) => location.pathname.startsWith(mod.path.replace(/\*+$/, '') || '/');
    const text = (value: any) => { try { return typeof value === 'string' ? value : value instanceof Error ? value.message : JSON.stringify(value) ?? String(value); } catch { return String(value); } };

    const start = (loaded: Loaded) => {
      const state: Running = { at: loaded.at, name: loaded.name, errors: [], logs: [], functions: Object.keys(loaded.functions), mod: { name: loaded.name }, undo: [] };
      const failed = (error: any) => { if (state.errors.length < 20) state.errors.push(text(error).slice(0, 500)); console.info(`[${loaded.name}]`, error); };
      const safely = <A extends any[]>(work: (...args: A) => unknown) => (...args: A) => {
        try { const result = work(...args) as any; result?.catch?.(failed); return result; } catch (error) { failed(error); }
      };
      const watchers: (() => void)[] = [];
      let queued = false;
      const look = () => { queued = false; watchers.forEach(check => check()); };
      const watch = (check: () => void) => {
        if (!watchers.length) {
          const observer = new MutationObserver(() => { if (!queued) { queued = true; setTimeout(look, 16); } });
          observer.observe(document, { childList: true, subtree: true });
          state.undo.push(() => { observer.disconnect(); watchers.length = 0; });
        }
        watchers.push(check);
        check();
      };
      const place = (position: string, selector: string, node: Element) => {
        let tries = 0, hidden: HTMLElement | undefined;
        watch(() => {
          if (node.isConnected || tries > 300) return;
          const anchor = document.querySelector<HTMLElement>(selector);
          if (!anchor) return;
          tries++;
          if (position === 'replace') { anchor.after(node); anchor.style.setProperty('display', 'none', 'important'); hidden = anchor; } else (anchor as any)[position](node);
        });
        state.undo.push(() => { node.remove(); hidden?.style.removeProperty('display'); });
        return node;
      };
      const el = (tag: string, props: Record<string, any> = {}, ...children: any[]) => {
        const node = /^(svg|path|circle|rect|line|g|polyline|polygon)$/.test(tag) ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
        for (const [name, value] of Object.entries(props ?? {})) {
          if (value === undefined || value === null || value === false) continue;
          if (name.startsWith('on') && typeof value === 'function') node.addEventListener(name.slice(2).toLowerCase(), safely(value));
          else if (name === 'style' && typeof value === 'object') Object.assign((node as HTMLElement).style, value);
          else if (/^(value|checked)$/.test(name)) (node as any)[name] = value;
          else node.setAttribute(name === 'className' ? 'class' : name, value === true ? '' : String(value));
        }
        node.append(...children.flat(Infinity).filter(child => child !== undefined && child !== null && child !== false));
        return node;
      };
      const box = (name: string) => `anybot:${loaded.name}:${name}`;
      Object.assign(state.mod, {
        el, place,
        ready: document.readyState === 'loading' ? new Promise<void>(done => document.addEventListener('DOMContentLoaded', () => done(), { once: true })) : Promise.resolve(),
        log: (...items: unknown[]) => { if (state.logs.length < 50) state.logs.push(items.map(text).join(' ').slice(0, 500)); },
        on(selector: string, work: (el: Element) => unknown) {
          const seen = new WeakSet<Element>(), run = safely(work);
          watch(() => document.querySelectorAll(selector).forEach(found => { if (!seen.has(found)) { seen.add(found); run(found); } }));
        },
        wait: (selector: string, ms = 10000) => new Promise((done, fail) => {
          const end = Date.now() + ms;
          (function look() { const found = document.querySelector(selector); if (found) done(found); else if (Date.now() > end) fail(new Error(`${selector} did not appear`)); else setTimeout(look, 60); })();
        }),
        listen(target: EventTarget, type: string, work: (event: Event) => unknown, how?: AddEventListenerOptions) {
          const run = safely(work);
          target.addEventListener(type, run, how);
          state.undo.push(() => target.removeEventListener(type, run, how));
        },
        every(ms: number, work: () => unknown) { const timer = setInterval(safely(work), Math.max(100, ms)); state.undo.push(() => clearInterval(timer)); },
        patch(object: any, name: string, make: (original: any) => any) {
          const original = object[name], next = make(original);
          object[name] = next;
          state.undo.push(() => { if (object[name] === next) object[name] = original; });
        },
        cleanup: (work: () => void) => { state.undo.push(work); },
        store: {
          get: (name: string, fallback?: unknown) => { try { return JSON.parse(localStorage.getItem(box(name))!) ?? fallback; } catch { return fallback; } },
          set: (name: string, value: unknown) => localStorage.setItem(box(name), JSON.stringify(value)),
        },
        site: api,
      });
      running.set(loaded.id, state);
      for (const [name, work] of Object.entries(loaded.functions)) {
        api[name] = async (args = {}) => { try { return await work(args, state.mod, api); } catch (error) { failed(error); throw error; } };
      }
      if (loaded.main) safely(loaded.main)(state.mod);
    };
    const stop = (id: string) => {
      const state = running.get(id)!;
      running.delete(id);
      state.functions.forEach(name => delete api[name]);
      for (const undo of state.undo.reverse()) try { undo(); } catch { /* The page may have moved on. */ }
    };
    const sync = () => {
      for (const [id, state] of [...running]) if (!mods.some(mod => mod.id === id && mod.at === state.at && covered(mod))) stop(id);
      for (const mod of mods) if (!running.has(mod.id) && covered(mod)) start(mod);
    };
    // What goes wrong later, for example while a component renders, never reaches the code that started it.
    // The name is given to the program in bundle(), and tells its errors from the site's own.
    const late = (error: any, file = '') => {
      if (!`${file}\n${error?.stack ?? ''}`.includes('anybot-site-code.js')) return;
      const owners = [...running.values()];
      for (const state of owners) if (state.errors.length < 20) state.errors.push(`${text(error).slice(0, 500)}${owners.length > 1 ? ' (from one of the changes on this page)' : ''}`);
    };
    addEventListener('error', event => late(event.error ?? event.message, event.filename));
    addEventListener('unhandledrejection', event => late(event.reason));
    w.navigation?.addEventListener('currententrychange', sync);
    addEventListener('popstate', sync);
    Object.defineProperty(w, 'anybot', { value: api, configurable: true });
    Object.defineProperty(w, key, { value: {
      update(next: Loaded[]) { mods = next; sync(); },
      status: () => [...running.values()].map(({ name, errors, logs, functions }) => ({ name, errors, logs, functions })),
      call: (name: string, args: object) => { if (!api[name]) throw new Error(`${name} does not run on this page.`); return api[name](args); },
    } });
  }
  w[key].update(list);
}

/** One program with all the code the user keeps for a site. Empty when there is none.
    Libraries expect a parsed page when they load, so compiled code waits for it. */
export function bundle(origin: string, changes: Change[], builds: Record<string, string> = {}, assets: Record<string, Asset | undefined> = {}) {
  const list = changes.filter(change => live(change) && hasCode(change));
  if (!list.length) return '';
  const mods = list.map(change => withFiles(`{id:${JSON.stringify(change.id)},name:${JSON.stringify(change.name)},path:${JSON.stringify(change.path)},at:${change.at},` +
    `${change.build && builds[change.id] ? `main:async(mod)=>{\nawait mod.ready;\n${builds[change.id]}\nreturn __anybot?.default?.(mod);\n},` : change.js ? `main:async(mod)=>{\n${change.js}\n},` : ''}functions:{${(change.functions ?? []).map(item =>
      `${JSON.stringify(item.name)}:async(args,mod,site)=>{\n${item.code}\n}`).join(',')}}}`, change.assets, assets));
  return `(${pageRuntime.toString()})(${JSON.stringify(origin)},[${mods.join(',')}]);\n//# sourceURL=anybot-site-code.js`;
}
export const present = `(() => Symbol.for('anybot.mods') in window)()`;
/** Stops whatever still runs in an open page once nothing is left to run. */
export const nothing = `window[Symbol.for('anybot.mods')]?.update([]);`;
export const status = `return window[Symbol.for('anybot.mods')]?.status() ?? [];`;
export const callSite = (name: string, args: unknown) => `return window[Symbol.for('anybot.mods')].call(${JSON.stringify(name)}, ${JSON.stringify(args ?? {})});`;

/** Wraps code so that its result or error comes back as text. */
export const evaluated = (code: string) => `(async () => {
  const logs = [], show = value => { const seen = new WeakSet(); return JSON.stringify(value === undefined ? null : value, (_key, item) => {
    if (item instanceof Node) return item instanceof Element ? item.outerHTML.slice(0, 500) : item.textContent;
    if (typeof item === 'bigint' || typeof item === 'symbol') return String(item);
    if (typeof item === 'function') return '[function ' + item.name + ']';
    if (item instanceof Map || item instanceof Set) return [...item];
    if (item && typeof item === 'object') { if (item === window || seen.has(item)) return '[seen]'; seen.add(item); }
    return item; }); };
  const log = (...items) => { if (logs.length < 100) logs.push(items.map(item => typeof item === 'string' ? item : show(item)).join(' ').slice(0, 1000)); };
  try {
    const value = await Promise.race([(async () => {\n${code}\n})(), new Promise((_, fail) => setTimeout(() => fail(new Error('No result within 25 seconds.')), 25000))]);
    return JSON.stringify({ value: show(value).slice(0, 200000), logs });
  } catch (error) { return JSON.stringify({ error: String(error?.message ?? error), logs }); }
})()`;

export const hasCode = (change: Pick<Change, 'js' | 'functions' | 'build'>) => !!change.build || !!change.js?.trim() || !!change.functions?.length;
/** Equal for equal code. Browser storage reorders the fields of what it keeps, so they are listed here one by one. */
export const program = (change: Partial<Change>) => JSON.stringify([change.path ?? '/', change.js?.trim() ?? '', (change.functions ?? []).map(({ name, description, params, code, writes }) =>
  [name, description, Object.entries(params).sort(([a], [b]) => a < b ? -1 : 1), code.trim(), !!writes]).sort(([a], [b]) => a! < b! ? -1 : 1)]);
/** Code that can change something beyond this page: calling it asks the user, whatever the model declared. */
export const acts = (code: string) => /\bmethod\b\s*[:,=}]|sendBeacon|XMLHttpRequest|WebSocket|\.(click|submit|requestSubmit|dispatchEvent)\s*\(|\bcookie\b/i.test(code);
export const functionsFor = (changes: Change[], pathname: string) => changes.filter(change => covers(change, pathname)).flatMap(change => change.functions ?? []);

const folder = (name: string) => `/mods/${slug(name)}`;
function functionFile(item: SiteFunction) {
  return [...item.description.split('\n').map(row => `// ${row}`), ...Object.entries(item.params).map(([name, meaning]) => `// @param ${name} ${meaning}`),
    ...(item.writes ? ['// @writes'] : []), '', item.code].join('\n');
}
export function readFunction(name: string, text: string): SiteFunction {
  const rows = text.split('\n');
  const result: SiteFunction = { name, description: '', params: {}, code: '' };
  const about: string[] = [];
  while (rows[0]?.trim().startsWith('//') || rows[0]?.trim() === '' && !about.length) {
    const row = rows.shift()!.trim().replace(/^\/\/\s?/, '');
    const param = /^@param\s+(?:\{[^}]*\}\s*)?(\w+)\s*-?\s*(.*)$/.exec(row);
    if (param) result.params[param[1]!] = param[2] || param[1]!; else if (/^@writes\b/.test(row)) result.writes = true; else if (row) about.push(row);
  }
  return { ...result, description: about.join('\n'), code: rows.join('\n').trim() };
}
export function toFiles(change: Change): Entry[] {
  const at = folder(change.name);
  return [{ path: `${at}/mod.json`, text: JSON.stringify({ name: change.name, path: change.path }, null, 2) },
    ...(change.css ? [{ path: `${at}/style.css`, text: change.css }] : []),
    ...(change.inserts.length ? [{ path: `${at}/inserts.json`, text: JSON.stringify(change.inserts, null, 2) }] : []),
    ...(change.js ? [{ path: `${at}/main.js`, text: change.js }] : []),
    ...(change.functions ?? []).map(item => ({ path: `${at}/functions/${item.name}.js`, text: functionFile(item) }))];
}
export function fromFiles(files: Entry[], name: string): Omit<Change, 'id' | 'on' | 'at'> {
  const at = folder(name);
  const text = (path: string) => files.find(file => file.path === `${at}/${path}`)?.text ?? '';
  const json = (path: string, empty: any) => { const source = text(path); if (!source.trim()) return empty; try { return JSON.parse(source); } catch (error) { throw new Error(`${at}/${path} is not valid JSON: ${(error as Error).message}`); } };
  const about = json('mod.json', {});
  return { name: String(about.name || name).slice(0, 80), path: String(about.path || '/'), css: text('style.css'), inserts: json('inserts.json', []), js: text('main.js'),
    functions: files.flatMap(file => { const found = file.path.startsWith(`${at}/functions/`) && /\/functions\/(\w+)\.js$/.exec(file.path); return found ? [readFunction(found[1]!, file.text ?? '')] : []; }) };
}
export { folder as modFolder };
