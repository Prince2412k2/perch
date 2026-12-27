// The extension's own pages: settings, side panel, and the "This site" tab.
import assert from 'node:assert/strict';
import { launch, until } from './harness.mjs';
const app = await launch();
setTimeout(() => process.exit(1), 50_000).unref();
const shots = process.env.SHOTS;
try {
  const page = await app.context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({ width: 380, height: 620 });
  await page.goto(`chrome-extension://${app.id}/popup.html`);
  await until('settings', async () => /OpenRouter/.test(await page.textContent('body')));
  await until('model list', () => page.locator('#models option').count());
  if (shots) await page.screenshot({ path: `${shots}/popup.png` });
  await app.connect();
  await page.goto(`chrome-extension://${app.id}/sidepanel.html`);
  await page.getByRole('button', { name: 'Allow', exact: true }).click({ timeout: 8000 });
  await until('side panel', () => page.locator('textarea').count());
  if (shots) await page.screenshot({ path: `${shots}/sidepanel.png` });
  await page.goto(`chrome-extension://${app.id}/codex.html`);
  await until('codex page', async () => (await page.textContent('body')).length > 20);
  assert.deepEqual(errors, []);
  console.log('ok    settings, side panel and Codex pages open without errors');
} catch (error) { console.log('FAIL ', error.message); process.exitCode = 1; }
await app.close();
process.exit(process.exitCode ?? 0);
