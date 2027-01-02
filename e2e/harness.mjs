// Runs the built extension in the installed Chrome with a throwaway profile, against local sites and a scripted model.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { createRequire } from 'node:module';
import { build } from 'esbuild-wasm';
import { sample } from './samples.mjs';
const require = createRequire(import.meta.url);

const html = (title, body, head = '') => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>${head}</head><body>${body}</body></html>`;
export const deleted = [];
let mails = [];
export const resetMails = () => { mails = ['Ann: lunch', 'Shop: sale', 'Bob: report', 'Shop: coupons', 'Shop: last call', 'Cy: photos']; };
resetMails();

function site(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const page = (body, headers = {}) => { res.writeHead(200, { 'content-type': 'text/html', ...headers }); res.end(body); };
  if (sample(url, req, res)) return;
  if (url.pathname === '/perch.js') { res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }); return res.end(readFileSync('.output/embed/perch.js')); }
  if (url.host.startsWith('owner.test')) return page(html(`Owner ${url.pathname}`, `<h1>Owner ${url.pathname}</h1><a href="/pricing">See pricing</a>${url.pathname === '/pricing' ? '<p>Pro costs 12 per month</p>' : ''}
    <script src="/perch.js" data-name="Helper" data-endpoint="/v1" data-instructions="Sells widgets."></script>`));
  if (url.pathname === '/search') return page(html('Results', `<h1>Results for ${url.searchParams.get('q')}</h1><ul><li>Oat milk 3.20 <button onclick="this.textContent='Added'">Add</button></li></ul>`));
  if (url.pathname === '/mail') return page(html('Mail', `<h1>Inbox</h1><table>${mails.map((mail, i) => `<tr><td><input type=checkbox aria-label="Select" value="${i}"></td><td>${mail}</td></tr>`).join('')}</table>
    <button id=del>Delete</button><p role=status></p><script>del.onclick=()=>{const c=[...document.querySelectorAll('input:checked')];fetch('/delete?ids='+c.map(x=>x.value).join()).then(()=>{document.querySelector('[role=status]').textContent=c.length+' deleted';c.forEach(x=>x.closest('tr').remove())})}</script>`));
  // A single-page app: the address changes at once, the old list stays until a slow reply arrives, rows are reused.
  if (url.pathname === '/app') return page(html('App', `<input aria-label="Find items"><button id=go>Go</button><h2>All items</h2><ul></ul><script>
    const ul=document.querySelector('ul'),q=document.querySelector('input');
    const show=list=>{while(ul.children.length>list.length)ul.lastChild.remove();list.forEach((t,i)=>{(ul.children[i]??ul.appendChild(document.createElement('li'))).textContent=t})};
    show(['Acme one','Zed two','Acme three','Zed four','Zed five']);
    const run=async()=>{location.hash='find/'+q.value;show(await(await fetch('/find?q='+q.value)).json())};
    q.onkeydown=e=>{if(e.key==='Enter')run()};go.onclick=run</script>`));
  // A strict single-page app: own API, bundled code with a source map, and blocked inline scripts and HTML injection.
  if (url.pathname === '/board') return page(html('Board', `<div id="app"><header class="top">Board</header><nav class="side">Menu</nav><section class="list"></section></div><input type=hidden name=csrf value="s3cret"><script src="/bundle.js"></script>`, '<link rel="stylesheet" href="/board.css">'),
    { 'content-security-policy': "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; require-trusted-types-for 'script'" });
  const send = (type, body) => { res.writeHead(200, { 'content-type': type }); res.end(body); };
  if (url.pathname === '/bundle.js') return send('text/javascript', `${'void 0;'.repeat(300)}async function draw(){const r=await fetch("/api/items?token=abc123");const l=document.querySelector(".list");l.replaceChildren(...(await r.json()).map(i=>{const d=document.createElement("div");d.className="item";d.textContent=i.title+" "+i.price;return d}))}window.draw=draw;draw();\n//# sourceMappingURL=/bundle.js.map`);
  if (url.pathname === '/bundle.js.map') return send('application/json', JSON.stringify({ version: 3, sources: ['webpack:///./src/board.ts'], sourcesContent: ['// Draws the board\nexport async function drawBoard() {}'], mappings: '' }));
  if (url.pathname === '/board.css') return send('text/css', '@font-face{font-family:x;src:url(/x.woff2)} .top{height:60px} .side{width:200px;height:200px} .list{min-height:300px} .item{color:rgb(9,9,9)}');
  if (url.pathname === '/x.woff2') return send('font/woff2', Buffer.from([1, 2, 3]));
  if (url.pathname === '/api/items') return send('application/json', JSON.stringify([{ title: 'Milk', price: 3 }, { title: 'Bread', price: 2 }, { title: 'Oat milk', price: 4 }]));
  if (url.pathname === '/sure') return page(html('Sure', `<button onclick="document.querySelector('p').textContent=confirm('Really?')?'Archived':'Kept'">Archive</button><p></p>`));
  // A button exactly where the chat covers the page.
  if (url.pathname === '/under') return page(html('Under', `<button style="position:fixed;left:400px;bottom:0;width:400px;height:560px" onclick="this.textContent='Reached'">Covered</button><label>Nickname <input></label>`));
  // Faults of a careless dark theme: a light layer that no element owns, faint text, and a box over the controls.
  if (url.pathname === '/faulty') return page(html('Faulty', `<style>body{background:#1c1d1f;color:#ddd;margin:0;height:700px}.tools{position:relative;height:60px;background:#222}.tools::after{content:'';position:absolute;inset:0;background:#fff;z-index:0}.faint{color:#3a3b3d}.box{position:fixed;left:0;top:200px;width:300px;height:200px;background:#333}</style>
    <div class=tools></div><p class=faint>Hardly there</p><div style="margin-top:120px"><button>Archive all</button><br><button>Mark read</button></div><div class=box></div>`));
  // What a browser agent meets: a form in a frame of another site (with one more inside), dialogs, file fields, new tabs, menus.
  if (url.pathname === '/framed') return page(html('Framed', `<h1>Checkout</h1><div style="height:900px">Tall</div><iframe src="http://pay.test/inner" style="width:500px;height:260px;border:3px solid;padding:5px"></iframe><p id=heard></p><script>addEventListener('message',e=>{heard.textContent+='leak:'+e.data})</script>`));
  if (url.pathname === '/inner') return page(html('Inner', `<label>Coupon <input id=c></label><button onclick="o.textContent=(event.isTrusted?'real ':'fake ')+c.value">Redeem</button><output id=o></output><iframe src="http://deep.test/deep" style="width:300px;height:90px"></iframe>`));
  if (url.pathname === '/deep') return page(html('Deep', `<button onclick="this.textContent=event.isTrusted?'Deep real':'Deep fake'">Deep button</button>`));
  if (url.pathname === '/tricks') return page(html('Tricks', `<button onclick="p.textContent=confirm('Delete all 3 files?')?'All gone':'Kept'">Clean up</button><button onclick="p.textContent='Hi '+prompt('Your name?')">Greet</button><button onclick="alert('Heads up');p.textContent='Told'">Tell</button>
    <button ondblclick="p.textContent='Twice'" oncontextmenu="p.textContent='Menu';return false">Row</button><a href="/search?q=oats" target="_blank">Results page</a><button onclick="window.open('/mail')">Pop</button>
    <button onclick="f.click()">Add document</button><input type=file id=f style="display:none" onchange="this.files[0].text().then(t=>p.textContent=this.files[0].name+': '+t)">
    <div id=box style="height:80px;overflow:auto"><div style="height:900px">Long list</div></div><p id=p></p><script>console.error('Widget broke', 42);setTimeout(()=>{throw new Error('Late crash')})</script>`));
  if (url.pathname === '/story') return page(html('Story', `<nav><a href="/x">Menu</a></nav><main><h1>Oats</h1><p>Oats are <b>good</b>, says <a href="/mail">the mail</a>.${' More words.'.repeat(50)}</p><ul><li>One</li><li>Two</li></ul><table><tr><th>Kind</th><th>Price</th></tr><tr><td>Rolled</td><td>3</td></tr></table></main>`));
  if (url.pathname === '/find') return void setTimeout(() => { res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(['Acme one', 'Zed two', 'Acme three', 'Zed four', 'Zed five'].filter(item => item.includes(url.searchParams.get('q'))))); }, 1500);
  if (url.pathname === '/delete') { deleted.push(url.searchParams.get('ids')); return res.end('ok'); }
  // A long page with something to learn at both ends.
  if (url.pathname === '/learn') return page(html('Budget', `<style>body{font:16px/1.6 system-ui;margin:0;color:#223}header{display:flex;gap:24px;padding:16px 40px;border-bottom:1px solid #dde}main{max-width:860px;margin:30px 40px}table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:10px;border-bottom:1px solid #e4e6ee}button{font:inherit;padding:8px 16px;border:0;border-radius:8px;background:#2f5bd8;color:#fff}.long{height:900px;color:#889}</style>
    <header><b>Budget</b><a href="/mail">Accounts</a><a href="/mail">Reports</a></header><main><h1>January</h1><p>Plan what you spend before the month begins. <button id=add onclick="this.textContent='Added'">New category</button></p>
    <table><tr><th>Category</th><th>Planned</th><th>Spent</th><th>Left</th></tr><tr><td>Groceries</td><td>400</td><td>120</td><td>280</td></tr><tr><td>Rent</td><td>900</td><td>900</td><td>0</td></tr></table><p class=long>Notes</p><h2>Close the month</h2><p>Move what is left to savings. <button>Close January</button></p></main>`));
  if (url.pathname === '/strict') return page(html('Strict', '<h1>Strict</h1><div id="feed"><p class="ad">Buy now</p><p>Story</p></div><ul><li class="story"><a>One</a></li><li class="story"><a>Two</a></li><li class="story"><a>Three</a></li></ul>', '<link rel="stylesheet" href="/s.css">'),
    { 'content-security-policy': "default-src 'none'; style-src 'self'; img-src 'self'" });
  if (url.pathname === '/s.css') { res.writeHead(200, { 'content-type': 'text/css' }); return res.end('.ad{color:red}'); }
  if (url.pathname === '/editor') return page(html('Editor', `<label>Title <input id=t></label><div id=e contenteditable=true aria-label="Body" style="min-height:40px"></div><select aria-label="Color"><option>Red<option>Blue</select>
    <button id=trusted>Trusted only</button><output></output><script>trusted.onclick=e=>document.querySelector('output').textContent=e.isTrusted?'real click':'fake click'</script>`));
  page(html('Shop', '<h1>Shop</h1><form action="/search"><input name="q" placeholder="Search products"></form><a href="/mail">Mail</a>'));
}

