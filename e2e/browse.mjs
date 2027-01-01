// What a browser agent can do in the user's own tab, and that the chat stays calm meanwhile.
import assert from 'node:assert/strict';
import { decisions, feels, has, idle, launch, model, press, say, text, ui, until } from './harness.mjs';
const app = await launch();
setTimeout(() => { console.log('FAIL  the run took longer than 2 minutes'); void app.close().finally(() => process.exit(1)); setTimeout(() => process.exit(1), 3000).unref(); }, 120_000).unref();
const results = [], only = process.argv[2];
const page = await app.context.newPage();
async function test(name, run) {
  if (only && !new RegExp(only).test(name)) return;
  const at = Date.now();
  try { await run(); results.push(true); console.log(`ok    ${name} (${Date.now() - at} ms)`); }
  catch (error) { results.push(false); console.log(`FAIL  ${name}\n      ${error.stack.split('\n').slice(0, 12).join('\n      ')}\n      chat: ${(await text(page).catch(() => '?')).slice(-500)}`); }
}
const play = (...steps) => { let i = 0; model(input => { const step = steps[Math.min(i++, steps.length - 1)]; return typeof step === 'function' ? step(input) : step; }); };
const act = (...steps) => ({ tool: 'act', args: { steps } });
const at = async path => { await idle(page).catch(() => {}); await page.goto(`http://shop.test${path}`); await until('ready', () => text(page)); await page.bringToFront(); };
const expects = (pattern, next) => ({ last }) => { assert.match(last, pattern); return next; };
const tabs = () => app.context.pages().length;

await app.connect(); await page.goto('http://shop.test/');
await until('bar', () => ui(page, root => !!root.querySelector('.hit'))); await page.waitForTimeout(300);
await ui(page, root => root.querySelector('.hit').click()); await press(page, 'Allow'); await page.waitForTimeout(900);

await test('the chat never blinks: not for pictures, approvals, moods or page loads', async () => {
  const watch = () => ui(page, root => { window.__seen = new Set(); const look = () => { const see = (name, el) => { if (!el) return window.__seen.add(`${name} is gone`); if (+getComputedStyle(el).opacity < 0.99) window.__seen.add(`${name} faded`); };
    see('chat', root.querySelector('.root')); see('shell', root.querySelector('.shell')); see('box', root.querySelector('form.composer')); see('old message', root.querySelector('.rows > *')); requestAnimationFrame(look); }; look(); });
  const seen = async () => (await ui(page, () => [...window.__seen])).join();
  play({ text: 'First.' }); await say(page, 'hello'); await has(page, 'First.'); await idle(page); await page.waitForTimeout(1200);
  await watch();
  play({ tool: 'screenshot', args: {} }, ({ request }) => { assert.match(JSON.stringify(request.messages), /data:image\/jpeg/); return { tool: 'screenshot', args: {} }; }, act({ click: 'Mail', confirm: 'Opens it.' }), { text: 'Second.' });
  await say(page, 'look twice'); await until('approval', () => ui(page, root => !!root.querySelector('.ask'))); await page.waitForTimeout(700);
  assert.equal(await seen(), '');
  await press(page, 'Allow'); await has(page, 'Second.'); await idle(page);
  await page.reload({ waitUntil: 'commit' }); await until('box', () => ui(page, root => !!root.querySelector('form.composer'))); await watch(); await page.waitForTimeout(900);
  assert.equal(await seen(), '');
});

await test('pictures leave the chat out, and can name the controls', async () => {
  await at('/tricks'); let sent;
  play({ tool: 'screenshot', args: { labels: true } }, ({ request }) => { sent = JSON.stringify(request.messages); return { text: 'Seen.' }; });
  await say(page, 'look closely'); await has(page, 'Seen.'); await idle(page);
  assert.match(sent, /[a-z]{2}\d+ button \\"Clean up\\"/);
  const url = [...sent.matchAll(/data:image\/jpeg;base64,[\w+/=]+/g)].at(-1)[0];
  const box = await ui(page, root => { const at = root.querySelector('.shell').getBoundingClientRect(); return [at.x + 30, at.y + 30, at.right - 30, at.bottom - 30]; });
  const spots = await page.evaluate(async ([src, a, b, c, d]) => { const image = new Image(); image.src = src; await image.decode(); const pen = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d'); pen.drawImage(image, 0, 0);
    window.__dim = [image.width, image.height, a, b, c, d]; return [image.width, ...[[a, b], [c, Math.min(d, image.height - 5)], [(a + c) / 2, (b + d) / 2]].map(([x, y]) => [...pen.getImageData(x, y, 1, 1).data].slice(0, 3).join())]; }, [url, ...box]);
  assert.equal(spots[0], 1200); assert.deepEqual(spots.slice(1), Array(3).fill('138,138,138'), JSON.stringify([await page.evaluate(() => window.__dim), spots]));
});

