// The card and what lies on it: dropped files that can be used as they are, reasons and steps in words, the folders of the menu
// with the tree, the small popups and what the picker marks. With SHOTS=<folder> it also leaves pictures.
import { deflateSync, crc32 } from 'node:zlib';
import { has, idle, launch, model, press, say, ui, until } from './harness.mjs';
const app = await launch(), shots = process.env.SHOTS, mode = process.env.DARK ? 'dark' : 'light';
setTimeout(() => process.exit(1), 95_000).unref();
const page = await app.context.newPage(); await page.setViewportSize({ width: 1100, height: 760 });
await app.connect(); await page.goto('http://shop.test/story');
await until('bar', () => ui(page, root => root.querySelector('.hit')?.title === 'Ask Perch')); await page.waitForTimeout(200);
let bad = 0;
const check = (name, good, more = '') => { if (!good) bad++; console.log(good ? 'ok   ' : 'WRONG', name, good ? '' : typeof more === 'string' ? more : JSON.stringify(more)); };
const step = async (name, run) => { try { await run(); } catch (error) { check(name, false, error.message.slice(0, 400)); } };
const shot = async (name, tight = true) => { if (!shots) return; await page.waitForTimeout(350); const box = tight && await ui(page, root => { const b = root.querySelector('.shell').getBoundingClientRect(); return { x: b.x - 14, y: b.y - 14, width: b.width + 28, height: b.height + 28 }; }); await page.screenshot({ path: `${shots}/${mode}-${name}.png`, ...(box && { clip: box }) }); };
const play = (...steps) => { let i = 0; model(input => { const one = steps[Math.min(i++, steps.length - 1)]; return typeof one === 'function' ? one(input) : one; }); };
const allow = async () => { while (await ui(page, root => !!root.querySelector('.ask .yes'))) { await press(page, 'Allow'); await page.waitForTimeout(150); } };

/** A real PNG, leafy green into sky blue, noisy enough not to be tiny. */
function png(w = 420, h = 640) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const t = (Math.sin(x / 50) + Math.cos(y / 70) + 2) / 4, at = y * (w * 3 + 1) + 1 + x * 3; raw.set([90 + 90 * t, 160 + 50 * t, 60 + 170 * (1 - t)].map(part => part + (x * 7 + y * 13) % 9), at); }
  const part = (type, body) => { const head = Buffer.alloc(4); head.writeUInt32BE(body.length); const all = Buffer.concat([Buffer.from(type), body]), sum = Buffer.alloc(4); sum.writeUInt32BE(crc32(all)); return Buffer.concat([head, all, sum]); };
  const info = Buffer.alloc(13); info.writeUInt32BE(w, 0); info.writeUInt32BE(h, 4); info.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', info), part('IDAT', deflateSync(raw)), part('IEND', Buffer.alloc(0))]);
}
const leaf = png().toString('base64');
const drop = (name, type, data) => ui(page, (root, name, type, data) => { const all = new DataTransfer(); all.items.add(new File([Uint8Array.from(atob(data), char => char.charCodeAt(0))], name, { type })); const to = root.querySelector('.in'); for (const kind of ['dragenter', 'dragover', 'drop']) to.dispatchEvent(new DragEvent(kind, { bubbles: true, composed: true, cancelable: true, dataTransfer: all })); }, name, type, data);
const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundImage);

await ui(page, root => root.querySelector('.hit').click()); await page.waitForTimeout(900); await shot('0-consent'); await press(page, 'Allow'); await page.waitForTimeout(2600);
await shot('1-open');