export const requests = [];
/** What the small decision model was asked, and what it says. */
export const decisions = [];
let feeling = () => 'calm';
export const feels = next => { feeling = next; };
let script = () => ({ text: 'ok' });
export const model = next => { script = next; };
let serial = 0;

/** A tiny stand-in for the npm library server. "latest" is 1.2.0. */
export const downloads = [];
const packages = {
  '/tiny-ui@1.2.0': 'export * from "/tiny-ui@1.2.0/es2022/tiny-ui.mjs";',
  '/tiny-ui@1.2.0/jsx-runtime': 'export * from "/tiny-ui@1.2.0/es2022/tiny-ui.mjs";',
  '/tiny-ui@1.2.0/theme.css': '.tiny{color:rgb(1, 2, 200)}',
  '/tiny-ui@1.2.0/es2022/tiny-ui.mjs': 'import {count} from "/tiny-core@^1.0.0?target=es2022"; count(); export const Fragment="f"; export function jsx(t,p){if(typeof t==="function")return t(p);const n=document.createElement(t);for(const k in p)if(k==="children")n.append(...[p[k]].flat(9));else if(k.startsWith("on"))n.addEventListener(k.slice(2).toLowerCase(),p[k]);else n.setAttribute(k,p[k]);return n} export const jsxs=jsx;',
  '/tiny-core@1.0.0': 'let n=0; export const count=()=>++n; export const mode=process.env.NODE_ENV;',
};
/** The real React, cut into the same shared pieces as on the real server. */
const react = async path => {
  const found = /^\/(react|react-dom|scheduler)(?:@[^/]+)?(\/[\w-]+)?$/.exec(path);
  if (!found) return;
  const name = found[1] + (found[2] ?? ''), version = require(`${found[1]}/package.json`).version;
  return packages[`built:${name}`] ??= build({ stdin: { contents: `import all from "${name}"; export default all; export const {${Object.keys(require(name)).filter(item => item !== 'default' && /^[\w$]+$/.test(item)).join(',')}} = all;`, resolveDir: process.cwd() }, bundle: true, write: false, format: 'esm', minify: true, define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [{ name: 'share', setup(on) {
      on.onResolve({ filter: /^(react|react-dom|scheduler)(\/.*)?$/ }, args => args.path === name ? undefined : { path: `https://esm.sh/${args.path.replace(/^(react-dom|react|scheduler)/, all => `${all}@${require(`${all}/package.json`).version}`)}?target=es2022`, namespace: 'shim' });
      on.onLoad({ filter: /.*/, namespace: 'shim' }, args => ({ contents: `import * as all from ${JSON.stringify(args.path)}; module.exports = all;`, loader: 'js' }));
      on.onResolve({ filter: /^https:/ }, args => ({ path: args.path, external: true }));
    } }] }).then(made => `/* esm.sh - ${found[1]}@${version} */\n${made.outputFiles[0].text}`);
};
async function library(req, res) {
  const url = new URL(req.url, 'https://esm.sh');
  downloads.push(url.pathname);
  const path = url.pathname.replace(/^\/tiny-ui(@latest)?(?=\/|$)/, '/tiny-ui@1.2.0').replace('@^1.0.0', '@1.0.0').replace(/^\/tiny-core(@latest)?$/, '/tiny-core@1.0.0');
  const body = await Promise.resolve(react(url.pathname)).catch(error => { console.log('library', url.pathname, error.message.slice(0, 400)); }) ?? packages[path];
  res.writeHead(body ? 200 : 404, { 'content-type': path.endsWith('.css') ? 'text/css' : 'application/javascript', 'access-control-allow-origin': '*' });
  res.end(body ? `/* esm.sh - ${path.slice(1)} */\n${body}` : 'not found');
}