await test('the page shows that it is being worked on, and where; pictures do not', async () => {
  await at('/tricks'); let sent, go; const held = new Promise(done => { go = done; });
  const shown = () => ui(page, root => { const work = root.querySelector('.work'); return work && { text: work.textContent, at: work.querySelector('.hand')?.style.transform, ring: !!work.querySelector('.ring') }; });
  assert.equal(await shown(), null);
  play(act({ hover: '300,200' }), async () => { await held; return { tool: 'screenshot', args: {} }; }, ({ request }) => { sent = JSON.stringify(request.messages); return new Promise(done => setTimeout(() => done({ text: 'All seen.' }), 900)); });
  await say(page, 'point at it'); await until('the pointer', async () => (await shown())?.at === 'translate(300px, 200px)');
  assert.equal((await shown()).text, 'Perch', 'no second notice while the chat is open');
  await press(page, 'Close chat'); await until('the notice', async () => /is working hereStop/.test((await shown())?.text));
  if (process.env.SHOTS) { await page.waitForTimeout(900); await page.screenshot({ path: `${process.env.SHOTS}/working.png` }); }
  // The page below can still be used.
  assert.equal(await ui(page, root => root.elementFromPoint(300, 200) === null || !root.elementFromPoint(300, 200).closest?.('.work')), true);
  go(); await until('the picture', () => sent);
  const url = [...sent.matchAll(/data:image\/jpeg;base64,[\w+/=]+/g)].at(-1)[0];
  const edge = await page.evaluate(async src => { const image = new Image(); image.src = src; await image.decode(); const pen = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d'); pen.drawImage(image, 0, 0);
    return [[1, 150], [1, 300], [image.width - 2, 150]].map(([x, y]) => { const [r, g, b] = pen.getImageData(x, y, 1, 1).data; return Math.max(r, g, b) - Math.min(r, g, b); }); }, url);
  assert.ok(edge.every(value => value < 8), `the glow is in the picture: ${edge}`);
  await until('it is back after the picture', () => ui(page, root => !!root.querySelector('.work:not(.still)')));
  await until('it ends with the task', async () => await shown() === null);
  // Stop works without opening the chat.
  play(act({ hover: '300,200' }), () => new Promise(done => setTimeout(() => done({ text: 'Too late.' }), 4000)));
  await ui(page, root => root.querySelector('.hit').click()); await page.waitForTimeout(700); await say(page, 'again'); await press(page, 'Close chat'); await press(page, 'Stop');
  await until('it stopped', async () => await shown() === null); await ui(page, root => root.querySelector('.hit').click()); await has(page, 'Stopped.'); await page.waitForTimeout(700);
});

await test('when its tab is closed it goes on in the one the user sees, after looking', async () => {
  await at('/tricks'); let go; const held = new Promise(done => { go = done; });
  const other = await app.context.newPage(); await other.goto('http://shop.test/story'); await until('ready', () => text(other)); await page.bringToFront();
  const spare = await app.context.newPage(); await spare.goto('http://shop.test/tricks'); await until('ready', () => text(spare)); await spare.bringToFront();
  play({ tool: 'read', args: {} }, async () => { await held; return act({ click: 'Clean up' }); }, ({ last }) => { assert.match(last, /was closed. You are now in the tab the user sees: [^|]+\| http:\/\/shop\.test/); return { tool: 'read', args: {} }; }, expects(/page: /, { text: 'Found my way.' }));
  await say(spare, 'tidy'); await until('reading', () => ui(spare, root => !!root.querySelector('.work')));
  await spare.close(); await page.bringToFront(); go(); await has(page, 'Found my way.'); await idle(page); await other.close();
});

await test('the chat closes at once, even while the background is gone or the agent has let go halfway', async () => {
  await at('/tricks');
  const open = () => ui(page, root => root.querySelector('.shell').classList.contains('open'));
  if (!await open()) { await ui(page, root => root.querySelector('.hit').click()); await page.waitForTimeout(700); }
  await app.kill(); await press(page, 'Close chat'); await page.waitForTimeout(60);
  assert.equal(await open(), false);
  for (let i = 0; i < 12; i++) { await page.waitForTimeout(150); assert.equal(await open(), false, 'it came back'); }
  await ui(page, root => root.querySelector('.hit').click()); await page.waitForTimeout(700); assert.equal(await open(), true);
  await (await app.worker()).evaluate(async () => { const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); await chrome.tabs.sendMessage(tab.id, { anybot: 'page', command: 'veil', arg: { how: 'through' } }, { frameId: 0 }); });
  assert.equal(await page.evaluate(() => document.querySelector('any-bot').dataset.veil), 'through');
  await until('the chat can be pressed again', () => page.evaluate(() => !document.querySelector('any-bot').dataset.veil));
  await press(page, 'Close chat'); await page.waitForTimeout(60); assert.equal(await open(), false);
  await ui(page, root => root.querySelector('.hit').click()); await page.waitForTimeout(700);
});

