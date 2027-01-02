// Runs the built extension without an installable Chrome: a plain headless Chromium, in which this file plays the browser's
// extension interface. Pages, input, storage, WebAssembly and the extension's own code are real; permissions, the real
// worker's life and the browser's own pages are not. STANDIN=<path of a chromium> node e2e/run.mjs
import { readFileSync, existsSync } from 'node:fs';
import http from 'node:http';
import { extname, join } from 'node:path';
import { chromium } from 'playwright';

const id = 'standinstandinstandin';
const types = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png' };

/** The same few lines run in the background page, in websites and in the extension's pages. */
const shim = ([origin, role]) => {
  if (globalThis.__shim) return;
  globalThis.__shim = true;
  const event = () => { const heard = new Set(); return { heard, addListener: work => heard.add(work), removeListener: work => heard.delete(work), hasListener: work => heard.has(work), fire: (...args) => [...heard].map(work => work(...args)) }; };
  const ask = (name, ...args) => globalThis.__ext(JSON.stringify({ name, args })).then(text => { const { value, error } = JSON.parse(text); if (error) throw new Error(error); return value; });
  const ports = new Map(), events = {};
  const on = name => events[name] ??= event();
  const area = name => ({ get: keys => ask('storage.get', name, keys ?? null), set: values => ask('storage.set', name, values), remove: keys => ask('storage.remove', name, keys) });
  const port = (key, name, sender) => { const made = { name, sender, onMessage: event(), onDisconnect: event(), postMessage: message => { if (!ports.has(key)) throw new Error('closed'); void ask('port.post', key, role, message); }, disconnect: () => { ports.delete(key); void ask('port.close', key, role); } }; ports.set(key, made); return made; };
  const answer = (message, sender) => new Promise(done => {
    let waits = false;
    for (const work of on('runtime.onMessage').heard) if (work(message, sender, done) === true) waits = true;
    if (!waits) done(undefined);
  });
  globalThis.__hear = async (name, ...args) => {
    if (name === 'port.open') return void on('runtime.onConnect').fire(port(...args));
    if (name === 'port.post') return void ports.get(args[0])?.onMessage.fire(args[1]);
    if (name === 'port.close') { const gone = ports.get(args[0]); ports.delete(args[0]); return void gone?.onDisconnect.fire(gone); }
    if (name === 'message') return answer(...args);
    on(name).fire(...args);
  };
  const call = name => (...args) => ask(name, ...args);
  const chrome = {
    runtime: { id: 'standinstandinstandin', getURL: path => (role === 'content' && globalThis.__safari ? 'safari-web-extension://x' : origin) + (path.startsWith('/') ? path : `/${path}`), getManifest: () => globalThis.__manifest, getPlatformInfo: async () => ({ os: 'linux' }), lastError: undefined,
      onConnect: on('runtime.onConnect'), onMessage: on('runtime.onMessage'), onInstalled: event(), onStartup: event(), sendMessage: message => ask('runtime.sendMessage', message),
      connect: ({ name }) => { const key = Math.random().toString(36).slice(2), made = port(key, name); void ask('port.open', key, name); return made; } },
    storage: { local: area('local'), session: area('session'), onChanged: on('storage.onChanged') },
    extension: { inIncognitoContext: false },
  };
  if (role !== 'content') Object.assign(chrome, {
    tabs: { ...Object.fromEntries(['get', 'query', 'update', 'reload', 'create', 'remove', 'sendMessage', 'captureVisibleTab', 'getCurrent'].map(name => [name, call(`tabs.${name}`)])), ...Object.fromEntries(['onCreated', 'onReplaced', 'onActivated', 'onUpdated', 'onRemoved'].map(name => [name, on(`tabs.${name}`)])) },
    windows: { getCurrent: async () => ({ id: 1 }) },
    scripting: { executeScript: async () => [] },
    alarms: { create: async () => {}, clear: async () => {}, onAlarm: event() },
    webNavigation: { getAllFrames: call('frames'), onCommitted: on('webNavigation.onCommitted') },
    downloads: { onCreated: event(), download: async () => 1, search: async () => [{ state: 'complete', filename: 'x' }] },
    identity: { getRedirectURL: () => 'https://x.test/', launchWebAuthFlow: async () => '' },
    commands: { onCommand: on('commands.onCommand') }, action: { onClicked: event() }, sidePanel: { open: async () => {}, setPanelBehavior: async () => {} },
    userScripts: { getScripts: call('scripts.get'), register: call('scripts.register'), update: call('scripts.update'), unregister: call('scripts.unregister'), execute: call('scripts.execute') },
    debugger: { attach: call('debugger.attach'), detach: call('debugger.detach'), sendCommand: call('debugger.send'), onEvent: on('debugger.onEvent'), onDetach: on('debugger.onDetach'), getTargets: async () => [] },
  });
  globalThis.chrome = globalThis.browser = chrome;
};