/** OpenAI's side of signing in with a code. */
export const openai = { approved: false, asked: 0, given: 0 };
async function signIn(req, res) {
  const url = new URL(req.url, 'https://x'), json = (body, status = 200) => { res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); res.end(JSON.stringify(body)); };
  for await (const _ of req);
  if (url.pathname === '/codex/device') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(html('OpenAI', '<h1>Enter your code</h1>')); }
  if (url.pathname.endsWith('/usercode')) return json({ device_auth_id: 'device-id-secret', user_code: 'ABCD-12345', interval: 5 });
  if (url.pathname.endsWith('/deviceauth/token')) { openai.asked++; return openai.approved ? json({ authorization_code: 'a', code_verifier: 'b' }) : json({}, 403); }
  if (url.pathname === '/oauth/token') { openai.given++; return json({ access_token: 'token-secret', refresh_token: 'refresh-secret', expires_in: 3600 }); }
  json({}, 404);
}

async function answer(req, res) {
  if (req.headers.host?.startsWith('auth.openai.com')) return signIn(req, res);
  if (req.headers.host?.startsWith('esm.sh')) return library(req, res);
  const url = new URL(req.url, 'https://x');
  if (url.pathname.endsWith('/models')) return res.end(JSON.stringify({ data: [{ id: 'test/model', name: 'Test', context_length: 200000, supported_parameters: ['tools'], architecture: { input_modalities: ['text', 'image'] } }, { id: 'test/other', name: 'Tester: Other One', context_length: 200000, supported_parameters: ['tools'] }, ...['Sol', 'Astra', 'Terra', 'Luna', 'Nova', 'Vega', 'Lyra'].map(name => ({ id: `test/${name.toLowerCase()}`, name: `GPT-6.2 ${name}`, context_length: 200000, supported_parameters: ['tools'] }))] }));
  let body = '';
  for await (const chunk of req) body += chunk;
  const request = JSON.parse(body);
  if (url.pathname.endsWith('/decisions')) { decisions.push({ ...request, key: req.headers.authorization }); res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ answers: { feeling: { type: 'choice', choice: feeling(request), confidence: 0.9 } } })); }
  requests.push(request);
  const last = request.messages.at(-1);
  const flat = message => typeof message.content === 'string' ? message.content : (message.content ?? []).map(part => part.text ?? '').join('\n');
  const reply = await script({ request, /** As the tool said it; `raw` still has the marks around page content. */ last: flat(last).replace(/<\/?from_the_page>\n?/g, '').replace(/\n$/, ''), raw: flat(last), role: last.role, text: flat, count: requests.length });
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const send = (delta, finish = null) => res.write(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: 'test/model', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
  // `also`: more calls in the same turn.
  // `think`: what it thinks first; `say`: what it says along with its calls; `ms`: how long it takes.
  if (reply.think) send({ role: 'assistant', reasoning: reply.think });
  if (reply.ms) await new Promise(done => setTimeout(done, reply.ms));
  if (reply.tool) {
    if (reply.say) send({ role: 'assistant', content: reply.say });
    send({ role: 'assistant', tool_calls: [reply, ...reply.also ?? []].map((call, index) => ({ index, id: `call_${++serial}`, type: 'function', function: { name: call.tool, arguments: JSON.stringify(call.args ?? {}) } })) });
    send({}, 'tool_calls');
  } else { send({ role: 'assistant', content: reply.text }); send({}, 'stop'); }
  res.end('data: [DONE]\n\n');
}

