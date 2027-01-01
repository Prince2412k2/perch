// The parts a person sees: buttons, files, versions, corner grip, narrow window, sizes and colours.
import { has, idle, launch, model, press, say, text, ui, until } from './harness.mjs';
const app = await launch(), shots = process.env.SHOTS;
setTimeout(() => process.exit(1), 80_000).unref();
const page = await app.context.newPage(); await page.setViewportSize({ width: 1100, height: 800 });
await app.connect(); await page.goto('http://shop.test/');
await page.addStyleTag({ content: 'button{border-radius:0!important;background:hotpink!important;width:200px!important;color:hotpink!important} svg{fill:hotpink!important;stroke:hotpink!important} *{letter-spacing:3px}' });
await until('bar', () => ui(page, root => root.querySelector('.hit')?.title === 'Ask Perch')); await page.waitForTimeout(200);
let bad = 0;
const check = (name, good, more = '') => { if (!good) bad++; console.log(good ? 'ok   ' : 'WRONG', name, good && !process.env.LOUD ? '' : typeof more === 'string' ? more : JSON.stringify(more)); };
const step = async (name, run) => { try { await run(); } catch (error) { check(name, false, error.message.slice(0, 300)); } };
const shot = async name => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const has2 = label => ui(page, (root, name) => [...root.querySelectorAll('button')].some(item => (item.getAttribute('aria-label') ?? item.textContent).trim() === name), label);
const act = (...steps) => ({ tool: 'act', args: { steps } });
let i = 0; const play = (...steps) => { i = 0; model(input => { const one = steps[Math.min(i++, steps.length - 1)]; return typeof one === 'function' ? one(input) : one; }); };
await ui(page, root => root.querySelector('.hit').click()); await press(page, 'Allow'); await page.waitForTimeout(1200);

