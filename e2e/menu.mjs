// The way from the chat to the menu and back: one move, at any moment reversible, and folders with whole edges at any zoom.
import assert from 'node:assert/strict';
import { launch, model, press, say, has, idle, text, ui, until } from './harness.mjs';
const app = await launch(), shots = process.env.SHOTS;
setTimeout(() => { console.log('FAIL  took too long'); process.exit(1); }, 60_000).unref();
const page = await app.context.newPage(); await page.setViewportSize({ width: 1100, height: 760 }); await app.connect(); await page.goto('http://shop.test/faulty');
await until('bar', () => ui(page, root => root.querySelector('.hit')?.title === 'Ask Perch')); await ui(page, root => root.querySelector('.hit').click()); await press(page, 'Allow'); await page.waitForTimeout(900);
model(() => ({ text: 'Here I am.' })); for (let i = 0; i < 9; i++) { await say(page, `message ${i}`); await until('answer', () => ui(page, (root, n) => root.querySelectorAll('.pill').length > n, i)); await idle(page); } await page.waitForTimeout(500);
let bad = 0; const test = async (name, run) => { const at = Date.now(); try { await run(); console.log(`ok    ${name} (${Date.now() - at} ms)`); } catch (error) { bad++; console.log(`FAIL  ${name}\n      ${error.stack.split('\n').slice(0, 6).join('\n      ')}`); } };
/** Presses a button and writes down every frame after it. */
const film = (label, ms = 420, again = 0) => ui(page, async (root, label, ms, again) => {
  const find = () => [...root.querySelectorAll('button')].find(item => item.getAttribute('aria-label') === label), frames = [], start = performance.now(), box = el => { const b = el?.getBoundingClientRect(); return b && [b.left + b.width / 2, b.top + b.height / 2, b.width].map(v => Math.round(v * 10) / 10); };
  const look = () => { const shell = root.querySelector('.shell'), b = shell.getBoundingClientRect(), on = el => el ? Number(getComputedStyle(el).opacity) * (getComputedStyle(el).visibility === 'hidden' ? 0 : 1) : 0; frames.push({ t: Math.round(performance.now() - start), face: box(root.querySelector('.face')), shell: [b.left, b.top, b.width, b.height].map(Math.round), card: Number(getComputedStyle(shell, '::before').opacity), front: on(root.querySelector('.fold.front')), at: root.querySelector('.fold.front')?.getBoundingClientRect().top, log: on(root.querySelector('.log')), parts: on(root.querySelector('.parts')) }); };
  look(); find().dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })); let turned = false;
  while (performance.now() - start < ms) { await new Promise(done => requestAnimationFrame(done)); look(); if (again && !turned && performance.now() - start > again) { turned = true; root.querySelector('.face').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })); } }
  return frames;
}, label, ms, again);
const steady = (frames, most) => { for (let i = 1; i < frames.length; i++) { const [x, y] = frames[i].face, [a, b] = frames[i - 1].face, dt = Math.max(16, frames[i].t - frames[i - 1].t); assert.ok(Math.hypot(x - a, y - b) < most * dt / 16, `the face jumped ${Math.hypot(x - a, y - b).toFixed(0)}px in ${dt} ms at ${frames[i].t}`); } };
const whole = frames => { for (const one of frames) assert.ok(1 - (1 - one.card) * (1 - one.front) > 0.97, `the page shows through at ${one.t} ms: ${JSON.stringify(one)}`); };
await test('opening: the face glides, the card stays put, and nothing blank comes in between', async () => {
  const before = await ui(page, root => root.querySelector('.log').scrollTop); await ui(page, root => { const field = root.querySelector('textarea'); field.value = 'half a thought'; field.dispatchEvent(new Event('input', { bubbles: true })); });
  const frames = await film('Menu'); steady(frames, 75); whole(frames); assert.equal(new Set(frames.map(one => String(one.shell))).size, 1); const end = frames.at(-1); assert.ok(end.front === 1 && end.card === 0 && end.parts === 1 && end.log === 0, JSON.stringify(end)); assert.deepEqual([end.face[0] - end.shell[0], end.face[1] - end.shell[1], end.face[2]].map(Math.round), [34, 17, 36], 'the face is on its tab'); assert.ok(frames.find(one => one.parts > 0.99).t < 330, 'done within a third of a second');
  assert.equal(await ui(page, root => root.activeElement?.textContent), 'History'); assert.equal(await ui(page, root => root.querySelector('.log').scrollTop), before);
});
await test('closing: the same way back, a little faster, with what was written still there', async () => {
  const frames = await film('Back to chat'); steady(frames, 90); whole(frames); await page.waitForTimeout(100); const end = await ui(page, root => ({ folds: root.querySelectorAll('.folds').length, draft: root.querySelector('textarea').value, at: root.activeElement?.localName })); assert.deepEqual(end, { folds: 0, draft: 'half a thought', at: 'textarea' });
});
await test('turned around halfway it goes back from where it is', async () => { const frames = await film('Menu', 520, 110); steady(frames, 90); whole(frames); await page.waitForTimeout(120); assert.equal(await ui(page, root => root.querySelectorAll('.folds').length), 0); assert.ok(Math.abs(frames.at(-1).face[0] - frames[0].face[0]) < 1); });
await test('another folder comes forward in place', async () => { await film('Menu'); await ui(page, root => [...root.querySelectorAll('[role=tab]')][2].click()); await page.waitForTimeout(350); const state = await ui(page, root => ({ on: root.querySelector('[aria-selected=true]').textContent, tops: [...root.querySelectorAll('.fold')].map(el => Math.round(el.getBoundingClientRect().top - root.querySelector('.shell').getBoundingClientRect().top)) })); assert.equal(state.on, 'Tools'); assert.deepEqual([...state.tops].sort((a, b) => a - b), [0, 7, 14, 21]); });
await test('by keyboard it is there at once', async () => { await page.keyboard.press('Escape'); await page.waitForTimeout(60); assert.equal(await ui(page, root => root.querySelectorAll('.folds').length), 0); });
// Edges: in each row of the front folder's side there is one clean change from page to folder.
const cdp = await page.context().newCDPSession(page);
await test('the folders have whole edges at 100, 110, 125 and 200%', async () => {
  for (const zoom of [1, 1.1, 1.25, 2]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: Math.round(1100 / zoom), height: Math.round(900 / zoom), deviceScaleFactor: zoom, mobile: false }); await page.waitForTimeout(500); await ui(page, root => [...root.querySelectorAll('button')].find(el => el.getAttribute('aria-label') === 'Menu').click()); await page.waitForTimeout(450);
    const at = await ui(page, root => { const b = root.querySelector('.shell').getBoundingClientRect(); return [b.left, b.top, b.width, b.height]; }), picture = (await cdp.send('Page.captureScreenshot', { format: 'png' })).data;
    if (shots) (await import('node:fs')).writeFileSync(`${shots}/menu-${zoom * 100}.png`, Buffer.from(picture, 'base64'));
    const torn = await page.evaluate(async ([data, zoom, width, left, top]) => { const all = new Image(); all.src = `data:image/png;base64,${data}`; await all.decode(); const image = { width: Math.round((width + 20) * zoom), height: Math.round(250 * zoom) }, canvas = Object.assign(document.createElement('canvas'), image), pen = canvas.getContext('2d'); pen.drawImage(all, -Math.round((left - 10) * zoom), -Math.round((top - 10) * zoom)); const px = pen.getImageData(0, 0, image.width, image.height), lit = (x, y) => { const i = (y * image.width + x) * 4; return Math.max(px.data[i], px.data[i + 1], px.data[i + 2]) > 110; };
      // Going down a column there is one way in from the dark page to the folders; going along a row below the tabs, one in and one out.
      let bad = 0; for (let x = Math.round(36 * zoom); x < (width - 16) * zoom; x++) { let turns = 0; for (let y = 1; y < 62 * zoom; y++) if (lit(x, y) && !lit(x, y - 1) && !lit(x, Math.max(0, y - 3))) turns++; if (turns > 1 && x < 70 * zoom === false) { let words = false; for (let tab of [[60, 156], [148, 234], [226, 308]]) if (x > (tab[0] + 10) * zoom && x < (tab[1] + 10) * zoom) words = true; if (!words) bad++; } }
      for (let y = Math.round(95 * zoom); y < image.height; y++) { let first = -1; for (let x = 0; x < 30 * zoom; x++) if (lit(x, y)) { first = x; break; } if (Math.abs(first - 10 * zoom) > 1.6) bad++; } return bad; }, [picture, zoom, at[2], at[0], at[1]]);
    assert.ok(torn < 3, `${torn} torn places at ${zoom * 100}%`); await page.keyboard.press('Escape'); await page.waitForTimeout(60);
  }
  await cdp.send('Emulation.clearDeviceMetricsOverride');
});
console.log(bad ? `${bad} wrong` : 'all as expected', (await app.errors()).slice(0, 3)); await app.close(); process.exit(bad ? 1 : 0);