await test('moving and resizing end with the button, even where the site swallows the release', async () => {
  // Before the chat's own code, as a site's script may.
  await page.addInitScript(() => { for (const type of ['pointerup', 'mouseup', 'pointercancel']) window.addEventListener(type, event => { if (location.hash === '#greedy') event.stopImmediatePropagation(); }, true); });
  await at('/tricks#greedy'); await page.reload(); await until('ready', () => text(page));
  const box = () => ui(page, root => { const { x, y, width, height } = root.querySelector('.shell').getBoundingClientRect(); return { x, y, width, height }; });
  if (!await ui(page, root => root.querySelector('.shell').classList.contains('open'))) await ui(page, root => root.querySelector('.hit').click());
  await page.waitForTimeout(900);
  for (const lost of [false, true]) for (const part of ['top', 'side', 'grab']) {
    // `lost`: not even the end of the capture is heard.
    await ui(page, (root, on) => { root.__deaf ??= event => { if (root.__lost) event.stopImmediatePropagation(); }; root.__lost = on; root.addEventListener('lostpointercapture', root.__deaf, true); }, lost);
    const from = await box(), start = part === 'top' ? [from.x + 150, from.y + 3] : part === 'side' ? [from.x + 3, from.y + 250] : [from.x + 105, from.y + 30];
    await page.mouse.move(...start); await page.mouse.down(); await page.mouse.move(start[0] - 30, start[1] - 30, { steps: 5 }); await page.mouse.up(); await page.waitForTimeout(900);
    const rest = await box(); assert.ok(Math.abs(rest.x - from.x) + Math.abs(rest.y - from.y) > 15, `${part} follows the pointer`);
    // Slowly over the same handle, with no button held.
    const handle = part === 'top' ? [rest.x + 150, rest.y + 3] : part === 'side' ? [rest.x + 3, rest.y + 250] : [rest.x + 105, rest.y + 30];
    await page.mouse.move(handle[0], handle[1] - 20); await page.mouse.move(handle[0] + 20, handle[1] + 40, { steps: 40 }); await page.waitForTimeout(500);
    const now = await box(); for (const side of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(now[side] - rest[side]) < 2, `${part} went on without a button: ${JSON.stringify([rest, now])}`);
  }
  await ui(page, root => { root.__lost = false; });
});

await test('controls in frames of other sites are read and really clicked', async () => {
  await at('/framed');
  play({ tool: 'read', args: {} }, ({ last }) => { assert.match(last, /In a frame of pay\.test/); assert.match(last, /"Coupon"/); assert.match(last, /Deep button/);
    return act({ set: 'Coupon', to: 'OATS5' }, { click: /([a-z]{2}\d+) button "Redeem"/.exec(last)[1] }, { click: 'Deep button' }); },
  ({ last }) => { assert.doesNotMatch(last, /FAILED/); assert.match(last, /Deep real/); return act({ wait: 'real OATS5' }); }, expects(/1\. waited/, { text: 'Redeemed.' }));
  await say(page, 'use my coupon'); await has(page, 'Redeemed.', 25000); await idle(page);
  const inner = page.frames().find(frame => frame.url().includes('/inner'));
  assert.equal(await inner.locator('#o').textContent(), 'real OATS5');
  assert.doesNotMatch(await page.locator('#heard').textContent(), /[\da-f]{8}-[\da-f]{4}-/, 'the site saw our message');
});

await test('dialogs of the page are answered, and risky ones are left to the user', async () => {
  await at('/tricks'); const open = []; const keep = dialog => open.push(dialog); page.on('dialog', keep);
  play(act({ click: 'Tell' }, { click: 'Greet' }), ({ last }) => { assert.match(last, /The page asks \(prompt\): "Your name\?"/); return act({ dialog: 'accept', to: 'Ann' }); },
    ({ last }) => { assert.match(last, /Hi Ann/); assert.match(last, /The page said: "Heads up"/); return act({ click: 'Clean up' }); },
    expects(/Delete all 3 files/, act({ dialog: 'accept' })), expects(/declined/, { text: 'Left them.' }));
  await say(page, 'try the buttons');
  await until('the risky question stays open', () => open.some(dialog => dialog.message().startsWith('Delete')));
  await page.waitForTimeout(1500); await open.at(-1).dismiss();
  await has(page, 'Left them.'); await idle(page); page.off('dialog', keep);
  assert.equal(await page.locator('#p').textContent(), 'Kept');
});

