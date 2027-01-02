// Signing in to a ChatGPT plan: the background waits, whatever becomes of the page that showed the code.
import assert from 'node:assert/strict';
import { launch, openai, until } from './harness.mjs';
const app = await launch(), home = app.origin ?? `chrome-extension://${app.id}`;
setTimeout(() => { console.log('FAIL  took too long'); process.exit(1); }, 90_000).unref();
let bad = 0; const test = async (name, run) => { const at = Date.now(); try { await run(); console.log(`ok    ${name} (${Date.now() - at} ms)`); } catch (error) { bad++; console.log(`FAIL  ${name}\n      ${error.stack.split('\n').slice(0, 5).join('\n      ')}`); } };
const ours = () => app.context.pages().filter(page => page.url().startsWith(`${home}/codex.html`)), connected = page => page.locator('h1', { hasText: 'You’re connected' });
const begin = async () => { openai.approved = false; openai.asked = 0; openai.given = 0; const page = await app.context.newPage(); await page.goto(`${home}/codex.html?model=gpt-5.6-sol`); await page.getByText('Continue with ChatGPT').click(); await page.getByText('ABCD-12345').waitFor(); return page; };
const approve = async () => { await until('a first question', () => openai.asked > 0); openai.approved = true; await until('the tokens', () => openai.given > 0, 15_000); };
const end = async () => { for (const page of ours()) await page.close(); };

await test('OpenAI opens in its own tab, and our page says when it worked', async () => {
  const page = await begin(); assert.ok(!(await page.content()).includes('device-id-secret'));
  const [other] = await Promise.all([app.context.waitForEvent('page'), page.getByText('Open OpenAI').click()]); await other.waitForURL('https://auth.openai.com/codex/device');
  await approve(); await connected(page).waitFor(); assert.equal(openai.given, 1); await other.close(); await end();
});
await test('OpenAI in the same tab: it still logs in, and our page comes back in its place', async () => {
  const page = await begin(); await page.goto('https://auth.openai.com/codex/device');
  await approve(); await page.waitForURL(`${home}/codex.html`); await connected(page).waitFor(); assert.equal(openai.given, 1); await end();
});
await test('with our page closed and the background stopped in between it still logs in, slowly', async () => {
  const page = await begin(), rest = await app.context.newPage(); await until('a first question', () => openai.asked > 0); await page.close(); await app.kill();
  const before = openai.asked; await until('it asks again by itself', () => openai.asked > before + 1, 40_000); openai.approved = true;
  await until('our page', () => ours().length === 1, 15_000); await connected(ours()[0]).waitFor(); assert.equal(openai.given, 1); await rest.close(); await end();
});
await test('opened again it shows the same code, and after Cancel nothing is asked any more', async () => {
  const page = await begin(); await page.close(); const again = await app.context.newPage(); await again.goto(`${home}/codex.html`); await again.getByText('ABCD-12345').waitFor();
  const stay = await app.context.newPage(); await again.getByText('Cancel').click(); await until('it closes', () => again.isClosed()); const asked = openai.asked; openai.approved = true; await stay.waitForTimeout(9000); assert.equal(openai.given, 0); assert.ok(openai.asked <= asked + 1);
});
console.log(bad ? `${bad} wrong` : 'all as expected', (await app.errors()).slice(0, 3)); await app.close(); process.exit(bad ? 1 : 0);
