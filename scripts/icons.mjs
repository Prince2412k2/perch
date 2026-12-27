// Draws the toolbar icons from the same face as the chat: node scripts/icons.mjs
import { chromium } from 'playwright';
import { mkdirSync, readFileSync } from 'node:fs';
const svg = readFileSync('lib/mark.tsx', 'utf8').match(/<svg[^]*<\/svg>/)[0].replace(/ (width|height)="36"/g, '').replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg" style="display:block;width:100vw;height:100vh"');
mkdirSync('public/icon', { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
for (const size of [16, 32, 48, 128]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<body style="margin:0;background:transparent">${svg}</body>`);
  await page.screenshot({ path: `public/icon/${size}.png`, omitBackground: true });
}
await browser.close();