await test('double and right clicks, a scroll box, and waiting for something to go', async () => {
  await at('/tricks');
  play(act({ click: 'Row', how: 'double' }, { wait: 'Twice' }, { click: 'Row', how: 'right' }, { wait: 'Menu' }, { wait: 'Twice', to: 'gone' }, { scroll: 'down', to: '#box' }), ({ last }) => { assert.doesNotMatch(last, /FAILED/); return { text: 'Clicked around.' }; });
  await say(page, 'click around'); await has(page, 'Clicked around.', 20000); await idle(page);
  assert.ok(await page.locator('#box').evaluate(el => el.scrollTop > 30));
});

await test('links for new tabs stay in this one, back works, and tabs the page opens are reported', async () => {
  await at('/tricks'); const before = tabs();
  play(act({ click: 'Results page' }), ({ last }) => { assert.match(last, /Results for oats/); assert.equal(tabs(), before); return act({ navigate: 'back' }); },
    expects(/Tricks/, act({ click: 'Pop' })), ({ last }) => { assert.match(last, /shop\.test\/tricks/); return act({ wait: '1 s' }); }, { text: 'Stayed here.' });
  await say(page, 'open the results'); await has(page, 'Stayed here.', 20000); await idle(page);
  assert.ok(page.url().endsWith('/tricks'));
  for (const other of app.context.pages()) if (other.url().endsWith('/mail')) await other.close();
});

await test('a file made by the agent is given to the site after asking, and saved for the user', async () => {
  await at('/tricks'); const saved = []; page.on('download', item => saved.push(item));
  play({ tool: 'write_file', args: { path: '/notes/list.csv', content: 'a,b' } }, act({ upload: 'Add document', to: '/notes/list.csv' }), expects(/list\.csv: a,b/, { tool: 'save_file', args: { what: '/notes/list.csv', name: 'My list.csv' } }),
    expects(/My list\.csv/, { tool: 'save_file', args: { what: 'pdf' } }), expects(/Tricks\.pdf/, { text: 'Both saved.' }));
  await say(page, 'upload my list and save it'); await has(page, 'Give this site the file'); await press(page, 'Allow');
  await has(page, 'Both saved.', 25000); await idle(page);
  await until('two downloads', () => saved.length === 2); assert.deepEqual(saved.map(item => item.suggestedFilename()).sort(), ['My list.csv', 'Tricks.pdf']);
});

await test('the console and an article are read', async () => {
  await at('/tricks');
  play({ tool: 'console', args: {} }, ({ last }) => { assert.match(last, /error: Widget broke 42/); assert.match(last, /Late crash/); return act({ navigate: '/story' }); }, { tool: 'read', args: { what: 'markdown' } },
    ({ last }) => { assert.match(last, /# Oats/); assert.match(last, /\*\*good\*\*, says \[the mail\]\(\/mail\)/); assert.match(last, /- One\n- Two/); assert.match(last, /\| Kind \| Price \|\n\| - \| - \|\n\| Rolled \| 3 \|/); assert.doesNotMatch(last, /Menu/); return { text: 'Read it.' }; });
  await say(page, 'what is wrong here'); await has(page, 'Read it.', 20000); await idle(page);
});

await test('the decision model gives the face its feelings, from the words alone', async () => {
  await at('/tricks'); decisions.length = 0; feels(({ state }) => state.assistant ? 'embarrassed' : 'pleased');
  const moods = () => ui(page, root => root.querySelector('.shell').dataset.mood);
  play(async () => { await until('pleased', async () => await moods() === 'happy', 3000); return { tool: 'read', args: {} }; }, { text: 'That did not work out.' });
  await say(page, 'you are great'); await has(page, 'That did not work out.'); await until('embarrassed', async () => await moods() === 'oops', 4000);
  assert.deepEqual(decisions.map(item => item.state), [{ user: 'you are great' }, { user: 'you are great', assistant: 'That did not work out.' }]);
  assert.equal(decisions[0].model, '~typesafe/jev-latest'); assert.equal(decisions[0].key, 'Bearer test-key');
  feels(() => 'calm');
});

await test('Chrome lists no errors for all of this', async () => { const found = await app.errors(); assert.ok(!found.length, found.join(' ## ')); });
await app.close();
console.log(`${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