export async function launch() {
  const dir = mkdtempSync(join(tmpdir(), 'anybot-e2e-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=openrouter.ai', '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem')], { stdio: 'ignore' });
  const web = http.createServer((req, res) => req.url.startsWith('/v1/') ? answer(req, res) : site(req, res)).listen(0, '127.0.0.1');
  const api = https.createServer({ key: readFileSync(join(dir, 'k.pem')), cert: readFileSync(join(dir, 'c.pem')) }, (req, res) => void answer(req, res).catch(error => { if (/Assertion/.test(error.name)) console.log('      model:', error.message.slice(0, 900)); res.destroy(); })).listen(0, '127.0.0.1');
  await Promise.all([web, api].map(server => server.listening || new Promise(done => server.once('listening', done))));
  const connected = worker => async () => (await worker()).evaluate(() => new Promise((done, fail) => {
    const open = indexedDB.open('anybot-settings', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('settings');
    open.onerror = () => fail(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('settings', 'readwrite');
      tx.objectStore('settings').put({ provider: 'openrouter', secret: 'test-key', model: 'test/model' }, 'provider');
      tx.oncomplete = () => chrome.storage.local.set({ providerRevision: String(Math.random()) }).then(done);
    };
  }));
  if (process.env.STANDIN) {
    const { launchStandin } = await import('./standin.mjs');
    const made = await launchStandin(`MAP openrouter.ai:443 127.0.0.1:${api.address().port}, MAP auth.openai.com:443 127.0.0.1:${api.address().port}, MAP *.test:80 127.0.0.1:${web.address().port}, MAP esm.sh:443 127.0.0.1:${api.address().port}, EXCLUDE 127.0.0.1`, resolve('.output/chrome-mv3'));
    return { ...made, connect: connected(made.worker), async close() { await made.close(); web.close(); api.close(); rmSync(dir, { recursive: true, force: true }); } };
  }
  const context = await chromium.launchPersistentContext(join(dir, 'profile'), {
    channel: 'chrome', headless: !process.env.HEADED, viewport: { width: 1200, height: 800 },
    // Playwright switches the back/forward cache off; people have it on.
    ignoreDefaultArgs: ['--disable-extensions', '--disable-back-forward-cache'],
    args: ['--enable-unsafe-extension-debugging', '--ignore-certificate-errors',
      `--host-resolver-rules=MAP openrouter.ai:443 127.0.0.1:${api.address().port}, MAP auth.openai.com:443 127.0.0.1:${api.address().port}, MAP *.test:80 127.0.0.1:${web.address().port}, ${process.env.REAL ? "" : `MAP esm.sh:443 127.0.0.1:${api.address().port}, MAP * ~NOTFOUND, `}EXCLUDE 127.0.0.1`,
      '--unsafely-treat-insecure-origin-as-secure=http://owner.test'],
  });
  const root = await context.browser().newBrowserCDPSession();
  const { id } = await root.send('Extensions.loadUnpacked', { path: resolve('.output/chrome-mv3') });
  // The same list as chrome://extensions/?errors=<id>.
  const manager = await context.newPage();
  await manager.goto('chrome://extensions');
  await manager.evaluate(() => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }));
  await manager.evaluate(extensionId => chrome.developerPrivate.updateExtensionConfiguration({ extensionId, errorCollection: true }), id);
  const errors = () => manager.evaluate(async key => {
    const info = await chrome.developerPrivate.getExtensionInfo(key);
    return [...info.manifestErrors, ...info.runtimeErrors].map(item => `${item.severity ?? ''} ${item.message} | ${item.source ?? ''} | ${item.contextUrl ?? ''} | ${(item.stackTrace ?? []).slice(0, 4).map(at => `${at.functionName}:${at.lineNumber}:${at.columnNumber}`).join(' < ')} x${item.occurrences ?? 1}`);
  }, id);
  const worker = async () => {
    for (let i = 0; i < 100; i++) {
      const found = context.serviceWorkers().find(item => item.url().includes(id));
      if (found) return found;
      await new Promise(done => setTimeout(done, 100));
    }
    throw new Error('The background did not start');
  };
  const kill = async () => {
    const { targetInfos } = await root.send('Target.getTargets');
    const found = targetInfos.find(item => item.type === 'service_worker' && item.url.includes(id));
    if (found) await root.send('Target.closeTarget', { targetId: found.targetId });
  };
  const connect = async () => (await worker()).evaluate(() => new Promise((done, fail) => {
    const open = indexedDB.open('anybot-settings', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('settings');
    open.onerror = () => fail(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('settings', 'readwrite');
      tx.objectStore('settings').put({ provider: 'openrouter', secret: 'test-key', model: 'test/model' }, 'provider');
      tx.oncomplete = () => chrome.storage.local.set({ providerRevision: String(Math.random()) }).then(done);
    };
  }));
  /** The switch "Allow User Scripts" on the extension's page. */
  const allowCode = on => manager.evaluate(([extensionId, userScriptsAccess]) => chrome.developerPrivate.updateExtensionConfiguration({ extensionId, userScriptsAccess }), [id, on]);
  return { allowCode, context, root, id, worker, connect, errors, kill, async close() { await context.close(); web.close(); api.close(); rmSync(dir, { recursive: true, force: true }); } };
}

