// Owns the one session. Pages come and go; they only show the chat and carry out page commands.
import init, { Files, run as runPipeline } from '../runtime/pkg/anybot_shell';
import { refreshCodex, type CodexSettings } from '../lib/device';
import { logDiagnostic } from '../lib/diagnostics';
import type { Host } from '../lib/driver';
import { builder } from '../lib/build';
import { versioned } from '../lib/history';
import { bundled } from '../lib/bundled';
import { cloneSite, type Sources } from '../lib/clone';
import { workspace } from '../lib/files';
import { unpacker } from '../lib/unpack';
import { bundle, hasCode, modFolder, nothing, present } from '../lib/mods';
import { realInput, redact } from '../lib/input';
import { encode } from '../lib/picture';
import { kv, within } from '../lib/kv';
import { modelChoices, modelName, type Access } from '../lib/model';
import '../lib/providers';
import { signIn } from '../lib/oauth';
import { createSession, type Attachment, type Command, type View } from '../lib/session';
import { changeModel, getConnection, openSettings, replaceCredentials, saveSettings, settingsChanged } from '../lib/settings';
import { assetKey, assetsOf, buildKey, siteKey, togglePaused, type Asset, type Change, type StoredBuild } from '../lib/site';
import type { ModelCommand, PageTool, SiteCommand } from '../lib/ui/App';

type Port = ReturnType<typeof browser.runtime.connect>;
const sleep = (ms: number) => new Promise<void>(done => setTimeout(done, ms));
const web = (url?: string) => !!url && /^https?:/.test(url);

