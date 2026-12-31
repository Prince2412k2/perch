// The copy made in the background, unpacking, the sealed key, and the same job as steps and as one script.
import { has, idle, launch, model, press, requests, say, text, ui, until } from './harness.mjs';
const app = await launch(); setTimeout(() => process.exit(1), 85_000).unref();
const page = await app.context.newPage(); await app.connect(); await page.goto('http://shop.test/board');
await until('bar', () => ui(page, root => root.querySelector('.hit')?.title === 'Ask Perch')); await page.waitForTimeout(200);
await ui(page, root => root.querySelector('.hit').click()); await press(page, 'Allow');
let bad = 0; const check = (name, good, more = '') => { if (!good) bad++; console.log(good ? 'ok   ' : 'WRONG', name, good ? '' : JSON.stringify(more)); };
const play = (...steps) => { let i = 0; model(input => { const one = steps[Math.min(i++, steps.length - 1)]; return typeof one === 'function' ? one(input) : one; }); };
const act = (...steps) => ({ tool: 'act', args: { steps } });
const record = () => app.ext.evaluate(() => new Promise(done => { const open = indexedDB.open('anybot-settings'); open.onsuccess = () => { const all = open.result.transaction('settings').objectStore('settings'); const get = all.get('provider'); get.onsuccess = () => { const seen = JSON.stringify(get.result, (k, v) => v instanceof ArrayBuffer ? `[${v.byteLength} bytes]` : ArrayBuffer.isView(v) ? `[${v.byteLength} bytes]` : v instanceof CryptoKey ? `[key, extractable ${v.extractable}]` : v); open.result.close(); done(seen); }; }; }));
play({ text: 'Hello there.' }); await say(page, 'hi'); await has(page, 'Hello there.'); await idle(page);
const kept = await record(); check('a key saved by 1.2 still works and is sealed now', kept && !kept.includes('test-key'), kept); console.log('      ', kept);
const local = await app.ext.evaluate(() => chrome.storage.local.get(null)); check('no key in the other storage', !JSON.stringify(local).includes('test-key'));
await page.waitForTimeout(4500);
let seen = ''; play({ tool: 'shell', args: { command: 'cat /site/_index.txt | head -20; ls -R /site | head -40' } }, ({ last }) => { seen = last; return { text: 'Looked.' }; });
await say(page, 'look at the files'); await has(page, 'Looked.', 15000); await idle(page); check('the code was copied in the background, with a date', /bundle\.js/.test(seen) && /20\d\d/.test(seen), seen.slice(0, 900)); console.log('      ', JSON.stringify(seen.slice(0, 420)));
// Opens the settings page the way the user does.
const popup = await app.context.newPage(); await popup.goto(`${app.origin}/popup.html?page`); await popup.waitForTimeout(900);
const html = await popup.evaluate(() => document.documentElement.outerHTML + [...document.querySelectorAll('input')].map(i => i.value).join()); check('the settings page never holds the key', !html.includes('test-key')); console.log('      ', JSON.stringify((await popup.evaluate(() => document.body.innerText)).slice(0, 300))); if (process.env.SHOTS) await popup.screenshot({ path: `${process.env.SHOTS}/popup.png` }); await popup.close(); await page.bringToFront();
// The same job, with a model that takes 3 seconds a turn.
const pause = reply => async input => { await new Promise(done => setTimeout(done, 3000)); return typeof reply === 'function' ? reply(input) : reply; };
const job = async (name, ...steps) => { await press(page, 'New chat'); await page.goto('http://shop.test/'); await until('ready', () => text(page)); play(...steps.map(pause)); const from = requests.length, at = Date.now(); await say(page, 'which is cheaper, milk or bread'); await has(page, 'Bread is cheaper.', 40000); console.log(`TIME  ${name}: ${((Date.now() - at) / 1000).toFixed(1)} s, ${requests.length - from} model turns`); await idle(page); };
await job('one step at a time', act({ navigate: 'http://shop.test/?q=milk' }), { tool: 'read', args: { what: 'text' } }, act({ navigate: 'http://shop.test/?q=bread' }), { tool: 'read', args: { what: 'text' } }, { text: 'Bread is cheaper.' });
await job('steps with the pages read back', act({ navigate: 'http://shop.test/?q=milk' }), act({ navigate: 'http://shop.test/?q=bread' }), { text: 'Bread is cheaper.' });
let out = ''; await job('one script', { tool: 'run_script', args: { purpose: 'Compares two', code: "const out = []; for (const q of ['milk', 'bread']) { await browser.navigate('http://shop.test/?q=' + q); out.push(await browser.text()); } return out;" } }, ({ last }) => { out = last; return { text: 'Bread is cheaper.' }; });
check('the script brought both pages back', /milk[^]*bread/i.test(out), out.slice(0, 400));
console.log(bad ? `${bad} wrong` : 'all as expected', (await app.errors()).slice(0, 3)); await app.close(); process.exit(bad ? 1 : 0);
