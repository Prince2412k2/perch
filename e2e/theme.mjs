// Light or dark by hand: in the chat, the menu, on other sites at once, and on the extension's own pages.
import assert from 'node:assert/strict';
import { has, idle, launch, model, press, say, ui, until } from './harness.mjs';
const app = await launch(), shots = process.env.SHOTS, home = app.origin ?? `chrome-extension://${app.id}`;
setTimeout(() => { console.log('FAIL  took too long'); process.exit(1); }, 60_000).unref();
const page = await app.context.newPage(); await app.connect(); await page.emulateMedia({ colorScheme: 'light' }); await page.goto('http://shop.test/');
let bad = 0; const test = async (name, run) => { const at = Date.now(); try { await run(); console.log(`ok    ${name} (${Date.now() - at} ms)`); } catch (error) { bad++; console.log(`FAIL  ${name}\n      ${error.stack.split('\n').slice(0, 5).join('\n      ')}`); } };
const look = at => ui(at, root => { const one = root.querySelector('.root'), style = getComputedStyle(one); return { night: one.hasAttribute('data-night'), ink: style.getPropertyValue('--ink').trim(), card: getComputedStyle(root.querySelector('.shell')).getPropertyValue('--c').trim(), scheme: style.colorScheme }; });
const button = () => ui(page, root => root.querySelector('.kit .icon:last-child')?.getAttribute('aria-label')), night = on => until(`dark is ${on}`, async () => (await look(page)).night === on);
await until('bar', () => ui(page, root => !!root.querySelector('.hit'))); await ui(page, root => root.querySelector('.hit').click()); await press(page, 'Allow'); model(() => ({ text: 'Hello.' })); await say(page, 'hi'); await has(page, 'Hello.'); await idle(page);
const snap = async name => { if (shots) { await page.waitForTimeout(1000); await page.screenshot({ path: `${shots}/${name}.png` }); } };

await test('without a choice it goes by the system, also when that changes', async () => { assert.equal((await look(page)).night, false); await page.emulateMedia({ colorScheme: 'dark' }); await night(true); await page.emulateMedia({ colorScheme: 'light' }); await night(false); });
await test('one round button in the menu goes round auto, light and dark', async () => {
  await press(page, 'Menu'); await page.waitForTimeout(500); assert.equal(await button(), 'Light or dark, like the system'); await snap('theme-auto');
  await press(page, 'Light or dark, like the system'); assert.equal(await button(), 'Always light'); await page.emulateMedia({ colorScheme: 'dark' }); await page.waitForTimeout(150); assert.equal((await look(page)).night, false); await snap('theme-light');
  await press(page, 'Always light'); assert.equal(await button(), 'Always dark'); await page.emulateMedia({ colorScheme: 'light' }); await page.waitForTimeout(150); const now = await look(page); assert.equal(now.night, true); assert.equal(now.ink, '#f3f3f3'); assert.equal(now.scheme, 'dark'); await snap('theme-dark');
  for (const tab of ['Skills', 'Tools']) { await ui(page, (root, name) => [...root.querySelectorAll('[role=tab]')].find(el => el.textContent === name).click(), tab); await page.waitForTimeout(400); assert.equal(await button(), 'Always dark'); await snap(`theme-${tab.toLowerCase()}`); }
});
await test('it holds after a reload, on another site and in another open tab', async () => {
  await page.reload(); await night(true); const other = await app.context.newPage(); await other.emulateMedia({ colorScheme: 'light' }); await other.goto('http://town.test/feed'); await until('dark there', async () => (await look(other)).night); await other.close(); await page.bringToFront();
});
await test('the settings and sign-in pages follow it', async () => {
  for (const path of ['popup.html?page', 'codex.html']) { const own = await app.context.newPage(); await own.emulateMedia({ colorScheme: 'light' }); await own.goto(`${home}/${path}`); await until('dark', () => own.evaluate(() => document.documentElement.hasAttribute('data-night'))); assert.equal(await own.evaluate(() => getComputedStyle(document.body).color), 'rgb(243, 243, 243)'); if (shots) { await own.waitForTimeout(500); await own.screenshot({ path: `${shots}/${path.split('.')[0]}-dark.png` }); } await own.close(); }
});
console.log(bad ? `${bad} wrong` : 'all as expected', (await app.errors()).slice(0, 3)); await app.close(); process.exit(bad ? 1 : 0);