const sessions = new WeakMap();
/** Runs a function against the chat's closed shadow root. */
export async function ui(page, fn, ...args) {
  if (!sessions.has(page)) sessions.set(page, await page.context().newCDPSession(page));
  const cdp = sessions.get(page);
  const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
  let found;
  (function walk(node) { if (node.localName === 'any-bot') found = node.shadowRoots?.[0]; else for (const child of node.children ?? []) walk(child); })(root);
  if (!found) throw new Error('The chat is not on the page');
  const { object } = await cdp.send('DOM.resolveNode', { nodeId: found.nodeId });
  const { result, exceptionDetails } = await cdp.send('Runtime.callFunctionOn', { objectId: object.objectId, returnByValue: true, awaitPromise: true,
    functionDeclaration: `function(...args) { return (${fn})(this, ...args); }`, arguments: args.map(value => ({ value })) });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  return result.value;
}
export async function until(what, check, ms = process.env.STANDIN ? 7000 : 12000) {
  const end = Date.now() + ms;
  let error;
  for (;;) {
    try { const value = await check(); if (value) return value; } catch (caught) { error = caught; }
    if (Date.now() > end) throw new Error(`Timed out: ${what}${error ? ` (${error.message.split('\n')[0]})` : ''}`);
    await new Promise(done => setTimeout(done, 80));
  }
}
export const text = page => ui(page, root => root.textContent);
export const has = (page, wanted, ms) => until(`chat shows "${wanted}"`, async () => (await text(page)).includes(wanted), ms);
/** Presses a button only where a pointer would really reach it: something lying over it must fail the test. */
export const press = async (page, label) => {
  // These two lie behind the plus.
  if (/^(Select something|Draw) on the page$/.test(label) && await ui(page, root => !root.querySelector('.line.more'))) { await press(page, 'More options'); await new Promise(done => setTimeout(done, 500)); }
  return until(`button ${label}`, () => ui(page, (root, name) => {
  const button = [...root.querySelectorAll('button')].find(item => !item.closest('[inert]') && (item.getAttribute('aria-label') ?? item.textContent).trim() === name);
  if (!button) return false;
  button.scrollIntoView({ block: 'nearest' });
  const box = button.getBoundingClientRect(), top = root.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
  if (!button.contains(top)) throw new Error(`"${name}" is covered by ${top ? `<${top.localName} class="${top.getAttribute('class')}">` : 'nothing the chat owns'}`);
  button.click();
  return true;
}, label));
};
export async function say(page, message) {
  await until('message box', () => ui(page, root => !!root.querySelector('form.composer textarea')));
  await ui(page, (root, value) => { const field = root.querySelector('form.composer textarea'); field.value = value; field.dispatchEvent(new Event('input', { bubbles: true })); }, message);
  await new Promise(done => setTimeout(done, 60));
  await press(page, 'Send');
}
export const idle = page => until('the agent to finish', () => ui(page, root => !root.querySelector('.activity, .stop')));
