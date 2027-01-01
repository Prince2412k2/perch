// Each site has a chat of its own. It goes along only where the site leads, or where the agent goes in the middle of a job.
import assert from 'node:assert/strict';
import { has, idle, launch, model, press, say, text, ui, until } from './harness.mjs';
const app = await launch();
setTimeout(() => { console.log('FAIL  took too long'); process.exit(1); }, 70_000).unref();
const page = await app.context.newPage(); await app.connect(); await page.goto('http://shop.test/');
let bad = 0; const test = async (name, run) => { const at = Date.now(); try { await run(); console.log(`ok    ${name} (${Date.now() - at} ms)`); } catch (error) { bad++; console.log(`FAIL  ${name}\n      ${error.stack.split('\n').slice(0, 5).join('\n      ')}\n      chat: ${(await text(page).catch(() => '')).replace(/^[^]*@media print\{[^}]*\}\}/, '').slice(-300)}`); } };
const opened = at => ui(at, root => !!root.querySelector('.shell.open')), lines = at => ui(at, root => [...root.querySelectorAll('.pill')].map(el => el.textContent));
const open = async at => { await until('bar', () => ui(at, root => root.querySelector('.hit, .open'))).catch(() => {}); await at.waitForTimeout(250); if (!await opened(at)) await ui(at, root => root.querySelector('.hit').click()); await until('message box', () => ui(at, root => !!root.querySelector('textarea, .ask .yes'))); };
const settle = at => at.waitForTimeout(350);
await open(page); await press(page, 'Allow'); model(() => ({ text: 'Sure.' }));

await test('going to another site oneself opens that site’s own chat, and coming back the old one', async () => {
  await say(page, 'about the shop'); await has(page, 'Sure.'); await idle(page);
  await page.goto('http://town.test/feed'); await settle(page); assert.deepEqual(await lines(page), []); assert.equal(await opened(page), false, 'it is not open there');
  await open(page); assert.equal(await ui(page, root => !!root.querySelector('.ask .yes')), false, 'what was allowed once holds everywhere'); await say(page, 'about the town'); await has(page, 'Sure.'); await idle(page);
  await page.goto('http://shop.test/mail'); await until('the shop', async () => String(await lines(page)) === 'about the shop');
  await page.goto('http://town.test/feed'); await until('the town', async () => String(await lines(page)) === 'about the town');
});
await test('a link to another site takes the chat along, and a new chat then belongs to that site', async () => {
  await page.goto('http://shop.test/'); await until('the shop', async () => String(await lines(page)) === 'about the shop');
  await page.evaluate(() => { const a = document.createElement('a'); a.href = 'http://owner2.test/search?q=x'; a.textContent = 'Partner'; a.id = 'out'; a.style.cssText = 'position:fixed;left:0;top:0;z-index:9'; document.body.append(a); }); await page.click('#out'); await page.waitForURL('**/search*'); await settle(page);
  assert.deepEqual(await lines(page), ['about the shop']); assert.equal(await opened(page), true); await say(page, 'still the same'); await until('answer', async () => (await lines(page)).length === 2); await idle(page);
  await page.reload(); await settle(page); assert.equal((await lines(page)).length, 2, 'reloading keeps it');
  await press(page, 'New chat'); await until('empty', async () => !(await lines(page)).length); assert.equal(await opened(page), true); await say(page, 'about the partner'); await until('answer', async () => (await lines(page)).length === 1); await idle(page);
  await page.goto('http://shop.test/'); await until('the shop kept its chat', async () => String(await lines(page)) === 'about the shop,still the same');
  await page.goto('http://owner2.test/mail'); await until('the partner’s', async () => String(await lines(page)) === 'about the partner');
});
await test('the agent crosses sites in the middle of a job without losing its chat', async () => {
  await page.goto('http://shop.test/'); await until('the shop', async () => (await lines(page)).length === 2); let i = 0;
  model(() => [{ tool: 'act', args: { steps: [{ navigate: 'http://town.test/feed' }] } }, { text: 'I am on the town page.' }][Math.min(i++, 1)]);
  await say(page, 'look at the town'); await has(page, 'I am on the town page.'); await idle(page); assert.match(page.url(), /town\.test/); assert.ok((await lines(page)).includes('look at the town'));
});
await test('two chats work at the same time in two tabs, and each hears only its own', async () => {
  await page.goto('http://shop.test/'); await until('the shop', async () => (await lines(page)).length === 3); const other = await app.context.newPage(); await other.goto('http://town.test/feed'); await open(other);
  model(({ request }) => { const said = JSON.stringify(request.messages.findLast(m => m.role === 'user')); return said.includes('slow one') ? { text: 'Slow done.', ms: 2500 } : { text: 'Quick done.' }; });
  await page.bringToFront(); await say(page, 'slow one'); await other.bringToFront(); await say(other, 'quick one'); await has(other, 'Quick done.', 2000); assert.ok(!(await text(other)).includes('Slow done.')); await page.bringToFront(); await has(page, 'Slow done.'); assert.ok(!(await text(page)).includes('Quick done.')); assert.ok(!(await lines(page)).includes('quick one'));
  await other.close();
});
await test('chats survive the browser stopping the background', async () => { await app.kill(); await page.goto('http://town.test/feed'); await until('the town', async () => (await lines(page)).includes('quick one')); });
console.log(bad ? `${bad} wrong` : 'all as expected', (await app.errors()).slice(0, 3)); await app.close(); process.exit(bad ? 1 : 0);
