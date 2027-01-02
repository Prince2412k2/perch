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
    type Running = { at: number; name: string; errors: string[]; logs: string[]; functions: string[]; mod: Mod; undo: (() => void)[]; sections: { selector: string; found(): boolean; moved(): string[] }[] };
    const running = new Map<string, Running>();
    const api: Record<string, (args?: object) => Promise<unknown>> = {};
    let mods: Loaded[] = [];
    const covered = (mod: Loaded) => location.pathname.startsWith(mod.path.replace(/\*+$/, '') || '/');
    const text = (value: any) => { try { return typeof value === 'string' ? value : value instanceof Error ? value.message : JSON.stringify(value) ?? String(value); } catch { return String(value); } };

    const start = (loaded: Loaded) => {
      const state: Running = { at: loaded.at, name: loaded.name, errors: [], logs: [], functions: Object.keys(loaded.functions), mod: { name: loaded.name }, undo: [], sections: [] };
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
      // The first match that the site itself made.
      const original = (selector: string) => Array.from(document.querySelectorAll<HTMLElement>(selector)).find(found => !found.closest('[data-anybot-ui],[data-anybot-section]'));
      const sides = ['top', 'right', 'bottom', 'left'];
      const takes = [...sides, 'position', 'z-index', 'float', 'clear', 'order', 'align-self', 'justify-self', 'flex-grow', 'flex-shrink', 'flex-basis', 'grid-row-start', 'grid-row-end', 'grid-column-start', 'grid-column-end', ...sides.map(side => `margin-${side}`)];
      /** A place of one's own where a part of the site was: same spot in the layout, same size rules, and nothing around it is touched.
          The part itself stays in the page, hidden and alive, and comes back when the change is turned off. */
      const section = (selector: string, { grow }: { grow?: boolean } = {}) => {
        const host = document.createElement('div');
        host.dataset.anybotUi = loaded.name;
        host.dataset.anybotSection = selector;
        let old: HTMLElement | undefined, kept = ['', ''], ground: [Element, string][] = [], fixed = false, was = 0, times: number[] = [], given = false;
        const mark = (node: Element) => { const style = getComputedStyle(node); return `${style.overflowX} ${style.overflowY} ${style.position} ${(node as HTMLElement).style.height}`; };
        // Two changes in the place of the same part hide it in turn: only what is different afterwards is news, or they would answer each other forever.
        let seen = '';
        const signs = () => old ? ['style', 'class', 'hidden'].map(name => old!.getAttribute(name)).join('|') : '';
        const guard = new MutationObserver(() => { if (signs() !== seen) follow(); });
        const hide = (node: HTMLElement) => { const { style } = node;
          if (style.getPropertyValue('display') !== 'none' || style.getPropertyPriority('display') !== 'important') { kept = [style.getPropertyValue('display'), style.getPropertyPriority('display')]; style.setProperty('display', 'none', 'important'); } };
        const show = (node: HTMLElement) => { if (kept[0]) node.style.setProperty('display', kept[0], kept[1]); else node.style.removeProperty('display'); };
        /** Takes over the layout of the original, also after the site or the window changed it. */
        const follow = () => {
          if (!old) return;
          hide(old); show(old);
          const shown = getComputedStyle(old).display;
          hide(old);
          const style = getComputedStyle(old), extra = (along: string[]) => style.boxSizing === 'border-box' ? 0 : along.reduce((sum, side) => sum + parseFloat(style.getPropertyValue(`padding-${side}`)) + parseFloat(style.getPropertyValue(`border-${side}-width`)), 0);
          const size = (name: string, along: string[]) => { const value = style.getPropertyValue(name), more = extra(along); return more && /\d/.test(value) && value !== '0px' ? `calc(${value} + ${more}px)` : value; };
          // A small strip of a set height gives way to what is taller. What scrolled by itself, or fills a window that does not scroll, keeps its size.
          const bound = grow === undefined ? fixed : !grow, free = !bound && style.height !== 'auto';
          const rules: Record<string, string> = { ...Object.fromEntries(takes.map(name => [name, style.getPropertyValue(name)])), 'box-sizing': 'border-box',
            display: shown === 'none' ? 'none' : bound ? 'flex' : /^inline/.test(shown) ? 'inline-block' : 'block', 'flex-direction': 'column', visibility: 'visible',
            ...Object.fromEntries(['width', 'min-width', 'max-width'].map(name => [name, size(name, ['left', 'right'])])), ...Object.fromEntries(['height', 'min-height', 'max-height'].map(name => [name, size(name, ['top', 'bottom'])])),
            ...(free && { height: 'auto', 'max-height': 'none', 'min-height': size('height', ['top', 'bottom']) }),
            ...(bound && { overflow: 'hidden', ...(style.minHeight === 'auto' && { 'min-height': '0' }) }), '--was': `${was}px` };
          const text = `all:initial!important;${Object.entries(rules).filter(([, value]) => value).map(([name, value]) => `${name}:${value}${name.startsWith('--') ? '' : '!important'}`).join(';')}`;
          if (host.dataset.rules !== text) { host.dataset.rules = text; host.style.cssText = text; host.toggleAttribute('data-bound', bound); }
          guard.takeRecords(); seen = signs();
        };
        const release = () => { guard.disconnect(); if (old) show(old); old = undefined; };
        watch(() => {
          const now = original(selector);
          if (!now) { release(); if (host.isConnected) host.remove(); return; }
          if (now !== old) {
            if (/^(tr|td|th|tbody|thead|option|body|html)$/.test(now.localName)) { if (!given) { given = true; failed(`A section cannot take the place of <${now.localName}>. Choose the whole ${/^t/.test(now.localName) ? 'table' : 'part inside it'}.`); } return; }
            release();
            const size = now.getBoundingClientRect();
            was = Math.round(size.width); host.dataset.tall = String(Math.round(size.height));
            const inner = (node: Element) => node.scrollHeight > node.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(node).overflowY), stiff = [document.documentElement, document.body].some(node => /hidden|clip/.test(getComputedStyle(node).overflowY));
            fixed = stiff || size.height > innerHeight * 0.6 && getComputedStyle(now).height !== 'auto' && [now, ...Array.from(now.querySelectorAll('*')).slice(0, 400)].some(inner) || inner(now);
            old = now; ground = [];
            for (let node = now.parentElement; node; node = node.parentElement) ground.push([node, mark(node)]);
            follow();
            guard.observe(now, { attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
          }
          if (host.parentNode === now.parentNode) return;
          times = [...times.filter(at => Date.now() - at < 5000), Date.now()];
          if (times.length > 40) { if (!given) { given = true; failed(`The site keeps removing what is put in place of ${selector}.`); } return; }
          now.after(host);
        });
        addEventListener('resize', follow);
        state.undo.push(() => { removeEventListener('resize', follow); release(); host.remove(); });
        state.sections.push({ selector, found: () => host.isConnected, moved: () => ground.filter(([node, as]) => node.isConnected && mark(node) !== as).map(([node]) => node.localName + (node.id ? `#${node.id}` : node.classList[0] ? `.${node.classList[0]}` : '')) });
        return host;
      };
      /** Shows a part of the site only when asked for, over the page: the same element with everything it can do, in the browser's own top layer. */
      const popup = (selector: string, { side = 'center', width = 360 }: { side?: 'left' | 'right' | 'center'; width?: number } = {}) => {
        const sheet = new CSSStyleSheet(), key = `p${Math.random().toString(36).slice(2, 8)}`, at = `[data-anybot-popup~="${key}"]`;
        let now: HTMLElement | undefined;
        sheet.replaceSync(`${at}:not(:popover-open){display:none!important}${at}:popover-open{position:fixed!important;inset:0!important;margin:${side === 'left' ? '0 auto 0 0' : side === 'right' ? '0 0 0 auto' : 'auto'}!important;width:min(${Number(width) || 360}px,calc(100vw - 32px))!important;max-width:none!important;min-width:0!important;height:${side === 'center' ? 'fit-content' : '100dvh'}!important;max-height:${side === 'center' ? 'calc(100dvh - 48px)' : '100dvh'}!important;overflow:auto!important;overscroll-behavior:contain!important;transform:none!important;opacity:1!important;visibility:visible!important;border:0;${side === 'center' ? 'border-radius:12px;' : ''}background-color:var(--anybot-ground)}${at}::backdrop{background:rgb(0 0 0/.42)}`);
        const leave = () => { if (!now) return; if (now.matches(':popover-open')) now.hidePopover(); now.removeAttribute('popover'); now.removeAttribute('data-anybot-popup'); now.style.removeProperty('--anybot-ground'); now = undefined; };
        // A link that was followed is why it was opened.
        const followed = (event: Event) => { if (now && (event.target as Element)?.closest?.('a[href]') && now.contains(event.target as Node)) setTimeout(close, 0); };
        const open = () => { if (now && !now.matches(':popover-open')) now.showPopover(); return !!now; }, close = () => { if (now?.matches(':popover-open')) now.hidePopover(); };
        watch(() => {
          const found = original(selector);
          if (!document.adoptedStyleSheets.includes(sheet)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
          if (found === now && found?.hasAttribute('popover')) return;
          leave();
          if (!found) return;
          let ground = 'Canvas';
          for (let node: Element | null = found; node; node = node.parentElement) { const color = getComputedStyle(node).backgroundColor; if (!/rgba\(.*, 0\)$|transparent/.test(color)) { ground = color; break; } }
          now = found;
          now.style.setProperty('--anybot-ground', ground);
          now.setAttribute('data-anybot-popup', key); now.setAttribute('popover', 'auto');
        });
        document.addEventListener('click', followed);
        state.undo.push(() => { document.removeEventListener('click', followed); leave(); document.adoptedStyleSheets = document.adoptedStyleSheets.filter(item => item !== sheet); });
        state.sections.push({ selector, found: () => !!now, moved: () => [] });
        return { open, close, toggle: () => now?.matches(':popover-open') ? close() : open() };
      };
      /** Steps over the site's own requests. It asks politely, only for what the user could see, and never changes anything. */
      const pipe = async (define: (step: (title: string, work: (last: any) => unknown) => void, api: object) => void) => {
        const steps: [string, (last: any) => unknown][] = [], until = Date.now() + 60000;
        let open = 0, asked = 0;
        const rest = (ms: number) => new Promise(done => setTimeout(done, ms));
        const ask = async (address: string, query: Record<string, any> = {}, init: RequestInit = {}) => {
          const url = new URL(address, location.href);
          if (url.origin !== location.origin) throw new Error(`A pipeline stays on this site; ${url.host} is another one.`);
          for (const [name, value] of Object.entries(query)) if (value !== undefined && value !== null) url.searchParams.set(name, String(value));
          if (/(^|[\/_.-])(delete|remove|destroy|logout|log-out|signout|sign-out|unsubscribe|purchase|checkout|pay|send)([\/_.-]|$)/i.test(url.pathname)) throw new Error(`${url.pathname} looks like it changes something. A pipeline only reads.`);
          if (++asked > 200) throw new Error('More than 200 requests in one run. Narrow it down.');
          while (open >= 4) await rest(25);
          open++;
          try {
            for (let tries = 0; ; tries++) {
              if (Date.now() > until) throw new Error('It took longer than a minute. Narrow it down.');
              const reply = await fetch(url, { credentials: 'same-origin', headers: { accept: 'application/json, text/plain, */*', ...init.headers }, ...init, signal: AbortSignal.timeout(20000) });
              if (new URL(reply.url || url).origin !== location.origin) throw new Error('The site sent the request on to another site, perhaps to sign in.');
              if (/^(429|503)$/.test(String(reply.status)) && tries < 2) { await rest(Math.min(15, Number(reply.headers.get('retry-after')) || 1 + tries * 2) * 1000); continue; }
              const text = await reply.text();
              if (reply.status === 401 || reply.status === 403) throw new Error(`The site does not allow this here (${reply.status}): ${url.pathname}`);
              if (!reply.ok) throw new Error(`${url.pathname} answered ${reply.status}`);
              try { return JSON.parse(text); } catch { if (/json/.test(reply.headers.get('content-type') ?? '')) throw new Error(`${url.pathname} did not answer with readable data`); return text; }
            }
          } finally { open--; }
        };
        const api = {
          get: (address: string, query?: object) => ask(address, query as any),
          graphql: async (address: string, query: string, variables: object = {}) => {
            if (/(^|[\s}])(mutation|subscription)\b/.test(query.replace(/"(\\.|[^"\\])*"|#.*/g, ''))) throw new Error('A pipeline only reads: a mutation has no place in it.');
            const { data, errors } = await ask(address, {}, { method: 'POST', body: JSON.stringify({ query, variables }), headers: { 'content-type': 'application/json' } });
            if (!data) throw new Error(errors?.[0]?.message ?? 'No data came back');
            return data;
          },
          /** One page after the other, until one is empty. */
          async pages(load: (page: number) => Promise<any[] | undefined>, { from = 1, max = 10 } = {}) {
            const all: any[] = [];
            for (let page = from; page < from + Math.min(50, max); page++) { const some = await load(page); if (!Array.isArray(some)) throw new Error('pages needs a list for each page: return the items.'); if (!some.length) break; all.push(...some); }
            return all;
          },
          each: (list: any[], work: (item: any, at: number) => unknown) => { if (!Array.isArray(list)) throw new Error('each needs a list.'); return Promise.all(list.map(async (item, at) => work(item, at))); },
        };
        define((title, work) => { steps.push([title, work]); }, api);
        let last: any;
        for (const [i, [title, work]] of steps.entries()) {
          try { last = await work(last); } catch (error) { throw new Error(`Step ${i + 1}, “${title}”, failed: ${text(error)}`); }
        }
        return last;
      };
      const el = (tag: string, props: Record<string, any> = {}, ...children: any[]) => {
        const node = /^(svg|path|circle|rect|line|g|polyline|polygon)$/.test(tag) ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
        // So that a test knows its own buttons among those of the site.
        (node as HTMLElement).dataset.anybotPart = loaded.name;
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
        el, place, section, popup, pipe,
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
      status: () => [...running.values()].map(({ name, errors, logs, functions, sections }) => ({ name, errors, logs, functions, ...(sections.length && { sections: sections.map(({ selector, found, moved }) => ({ selector, found: found(), moved: moved() })) }) })),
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
      item.pipeline ? `${JSON.stringify(item.name)}:(args,mod,site)=>mod.pipe((step,api)=>{\n${item.code}\n})` : `${JSON.stringify(item.name)}:async(args,mod,site)=>{\n${item.code}\n}`).join(',')}}}`, change.assets, assets));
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
export const program = (change: Partial<Change>) => JSON.stringify([change.path ?? '/', change.js?.trim() ?? '', (change.functions ?? []).map(({ name, description, params, code, writes, pipeline }) =>
  [name, description, Object.entries(params).sort(([a], [b]) => a < b ? -1 : 1), code.trim(), !!writes, !!pipeline]).sort(([a], [b]) => a! < b! ? -1 : 1)]);
/** Code that can change something beyond this page: calling it asks the user, whatever the model declared. */
export const acts = (code: string) => /\bmethod\b\s*[:,=}]|sendBeacon|XMLHttpRequest|WebSocket|\.(click|submit|requestSubmit|dispatchEvent)\s*\(|\bcookie\b/i.test(code);
export const functionsFor = (changes: Change[], pathname: string) => changes.filter(change => covers(change, pathname)).flatMap(change => change.functions ?? []);

/** The steps of a pipeline, in the words they were given. */
export const stepsOf = (code: string) => [...code.matchAll(/\bstep\(\s*(['"`])((?:\\.|(?!\1).)+)\1/g)].map(match => match[2]!.replace(/\\(.)/g, '$1'));
/** What a pipeline may not hold: it asks the site through `api`, which only reads and stays there. */
export function pipelineFault({ name, code, writes }: SiteFunction): string | undefined {
  if (writes) return `${name} cannot be a pipeline with @writes: pipelines only read. Put what changes something into functions/.`;
  if (!stepsOf(code).length) return `${name} has no steps. Write step('In plain words', previous => …) for each.`;
  const other = /\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|import)\s*\(|\bnew\s+(Image|Worker)\b|\b(eval|Function)\s*\(|\.(click|submit|requestSubmit|dispatchEvent)\s*\(|\bcookie\b|\blocalStorage\b|\bsessionStorage\b|\b(open|postMessage)\s*\(|\blocation\s*(\.\w+)?\s*=[^=]|\b(window|globalThis|self|top|parent)\s*\[|\bsite\.|\bmod\./.exec(code);
  return other ? `${name} uses ${other[0].trim()}. A pipeline asks the site only through api.get, api.graphql, api.pages and api.each.` : undefined;
}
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
  return [{ path: `${at}/mod.json`, text: JSON.stringify({ name: change.name, path: change.path, ...(change.scrolls && { scrolls: change.scrolls }) }, null, 2) },
    ...(change.css ? [{ path: `${at}/style.css`, text: change.css }] : []),
    ...(change.inserts.length ? [{ path: `${at}/inserts.json`, text: JSON.stringify(change.inserts, null, 2) }] : []),
    ...(change.js ? [{ path: `${at}/main.js`, text: change.js }] : []),
    ...(change.functions ?? []).map(item => ({ path: `${at}/${item.pipeline ? 'pipelines' : 'functions'}/${item.name}.js`, text: functionFile(item) }))];
}
export function fromFiles(files: Entry[], name: string): Omit<Change, 'id' | 'on' | 'at'> {
  const at = folder(name);
  const text = (path: string) => files.find(file => file.path === `${at}/${path}`)?.text ?? '';
  const json = (path: string, empty: any) => { const source = text(path); if (!source.trim()) return empty; try { return JSON.parse(source); } catch (error) { throw new Error(`${at}/${path} is not valid JSON: ${(error as Error).message}`); } };
  const about = json('mod.json', {});
  return { name: String(about.name || name).slice(0, 80), path: String(about.path || '/'), ...(about.scrolls && { scrolls: String(about.scrolls).slice(0, 200) }), css: text('style.css'), inserts: json('inserts.json', []), js: text('main.js'),
    functions: files.flatMap(file => { const found = file.path.startsWith(`${at}/`) && /\/(functions|pipelines)\/(\w+)\.js$/.exec(file.path); return found ? [{ ...readFunction(found[2]!, file.text ?? ''), ...(found[1] === 'pipelines' && { pipeline: true }) }] : []; }) };
}
export { folder as modFolder };