await step('picture', async () => {
  let told = '', listed = '';
  await drop('Leaf photo.png', 'image/png', leaf); await until('thumb', () => ui(page, root => !!root.querySelector('.tray .pictured'))); await shot('2-dropped');
  play(input => { told = JSON.stringify(input.request.messages); return { text: 'Soft greens fading into sky blue. Want it behind the page?' }; });
  await say(page, 'look at this'); await has(page, 'behind the page?'); await idle(page);
  check('the model is told where the file is', /\/files\/Leaf-photo\.png \(image\/png/.test(told), told.slice(-600));
  play({ think: '**Finding the picture**\n\nThe user wants the picture they dropped as the background. I should use it as it is.', ms: 900, tool: 'shell', args: { command: 'ls -l /files' }, say: 'I have your picture, so I’m putting it behind the page exactly as it is.' },
    input => { listed = input.last; return { think: '**Placing the picture**', ms: 1500, tool: 'write_file', args: { path: '/mods/leaf-background/style.css', content: 'body{background:url("/files/Leaf-photo.png") center/cover fixed !important}' } }; },
    { tool: 'customize', ms: 300, args: { action: 'apply', name: 'Leaf background' } }, { tool: 'read', args: {}, ms: 1100 }, { text: 'Done, your picture is the background now.\n\nIt stays when you come back.' });
  await say(page, 'add this in bg, image as is'); await has(page, 'I have your picture'); await page.waitForTimeout(500); await shot('3-working');
  await has(page, 'your picture is the background now'); await idle(page); await page.waitForTimeout(3600); await shot('4-done');
  check('the shell sees the file', listed.includes('Leaf-photo.png'), listed);
  const now = await background(); check('the page shows the very same bytes', now === `url("data:image/png;base64,${leaf}")`, now.slice(0, 90));
  check('no command is shown in the chat', !await ui(page, root => [...root.querySelectorAll('.steps .what')].some(item => /\$|\/mods|ls -l/.test(item.textContent))));
  check('the reason is there', await ui(page, root => root.querySelector('.all-steps .why')?.textContent.includes('I have your picture')));
  await ui(page, root => root.querySelector('.steps > summary').click()); await shot('5-steps');
  await page.reload(); await until('back after a reload', async () => (await background()).startsWith('url("data:image/png')); check('it is back after a reload', true);
  await until('bar', () => ui(page, root => !!root.querySelector('.composer')));
});
await step('other files', async () => {
  await drop('plan.pdf', 'application/pdf', Buffer.from('%PDF-1.7 \0 x').toString('base64')); await has(page, 'plan.pdf');
  let told = ''; play(input => { told = JSON.stringify(input.request.messages.at(-1)); return { text: 'I have it, but I can’t read a PDF’s text here.' }; });
  await say(page, 'and this'); await has(page, 'I have it'); await idle(page); check('a document lands in the files too', /\/files\/plan\.pdf \(application\/pdf/.test(told), told.slice(0, 500));
  await drop('big.bin', 'application/octet-stream', Buffer.alloc(5 * 1048576 + 9, 1).toString('base64')); await until('refused', () => ui(page, root => /over 5 MB/.test(root.querySelector('.problem')?.textContent ?? ''))); check('over 5 MB is refused', true);
});
const css = (name, text) => ({ tool: 'customize', args: { action: 'save', name, css: text } });
const at = () => page.evaluate(() => [location.pathname, getComputedStyle(document.querySelector('h1')).color]);
await step('history', async () => {
  play({ ...css('Green title', 'h1{color:rgb(1, 90, 1)}'), say: 'Making the title stand out a little.' }, css('Green title', 'h1{color:rgb(1, 99, 1)}'), { text: 'The title is green.' });
  await say(page, 'make the title green'); await has(page, 'The title is green.'); await idle(page);
  await page.goto('http://shop.test/mail'); await until('chat', () => ui(page, root => !!root.querySelector('.composer')));
  play(css('Calm inbox', 'table{opacity:.8}'), { text: 'The inbox is calmer.' }); await say(page, 'calm down the inbox'); await has(page, 'The inbox is calmer.'); await idle(page);
  await press(page, 'Menu'); await page.waitForTimeout(500);
  const names = () => ui(page, root => [...root.querySelectorAll('.version')].map(item => `${item.hasAttribute('aria-current') ? '*' : ''}${item.querySelector('strong').textContent}`));
  check('one task is one version, whatever it saved', JSON.stringify(await names()) === JSON.stringify(['*calm down the inbox', 'make the title green', 'add this in bg, image as is', 'Original site']), await names());
  check('no versions in the chat', !await ui(page, root => !!root.querySelector('.timeline')));
  await shot('6-history');
  const pick = name => ui(page, (root, name) => [...root.querySelectorAll('.version')].find(item => item.textContent.includes(name)).click(), name);
  await pick('make the title green'); await until('the page of that version', async () => JSON.stringify(await at()) === JSON.stringify(['/story', 'rgb(1, 99, 1)'])); check('a version leads to its page and its state', true);
  await until('menu', () => ui(page, root => !!root.querySelector('.tree'))); check('the menu is still open there', (await names())[1] === '*make the title green', await names());
  await press(page, 'Back to chat');
  play(css('Blue title', 'h1{color:rgb(1, 1, 99)!important}'), { text: 'Blue it is.' }); await say(page, 'actually make it blue'); await has(page, 'Blue it is.'); await idle(page);
  await press(page, 'Menu'); await until('five', async () => (await names()).length === 5);
  check('working on from there is a branch', await ui(page, root => new Set([...root.querySelectorAll('.version circle')].map(item => item.getAttribute('cx'))).size) === 2); await shot('7-branch');
  await pick('Original site'); await until('original', async () => (await background()) === 'none'); check('the site as it was', true); check('the menu stays for the way back', await ui(page, root => !!root.querySelector('.tree')));
  await page.waitForTimeout(2500); await pick('actually make it blue'); await until('blue', async () => (await at())[1] === 'rgb(1, 1, 99)'); check('and forward again', true);
  await ui(page, root => root.querySelector('.now summary').click()); await shot('7b-changes');
  for (const [tab, wanted] of [['Skills', 'Find a design direction'], ['Tools', 'Do many steps at once']]) { await ui(page, (root, tab) => [...root.querySelectorAll('[role=tab]')].find(item => item.textContent === tab).click(), tab); await has(page, wanted); await shot(`8-${tab.toLowerCase()}`); }
  check('every tool has words', !await ui(page, root => [...root.querySelectorAll('.parts .item span')].some(item => /_/.test(item.textContent))));
  await press(page, 'Back to chat');
});
await step('a quick restyle is measured', async () => {
  const told = []; const hear = input => { told.push(input.last); };
  const sloppy = { tool: 'customize', args: { action: 'save', name: 'Sloppy box', inserts: [{ selector: 'main', position: 'prepend', html: '<div class="sl"><h2 class="wash">Hello there</h2><div class="sl bar">A box in a box</div><div class="halo">Glow</div></div>' }],
    css: '.sl{border:1px solid #999;box-shadow:0 8px 30px rgba(0,0,0,.2);border-radius:12px;padding:20px;background:#fff;color:#222}.bar{border:0;border-left:5px solid #36c}.wash{background:linear-gradient(90deg,#c00,#00c);-webkit-background-clip:text;background-clip:text;color:transparent}.halo{box-shadow:0 0 18px #3366ff;border-radius:8px;padding:12px}' } };
  play(sloppy, input => { hear(input); return css('Calm text', 'body{line-height:1.6!important;max-width:1000px!important;margin:0 auto!important;padding:16px!important;font-family:system-ui,sans-serif!important}'); }, input => { hear(input); return { tool: 'customize', args: { action: 'remove', name: 'Sloppy box' } }; }, { tool: 'customize', args: { action: 'remove', name: 'Calm text' } }, { text: 'Tried it and took it back.' });
  await say(page, 'try a box'); await has(page, 'took it back'); await idle(page);
  for (const part of ['A border and a soft shadow on the same box', 'A colored bar', 'A colored glow', 'Text filled with a gradient', 'A card inside a card']) check(`it is told: ${part}`, told[0]?.includes(part), told[0]?.slice(0, 900));
  check('and what is fine is said to be fine', /nothing got worse/.test(told[1] ?? ''), told[1]?.slice(0, 600));
});
await step('popups', async () => {
  await ui(page, root => root.querySelector('.model').click()); await until('models', () => ui(page, root => root.querySelectorAll('.models [role=option]').length > 1)); await shot('9-model');
  const inside = name => ui(page, (root, name) => { const a = root.querySelector(name).getBoundingClientRect(), b = root.querySelector('.in').getBoundingClientRect(), c = root.querySelector('.bar').getBoundingClientRect(); return a.left >= b.left && a.right <= b.right && a.bottom <= c.top - 3; }, name);
  check('the model list stands clear of the bar', await inside('.for-model'));
  await page.keyboard.press('Escape'); await page.waitForTimeout(300); check('escape closes it', !await ui(page, root => !!root.querySelector('.for-model')));
  await press(page, 'More options'); await page.waitForTimeout(600); await press(page, 'Ask before risky actions'); await page.waitForTimeout(350); await shot('10-asking'); check('the asking choice stands clear of the bar', await inside('.for-asking'));
  const over = await ui(page, root => { const a = root.querySelector('.for-asking').getBoundingClientRect(), b = root.querySelector('.asking').getBoundingClientRect(); return Math.abs(a.x + a.width / 2 - b.x - b.width / 2); }); check('and right over its button', over < 2, over);
  await press(page, 'Never ask'); await until('chosen', () => ui(page, root => root.querySelector('.asking').title === 'Never ask')); await press(page, 'Never ask'); await page.waitForTimeout(300); await press(page, 'Ask before risky actions'); await page.waitForTimeout(300); await press(page, 'Fewer options');
});
await step('picker', async () => {
  await page.evaluate(() => { const frame = document.createElement('iframe'); frame.id = 'inner'; frame.style.cssText = 'width:300px;height:80px;display:block'; document.querySelector('main').prepend(frame); });
  await press(page, 'Select something on the page'); await page.waitForTimeout(400);
  const ring = () => ui(page, root => { const el = root.querySelector('.ring.hover'); if (!el) return; const b = el.getBoundingClientRect(), s = getComputedStyle(el); return { x: b.x + 3, y: b.y + 3, w: b.width - 6, h: b.height - 6, seen: s.opacity === '1' && parseFloat(s.borderWidth) === 2, name: el.textContent }; });
  const same = (a, el) => !!a && a.seen && Math.abs(a.x - el.x) < 1 && Math.abs(a.y - el.y) < 1 && Math.abs(a.w - el.width) < 1;
  const box = name => page.evaluate(name => { const b = document.querySelector(name).getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; }, name);
  for (const name of ['h1', 'li', '#inner', 'p b']) {
    const there = await box(name); await page.mouse.move(there.x + Math.min(20, there.width / 2), there.y + there.height / 2); await page.waitForTimeout(60);
    const glow = await ring(); check(`${name} is marked before the click`, same(glow, there), { glow, there }); if (name === 'h1') await shot('11-picker', false);
  }
  const there = await box('p b'); await page.mouse.click(there.x + 10, there.y + there.height / 2); await until('picked', () => ui(page, root => /1 selected/.test(root.querySelector('.toolbar').textContent)));
  check('the click took what was marked', await ui(page, (root, x) => [...root.querySelectorAll('.ring')].every(el => Math.abs(el.getBoundingClientRect().x + 3 - x) < 1), there.x));
  const frame = await box('#inner'); await page.mouse.click(frame.x + 20, frame.y + 20); await until('frame', () => ui(page, root => /2 selected/.test(root.querySelector('.toolbar').textContent))); check('a frame can be taken', true);
  // The page moves under a mouse that rests.
  const h = await box('h1'); await page.mouse.move(h.x + 10, h.y + 10); await page.evaluate(() => document.querySelector('#inner').remove()); await page.waitForTimeout(400);
  const under = await page.evaluate(([x, y]) => { const el = document.elementsFromPoint(x, y).find(item => item.localName !== 'any-bot' && item !== document.documentElement), b = el.getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width }; }, [h.x + 10, h.y + 10]);
  check('the mark follows when the page moves', same(await ring(), under), { ring: await ring(), under }); await press(page, 'Cancel');
});
await step('asking', async () => {
  await page.goto('http://shop.test/mail'); await until('chat', () => ui(page, root => !!root.querySelector('.composer'))); play({ tool: 'act', say: 'Shop mails are the ones to go, so I’m removing that one.', args: { steps: [{ click: 'Delete', confirm: 'Delete 1 mail from your inbox' }] } }, { text: 'Okay, I left everything as it was.' });
  await say(page, 'delete the shop mail'); await has(page, 'Allow all in this task'); await page.waitForTimeout(1300); await shot('12-approval'); await press(page, 'Not now'); await has(page, 'left everything'); await idle(page);
});
await step('corner', async () => { await press(page, 'Close chat'); await page.waitForTimeout(1200); await shot('13-closed'); });
console.log(bad ? `${bad} wrong` : 'all as expected', (await app.errors()).slice(0, 4)); await app.close(); process.exit(bad ? 1 : 0);