await step('fresh site', async () => { check('no site menu without a change', !await has2('This site')); check('no picture or file button', !await ui(page, root => [...root.querySelectorAll('button')].some(item => /picture|file|image/i.test(item.title)) || !!root.querySelector('input[type=file]'))); await shot('1-open'); });
const round = () => ui(page, root => [...root.querySelectorAll('button')].filter(el => el.offsetWidth && el.querySelector('svg') && !el.matches('.face,.hit')).map(el => { const b = el.getBoundingClientRect(), s = getComputedStyle(el), v = getComputedStyle(el.querySelector('svg')); return { name: el.getAttribute('aria-label'), w: Math.round(b.width), h: Math.round(b.height), r: s.borderRadius, icon: v.color, back: s.backgroundColor }; }));
await step('round', async () => {
  await press(page, 'More options'); await page.waitForTimeout(700); await shot('2-plus');
  const all = await round(); check('every icon button is a circle', all.every(b => Math.abs(b.w - b.h) <= 1 && (/%/.test(b.r) ? parseFloat(b.r) >= 50 : parseFloat(b.r) >= b.w / 2)), all.filter(b => Math.abs(b.w - b.h) > 1 || !/%/.test(b.r) && parseFloat(b.r) < b.w / 2)); 
  if (process.env.LOUD) console.log(all);
  const fits = await ui(page, root => { const box = root.querySelector('.composer').getBoundingClientRect(); return [...root.querySelectorAll('.line button')].filter(b => b.offsetWidth).every(b => { const a = b.getBoundingClientRect(); return a.left >= box.left - 1 && a.right <= box.right + 1; }); }); check('options fit', fits);
  await press(page, 'Fewer options'); await page.waitForTimeout(500);
  await ui(page, root => root.querySelector('.model').click()); await page.waitForTimeout(600); await shot('3-model');
  check('model list is small and inside', await ui(page, root => { const m = root.querySelector('.models').getBoundingClientRect(), b = root.querySelector('.bar').getBoundingClientRect(), p = root.querySelector('.in').getBoundingClientRect(); return m.width < b.width * 0.9 && m.left >= p.left && m.right <= p.right && m.top >= p.top; }), await ui(page, root => ['.models', '.bar', '.in'].map(s => { const r = root.querySelector(s).getBoundingClientRect(); return [s, r.left, r.top, r.width, r.height].join(' '); })));
  await ui(page, root => root.querySelector('textarea').focus());
});
const drop = (name, type, size, body) => ui(page, (root, name, type, size, body) => { const data = new DataTransfer(); data.items.add(new File([body ?? new Uint8Array(size)], name, { type })); const to = root.querySelector('.in'); for (const kind of ['dragenter', 'dragover', 'drop']) to.dispatchEvent(new DragEvent(kind, { bubbles: true, composed: true, cancelable: true, dataTransfer: data })); }, name, type, size, body);
await step('files', async () => {
  await drop('list.csv', 'text/csv', 0, 'item,price\nmilk,3'); await has(page, 'list.csv'); await shot('4-file');
  await drop('big.txt', 'text/plain', 6 * 1048576); await page.waitForTimeout(400); const big = await ui(page, root => root.querySelector('.problem')?.textContent); check('6 MB is refused', /5 MB/.test(big ?? ''), big ?? 'no line'); console.log('      line:', big);
  await drop('plan.pdf', 'application/pdf', 2000); await page.waitForTimeout(400); const pdf = await ui(page, root => root.querySelector('.problem')?.textContent); check('a pdf is refused in one line', !!pdf, pdf ?? ''); console.log('      line:', pdf);
  let got = ''; model(({ request, count }) => { got = JSON.stringify(request.messages); return { text: 'Read it.' }; }); await say(page, 'what is in this'); await has(page, 'Read it.'); await idle(page); check('the model gets the file', /milk,3|list\.csv/.test(got), got.slice(-500));
});
await step('versions', async () => {
  const css = n => ({ tool: 'write_file', args: { path: '/mods/look/style.css', content: `h1{margin-left:${n}px}` } }), apply = { tool: 'customize', args: { action: 'apply', name: 'Look' } };
  const left = () => page.evaluate(() => getComputedStyle(document.querySelector('h1')).marginLeft);
  for (const n of [11, 22, 33]) { play(css(n), apply, { text: `Set ${n}.` }); await say(page, `move it ${n}`); await until('answer', () => ui(page, (root, w) => !!root.querySelector('aside') || root.textContent.includes(w), `Set ${n}.`)); if (await has2('Allow')) await press(page, 'Allow'); await has(page, `Set ${n}.`); await idle(page); await until(`margin ${n}`, async () => await left() === `${n}px`); }
  check('site menu appears with a change', await has2('This site')); await page.waitForTimeout(600); await shot('5-versions');
  const dots = await ui(page, root => [...root.querySelectorAll('.timeline circle:not(.head):not(.eye)')].map(c => { const b = c.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })); check('a dot for each version', dots.length === 4, dots);
  await page.mouse.move(...dots[1]); await page.waitForTimeout(300); await shot('6-hover');
  await page.mouse.click(...dots[1]); await until('went back', async () => await left() === '11px'); check('a click goes to that version', true);
  check('the click made no new version', await ui(page, root => root.querySelectorAll('.timeline circle:not(.head):not(.eye)').length) === 4);
  play(css(44), apply, { text: 'Set 44.' }); await idle(page); await say(page, 'move it 44'); await has(page, 'Set 44.'); await idle(page); await page.waitForTimeout(500);
  const now = await ui(page, root => ({ dots: [...root.querySelectorAll('.timeline circle:not(.head):not(.eye)')].map(c => [+c.getAttribute('cx'), +c.getAttribute('cy')]), lines: root.querySelectorAll('.timeline path').length })); check('working on from there makes a branch and keeps the old line', now.dots.length === 5 && new Set(now.dots.map(d => d[1])).size === 2, now); await shot('7-branch');
  const spots = await ui(page, root => [...root.querySelectorAll('.timeline circle:not(.head):not(.eye)')].map(c => { const b = c.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }));
  const face = await ui(page, root => { const b = root.querySelector('.timeline .head').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; });
  await page.mouse.move(...face); await page.mouse.down(); await page.mouse.move(...spots[3], { steps: 8 }); await page.waitForTimeout(100); await page.mouse.up(); await until('slid', async () => await left() === '33px'); check('the face can be dragged to a version', true);
  await press(page, 'This site'); await page.waitForTimeout(700); await shot('8-menu'); const words = await ui(page, root => root.querySelector('.sheet').innerText); check('the menu has no empty parts', !/nothing|yet/i.test(words), words); console.log('      menu:', JSON.stringify(words)); await press(page, 'Back to chat');
});
await step('corner', async () => {
  const box = await ui(page, root => { const b = root.querySelector('.panel, .shell, .in').getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; });
  const size = () => ui(page, root => root.querySelector('.in').getBoundingClientRect().width); const before = await size(); let moved = [];
  for (const d of [2, 5, 9]) { const b = await ui(page, root => { const b = root.querySelector('.in').getBoundingClientRect(); return [b.left, b.top]; }); const start = await size(); await page.mouse.move(b[0] + d, b[1] + d); await page.mouse.down(); await page.mouse.move(b[0] - 20, b[1] - 20, { steps: 5 }); await page.mouse.up(); await page.waitForTimeout(400); moved.push(Math.round(await size() - start)); }
  check('the corner grabs at 2, 5 and 9 px', moved.every(n => n > 10), moved); check('no page text got selected', !await page.evaluate(() => String(getSelection())));
});
await step('narrow', async () => { await page.setViewportSize({ width: 320, height: 620 }); await page.waitForTimeout(900); await shot('9-narrow'); check('nothing sticks out', await ui(page, root => { const p = root.querySelector('.in').getBoundingClientRect(); return [...root.querySelectorAll('.composer button, .corner button')].filter(b => b.offsetWidth).every(b => { const a = b.getBoundingClientRect(); return a.left >= p.left - 1 && a.right <= p.right + 1; }); })); await press(page, 'More options'); await page.waitForTimeout(700); await shot('10-narrow-plus'); });
console.log(bad ? `${bad} wrong` : 'all as expected', (await app.errors()).slice(0, 3)); await app.close(); process.exit(bad ? 1 : 0);