export async function launchStandin(rules, folder) {
  const files = http.createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname, file = join(folder, path);
    if (path === '/background.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<!doctype html><meta charset="utf-8"><title>background</title><script src="/background.js"></script>'); }
    if (!existsSync(file)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }); res.end(readFileSync(file));
  }).listen(0, '127.0.0.1');
  await new Promise(done => files.once('listening', done));
  const origin = `http://localhost:${files.address().port}`, manifest = JSON.parse(readFileSync(join(folder, 'manifest.json'), 'utf8'));
  const browser = await chromium.launch({ executablePath: process.env.STANDIN, env: Object.fromEntries(Object.entries(process.env).filter(([name]) => !/proxy/i.test(name))), args: ['--no-sandbox', // Everything is on this machine: named hosts are mapped to it, all others are not found.
    '--no-proxy-server', '--disable-web-security', '--ignore-certificate-errors', `--host-resolver-rules=${rules}, MAP * ~NOTFOUND, EXCLUDE localhost`] });
  const context = await browser.newContext({ viewport: { width: 1200, height: 800 }, ignoreHTTPSErrors: true, // The real chat runs in a world of its own, which the site's policy does not reach. Here it shares the page's.
    bypassCSP: true, ...(process.env.DARK && { colorScheme: 'dark' }), ...(process.env.CALM && { reducedMotion: 'reduce' }) });
  const areas = { local: {}, session: {} }, pages = new Map(), ports = new Map(), scripts = new Map(), debugged = new Map();
  let muted = false, serial = 1, active, allowed = false, background, trouble = [];
  const roleOf = url => url.startsWith(`${origin}/background.html`) ? 'background' : url.startsWith(origin) ? 'page' : 'content';
  const tabOf = page => ({ id: pages.get(page), windowId: 1, index: pages.get(page), title: '', url: page.url(), active: page === active, status: 'complete', incognito: false });
  const full = async page => ({ ...tabOf(page), title: await page.title().catch(() => '') });
  const pageOf = tab => { const found = [...pages].find(([, key]) => key === tab)?.[0]; if (!found || found.isClosed()) throw new Error(`No tab with id: ${tab}`); return found; };
  const hear = (page, ...args) => page.evaluate(list => globalThis.__hear?.(...list), args);
  const tell = (...args) => { for (const page of [background, ...pages.keys()]) if (page && !page.isClosed()) void hear(page, ...args).catch(() => {}); };
  const work = {
    'storage.get': async (_page, area, keys) => keys === null ? areas[area] : Object.fromEntries([keys].flat().filter(key => key in areas[area]).map(key => [key, areas[area][key]])),
    'storage.set': async (_page, area, values) => { const changes = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { oldValue: areas[area][key], newValue: value }])); Object.assign(areas[area], values); tell('storage.onChanged', changes, area); },
    'storage.remove': async (_page, area, keys) => { const changes = {}; for (const key of [keys].flat()) { changes[key] = { oldValue: areas[area][key] }; delete areas[area][key]; } tell('storage.onChanged', changes, area); },
    'port.open': async (page, key, name) => { if (muted) return; ports.set(key, page); await hear(background, 'port.open', key, name, { id, url: page.url(), frameId: 0, ...(roleOf(page.url()) === 'content' && { tab: tabOf(page) }) }); },
    'port.post': async (page, key, role, message) => { const to = page === background ? ports.get(key) : background; if (to && !to.isClosed()) await hear(to, 'port.post', key, message).catch(() => {}); },
    'port.close': async (page, key) => { const to = page === background ? ports.get(key) : background; ports.delete(key); if (to) await hear(to, 'port.close', key).catch(() => {}); },
    'runtime.sendMessage': async (page, message) => hear(background, 'message', message, { id, url: page.url(), frameId: 0, tab: tabOf(page) }),
    'tabs.get': async (_page, tab) => full(pageOf(tab)),
    'tabs.getCurrent': async page => full(page),
    'tabs.query': async (_page, how) => Promise.all([...pages.keys()].filter(page => !page.isClosed() && (!how.active || page === active)).map(full)),
    'tabs.update': async (_page, tab, { url, active: show }) => { const page = pageOf(tab); if (url) void page.goto(url).catch(() => {}); if (show) await front(page); return tabOf(page); },
    'tabs.reload': async (_page, tab) => void pageOf(tab).reload().catch(() => {}),
    'tabs.create': async (_page, { url, active: show = true }) => { const page = await context.newPage(); if (url?.startsWith('chrome://')) page.url = () => url; await add(page); if (url && !url.startsWith('chrome://')) void page.goto(url).catch(() => {}); if (show) await front(page); return tabOf(page); },
    'tabs.remove': async (_page, tab) => pageOf(tab).close(),
    'tabs.sendMessage': async (_page, tab, message, { frameId = 0 } = {}) => { if (frameId) throw new Error('Receiving end does not exist'); const page = pageOf(tab); if (!await page.evaluate(() => !!globalThis.__hear && !!document.querySelector('any-bot'))) throw new Error('Could not establish connection. Receiving end does not exist.'); return hear(page, 'message', message, { id }); },
    'tabs.captureVisibleTab': async () => `data:image/jpeg;base64,${(await active.screenshot({ type: 'jpeg', quality: 80 })).toString('base64')}`,
    frames: async (_page, { tabId }) => [{ frameId: 0, parentFrameId: -1, url: pageOf(tabId).url() }],
    'scripts.get': async (_page, how) => { if (!allowed) throw new Error('not allowed'); return [...scripts.values()].filter(item => !how?.ids || how.ids.includes(item.id)); },
    'scripts.register': async (_page, list) => { for (const item of list) scripts.set(item.id, item); for (const page of pages.keys()) await rearm(page); },
    'scripts.update': async (_page, list) => { for (const item of list) scripts.set(item.id, item); for (const page of pages.keys()) await rearm(page); },
    'scripts.unregister': async (_page, how) => { for (const key of how?.ids ?? [...scripts.keys()]) scripts.delete(key); for (const page of pages.keys()) await rearm(page); },
    'scripts.execute': async (_page, { target, js }) => { try { return [{ result: await pageOf(target.tabId).evaluate(js[0].code) }]; } catch (error) { return [{ error: error.message }]; } },
    'debugger.attach': async (_page, { tabId }) => { const session = await context.newCDPSession(pageOf(tabId)); session.on('event', ({ method, params }) => void hear(background, 'debugger.onEvent', { tabId }, method, params).catch(() => {})); debugged.set(tabId, session); },
    'debugger.detach': async (_page, { tabId }) => { await debugged.get(tabId)?.detach().catch(() => {}); debugged.delete(tabId); },
    'debugger.send': async (_page, { tabId }, method, args) => { const session = debugged.get(tabId); if (!session) throw new Error('Debugger is not attached'); return session.send(method, args); },
  };
  await context.exposeBinding('__ext', async ({ page, frame }, text) => {
    const { name, args } = JSON.parse(text);
    if (frame !== page.mainFrame()) return JSON.stringify({ error: 'frame' });
    try { return JSON.stringify({ value: await work[name](page, ...args) ?? null }); } catch (error) { return JSON.stringify({ error: error.message }); }
  });
  const overlay = readFileSync(join(folder, 'content-scripts/overlay.js'), 'utf8');
  // A website gets the interface, the user's scripts and then the chat, in that order, before its own code.
  await context.addInitScript({ content: `if (top === self && location.origin !== ${JSON.stringify(origin)} && /^http/.test(location.protocol)) { globalThis.__manifest = ${JSON.stringify(manifest)}; globalThis.__safari = ${!!process.env.SAFARI}; (${shim})([${JSON.stringify(origin)}, 'content']); ${overlay} }
    else if (top === self && location.origin === ${JSON.stringify(origin)}) { globalThis.__manifest = ${JSON.stringify(manifest)}; (${shim})([${JSON.stringify(origin)}, location.pathname === '/background.html' ? 'background' : 'page']); }` });
  async function front(page) { active = page; await page.bringToFront(); if (background) void hear(background, 'tabs.onActivated', { tabId: pages.get(page) }).catch(() => {}); }
  const arm = new Map();
  async function rearm(page) {
    const own = arm.get(page); if (!own) return;
    for (const identifier of own.ids.splice(0)) await own.early.send('Page.removeScriptToEvaluateOnNewDocument', { identifier }).catch(() => {});
    if (allowed) for (const item of scripts.values()) own.ids.push((await own.early.send('Page.addScriptToEvaluateOnNewDocument', { source: `if (location.href.startsWith(${JSON.stringify(item.matches[0].replace('*', ''))})) { ${item.js[0].code}\n}` })).identifier);
  }
  async function add(page) {
    if (pages.has(page) || page === background) return;
    pages.set(page, serial++);
    page.on('pageerror', error => trouble.push(`${page.url()} ${error.message}`));
    // What the page itself led to is a link; what the test opens was typed.
    let led = false, was = page.url(); page.on('framenavigated', frame => { if (frame !== page.mainFrame() || page.url().split('#')[0] === was.split('#')[0] && !led) return; was = page.url(); if (background) void hear(background, 'webNavigation.onCommitted', { tabId: pages.get(page), frameId: 0, url: page.url(), transitionType: led ? 'link' : 'typed', transitionQualifiers: [] }).catch(() => {}); led = false; });
    let leaving = false; page.on('request', request => { if (request.isNavigationRequest() && request.frame() === page.mainFrame()) leaving = true; }); page.on('framenavigated', frame => { if (frame !== page.mainFrame() || !leaving) return; leaving = false; for (const [key, owner] of ports) if (owner === page) { ports.delete(key); void hear(background, 'port.close', key).catch(() => {}); } if (background) void hear(background, 'tabs.onUpdated', pages.get(page), { url: page.url() }).catch(() => {}); });
    page.on('close', () => { pages.delete(page); arm.delete(page); if (active === page) active = [...pages.keys()].at(-1); });
    // The browser runs the user's scripts at the start of each document, before the page's own.
    const early = await context.newCDPSession(page); await early.send('Page.enable'); early.on('Page.frameRequestedNavigation', () => { led = true; }); arm.set(page, { early, ids: [] }); await rearm(page);
    active ??= page;
  }
  background = await context.newPage();
  background.on('pageerror', error => trouble.push(`background ${error.message}`));
  background.on('console', message => { if (process.env.LOUD) console.log('bg:', message.text()); });
  await background.goto(`${origin}/background.html`);
  context.on('page', page => { void add(page).then(() => front(page)); });
  const open = context.newPage.bind(context);
  context.newPage = async () => { const page = await open(); await add(page); await front(page); const bring = page.bringToFront.bind(page); page.bringToFront = async () => { active = page; await bring(); await hear(background, 'tabs.onActivated', { tabId: pages.get(page) }).catch(() => {}); }; return page; };
  return { /** As when the browser keeps a connection open behind which nobody is left. */ mute: on => { muted = on; if (on) ports.clear(); }, /** A second copy of the chat on a page. */ inject: page => page.evaluate(overlay), context, id, origin, areas, ext: background, errors: async () => trouble, allowCode: async on => { allowed = on; for (const page of pages.keys()) await rearm(page); }, worker: async () => background,
    kill: async () => { for (const [key, page] of ports) { ports.delete(key); void hear(page, 'port.close', key).catch(() => {}); } await background.reload(); }, close: async () => { await browser.close(); files.close(); } };
}