export default defineBackground(() => {
  const ports = new Map<Port, { tab?: number; origin: string }>();
  let current: number | undefined;
  let refresh: Promise<CodexSettings> | undefined;
  let shellReady: Promise<unknown> | undefined;
  let task: string | undefined;
  let beat: ReturnType<typeof setInterval> | undefined;

  const setCurrent = (id: number) => { current = id; void browser.storage.session?.set({ currentTab: id }).catch(() => {}); };
  const tab = async () => {
    if (current === undefined) throw new Error('No tab is current yet. Use tabs to open or choose one.');
    for (let tries = 0; ; tries++) {
      try { return await browser.tabs.get(current); }
      catch (error) {
        const reason = (error as Error)?.message ?? '';
        if (/no tab with id|invalid tab id/i.test(reason)) {
          // Said once, and never acted on unseen: names on another page may mean something else.
          const seen = async () => (await browser.tabs.query({ active: true, lastFocusedWindow: true }))[0];
          let next = await seen();
          // Right after a tab closes the browser may not have settled on the next one yet.
          for (let i = 0; i < 8 && !web(next?.url); i++) { await sleep(120); next = await seen(); }
          if (next?.id === undefined || next.incognito || !web(next.url)) throw new Error('The current tab was closed. Use tabs to open or choose another.');
          setCurrent(next.id);
          throw new Error(`The tab you worked in was closed. You are now in the tab the user sees: ${next.title} | ${next.url}. Nothing was done there. Read it before you go on.`);
        }
        // The browser refuses for a moment, for example while the user drags a tab.
        if (tries >= 10) throw new Error(`The browser did not give access to the current tab: ${reason}`);
        await sleep(200);
      }
    }
  };
  // The browser can swap a tab for another one (preloaded pages, tabs put to sleep): stay with it.
  browser.tabs.onReplaced?.addListener((added, removed) => { if (removed === current) setCurrent(added); });
  const overlayFile = () => browser.runtime.getManifest().content_scripts?.flatMap(script => script.js ?? []) ?? [];
  const inject = (id: number) => browser.scripting.executeScript({ target: { tabId: id }, files: overlayFile() as any }).catch(() => {});

  const input = realInput(() => current);
  // Tabs and downloads that the page starts while the agent works. It is told, and stays where it is.
  let working = false, news: string[] = [];
  browser.tabs.onCreated.addListener(made => {
    if (!working || made.openerTabId === undefined || made.openerTabId !== current) return;
    void sleep(400).then(() => browser.tabs.get(made.id!)).then(({ url, pendingUrl }) => news.push(`The page opened another tab (${made.id}): ${pendingUrl || url || 'empty'}. You are still in the first one; to go on there without changing tabs, navigate to that address.`)).catch(() => {});
  });
  browser.downloads?.onCreated.addListener(item => { if (working && !own.has(item.url)) news.push(`A download started: ${(item.filename || item.url.split(/[?#]/)[0]!).split(/[\\/]/).at(-1)}`); });
  /** Downloads the agent asked for itself. */
  const own = new Set<string>();

  // ---- Frames from other sites. They get the page engine only when the agent looks at them.
  const inside = new Map<string, { tab: number; frame: number }>();
  let read = new Set<number>(), touched: number | undefined;
  type Frame = { frameId: number; parentFrameId: number; url: string };
  const framesOf = async (id: number) => (await browser.webNavigation.getAllFrames({ tabId: id }).catch(() => null) ?? []) as Frame[];
  async function strangers(id: number) {
    const all = await framesOf(id), top = all.find(frame => frame.frameId === 0);
    const origin = (url: string) => { try { return new URL(url).origin; } catch { return ''; } };
    // Frames of the page's own site are part of what the page engine already sees.
    const same = (frame: Frame): boolean => frame.frameId === 0 || origin(frame.url) === origin(top?.url ?? '') && !!all.find(parent => parent.frameId === frame.parentFrameId && same(parent));
    return all.filter(frame => web(frame.url) && !same(frame)).slice(0, 40);
  }
  async function inner(frame: number, id: number, command: string, arg?: unknown): Promise<any> {
    const ask = () => within<any>(12000, browser.tabs.sendMessage(id, { anybot: 'page', command, arg }, { frameId: frame }), () => ({ error: 'The frame has not answered.' }));
    const reply = await ask().catch(async error => {
      if (!/Receiving end does not exist|Could not establish connection/i.test((error as Error).message)) return { value: {} };
      await browser.scripting.executeScript({ target: { tabId: id, frameIds: [frame] }, files: ['/frame.js'] as any });
      return ask();
    });
    if (reply?.error) throw new Error(reply.error);
    return reply?.value;
  }
  /** The frames worth a look, largest first. */
  async function sizable(id: number) {
    const sized = await Promise.all((await strangers(id)).map(async frame => ({ frame, size: await inner(frame.frameId, id, 'glance').catch(() => undefined) })));
    for (const { frame, size } of sized) if (size?.prefix) inside.set(size.prefix, { tab: id, frame: frame.frameId });
    return sized.filter(item => (item.size?.width ?? 0) >= 60 && item.size.height >= 24).sort((a, b) => b.size.width * b.size.height - a.size.width * a.size.height).slice(0, 8).map(item => item.frame);
  }
  /** From a place in a frame to the place in the window, or nothing when a pointer would not get there. */
  async function outward(id: number, frame: number, x: number, y: number): Promise<{ x: number; y: number } | undefined> {
    const all = await framesOf(id);
    let at: { x: number; y: number } | null = { x, y };
    for (let now = all.find(item => item.frameId === frame); now && now.frameId !== 0; now = all.find(item => item.frameId === now!.parentFrameId)) {
      const word = crypto.randomUUID();
      await inner(now.parentFrameId, id, 'listen', { word });
      await inner(now.frameId, id, 'call', { word });
      at = await inner(now.parentFrameId, id, 'locateFrame', { word, ...at });
      if (!at) return;
    }
    return at;
  }
  async function inFrame(id: number, frame: number, command: string, arg: any) {
    if (/^(click|set|attach|target|aim)$/.test(command)) touched = frame;
    const value = await inner(frame, id, command, arg);
    if (command !== 'target' && command !== 'aim' || value?.error || typeof value?.x !== 'number') return value;
    const at = value.hittable ? await outward(id, frame, value.x, value.y).catch(() => undefined) : undefined;
    return { ...value, ...at, hittable: !!at };
  }

  const host: Host & { pageItself: Host['page'] } = {
    draws: true,
    async page(command, arg) {
      const { id } = await tab() as { id?: number }, given = arg as any;
      const named = given?.ref ?? given?.target ?? (command === 'scroll' ? given?.inside ?? given?.to : undefined);
      const place = typeof named === 'string' && /^[a-z]{2}\d+$/.test(named) ? inside.get(named.slice(0, 2)) : undefined;
      if (place && place.tab === id) return inFrame(id!, place.frame, command, arg);
      if (command === 'wait' && typeof given?.for === 'string' && !given.gone) {
        // It may appear in a frame.
        const others = await sizable(id!).catch(() => []);
        const tries = [host.pageItself(command, arg), ...others.map(frame => inner(frame.frameId, id!, command, arg))].map(work => work.then((value: any) => { if (value?.error) throw value; return value; }));
        return Promise.any(tries).catch(error => { const first = error.errors?.[0]; if (first instanceof Error) throw first; return first; });
      }
      if (/^(target|aim|chooser)$/.test(command) && typeof named === 'string' && !/^[a-z]{2}\d+$|^\s*-?\d+\s*,/.test(named)) {
        // Everywhere at once, for as long as the page may take to show it. The page itself goes first.
        const others = await sizable(id!).catch(() => []);
        for (const deadline = Date.now() + 3000; others.length;) {
          const found = await host.pageItself(command, { ...given, patience: 0 }) as any;
          if (!found?.error || !/^(No |There is no)/.test(found.error)) { touched = undefined; return found; }
          for (const frame of others) { const there = await inFrame(id!, frame.frameId, command, { ...given, patience: 0 }).catch(() => undefined); if (there?.ref) return there; }
          if (Date.now() > deadline) return found;
          await sleep(150);
        }
      }
      let value = await host.pageItself(command, arg) as any;
      if (command === 'frame') { inside.forEach((item, prefix) => { if (item.tab !== id) inside.delete(prefix); }); return value; }
      if (command === 'read' && given?.what !== 'layout' && !given?.offset || command === 'query') {
        read = new Set();
        for (const frame of await sizable(id!).catch(() => [])) {
          const more = await inner(frame.frameId, id!, command, arg).catch(() => undefined);
          if (!more || /\n(\(no (text|controls)\)|No (text|control) matches [^\n]*)$/.test(more)) continue;
          read.add(frame.frameId);
          value = Array.isArray(value) ? [...value, ...more] : `${value}\n\nIn a frame of ${new URL(frame.url).host}:\n${more.split('\n').slice(1).join('\n').slice(0, 5000)}`;
        }
      } else if (command === 'changes') {
        for (const frame of new Set([...read, ...(touched === undefined ? [] : [touched])])) {
          const more = await inner(frame, id!, command).catch(() => undefined) as string | undefined;
          if (!more || more.endsWith('(nothing changed on the page)')) continue;
          value = `${value}\n\nIn the frame:\n${more.split('\n').slice(1).join('\n').slice(0, 3000)}`;
        }
      } else if (command === 'target' || command === 'aim') { if (!value?.error) touched = undefined; }
      else if (command === 'focus' && value?.kind === 'frame' && touched !== undefined) value = await inner(touched, id!, command).catch(() => value);
      else if (command === 'press' && touched !== undefined) await inner(touched, id!, command, arg).catch(() => {});
      else if (command === 'settle' && touched !== undefined) await inner(touched, id!, command, { max: 1200 }).catch(() => { touched = undefined; });
      return value;
    },
    async pageItself(command, arg) {
      const deadline = Date.now() + 15000;
      const mutates = /^(click|set|press|attach|save)$/.test(command);
      for (let tries = 0; ; tries++) {
        const { id, url, pendingUrl } = await tab() as { id?: number; url?: string; pendingUrl?: string };
        if (input?.dialog()) throw new Error(`The page asks: ${JSON.stringify(input.dialog()!.message)}. It stands still until that is answered.`);
        if (!web(pendingUrl ?? url) && !web(url)) throw new Error('This is a browser page that cannot be operated. Use tabs to open a website.');
        let reply: { value?: any; error?: string } | undefined;
        try {
          reply = await within<any>(30000, browser.tabs.sendMessage(id!, { anybot: 'page', command, arg }, { frameId: 0 }), () => ({
            error: 'The page has not answered for 30 seconds. It may be frozen, or showing a dialog that only the user can answer: ask them to look.' + (mutates ? ' The action may have taken effect.' : '') }));
        } catch (error) {
          // The page received the command and then went away: the action navigated. Never repeat it.
          if (mutates && !/Receiving end does not exist|Could not establish connection/i.test((error as Error).message)) return {} as any;
        }
        if (reply?.error) throw new Error(reply.error);
        if (reply && 'value' in reply) return reply.value;
        if (Date.now() > deadline) throw new Error('The page does not respond. It may be blocked by the browser or show an error.');
        if (tries === 8) await inject(id!);
        await sleep(120);
      }
    },
    /** From the site itself, as the browser already knows it. Small, and a picture of our own making: nothing of it runs. */
    async icon() {
      const from = (await tab() as { favIconUrl?: string }).favIconUrl;
      if (!from || !/^(https?|data):/.test(from)) return;
      const reply = await fetch(from, { credentials: 'omit', signal: AbortSignal.timeout(4000) });
      const image = await createImageBitmap(await reply.blob(), { resizeWidth: 40, resizeHeight: 40, resizeQuality: 'high' });
      const canvas = new OffscreenCanvas(40, 40);
      canvas.getContext('2d')!.drawImage(image, 0, 0);
      image.close();
      return encode(new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer()));
    },
    async where() { const { title = '', url = '' } = await tab(); return { title, url }; },
    async navigate(url) { await browser.tabs.update((await tab()).id!, { url }); await sleep(150); },
    async reload() { await browser.tabs.reload((await tab()).id!); await sleep(150); },
async travel(by) {
      const from = (await tab()).url;
      if (await host.pageItself('travel', { by }).catch(() => false)) {
        for (const deadline = Date.now() + 2500; Date.now() < deadline; await sleep(80)) { const now = await tab() as { url?: string; status?: string }; if (now.url !== from || now.status === 'loading' || input?.dialog()) return; }
      }
      throw new Error(`There is no page to go ${by} to.`);
    },
    news: () => { const all = [...input?.news() ?? [], ...news]; news = []; return all; },
    ...(browser.downloads && { async download(url: string) {
      own.add(url);
      const id = await browser.downloads.download({ url });
      for (const deadline = Date.now() + 60000; Date.now() < deadline; await sleep(200)) {
        const [item] = await browser.downloads.search({ id });
        if (item?.state === 'interrupted') throw new Error(`The download failed (${item.error}).`);
        if (item?.state === 'complete') return item.filename.split(/[\\/]/).at(-1)!;
      }
      return 'a file that is still downloading';
    } }),
    async loaded() {
      await sleep(80);
      const deadline = Date.now() + 12000;
      while (Date.now() < deadline) {
        const now = await tab() as { status?: string; pendingUrl?: string };
        if (input?.dialog() || now.status !== 'loading' && !now.pendingUrl) return;
        await sleep(80);
      }
    },
    tabs: {
      list: async () => (await browser.tabs.query({})).filter(item => web(item.url) && !item.incognito).map(item => ({
        id: item.id!, title: item.title ?? '', url: item.url ?? '', active: item.active, current: item.id === current })),
      async open(url, background) {
        const from = await tab().catch(() => undefined);
        const made = await browser.tabs.create({ url, active: !background, ...(from && { index: from.index + 1, windowId: from.windowId }) });
        setCurrent(made.id!);
        await sleep(150);
        return made.id!;
      },
      async use(id, show) {
        const found = await browser.tabs.get(id).catch(() => undefined);
        if (!found || found.incognito || !web(found.pendingUrl ?? found.url)) throw new Error(`There is no website in a tab ${id}.`);
        setCurrent(id);
        if (show) await browser.tabs.update(id, { active: true });
      },
      async close(id) { await browser.tabs.remove(id); },
    },
    ...(input && { input }),
    async screenshot(how) {
      const now = await tab();
      // Never of the browser's or the extension's own pages, where a key may be being typed.
      if (!web(now.url)) throw new Error('This is a browser page that cannot be looked at. Use tabs to open a website.');
      if ((!now.active || how?.direct) && input && await input.ready()) {
        const data = await input.picture().catch(() => undefined);
        if (data) return { data, mimeType: 'image/jpeg' };
      }
      if (!now.active) throw new Error('The tab must be visible for a screenshot. Use tabs with action "use" first.');
      const url = await within(10000, browser.tabs.captureVisibleTab(now.windowId, { format: 'jpeg', quality: 70 }), () => { throw new Error('The browser did not deliver a screenshot.'); });
      return { data: url.slice(url.indexOf(',') + 1), mimeType: 'image/jpeg' };
    },
  };

  const native = () => shellReady ??= init().catch(error => { shellReady = undefined; throw error; });
  const files = workspace(async () => { await native(); return { Files }; }, import.meta.env.BROWSER === 'safari' ? [] : bundled);

  // Custom code. The browser keeps the registered scripts and runs them before the page's own.
  const scripts = () => (globalThis as any).chrome?.userScripts ?? (browser as any).userScripts;
  const codeReady = async () => { try { await scripts().getScripts(); return true; } catch { return false; } };
  const scriptId = (origin: string) => `anybot-${origin}`;
  const builds = {
    get: async (id: string) => (await browser.storage.local.get(buildKey(id)))[buildKey(id)] as StoredBuild | undefined,
    set: (id: string, build: StoredBuild | undefined) => build ? browser.storage.local.set({ [buildKey(id)]: build }) : browser.storage.local.remove(buildKey(id)),
  };
  const assets = {
    get: async (id: string) => (await browser.storage.local.get(assetKey(id)))[assetKey(id)] as Asset | undefined,
    set: (id: string, asset: Asset | undefined) => asset ? browser.storage.local.set({ [assetKey(id)]: asset }) : browser.storage.local.remove(assetKey(id)),
  };
  const programFor = async (origin: string, changes: Change[]) => bundle(origin, changes,
    Object.fromEntries(await Promise.all(changes.filter(change => change.build).map(async change => [change.id, (await builds.get(change.id))?.js ?? '']))),
    Object.fromEntries(await Promise.all(assetsOf(changes.filter(hasCode)).map(async id => [id, await assets.get(id)]))));
  const register = async (origin: string, changes: Change[]) => {
    const id = scriptId(origin), code = await programFor(origin, changes);
    const [old] = await scripts().getScripts({ ids: [id] });
    if (!code) { if (old) await scripts().unregister({ ids: [id] }); return; }
    if (old?.js?.[0]?.code === code) return;
    const { protocol, hostname } = new URL(origin);
    // Ports are not portable in match patterns; the code itself checks the exact origin.
    const script = { id, matches: [`${protocol}//${hostname}/*`], js: [{ code }], runAt: 'document_start', world: 'MAIN' };
    if (old) await scripts().update([script]); else await scripts().register([script]);
  };
  /** Updating the extension or flipping the browser's switch loses the registrations. */
  const registerAll = async () => {
    if (!scripts() || !await codeReady()) return;
    for (const [key, changes] of Object.entries(await browser.storage.local.get(null))) if (key.startsWith('site:')) await register(key.slice(5), changes as Change[]).catch(() => {});
  };
  const execute = (id: number, code: string) => scripts().execute({ target: { tabId: id }, world: 'MAIN', injectImmediately: true, js: [{ code }] });
  if (import.meta.env.BROWSER !== 'safari') host.code = {
    ready: codeReady,
    async setup(signal) {
      const from = (await browser.tabs.query({ active: true, lastFocusedWindow: true }))[0]?.id;
      const opened = await browser.tabs.create({ url: import.meta.env.BROWSER === 'firefox' ? `${browser.runtime.getURL('/popup.html')}?page&code` : `chrome://extensions/?id=${browser.runtime.id}` });
      const deadline = Date.now() + 180_000;
      let ready = false;
      while (!ready && Date.now() < deadline && !signal.aborted) {
        await sleep(700);
        ready = await codeReady();
        if (!ready && !await browser.tabs.get(opened.id!).catch(() => undefined)) break;
      }
      await browser.tabs.remove(opened.id!).catch(() => {});
      if (from !== undefined) await browser.tabs.update(from, { active: true }).catch(() => {});
      if (ready) await registerAll();
      return ready;
    },
    async run(code) {
      const { id, url } = await tab();
      // A page that was open before its code was saved does not have it yet.
      const place = web(url) ? new URL(url!).origin : '';
      const changes = place ? await sites.get(place) : [];
      if (changes.some(hasCode) && !(await execute(id!, present))?.[0]?.result) await execute(id!, await programFor(place, changes));
      const [reply] = await within<any[]>(30000, execute(id!, code), () => { throw new Error('The page did not finish within 30 seconds.'); });
      if (!reply || reply.error || typeof reply.result !== 'string') throw new Error(reply?.error ?? 'The page went away while the code ran. It may have taken effect.');
      return JSON.parse(reply.result);
    },
  };

  const stored = {
    builds, assets,
    get: async (origin: string) => ((await browser.storage.local.get(siteKey(origin)))[siteKey(origin)] ?? []) as Change[],
    async set(origin: string, changes: Change[]) {
      const old = await stored.get(origin);
      await browser.storage.local.set({ [siteKey(origin)]: changes });
      if (!old.some(hasCode) && !changes.some(hasCode) || !await codeReady()) return;
      await register(origin, changes);
      const code = await programFor(origin, changes) || nothing;
      for (const open of await browser.tabs.query({})) {
        if (open.id && !open.discarded && web(open.url) && new URL(open.url!).origin === origin) await execute(open.id, code).catch(() => {});
      }
    },
  };

  const sites = versioned(stored, kv);
  /** The files that mirror the changes are written again from what is now saved; the design brief stays. */
  async function restore(origin: string, id: string, at?: number) {
    const { names, page } = await sites.restore(origin, id);
    for (const name of names) {
      const brief = await files.read(origin, `${modFolder(name)}/brief.md`);
      await files.remove(origin, modFolder(name));
      if (brief) await files.write(origin, [brief]);
    }
    // To the page where it can be seen, in the tab where it was asked for.
    const open = at === undefined ? undefined : await browser.tabs.get(at).catch(() => undefined), there = page && new URL(page, origin);
    if (!there || !open?.id || there.origin !== origin || !web(open.url) || new URL(open.url!).origin !== origin) return;
    const now = new URL(open.url!);
    // An older version only knows where its changes apply: anywhere below that will do.
    if (now.href !== there.href && !(page.startsWith('/') && now.pathname.startsWith(page))) await browser.tabs.update(open.id, { url: there.href });
  }

  async function access(): Promise<Access | undefined> {
    const settings = await openSettings();
    if (settings?.provider !== 'codex' || settings.expires > Date.now() + 60000) return settings;
    void logDiagnostic('provider.refresh', { provider: 'codex' });
    return refresh ??= refreshCodex(settings, AbortSignal.timeout(15000)).then(async next => {
      if (!await replaceCredentials(settings, next)) throw new Error('The account changed. Try again.');
      return next;
    }).finally(() => { refresh = undefined; });
  }

  const post = (port: Port, message: object) => { try { port.postMessage(message); } catch { ports.delete(port); } };
  /** The guides that come with it, each by its heading and first words. */
  const guides = (import.meta.env.BROWSER === 'safari' ? [] : bundled).filter(file => file.path.startsWith('/skills/')).map(file => ({ id: file.path.slice(8, -3), name: /^# (.+)$/m.exec(file.text ?? '')?.[1] ?? file.path }));
  const showSite = async (port: Port, origin: string) => {
    if (!origin) return;
    const learned = await session.memory.load(origin);
    post(port, { site: { origin, changes: await sites.get(origin), skills: guides, abilities: session.abilities(), tools: learned.tools, learned: learned.runs, versions: await sites.rows(origin), files: await files.stats(origin).catch(() => undefined) } });
  };
  const session = createSession({
    id: 'main', host, store: kv, sites, access, files,
    ...(import.meta.env.BROWSER !== 'safari' && { design: true, unpack: unpacker(async () => WebAssembly.compile(await (await fetch(browser.runtime.getURL('/unpack.wasm' as any))).arrayBuffer())), build: builder(async () => WebAssembly.compile(await (await fetch(browser.runtime.getURL('/esbuild.wasm' as any))).arrayBuffer()), (url, init) => fetch(url, init)) }),
    shell: async (pipeline, text) => {
      await native();
      return runPipeline(pipeline, text);
    },
    emit: patch => { for (const port of ports.keys()) post(port, { view: { ...patch, ...('approval' in patch && !patch.approval && { approval: null }) } }); },
    siteChanged: () => { for (const [port, { origin }] of ports) void showSite(port, origin); },
    running(on) {
      working = on;
      // Never beside a task: it would only slow that down.
      if (on) copying?.abort(); else setTimeout(() => void copyCode().catch(() => {}), 1500);
      if (on) { news = []; touched = undefined; read = new Set(); }
      clearInterval(beat);
      // Any extension call resets the worker's idle timer; the alarm restarts it if it is killed anyway.
      if (on) { beat = setInterval(() => void browser.runtime.getPlatformInfo(), 20000); void browser.alarms.create('resume', { periodInMinutes: 0.5 }); }
      else { void browser.alarms.clear('resume'); void input?.finish(); }
    },
    log(event, fields = {}) {
      if (event === 'start') task = crypto.randomUUID().slice(0, 8);
      const names = { start: 'task.started', request: 'provider.request', answered: 'provider.answered', tool: 'tool.finished', approval: 'approval.decided', learned: 'workflow.learned', end: 'task.finished' } as const;
      void logDiagnostic(names[event], { task, ...fields });
    },
  });
  let copying: AbortController | undefined;
  /** After the first task on a site, its scripts and styles are copied, so that they are there once the agent wants to build something on it.
   *  What the page says is not copied. A copy older than a week is made again. */
  async function copyCode() {
    if (session.view().status !== 'idle' || !session.view().consent || import.meta.env.BROWSER === 'safari') return;
    const now = await tab();
    if (!web(now.url)) return;
    const { origin } = new URL(now.url!), old = await files.stats(origin);
    if (old.at && Date.now() - old.at < 7 * 86_400_000 || old.count && !old.at) return;
    copying?.abort();
    const { signal } = copying = new AbortController();
    const page = await host.pageItself('sources', { code: true }) as Sources;
    if (new URL(page.url).origin !== origin || !page.assets.length) return;
    const copy = await cloneSite({ page, code: true, signal, fetch: (url, init) => fetch(url, init) });
    signal.throwIfAborted();
    if (copy.entries.length < 2) return;
    await files.replace(origin, '/site', copy.entries, { code: true });
    for (const [port, info] of ports) if (info.origin === origin) void showSite(port, origin);
  }
  // Registered synchronously, or the browser would not wake the worker for it.
  browser.alarms.onAlarm.addListener(() => {});

  void registerAll();
  const restored = (async () => {
    current = (await browser.storage.session?.get('currentTab').catch(() => undefined))?.currentTab as number | undefined;
    // Opened once here, so that a key that can no longer be opened is asked for right away.
    session.account(await openSettings().catch(() => undefined));
    await session.restore();
  })();

  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[settingsChanged]) void getConnection().then(connection => session.account(connection));
  });

  async function siteCommand(origin: string, command: SiteCommand, at?: number) {
    if (command.type === 'clear-files') { await files.remove(origin, '/site'); await files.remove(origin, '/libs'); }
    else if (command.type === 'forget-tool') await session.memory.forget(origin, command.id);
    else if (command.type === 'forget-learned') await session.memory.clear(origin, command.id ? Number(command.id) : undefined);
    else if (command.type === 'restore') await restore(origin, command.id, at);
    else {
      const changes = await sites.get(origin);
      if (command.type === 'remove-change') await builds.set(command.id, undefined);
      await sites.set(origin, command.type === 'toggle-all' ? togglePaused(changes) : command.type === 'remove-change' ? changes.filter(item => item.id !== command.id)
        : changes.map(item => item.id === command.id ? { ...item, on: !item.on } : item), await madeOn(at));
    }
    for (const [port, info] of ports) if (info.origin === origin) void showSite(port, origin);
  }

  /** The page of a change that the user made by hand. */
  const madeOn = async (at?: number) => { const url = at === undefined ? undefined : (await browser.tabs.get(at).catch(() => undefined))?.url; return web(url) ? { page: redact(url!) === url ? url : url!.split(/[?#]/)[0] } : {}; };
  const activeTab = async () => (await browser.tabs.query({ active: true, lastFocusedWindow: true }))[0];
  const refreshPanels = async () => {
    const active = await activeTab().catch(() => undefined);
    const origin = web(active?.url) ? new URL(active!.url!).origin : '';
    for (const [port, info] of ports) if (info.tab === undefined && info.origin !== origin) { info.origin = origin; void showSite(port, origin); }
  };
  browser.tabs.onActivated.addListener(() => void refreshPanels());
  browser.tabs.onUpdated.addListener((_id, change) => { if (change.url) void refreshPanels(); });

  browser.runtime.onConnect.addListener(port => {
    const sender = port.sender;
    if (port.name !== 'anybot' || sender?.id !== browser.runtime.id) return port.disconnect();
    // The side panel is an extension page; everything else must be the top frame of a website.
    const panel = sender.url?.startsWith(browser.runtime.getURL('/')) ?? false;
    if (!panel && (!sender.tab || sender.tab.incognito || sender.frameId !== 0 || !web(sender.url))) return port.disconnect();
    const info = { tab: panel ? undefined : sender.tab!.id, origin: panel ? '' : new URL(sender.url!).origin };
    let gone = false;
    // Reading lastError tells Chrome that a page going away is expected; otherwise it lists an error.
    port.onDisconnect.addListener(() => { void browser.runtime.lastError; gone = true; ports.delete(port); });
    void restored.then(async () => {
      if (gone) return;
      // The whole view goes first; only then may the port receive partial updates.
      post(port, { view: session.view(), full: true });
      ports.set(port, info);
      if (panel) await refreshPanels(); else await showSite(port, info.origin);
    });
    port.onMessage.addListener(async (message: Command | SiteCommand | ModelCommand | { type: 'attach'; items: Attachment[] } | { type: 'start'; tool: PageTool } | { type: 'connect' } | { type: 'save-style'; change: Change }) => {
      await restored;
      if (message.type === 'connect') return void browser.tabs.create({ url: browser.runtime.getURL('/popup.html') + '?page' });
      if (message.type === 'models') {
        const settings = await openSettings();
        return void (settings && modelChoices(settings).then(models => post(port, { models }), () => post(port, { models: [] })));
      }
      if (message.type === 'model') {
        const connection = await getConnection();
        if (connection && typeof message.id === 'string' && message.id.trim()) await changeModel(connection, modelName(connection.provider, message.id));
        return;
      }
      if (message.type === 'start') {
        const active = await activeTab();
        if (active?.id) await browser.tabs.sendMessage(active.id, { anybot: 'start', tool: message.tool }, { frameId: 0 }).catch(() => {});
        return;
      }
      if (message.type === 'attach') return session.command({ type: 'ui', patch: { attachments: [...session.view().attachments, ...message.items].slice(-12),
        ...(info.tab !== undefined && { panel: { ...session.view().panel, open: true } }) } });
      if (message.type === 'save-style') {
        await sites.set(info.origin, [...await sites.get(info.origin), message.change], await madeOn(info.tab));
        return void showSite(port, info.origin);
      }
      if (message.type === 'toggle-change' || message.type === 'toggle-all' || message.type === 'remove-change' || message.type === 'forget-tool' || message.type === 'clear-files' || message.type === 'restore' || message.type === 'forget-learned') return siteCommand(info.origin, message, info.tab ?? (await activeTab())?.id);
      if ((message.type === 'send' || message.type === 'queue' && message.do === 'start') && session.view().status !== 'running') {
        const from = info.tab ?? (await activeTab())?.id;
        if (from !== undefined) setCurrent(from);
      }
      return session.command(message as Command);
    });
  });

  // Pages that were already open when the extension was installed or updated.
  browser.runtime.onInstalled.addListener(async () => {
    for (const open of await browser.tabs.query({ url: ['http://*/*', 'https://*/*'] })) if (open.id && !open.discarded) void inject(open.id);
  });
  browser.commands?.onCommand.addListener(async name => {
    if (name === 'toggle-changes') {
      const url = (await activeTab())?.url;
      if (web(url)) await siteCommand(new URL(url!).origin, { type: 'toggle-all', id: '' });
      return;
    }
    if (name !== 'toggle-chat') return;
    await restored;
    const panel = session.view().panel;
    await session.command({ type: 'ui', patch: { panel: { ...panel, open: !panel.open } } });
  });

  // The user drew on the page in front of them: a picture of exactly that tab, for that tab.
  browser.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.anybot !== 'snap' || sender.id !== browser.runtime.id || !sender.tab?.active || sender.frameId !== 0 || !web(sender.url)) return;
    void browser.tabs.captureVisibleTab(sender.tab.windowId, { format: 'jpeg', quality: 88 }).then(url => respond(url.slice(url.indexOf(',') + 1)), () => respond(undefined));
    return true;
  });
  let authenticating = false;
  browser.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type !== 'oauth' || !sender.url?.startsWith(browser.runtime.getURL('/popup.html')) || typeof message.model !== 'string' || authenticating) return;
    authenticating = true;
    void logDiagnostic('auth.started', { provider: 'openrouter' });
    void signIn().then(async secret => {
      await saveSettings({ provider: 'openrouter', model: message.model, secret });
      void logDiagnostic('auth.finished', { provider: 'openrouter', outcome: 'ok' });
      respond(true);
    }).catch(async () => {
      void logDiagnostic('auth.finished', { provider: 'openrouter', outcome: 'failed' });
      await browser.storage.session?.set({ authError: true });
      respond(false);
    }).finally(() => { authenticating = false; });
    return true;
  });
});
export type { View };
