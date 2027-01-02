// What a page shows when nobody answers, as Safari has done. Only with the stand-in, which can play dead. SAFARI=1 STANDIN=… node e2e/reach.mjs
import assert from 'node:assert/strict';
import { has, idle, launch, model, press, say, text, ui, until } from './harness.mjs';
process.env.SAFARI = '1';
const app = await launch();
setTimeout(() => { console.log('FAIL  took too long'); process.exit(1); }, 90_000).unref();
let page = await app.context.newPage(); await app.connect(); await page.goto('http://shop.test/');
let bad = 0; const test = async (name, run) => { const at = Date.now(); try { await run(); console.log(`ok    ${name} (${Date.now() - at} ms)`); } catch (error) { bad++; console.log(`FAIL  ${name}\n      ${error.stack.split('\n').slice(0, 4).join('\n      ')}`); } };
const there = () => ui(page, root => !!root.querySelector('.shell')).catch(() => false), lines = () => ui(page, root => [...root.querySelectorAll('.pill')].map(el => el.textContent));
await until('bar', there); await ui(page, root => root.querySelector('.hit').click()); await press(page, 'Allow');
model(() => ({ text: 'Hi there.' })); await say(page, 'hi'); await has(page, 'Hi there.'); await idle(page);
const focus = () => page.evaluate(() => window.dispatchEvent(new Event('focus')));

await test('the extension’s id goes away after an answer: the chat stays, and works once it is back', async () => {
  await page.evaluate(() => { globalThis.__id = chrome.runtime.id; chrome.runtime.id = undefined; for (const port of [1]) void port; }); await app.kill(); await focus(); await page.waitForTimeout(1500);
  assert.ok(await there(), 'Perch is gone'); assert.deepEqual(await lines(), ['hi']); await say(page, 'are you there'); await has(page, 'Reconnecting');
  await page.evaluate(() => { chrome.runtime.id = globalThis.__id; }); await until('the message arrives', async () => (await lines()).includes('are you there'), 15_000); await idle(page); assert.ok(!(await text(page)).includes('Reconnecting'));
});
await test('a second copy of the script takes over with the same chat, and only one face is left', async () => {
  await app.inject(page); await page.waitForTimeout(700); assert.equal(await page.evaluate(() => document.querySelectorAll('any-bot').length), 1); assert.ok(await there()); assert.ok((await lines()).includes('hi'));
  await say(page, 'after the change'); await until('answer', async () => (await lines()).includes('after the change')); await idle(page);
});
await test('a second copy that nobody answers still leaves a face, and the chat comes back by itself', async () => {
  app.mute(true); await app.inject(page); await until('a face', there, 9000); await ui(page, root => root.querySelector('.hit')?.click()); await has(page, 'Waking Perch up');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/waking.png` });
  app.mute(false); await until('the chat', async () => (await lines()).includes('hi'), 25_000);
});
await test('a page opened while the background is dead shows a face, and then its chat', async () => {
  app.mute(true); await page.goto('http://shop.test/mail'); await until('a face', there, 9000); app.mute(false); await press(page, 'Try now').catch(() => {}); await until('the chat', async () => (await lines()).includes('hi'), 25_000);
});
await test('a site that replaces its whole document, twice, keeps the face', async () => {
  for (let i = 0; i < 2; i++) { await page.evaluate(() => { const next = document.createElement('html'); next.innerHTML = '<body>new</body>'; document.replaceChild(next, document.documentElement); }); await page.waitForTimeout(150); assert.ok(await there()); await page.evaluate(() => document.querySelector('any-bot').remove()); await page.waitForTimeout(150); assert.ok(await there(), 'it is put back'); }
});
console.log(bad ? `${bad} wrong` : 'all as expected', (await app.errors()).slice(0, 3)); await app.close(); process.exit(bad ? 1 : 0);
