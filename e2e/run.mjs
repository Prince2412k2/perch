import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const shots = process.env.SHOTS;
import { deleted, downloads, has, idle, launch, model, press, requests, resetMails, say, text, ui, until } from './harness.mjs';

const app = await launch();
// A hung browser must not hang the run.
setTimeout(() => { console.log('FAIL  the run took longer than 2.5 minutes'); void app.close().finally(() => process.exit(1)); setTimeout(() => process.exit(1), 3000).unref(); }, 150_000).unref();
const results = [];
const only = process.argv[2];
// The groups do not need each other, so they can run side by side: npm run test:e2e
let group = 'a';
const wanted = process.env.GROUP;
async function test(name, run) {
  if (!name.startsWith('the bar') && (only && !new RegExp(only).test(name) || wanted && wanted !== group)) return;
  const at = Date.now();
  try { await run(); results.push(true); console.log(`ok    ${name} (${Date.now() - at} ms)`); }
  catch (error) { results.push(false); console.log(`FAIL  ${name}\n      ${error.stack.split('\n').slice(0, 4).join('\n      ')}`);
    if (page) console.log('      chat:', (await text(page).catch(() => '?')).slice(-600)); }
}
/** Plays fixed replies, one per model request. */
const play = (...steps) => { let i = 0; model(input => { const step = steps[Math.min(i++, steps.length - 1)]; return typeof step === 'function' ? step(input) : step; }); };
const act = (...steps) => ({ tool: 'act', args: { steps } });
let page = await app.context.newPage();
const fresh = async () => { if (await ui(page, root => [...root.querySelectorAll('button')].some(item => item.title === 'New chat'))) await press(page, 'New chat'); };

await app.connect();
await page.goto('http://shop.test/');

await test('the bar is on every site and opens the chat', async () => {
  await until('bar', () => ui(page, root => root.querySelector('.hit')?.title === 'Ask Perch'));
  await page.waitForTimeout(200);
  await ui(page, root => root.querySelector('.hit').click());
  await press(page, 'Allow');
  await until('composer', () => ui(page, root => !!root.querySelector('form.composer')));
});

await test('one task crosses a page load and another site, and the chat stays', async () => {
  play(act({ set: 'Search products', to: 'milk' }, { press: 'Enter' }),
    ({ last }) => { assert.match(last, /Results for milk/); return act({ navigate: 'http://notes.test/editor' }); },
    ({ last }) => { assert.match(last, /notes\.test\/editor/); return act({ set: 'Title', to: 'Oat milk 3.20' }, { set: 'Body', to: 'from the shop' }, { set: 'Color', to: 'blue' }, { click: 'Trusted only' }); },
    ({ last }) => { assert.match(last, /real click/); return { text: 'Saved **oat milk** to your notes.' }; });
  await say(page, 'find milk and put it in my notes');
  await has(page, 'Saved oat milk to your notes.', 25000);
  assert.equal(new URL(page.url()).host, 'notes.test');
  assert.deepEqual(await page.evaluate(() => [t.value, e.innerText.trim(), document.querySelector('select').value]), ['Oat milk 3.20', 'from the shop', 'Blue']);
  assert.match(await text(page), /find milk and put it in my notes/);
  if (shots) await page.screenshot({ path: `${shots}/chat.png` });
});

await test('a refresh and a second tab show the same conversation', async () => {
  await page.reload();
  await has(page, 'Saved oat milk to your notes.');
  const other = await app.context.newPage();
  await other.goto('http://shop.test/');
  await has(other, 'Saved oat milk to your notes.');
  await other.close();
  await page.bringToFront();
});

await test('old page output is not sent again with the next question', async () => {
  play({ text: 'Fine.' });
  await say(page, 'thanks');
  await has(page, 'Fine.');
  const sent = requests.at(-1).messages.filter(message => message.role === 'tool').map(message => JSON.stringify(message.content));
  assert.ok(sent.length >= 3 && sent.every(part => part.length < 520), sent.map(part => part.length).join());
});

await test('a script does many steps in one call and stops for approval', async () => {
  await fresh(); await page.goto('http://shop.test/mail'); await until('ready', () => text(page));
  const code = `const rows = (await browser.query(args.sender)).filter(x => x.kind === 'checkbox');
    for (const row of rows) await browser.set(row.ref, 'on');
    await browser.click('Delete'); await browser.wait(rows.length + ' deleted'); return { deleted: rows.length };`;
  play({ tool: 'run_script', args: { code, args: { sender: 'Shop' } } }, ({ last }) => { assert.match(last, /user declined/); return { text: 'Left them alone.' }; });
  await say(page, 'delete mails from Shop');
  await has(page, 'Click "Delete"?');
  assert.equal(deleted.length, 0);
  if (shots) await page.screenshot({ path: `${shots}/approval.png` });
  await page.reload();
  await has(page, 'Click "Delete"?');
  await press(page, 'Not now');
  await has(page, 'Left them alone.');
  await idle(page);
  assert.equal(deleted.length, 0);
  await page.reload();
  play({ tool: 'run_script', args: { code, args: { sender: 'Shop' } } }, ({ last }) => { assert.match(last, /"deleted":3/); return { text: 'Deleted 3.' }; });
  await say(page, 'delete mails from Shop');
  await has(page, 'Click "Delete"?');
  await say(page, 'yes');
  await has(page, 'Deleted 3.');
  await idle(page);
  assert.deepEqual(deleted, ['1,3,4']);
});

await test('the same steps for the third time turn into a tool', async () => {
  resetMails(); await page.reload();
  // The second time: nothing yet.
  play({ tool: 'run_script', args: { code: `const r=(await browser.query('Ann')).find(x=>x.kind==='checkbox'); await browser.set(r.ref,'on'); await browser.click('Delete'); return 1;` } }, { text: 'Deleted Ann.' });
  await say(page, 'clean up what Ann wrote'); await press(page, 'Allow'); await has(page, 'Deleted Ann.'); await idle(page);
  assert.ok(!(await text(page)).includes('Learned a tool'));
  resetMails(); await page.reload();
  play(({ request, role }) => { assert.equal(role, 'user'); return { tool: 'run_script', args: { code: `const r=(await browser.query('Bob')).find(x=>x.kind==='checkbox'); await browser.set(r.ref,'on'); await browser.click('Delete'); return 1;` } }; },
    { text: 'Deleted Bob.' },
    ({ last }) => { assert.match(last, /Automatic request/); return { tool: 'save_tool', args: { name: 'delete_mails', description: 'Delete all mails from a sender', params: { sender: 'Name' },
      code: `const rows=(await browser.query(args.sender)).filter(x=>x.kind==='checkbox'); for (const r of rows) await browser.set(r.ref,'on'); await browser.click('Delete'); await browser.wait('deleted'); return rows.length;` } }; },
    { text: 'saved' });
  await say(page, 'delete mails from Bob');
  await press(page, 'Allow');
  await has(page, 'Learned a tool for this site.');
  await idle(page);
  resetMails(); await page.reload();
  play(({ request }) => { assert.ok(request.tools.some(tool => tool.function.name === 'site_delete_mails')); return { tool: 'site_delete_mails', args: { sender: 'Cy' } }; },
    ({ last }) => { assert.match(last, /Returned: 1/); return { text: 'Cy is gone.' }; });
  await say(page, 'delete mails from Cy');
  await press(page, 'Allow');
  await has(page, 'Cy is gone.');
  await idle(page);
  assert.equal(deleted.at(-1), '5');
});

await test('a slow search is read only after its results arrive, and removals are reported', async () => {
  await fresh(); await page.goto('http://shop.test/app'); await until('ready', () => text(page));
  let seen;
  play(act({ set: 'Find items', to: 'Acme' }, { press: 'Enter' }), ({ last }) => { seen = last; return { tool: 'read', args: { what: 'text' } }; },
    ({ last }) => { seen += '\n=====\n' + last; return { text: 'Filtered.' }; });
  await say(page, 'show acme');
  await has(page, 'Filtered.');
  const [after, read] = seen.split('=====');
  assert.ok(!/Zed/.test(read), `stale list was read:\n${seen}`);
  assert.match(after, /no longer shown[^]*Zed two/);
  assert.match(await text(page), /pressed Enter/i);
});

await test('a control behind the chat is reached without touching the chat', async () => {
  await fresh(); await page.goto('http://shop.test/under'); await until('ready', () => text(page));
  play(act({ set: 'Search box', to: 'x' }), ({ last }) => { assert.match(last, /Fields here:[^]*Nickname/); return act({ click: 'Covered' }); },
    ({ last }) => { assert.match(last, /Reached/); return { text: 'Got it.' }; });
  await say(page, 'press the covered button');
  await has(page, 'Got it.');
  assert.equal(await ui(page, root => root.querySelectorAll('details[open]').length), 0);
});

await test('a momentary tab lookup failure is not taken for a closed tab', async () => {
  await fresh(); await page.goto('http://shop.test/'); await until('ready', () => text(page));
  play(async () => {
    await (await app.worker()).evaluate(() => { const get = chrome.tabs.get.bind(chrome.tabs); let left = 3;
      chrome.tabs.get = (...args) => left-- > 0 ? Promise.reject(new Error('Tabs cannot be queried right now.')) : get(...args); });
    return { tool: 'read', args: {} };
  }, ({ last }) => { assert.match(last, /Search products/); return { text: 'Still here.' }; });
  await say(page, 'look');
  await has(page, 'Still here.');
});

await test('the agent can see its page while the user looks at another tab', async () => {
  await fresh(); await page.goto('http://shop.test/'); await until('ready', () => text(page)); await page.bringToFront();
  let go; const other = await app.context.newPage(); await other.goto('about:blank'); await page.bringToFront();
  const worker = await app.worker();
  play(async () => { await other.bringToFront(); await until('hidden', () => worker.evaluate(async () => !(await chrome.tabs.query({ url: 'http://shop.test/*' }))[0].active)); go = true; return { tool: 'screenshot', args: {} }; }, ({ request }) => {
    assert.ok(/data:image\/jpeg;base64,[\w+/=]{2000}/.test(JSON.stringify(request.messages)), JSON.stringify(request.messages.at(-1)).slice(0, 300)); return { text: 'Seen from behind.' }; });
  await say(page, 'look'); await has(page, 'Seen from behind.'); assert.ok(go);
  await other.close(); await page.bringToFront();
});

await test('the agent can see the page in a screenshot', async () => {
  await fresh(); await page.goto('http://shop.test/'); await until('ready', () => text(page)); await page.bringToFront();
  play({ tool: 'screenshot', args: {} }, ({ request }) => {
    const image = JSON.stringify(request.messages).match(/data:image\/jpeg;base64,([\w+/=]+)/)?.[1];
    assert.ok(image?.length > 2000, `no image was sent: ${JSON.stringify(request.messages.at(-1)).slice(0, 300)}`);
    return { text: 'I can see it.' };
  });
  await say(page, 'look at this page');
  await has(page, 'I can see it.');
});

await test('screenshots can be pasted and dropped into the chat, even under a strict policy', async () => {
  await fresh(); await page.goto('http://shop.test/board'); await until('ready', () => text(page)); await page.bringToFront();
  // A made-up paste: the real clipboard of whoever runs this stays alone.
  const paste = (color, extra = {}) => ui(page, async (root, fill, { plain, wide = 2600, send }) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: wide, height: 1300 });
    const pen = canvas.getContext('2d'); pen.fillStyle = fill; pen.fillRect(0, 0, wide, 1300);
    const data = new DataTransfer(); data.items.add(new File([await new Promise(done => canvas.toBlob(done))], 'image.png', { type: 'image/png' }));
    if (plain) data.setData('text/plain', plain);
    const field = root.querySelector('form textarea'), event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true, composed: true });
    field.focus(); field.dispatchEvent(event);
    if (send) root.querySelector('.send').click();
    return event.defaultPrevented;
  }, color, extra);
  const colors = where => ui(page, (root, at) => [...root.querySelectorAll(`${at} canvas`)].map(item => [...item.getContext('2d').getImageData(5, 5, 1, 1).data].slice(0, 3).map(value => Math.round(value / 51)).join('')), where);
  const pictures = request => request.messages.filter(item => item.role === 'user').flatMap(item => Array.isArray(item.content) ? item.content : []).filter(part => part.type === 'image_url').map(part => part.image_url.url);
  assert.equal(await paste('#ff0000'), true); await until('red', async () => (await colors('form')).join() === '500');
  assert.equal(await paste('#0000ff'), true); await until('red and blue', async () => (await colors('form')).join() === '500,005');
  // Cells copied from a spreadsheet come with a picture of themselves, but are meant as text.
  assert.equal(await paste('#00ff00', { plain: 'a\tb' }), false);
  await ui(page, root => root.querySelector('form [aria-label="Remove image"]').click()); await until('only blue', async () => (await colors('form')).join() === '005');
  // A real drop, as from the desktop.
  const file = shots ? `${shots}/drop.png` : join(tmpdir(), `anybot-drop-${process.pid}.png`); await page.screenshot({ path: file });
  const cdp = await page.context().newCDPSession(page);
  const at = await ui(page, root => { const box = root.querySelector('form textarea').getBoundingClientRect(); return { x: box.x + 20, y: box.y + 8 }; });
  for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', { type, ...at, data: { items: [], files: [file], dragOperationsMask: 1 } });
  await until('dropped', async () => (await colors('form')).length === 2);
  rmSync(file);
  if (shots) await page.screenshot({ path: `${shots}/paste.png` });
  await page.goto('http://shop.test/'); await until('kept on the next page', async () => (await colors('form').catch(() => [])).length === 2);
  play(({ request, last }) => {
    const sent = pictures(request);
    assert.equal(sent.length, 2); assert.ok(sent.every(url => /^data:image\/jpeg;base64,[\w+/=]{500,}$/.test(url))); assert.match(last, /what is this/);
    return { text: 'Blue, and a page.' };
  });
  await say(page, 'what is this'); await has(page, 'Blue, and a page.'); await idle(page);
  assert.equal((await colors('form')).length, 0); assert.equal((await colors('main'))[0], '005');
  // An image alone is a message too.
  play(({ request, last }) => { assert.equal(pictures(request).length, 3); assert.match(last, /See the attached image/); return { text: 'Green.' }; });
  await paste('#00ff00'); await until('green', async () => (await colors('form')).join() === '050');
  await ui(page, root => root.querySelector('.send').click()); await has(page, 'Green.'); await idle(page);
  if (shots) await page.screenshot({ path: `${shots}/pasted.png` });
  await page.reload(); await until('still there', async () => (await colors('main').catch(() => [])).length === 3);
  // Send pressed while the image is still being prepared.
  play(({ request, last }) => { assert.equal(pictures(request).length, 4); assert.match(last, /quick/); return { text: 'Caught it.' }; });
  await ui(page, root => { const field = root.querySelector('form textarea'); field.value = 'quick'; field.dispatchEvent(new Event('input', { bubbles: true })); }); await page.waitForTimeout(100);
  await paste('#ff00ff', { send: true }); await has(page, 'Caught it.'); await idle(page);
});

await test('a dialog on the page does not hang the agent', async () => {
  await fresh(); await page.goto('http://shop.test/sure'); await until('ready', () => text(page));
  page.once('dialog', () => {});
  play(act({ click: 'Archive', confirm: 'Archives it.' }), ({ last }) => { assert.match(last, /The page asks \(confirm\): "Really\?"/); return act({ dialog: 'accept' }); }, ({ last }) => { assert.match(last, /Archived/); return { text: 'Archived it.' }; });
  await say(page, 'archive it');
  await press(page, 'Allow');
  await has(page, 'Archived it.', 25000);
});

await test('a site can be restyled for good, even under a strict policy, without scripts', async () => {
  await fresh(); await page.goto('http://shop.test/strict'); await until('ready', () => text(page));
  play({ tool: 'customize', args: { action: 'save', name: 'Calm feed', css: '.ad{display:none!important} h1{color:rgb(1, 2, 3)}',
    inserts: [{ selector: '#feed', position: 'before', html: '<nav class="mine"><b onclick="alert(1)">My links</b><script>window.bad=1</script><a href="javascript:alert(1)">x</a></nav>' }] } }, { text: 'Calmer now.' });
  await say(page, 'hide ads');
  await has(page, 'Calmer now.');
  const look = () => page.evaluate(() => [getComputedStyle(document.querySelector('.ad')).display, getComputedStyle(document.querySelector('h1')).color, document.querySelector('.mine')?.outerHTML ?? '', window.bad]);
  for (const step of ['now', 'after reload']) {
    if (step !== 'now') await page.reload();
    const [display, color, html, bad] = await until(step, async () => { const seen = await look(); return seen[2] && seen; });
    assert.equal(display, 'none'); assert.equal(color, 'rgb(1, 2, 3)'); assert.equal(bad, undefined);
    assert.ok(!/onclick|script|javascript/.test(html), html);
  }
  await press(page, 'This site');
  await ui(page, root => root.querySelector('.site input:not([role])').click());
  await until('change off', async () => (await look())[0] === 'block');
  await press(page, 'Back to chat');
});

await test('an element can be selected, commented on, and styled by hand', async () => {
  await press(page, 'Select something on the page');
  await until('hint', () => ui(page, root => !!root.querySelector('.shell.tool')));
  const box = await page.locator('#feed p').nth(1).boundingBox();
  await page.mouse.move(box.x + 10, box.y + 5);
  await page.mouse.click(box.x + 10, box.y + 5);
  await until('card', () => ui(page, root => !!root.querySelector('.tune')));
  await page.keyboard.type('make this bigger');
  if (shots) await page.screenshot({ path: `${shots}/picker.png` });
  await press(page, 'Done');
  play({ text: 'Bigger.' });
  await until('chip', () => ui(page, root => root.querySelector('.chip')?.textContent.includes('make this bigger')));
  await press(page, 'Send');
  await has(page, 'Bigger.');
  const sent = JSON.stringify(requests.at(-1).messages.at(-1));
  assert.match(sent, /user's comment on it: make this bigger/); assert.match(sent, /selector: #feed > p/);
  await press(page, 'Select something on the page');
  await until('hint', () => ui(page, root => !!root.querySelector('.shell.tool')));
  await page.mouse.click(box.x + 10, box.y + 5);
  await until('card', () => ui(page, root => !!root.querySelector('.tune')));
  await ui(page, root => { const field = [...root.querySelectorAll('.tune input[type=range]')][0]; field.value = '40'; field.dispatchEvent(new Event('input', { bubbles: true })); });
  await press(page, 'Keep on this site');
  await page.reload();
  await until('kept style', () => page.evaluate(() => getComputedStyle(document.querySelectorAll('#feed p')[1]).fontSize === '40px'));
});

await test('a hand-made style can apply to everything like the chosen element', async () => {
  const sizes = () => page.evaluate(() => [...document.querySelectorAll('.story a')].map(item => getComputedStyle(item).fontSize));
  const box = await page.locator('.story a').nth(1).boundingBox();
  await press(page, 'Select something on the page');
  await until('hint', () => ui(page, root => !!root.querySelector('.shell.tool')));
  await page.mouse.click(box.x + 4, box.y + 6);
  await until('card', () => ui(page, root => !!root.querySelector('.tune')));
  await ui(page, root => { const field = root.querySelector('.tune input[type=range]'); field.value = '30'; field.dispatchEvent(new Event('input', { bubbles: true })); });
  await until('only one', async () => (await sizes()).join() === '16px,30px,16px');
  await ui(page, root => root.querySelector('.tune input[type=checkbox]').click());
  await until('all', async () => (await sizes()).join() === '30px,30px,30px');
  if (shots) await page.screenshot({ path: `${shots}/similar.png` });
  await press(page, 'Keep on this site');
  await page.reload();
  await until('kept for all', async () => (await sizes()).join() === '30px,30px,30px');
});

await test('several things can be selected at once, and the selection widened', async () => {
  await fresh(); await page.goto('http://shop.test/'); await press(page, 'Select something on the page');
  await until('tool', () => ui(page, root => !!root.querySelector('.shell.tool')));
  await page.locator('h1').click(); await page.locator('a').first().click();
  await until('two', () => ui(page, root => root.querySelector('.toolbar').textContent.includes('2 selected') && root.querySelectorAll('.ring').length === 2));
  await press(page, 'Undo'); await until('one', () => ui(page, root => root.querySelector('.toolbar').textContent.includes('1 selected')));
  await page.locator('a').first().click(); await press(page, 'Done');
  await until('chips', () => ui(page, root => root.querySelectorAll('.chip').length === 2));
  play({ text: 'Both seen.' }); await say(page, 'compare'); await has(page, 'Both seen.'); await idle(page);
});

await test('a drawing on the page goes along as a picture without the chat in it', async () => {
  await fresh(); await page.bringToFront(); await press(page, 'Draw on the page');
  await until('canvas', () => ui(page, root => !!root.querySelector('canvas.cover')));
  await page.mouse.move(100, 200); await page.mouse.down(); await page.mouse.move(400, 200, { steps: 8 }); await page.mouse.up();
  await press(page, 'Done'); await until('picture', () => ui(page, root => root.querySelector('.tray .file canvas')?.width > 0));
  let sent;
  model(({ request }) => { sent = request; return { text: 'A red line.' }; }); await say(page, 'what did I mark?'); await has(page, 'A red line.'); await idle(page);
  const [, picture] = /data:image\/jpeg;base64,([\w+/=]+)/.exec(JSON.stringify(sent.messages));
  const seen = await page.evaluate(async data => {
    const image = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${data}`)).blob()), canvas = new OffscreenCanvas(image.width, image.height), pen = canvas.getContext('2d');
    pen.drawImage(image, 0, 0);
    const at = (x, y) => [...pen.getImageData(x * image.width / innerWidth, y * image.width / innerWidth, 1, 1).data];
    return { line: at(250, 200), chat: at(innerWidth - 60, image.height * innerWidth / image.width - 60) };
  }, picture);
  assert.ok(seen.line[0] > 200 && seen.line[1] < 110, `line ${seen.line}`);
  assert.ok(seen.chat[2] > 200, `the chat is in the picture: ${seen.chat}`);
});

await test('the model is chosen in the message box and used from the next message on', async () => {
  await fresh(); play({ text: 'Old model.' }); await say(page, 'who?'); await has(page, 'Old model.'); await idle(page);
  assert.equal(requests.at(-1).model, 'test/model');
  await ui(page, root => root.querySelector('.model').click());
  await has(page, 'Other One');
  await ui(page, root => { const field = root.querySelector('.models input'); field.value = 'other'; field.dispatchEvent(new Event('input', { bubbles: true })); });
  await until('one match', () => ui(page, root => root.querySelectorAll('.models [role=option]').length === 1));
  await ui(page, root => root.querySelector('.models [role=option]').click());
  await until('label', () => ui(page, root => root.querySelector('.model').textContent === 'Other One' || root.querySelector('.model').title.includes('Other One')));
  play({ text: 'New model.' }); await say(page, 'and now?'); await has(page, 'New model.'); await idle(page);
  assert.equal(requests.at(-1).model, 'test/other');
  await ui(page, root => root.querySelector('.model').click()); await until('list', () => ui(page, root => root.querySelectorAll('.models [role=option]').length > 1));
  await ui(page, root => [...root.querySelectorAll('.models [role=option]')].find(item => item.title === 'test/model').click());
  await until('back', () => ui(page, root => root.querySelector('.model').textContent === 'Test'));
});

await test('an answer arrives as short messages, with the steps folded into one line', async () => {
  await page.goto('http://shop.test/'); await fresh();
  play(act({ set: 'Search products', to: 'milk' }, { press: 'Enter' }), { tool: 'read', args: {} }, { text: 'Oat milk is the cheapest, at 3.20.\n\nShall I add it?' });
  await say(page, 'which milk is cheapest?'); await has(page, 'Shall I add it?', 20000); await idle(page);
  const seen = await ui(page, root => ({ said: [...root.querySelectorAll('.them.text')].map(item => item.textContent), 
    steps: [...root.querySelectorAll('.steps')].map(item => [item.open, item.querySelector('summary').textContent, item.querySelectorAll('.step').length]), field: root.querySelector('form textarea').clientHeight }));
  assert.deepEqual(seen.said, ['Oat milk is the cheapest, at 3.20.', 'Shall I add it?']);
  assert.deepEqual(seen.steps, [[false, '2 steps · read page', 2]]);
  assert.ok(seen.field < 60, `the empty message box is ${seen.field} px high after a page load`);
});

await test('the chat opens and closes as one body, can turn back halfway, and its text grows with it', async () => {
  // Its own size: a mood may make it jump, which is drawn on top.
  const at = () => ui(page, root => { const shell = root.querySelector('.shell'), style = getComputedStyle(shell); return { w: shell.offsetWidth, h: shell.offsetHeight, right: Math.round(parseFloat(style.right)), font: parseFloat(getComputedStyle(root.querySelector('.in')).fontSize), settled: shell.classList.contains('settled') }; });
  // Moving starts a moment after the button, so rest alone does not mean it has arrived.
  const calm = (label = 'Make it bigger') => until(`rest with "${label}"`, () => ui(page, (root, name) => root.querySelector('.shell.open.settled') && [...root.querySelectorAll('button')].some(item => item.title === name), label));
  await calm(); const normal = await at();
  await press(page, 'Make it bigger'); await calm('Make it smaller'); const big = await at();
  assert.ok(big.w > normal.w * 1.5, JSON.stringify({ normal, big }));
  await press(page, 'Make it smaller'); await calm(); assert.deepEqual(await at(), normal);
  // Turned back before it has arrived, it returns from where it is.
  const turned = await ui(page, async root => {
    const shell = root.querySelector('.shell'), width = () => shell.getBoundingClientRect().width, wait = ms => new Promise(done => setTimeout(done, ms));
    [...root.querySelectorAll('button')].find(item => item.title === 'Close chat').click();
    const seen = [width()]; for (let i = 0; i < 100 && seen.at(-1) > 300; i++) { await wait(8); seen.push(width()); }
    const least = seen.at(-1); root.querySelector('.hit').click(); await wait(30);
    return { least, next: width() };
  });
  assert.ok(turned.least > 80 && turned.next > 80, JSON.stringify(turned));
  await calm(); assert.deepEqual(await at(), normal);
});

await test('nothing lies over the buttons of the chat, and its empty top still moves it', async () => {
  const calm = () => until('rest', () => ui(page, root => !!root.querySelector('.shell.open.settled')));
  const middle = title => ui(page, (root, name) => { const box = [...root.querySelectorAll('.shell button')].find(item => item.title === name).getBoundingClientRect(); return [box.x + box.width / 2, box.y + box.height / 2]; }, title);
  const covered = () => ui(page, root => [...root.querySelectorAll('.shell button')].filter(item => !item.closest('[inert]') && item.offsetWidth && !item.disabled).filter(item => {
    const box = item.getBoundingClientRect(); return !item.contains(root.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)); }).map(item => item.title || item.textContent));
  await calm(); assert.deepEqual(await covered(), []);
  await press(page, 'More options'); await page.waitForTimeout(500); assert.deepEqual(await covered(), []); await press(page, 'Fewer options');
  // With the mouse itself, not through code.
  await page.mouse.click(...await middle('This site')); await has(page, 'Show my changes'); await page.mouse.click(...await middle('Back to chat'));
  await page.mouse.click(...await middle('Make it bigger')); await until('large', () => ui(page, root => root.querySelector('.shell.big.settled') && [...root.querySelectorAll('button')].some(item => item.title === 'Make it smaller')));
  assert.deepEqual(await covered(), []); await page.mouse.click(...await middle('Make it smaller')); await until('small', () => ui(page, root => !!root.querySelector('.shell.settled:not(.big)')));
  const left = () => ui(page, root => root.querySelector('.shell').getBoundingClientRect().left), from = await left(), [x, y] = await middle('This site');
  await page.mouse.move(x + 32, y); await page.mouse.down(); await page.mouse.move(x - 40, y, { steps: 6 }); await page.waitForTimeout(150); await page.mouse.up();
  await until('moved', async () => await left() < from - 50); await calm(); assert.deepEqual(await covered(), []);
  await page.mouse.click(...await middle('Close chat')); await until('closed', () => ui(page, root => !root.querySelector('.shell.open')));
  await ui(page, root => root.querySelector('.hit').click()); await calm();
});

await test('with the chat closed, the answer is said from the corner', async () => {
  await fresh();
  play(async () => { await new Promise(done => setTimeout(done, 700)); return { text: 'Your **cart** is empty.\n\nWant ideas?' }; });
  await say(page, 'what is in my cart?'); await page.waitForTimeout(80); await press(page, 'Close chat');
  await until('it speaks', () => ui(page, root => root.querySelector('.says')?.textContent === 'Your cart is empty.'));
  await ui(page, root => root.querySelector('.hit').click()); await has(page, 'Want ideas?');
  assert.equal(await ui(page, root => !!root.querySelector('.says')), false);
});

await test('the chat can be moved, stays there closed and on other sites, and never leaves the window', async () => {
  await fresh(); await page.goto('http://shop.test/'); await until('chat', () => ui(page, root => !!root.querySelector('.grab')));
  const box = selector => ui(page, (root, name) => { const { left, top, right, bottom } = root.querySelector(name).getBoundingClientRect(); return { left, top, right, bottom }; }, selector);
  const from = await box('.grab');
  await page.mouse.move(from.left + 110, from.top + 20); await page.mouse.down(); await page.mouse.move(130, 60, { steps: 4 }); await page.mouse.up();
  await until('moved', async () => (await box('.shell')).left < 60);
  await press(page, 'Close chat'); await until('small', async () => (await box('.shell')).right < 140);
  await page.goto('http://notes.test/editor'); await until('same place', async () => (await box('.shell')).right < 140);
  await ui(page, root => root.querySelector('.hit').click()); await page.waitForTimeout(700);
  const open = await box('.shell'); assert.ok(open.left >= 0 && open.top >= 0 && open.bottom <= 800, JSON.stringify(open));
});

group = 'b';
await test('the site is copied to local files and searched natively', async () => {
  await fresh(); await page.goto('http://shop.test/board'); await until('ready', () => text(page)); await page.waitForSelector('.item');
  play({ tool: 'read', args: { what: 'layout' } },
    ({ last }) => { assert.match(last, /nav\.side 8,\d+ 200x200/); return { tool: 'clone_site', args: {} }; },
    ({ last }) => { assert.match(last, /1 of them original sources/); return { tool: 'shell', args: { command: "grep -rnoE '/api/[a-z]+' /site --include='*.js' | sort -u; find /site -name '*.woff2'; cat /site/_sources/src/board.ts | head -1; grep -c s3cret /site/board.html" } }; },
    ({ last }) => { assert.match(last, /\/site\/bundle\.js:1:\/api\/items\n\/site\/x\.woff2\n\/\/ Draws the board\n0$/); return { tool: 'write_file', args: { path: '/site/board.css', content: 'x' } }; },
    ({ last }) => { assert.match(last, /is a copy/); return { text: 'Studied.' }; });
  await say(page, 'study this site');
  await has(page, 'Studied.', 20000);
  assert.ok(await ui(page, root => ![...root.querySelectorAll('button')].some(item => item.title === 'This site')), 'a menu without a change'); await press(page, 'More options'); await page.waitForTimeout(500); await press(page, 'Kept from this site'); await has(page, 'Copy of the site’s code'); await press(page, 'Back to chat');
});

const board = { path: '/mods/shop-board/main.js', content: `mod.patch(window, 'fetch', original => async (...args) => { const reply = await original(...args); const list = await reply.json(); return new Response(JSON.stringify(list.filter(item => item.price > 2))); });
  await mod.ready;
  const count = mod.el('b', { id: 'count', onclick: () => { mod.store.set('hits', mod.store.get('hits', 0) + 1); count.textContent = 'hits ' + mod.store.get('hits'); } }, 'none');
  mod.place('prepend', '.top', count);
  mod.on('.item', item => { item.dataset.big = 'yes'; });` };
await test('own code changes layout and behaviour on a strict site, after one switch and one approval', async () => {
  await fresh(); await page.goto('http://shop.test/board'); await until('ready', () => text(page));
  play({ tool: 'write_file', args: { path: '/mods/shop-board/style.css', content: '#app{display:grid;grid-template-columns:1fr 200px} .top{grid-column:1/3} .side{order:2}' } },
    { tool: 'write_file', args: board }, { tool: 'write_file', args: { path: '/mods/shop-board/functions/findItems.js', content: "// Finds items by title.\n// @param q text in the title\nconst list = await (await fetch('/api/items')).json();\nreturn list.filter(item => item.title.toLowerCase().includes(args.q));" } },
    { tool: 'customize', args: { action: 'apply', name: 'Shop board' } },
    ({ last, request }) => { assert.match(last, /runs without errors/); assert.ok(request.tools.some(tool => tool.function.name === 'page_findItems')); return { tool: 'page_findItems', args: { q: 'milk' } }; },
    ({ last }) => { assert.match(last, /Returned: \[\{"title":"Milk","price":3\},\{"title":"Oat milk","price":4\}\]/); return { text: 'New board.' }; });
  await say(page, 'rebuild the board');
  await has(page, 'Turn on custom code?', 20000);
  const opened = app.context.waitForEvent('page');
  await press(page, 'Allow');
  const settings = await opened;
  await until('settings page', () => settings.url().startsWith('chrome://extensions/?id='));
  await app.allowCode(true);
  await page.bringToFront();
  await has(page, 'Add code to shop.test: Shop board?', 20000);
  assert.ok(settings.isClosed());
  if (shots) await page.screenshot({ path: `${shots}/code.png` });
  await press(page, 'Allow');
  await has(page, 'New board.', 20000);
  await page.reload();
  // From the first request on: the site's own code never saw the original fetch.
  await until('filtered', () => page.evaluate(() => [...document.querySelectorAll('.item')].map(item => item.textContent + item.dataset.big).join() === 'Milk 3yes,Oat milk 4yes'));
  await page.click('#count'); await page.reload(); await page.waitForSelector('#count'); await page.click('#count');
  assert.equal(await page.textContent('#count'), 'hits 2');
  // The site throws our element away: it comes back.
  await page.evaluate(() => document.querySelector('.top').replaceChildren('Board'));
  await page.waitForSelector('#count');
  const [side, list] = await page.evaluate(() => ['.side', '.list'].map(name => document.querySelector(name).getBoundingClientRect().left));
  assert.ok(side > list);
  assert.deepEqual(await page.evaluate(() => anybot.findItems({ q: 'oat' })), [{ title: 'Oat milk', price: 4 }]);
  if (shots) await page.screenshot({ path: `${shots}/board.png` });
});

await test('changing only the look of approved code does not ask again', async () => {
  await page.evaluate(() => { window.old = 1; });
  play({ tool: 'write_file', args: { path: '/mods/shop-board/style.css', content: '#app{display:grid;grid-template-columns:1fr 210px} .top{grid-column:1/3} .side{order:2}' } },
    { tool: 'customize', args: { action: 'apply', name: 'Shop board' } }, ({ last }) => { assert.match(last, /Saved and applied/); return act({ press: 'Control+r' }); },
    ({ last }) => { assert.match(last, /reloaded the page/); return { text: 'Wider.' }; });
  await say(page, 'a bit wider'); await has(page, 'Wider.');
  assert.equal(await page.evaluate(() => window.old), undefined);
});

await test('one button shows the original site and brings all changes back', async () => {
  const look = () => page.evaluate(() => [getComputedStyle(document.querySelector('#app')).display, !!document.querySelector('#count'), !!window.anybot?.findItems].join());
  assert.equal(await look(), 'grid,true,true');
  await press(page, 'Show original site');
  await until('original', async () => await look() === 'block,false,false');
  if (shots) await page.screenshot({ path: `${shots}/original.png` });
  await page.reload(); await page.waitForSelector('.item');
  assert.equal(await page.locator('.item').count(), 3); assert.equal(await look(), 'block,false,false');
  await press(page, 'This site'); await until('off', () => ui(page, root => root.querySelector('.site [role=switch]').checked === false));
  await ui(page, root => root.querySelector('.site input[role=switch]').click());
  await until('changed again', async () => await look() === 'grid,true,true');
  if (shots) await page.screenshot({ path: `${shots}/switch.png` });
  await press(page, 'Back to chat'); await page.reload(); await page.waitForSelector('#count');
});

await test('code runs once on request, errors reach the agent, and requests can be watched', async () => {
  play({ tool: 'run_code', args: { code: "console.log; return { items: document.querySelectorAll('.item').length, el: document.querySelector('.top'), own: typeof draw };", purpose: 'Counts items' } },
    ({ last }) => { assert.match(last, /"items":2,"el":"<header/); assert.match(last, /"own":"function"/); return { tool: 'edit_file', args: { path: '/mods/shop-board/main.js', old: 'await mod.ready;', new: 'await mod.ready; missing();' } }; },
    { tool: 'customize', args: { action: 'apply', name: 'Shop board' } },
    ({ last }) => { assert.match(last, /missing is not defined/); return { tool: 'network', args: { action: 'list' } }; },
    act({ navigate: '/board?again' }),
    { tool: 'network', args: { action: 'list', find: '/api/' } },
    ({ last }) => { assert.match(last, /GET http:\/\/shop\.test\/api\/items\?token=\[hidden\] 200 application\/json/); return { tool: 'network', args: { action: 'reply', id: Number(/^\d+/m.exec(last)[0]) } }; },
    ({ last }) => { assert.match(last, /"Bread"/); return { text: 'Found out.' }; });
  await say(page, 'look closer');
  await has(page, 'Run code on shop.test?', 20000);
  await press(page, 'Allow all in this task');
  await has(page, 'Found out.', 25000);
});

await test('components in TypeScript with a library are compiled here and run on a strict site', async () => {
  await fresh(); await page.goto('http://shop.test/board'); await until('ready', () => text(page));
  const file = (path, content) => ({ tool: 'write_file', args: { path: `/mods/panel/${path}`, content } });
  const main = `/** @jsxImportSource tiny-ui */
import { Panel } from './ui/Panel'; import { mode } from 'tiny-core'; import 'tiny-ui/theme.css'; import './panel.css';
export default async (mod: any) => { await mod.ready; mod.place('append', 'body', <Panel title={'Items ' + mode} />); };`;
  play(file('main.tsx', main), file('panel.css', '.panel{margin-top:7px}'),
    file('ui/Panel.tsx', "/** @jsxImportSource tiny-ui */\ninterface Props { title: string }\nexport const Panel = ({ title }: Props) => <section class=\"panel tiny\" onClick={(e: Event) => { (e.currentTarget as HTMLElement).dataset.hit = 'yes'; }}><b>{title}</b>"),
    { tool: 'customize', args: { action: 'apply', name: 'Panel' } },
    ({ last }) => { assert.match(last, /\/mods\/panel\/ui\/Panel\.tsx:3:/); return { tool: 'edit_file', args: { path: '/mods/panel/ui/Panel.tsx', old: '</b>', new: '</b></section>;' } }; },
    { tool: 'customize', args: { action: 'apply', name: 'Panel' } },
    ({ last }) => { assert.match(last, /runs without errors.*tiny-core@1\.0\.0, tiny-ui@1\.2\.0/); return { text: 'Panel is up.' }; });
  await say(page, 'add a panel');
  await has(page, 'Download 2 libraries for Panel?', 20000);
  assert.equal(downloads.length, 0);
  await press(page, 'Allow');
  await has(page, 'Add code to shop.test: Panel?', 20000); await has(page, '// ui/Panel.tsx'); await has(page, '"tiny-ui": "1.2.0"');
  await press(page, 'Allow'); await has(page, 'Panel is up.', 20000);
  const seen = () => page.evaluate(() => { const el = document.querySelector('.panel'); el?.click(); return el && [el.textContent, el.dataset.hit, getComputedStyle(el).color, getComputedStyle(el).marginTop].join('|'); });
  await until('panel', async () => await seen() === 'Items production|yes|rgb(1, 2, 200)|7px');
  await page.reload(); await until('panel after reload', async () => await seen() === 'Items production|yes|rgb(1, 2, 200)|7px');
  // The second build asks only about the changed line and downloads nothing.
  const before = downloads.length;
  play({ tool: 'edit_file', args: { path: '/mods/panel/main.tsx', old: "'Items '", new: "'Goods '" } }, { tool: 'customize', args: { action: 'apply', name: 'Panel' } }, { text: 'Renamed.' });
  await say(page, 'call it goods'); await has(page, 'Change your code on shop.test: Panel?', 20000); await has(page, "+ export default async (mod: any)");
  assert.ok(!(await ui(page, root => root.querySelector('aside').textContent)).includes('ui/Panel.tsx'));
  await press(page, 'Allow'); await has(page, 'Renamed.', 20000);
  await until('renamed', async () => (await seen()).startsWith('Goods'));
  assert.equal(downloads.length, before);
  play({ tool: 'edit_file', args: { path: '/mods/panel/main.tsx', old: 'await mod.ready;', new: "await mod.ready; setTimeout(() => { throw new Error('broke later'); }, 50);" } }, { tool: 'customize', args: { action: 'apply', name: 'Panel' } },
    ({ last }) => { assert.match(last, /reported errors:\nbroke later/); return { text: 'Noticed.' }; });
  await say(page, 'break it'); await has(page, 'setTimeout(() => {'); await until('approval', () => ui(page, root => !!root.querySelector('aside'))); await press(page, 'Allow'); await has(page, 'Noticed.', 20000);
  await press(page, 'This site'); await has(page, 'Runs code with tiny-core, tiny-ui');
  await ui(page, root => [...root.querySelectorAll('.site .item')].find(item => item.textContent.startsWith('Panel')).querySelector('button').click());
  await until('deleted', () => page.evaluate(() => !document.querySelector('.panel'))); await press(page, 'Back to chat');
});

await test('switching a change off removes its code from the open page, and code can be declined', async () => {
  await page.goto('http://shop.test/board'); await until('ready', () => text(page));
  play({ tool: 'customize', args: { action: 'save', name: 'Shop board', js: "await mod.ready; mod.place('prepend', '.top', mod.el('i', { id: 'plain' }, 'x')); mod.patch(window, 'draw', () => 'mine');" } }, { text: 'Simpler.' });
  await say(page, 'simplify it'); await has(page, 'Change your code on shop.test: Shop board?'); await has(page, "+ await mod.ready; mod.place('prepend', '.top', mod.el('i'"); await press(page, 'Allow'); await has(page, 'Simpler.');
  await page.waitForSelector('#plain');
  await press(page, 'This site'); await ui(page, root => [...root.querySelectorAll('.site label')].find(item => item.textContent.startsWith('Shop board')).querySelector('input').click());
  await until('gone', () => page.evaluate(() => !document.querySelector('#plain') && window.draw !== 'mine' && Object.keys(anybot).length === 0));
  await page.reload(); await page.waitForSelector('.item'); assert.equal(await page.locator('#plain').count(), 0);
  play({ tool: 'run_code', args: { code: 'window.ran = 1; return 1', purpose: 'Tries something' } }, ({ last }) => { assert.match(last, /declined/); return { text: 'Not done.' }; });
  await say(page, 'try'); await has(page, 'Run code on shop.test?'); await press(page, 'Not now'); await has(page, 'Not done.');
  assert.equal(await page.evaluate(() => window.ran), undefined);
});

await test('a new design is built from components, driven like a person, and sent back until the reviewer is content', async () => {
  await fresh(); await page.goto('http://shop.test/board'); await until('ready', () => text(page)); await page.bringToFront();
  const main = `import { useState } from 'react';
import { mount, fonts, useSite, text, Bar, Grow, List, Input, Button, Window, Graph, Empty } from '@anybot/kit';
import css from './app.css?inline';
function App({ mod }: { mod: any }) {
  const items = useSite(() => [...document.querySelectorAll('.item')].map(el => ({ el, title: text(el) })));
  const [find, setFind] = useState(''), [graph, show] = useState(false), [open, setOpen] = useState('');
  const seen = items.filter(item => item.title.toLowerCase().includes(find.toLowerCase()));
  return <><Bar><Grow><Input icon="search" placeholder="Find goods" value={find} onChange={event => setFind(event.target.value)}/></Grow><Button icon="graph" onClick={() => show(!graph)}>Pairs</Button></Bar>
    <List label="Goods" items={seen} id={item => item.title} selected={open} row={item => ({ title: item.title, note: 'In stock' })} onOpen={item => setOpen(item.title)} empty={<Empty title="No such goods"/>}/>
    {open && <p className="open">Opened {open}</p>}
    {graph && <Window mod={mod} id="pairs" title="Pairs" start={{ x: 60, y: 90, width: 300, height: 240 }} onClose={() => show(false)}><Graph label="Goods bought together" nodes={items.map(item => ({ id: item.title, label: item.title }))} links={items.slice(1).map(item => ({ source: items[0].title, target: item.title }))} onOpen={setOpen}/></Window>}</>;
}
export default (mod: any) => mount(mod, <App mod={mod}/>, { theme: { base: '#10201b', accent: '#ffb454', font: fonts.humanist, radius: 3 }, css, over: 'page' });`;
  const file = (path, content) => ({ tool: 'write_file', args: { path: `/mods/ledger/${path}`, content } }), apply = { tool: 'customize', args: { action: 'apply', name: 'Ledger' } };
  const flows = [{ name: 'find goods', steps: [{ set: 'Find goods', to: 'oat' }], expect: ['Oat milk 4'], absent: ['Bread 2'] }, { name: 'nothing found', steps: [{ set: 'Find goods', to: 'zzz' }], expect: ['No such goods'] },
    { name: 'move the graph', steps: [{ set: 'Find goods', to: '' }, { click: 'Pairs' }, { drag: '.k-window header', to: '+150,+60' }, { hover: '.k-graph' }], expect: ['Pairs'] }];
  const review = more => ({ tool: 'review', args: { name: 'Ledger', flows: [...flows, ...more], narrow: true } });
  const judged = [], used = [];
  let i = 0;
  const steps = [
    { tool: 'shell', args: { command: 'ls /skills /kit; grep -c Window /kit/README.md' } },
    ({ last }) => { assert.match(last, /ui-direction\.md/); assert.match(last, /graph\.tsx/); return { tool: 'write_file', args: { path: '/kit/index.tsx', content: 'x' } }; },
    ({ last }) => { assert.match(last, /come with Perch/); return file('main.tsx', main); }, file('app.css', '.open{padding:14px;color:var(--accent-text)}'), apply,
    ({ last }) => { assert.match(last, /design job without a direction/); return file('brief.md', 'For: a buyer\nApproach: components\nSignature: none'); },
    file('style.css', Array.from({ length: 30 }, (_, n) => `.x${n}{color:red!important}`).join('')), apply,
    ({ last }) => { assert.match(last, /repaints the site’s own elements with 30/); return file('style.css', '.top{min-height:60px}'); }, apply,
    ({ last }) => { assert.match(last, /Saved and applied[^]*react-dom@19[^]*Now test it with review/, last); return { text: 'Premature, all done.' }; },
    ({ last }) => { assert.match(last, /Automatic check[^]*has not been reviewed/); return review([{ name: 'checkout', steps: [{ click: 'Check out' }] }, { name: 'covered', steps: [{ hover: '300,300' }], expect: ['Menu'] }]); },
    ({ request, text: flat }) => { const last = flat(request.messages.findLast(item => item.role === 'tool')); used.push(last); assert.match(last, /^NEEDS WORK[^]*Passed: find goods[^]*Passed: nothing found[^]*Passed: move the graph[^]*FAILED: checkout[^]*FAILED: covered[^]*"Menu" did not appear/, last); return { tool: 'edit_file', args: { path: '/mods/ledger/main.tsx', old: "note: 'In stock'", new: "meta: 'In stock'" } }; }, apply,
    review([]), ({ request, text: flat }) => { const last = flat(request.messages.findLast(item => item.role === 'tool')); used.push(last); assert.match(last, /^PASSED/, last); return { text: 'Your ledger is ready.' }; },
  ];
  model(input => {
    if (/demanding product designer/.test(JSON.stringify(input.request.messages[0]))) {
      judged.push(input); assert.ok(!input.request.tools?.length);
      return { text: judged.length === 1 ? 'VERDICT: REVISE\nSEEN: a list.\n1. The note repeats on every row. Move it to the side.' : 'VERDICT: SHIP\nSEEN: a tidy ledger.' };
    }
    const step = steps[Math.min(i++, steps.length - 1)]; return typeof step === 'function' ? step(input) : step;
  });
  await say(page, 'make the board a calm ledger'); await press(page, 'Allow'); await until('code approval', () => ui(page, root => /Add code to shop.test: Ledger/.test(root.querySelector('aside')?.textContent)), 20000); await press(page, 'Allow all in this task');
  await has(page, 'Your ledger is ready.', 60000); await idle(page);
  assert.ok(!(await text(page)).includes('Premature')); await has(page, 'needs work'); await has(page, 'passed');
  const asked = JSON.stringify(judged[0].request.messages);
  assert.match(asked, /make the board a calm ledger/); assert.match(asked, /For: a buyer/); assert.ok((asked.match(/data:image\/jpeg/g) ?? []).length >= 4);
  assert.match(JSON.stringify(judged[1].request.messages), /The note repeats on every row/);
  if (shots) { const { writeFileSync } = await import('node:fs'); [...asked.matchAll(/data:image\/jpeg;base64,([\w+/=]+)/g)].forEach((found, n) => writeFileSync(`${shots}/review-${n}.jpg`, Buffer.from(found[1], 'base64'))); console.log(used.join('\n=====\n')); await page.screenshot({ path: `${shots}/ledger.png` }); }
  assert.equal(await page.evaluate(() => localStorage.getItem('anybot:Ledger:window:pairs')), null, 'the test drive leaves no traces');
  await page.reload(); await until('ledger', () => page.evaluate(() => document.querySelector('[data-anybot-ui]')?.shadowRoot.querySelectorAll('.k-row').length > 1));
  await press(page, 'This site'); await ui(page, root => [...root.querySelectorAll('.site .item')].find(item => item.textContent.startsWith('Ledger')).querySelector('button').click());
  await until('gone', () => page.evaluate(() => !document.querySelector('[data-anybot-ui]'))); await press(page, 'Back to chat');
});

await test('a design takes one call to start, one to write and test, and its guides are sent once', async () => {
  await fresh(); await page.goto('http://shop.test/board'); await until('ready', () => text(page)); await page.waitForSelector('.item');
  const path = name => `/mods/quick-board/${name}`, whole = request => JSON.stringify(request.messages), count = (request, part) => whole(request).split(part).length - 1;
  const code = word => `import { mount } from '@anybot/kit';\nexport default mod => mount(mod, <p>${word}</p>, { theme: { base: '#ffffff', accent: '#005544' }, over: 'page' });`;
  const review = { tool: 'review', args: { name: 'Quick board', flows: [{ name: 'see it', steps: [{ wait: 'Hello' }], expect: ['Hello'] }] } };
  let turns = 0, i = 0;
  const steps = [{ tool: 'start_design', args: { name: 'Quick board' } },
    ({ request }) => { const all = whole(request); for (const part of [/Finding a design direction/, /type RowProps/, /IconName: search/, /Saved on this site: /, /is new; its files go to \/mods\/quick-board/, /nav\.side/, /data:image\/jpeg/]) assert.match(all, part);
      return { tool: 'write_file', args: { files: [{ path: path('brief.md'), content: 'For: a buyer' }, { path: path('main.tsx'), content: code('Broken').replace('</p>', '') }], apply: 'Quick board' }, also: [review] }; },
    ({ request, text: flat }) => { const [a, b] = request.messages.slice(-2).map(flat); assert.match(a, /Wrote [^]*could not be applied: [^]*main\.tsx:2/); assert.match(b, /Not reviewed/);
      return { tool: 'write_file', args: { files: [{ path: path('main.tsx'), content: code('Hello') }], apply: 'Quick board' }, also: [review] }; },
    ({ request }) => { const all = whole(request); assert.match(all, /Saved and applied/); assert.match(all, /PASSED/); return { text: 'Quick and done.' }; },
    { tool: 'start_design', args: { name: 'Quick board' } },
    ({ request }) => { assert.equal(count(request, 'Finding a design direction'), 1); assert.equal(count(request, 'type RowProps'), 1); assert.match(whole(request), /The files of [^]*<p>Hello<\/p>/);
      return { tool: 'edit_file', args: { edits: [{ path: path('main.tsx'), old: 'Hello', new: 'Bye' }, { path: path('brief.md'), old: 'nowhere', new: 'x' }] } }; },
    ({ last }) => { assert.match(last, /Nothing was changed. This occurs 0 times in \/mods\/quick-board\/brief\.md/); return { text: 'Left as it was.' }; }];
  model(input => { if (/demanding product designer/.test(JSON.stringify(input.request.messages[0]))) return { text: 'VERDICT: SHIP' }; turns++; const step = steps[Math.min(i++, steps.length - 1)]; return typeof step === 'function' ? step(input) : step; });
  await say(page, 'make it quick'); await until('code approval', () => ui(page, root => /Quick board/.test(root.querySelector('aside')?.textContent)), 20000); await press(page, 'Allow all in this task');
  await has(page, 'Quick and done.', 40000); await idle(page); assert.equal(turns, 4);
  await say(page, 'and now?'); await has(page, 'Left as it was.', 20000); await idle(page);
  play({ tool: 'customize', args: { action: 'remove', name: 'Quick board' } }, { text: 'All gone.' }); await say(page, 'remove it'); await has(page, 'All gone.'); await idle(page);
});

await test('a page becomes a note whose links are followed in place, each adding its links to a graph', async () => {
  await fresh(); await page.goto('http://shop.test/story'); await until('ready', () => text(page));
  const main = `import { mount, useTrail, Markdown, Graph } from '@anybot/kit';
function App() { const trail = useTrail(); return <div style={{ display: 'flex', height: '100%' }}><div style={{ flex: 1 }}>{trail.error}{trail.back && <button onClick={trail.back}>Go back</button>}<Markdown text={trail.page?.markdown ?? ''} onLink={trail.open}/></div><Graph nodes={trail.nodes} links={trail.links} selected={trail.at} onOpen={trail.open} label="Links"/></div>; }
export default mod => mount(mod, <App/>, { theme: { base: '#1e1e1e', accent: '#7fd1ae' }, over: 'page' });`;
  let i = 0; const steps = [() => ({ tool: 'write_file', args: { files: [{ path: '/mods/note/brief.md', content: 'For: a reader' }, { path: '/mods/note/main.tsx', content: main }, { path: '/mods/note/mod.json', content: '{"path":"/story"}' }], apply: 'Note' }, also: [{ tool: 'review', args: { name: 'Note', flows: [{ name: 'follow', steps: [{ click: 'the mail' }, { wait: 'Go back' }], expect: ['Go back'] }] } }] }),
    ({ request }) => { const all = JSON.stringify(request.messages); assert.match(all, /Passed: follow/); return { text: 'Read on.' }; }];
  model(input => /demanding product designer/.test(JSON.stringify(input.request.messages[0])) ? { text: 'VERDICT: SHIP' } : steps[Math.min(i++, 1)](input));
  await say(page, 'make it a note'); await until('approval', () => ui(page, root => /Note/.test(root.querySelector('aside')?.textContent)), 20000); await press(page, 'Allow all in this task'); await has(page, 'Read on.', 40000); await idle(page);
  const see = () => page.evaluate(() => { const root = document.querySelector('[data-anybot-ui]')?.shadowRoot; return root && { md: root.querySelector('.k-md')?.innerHTML ?? '', nodes: [...root.querySelectorAll('.k-graph li')].map(el => el.textContent) }; });
  await until('the note', async () => /<h1>Oats<\/h1>.*<strong>good<\/strong>.*<li>One.*<th>Kind<\/th>/.test((await see())?.md));
  assert.deepEqual((await see()).nodes, ['Oats', 'the mail']);
  await page.evaluate(() => document.querySelector('[data-anybot-ui]').shadowRoot.querySelector('.k-md a').click());
  await until('the next page', async () => !/Oats/.test((await see()).md) && (await see()).nodes.length >= 2); assert.match(page.url(), /\/story$/);
  play({ tool: 'customize', args: { action: 'remove', name: 'Note' } }, { text: 'All gone.' }); await say(page, 'remove it'); await has(page, 'All gone.'); await idle(page);
});

await test('the review finds what a person would see at once, and hidden layers can be inspected', async () => {
  await fresh(); await page.goto('http://shop.test/faulty'); await until('ready', () => text(page));
  const tool = (request, flat) => flat(request.messages.findLast(item => item.role === 'tool'));
  let i = 0;
  const steps = [{ tool: 'inspect', args: { target: '.tools' } }, ({ last }) => { assert.match(last, /::after \(a layer of its own[^]*background-color: rgb\(255, 255, 255\)/, last); return { tool: 'customize', args: { action: 'save', name: 'Tint', path: '/faulty', css: 'button{color:red}' } }; },
    { tool: 'review', args: { name: 'Tint', flows: [{ name: 'press', steps: [{ click: 'Archive all' }] }] } },
    ({ request, text: flat }) => { const last = tool(request, flat); assert.match(last, /light patch on a dark page: div\.tools::after/, last); assert.match(last, /can hardly be seen[^]*"Hardly there"/, last); assert.match(last, /div\.box covers 2 controls/, last); return { text: 'Three faults.' }; }];
  model(input => { if (/demanding product designer/.test(JSON.stringify(input.request.messages[0]))) return { text: 'VERDICT: SHIP' }; const step = steps[Math.min(i++, steps.length - 1)]; return typeof step === 'function' ? step(input) : step; });
  await say(page, 'check it'); await has(page, 'Three faults.', 25000); await idle(page);
  play({ tool: 'customize', args: { action: 'remove', name: 'Tint' } }, { text: 'Clean again.' }); await say(page, 'undo'); await has(page, 'Clean again.'); await idle(page);
});

group = 'c';
await test('a task survives the browser killing the background', async () => {
  await fresh(); await page.goto('http://shop.test/'); await until('ready', () => text(page));
  let killed = false;
  model(async ({ role, last }) => {
    if (role === 'user') return act({ click: 'Mail' });
    if (!killed) { killed = true; const { targetInfos } = await app.root.send('Target.getTargets');
      await app.root.send('Target.closeTarget', { targetId: targetInfos.find(item => item.type === 'service_worker' && item.url.includes(app.id)).targetId }); return { text: 'lost' }; }
    assert.match(last, /Inbox/); return { text: 'You are in the inbox.' };
  });
  await say(page, 'open my mail');
  await has(page, 'You are in the inbox.', 40000);
  assert.ok(killed);
});

await test('stop works, and the user can steer a running task', async () => {
  let release;
  play(() => new Promise(done => { release = () => done(act({ scroll: 'down' })); }), ({ request, text: flat }) => {
    assert.ok(request.messages.some(message => /actually go up/.test(flat(message)))); return { text: 'Going up.' }; });
  await say(page, 'go down');
  await until('request', () => release);
  await say(page, 'actually go up');
  release();
  await has(page, 'Going up.');
  await idle(page);
  play(() => new Promise(() => {}));
  await say(page, 'wait forever');
  await press(page, 'Stop');
  await has(page, 'Stopped.');
});

await test('a page that wakes a sleeping background gets a working chat', async () => {
  await fresh();
  play({ text: 'Before sleep.' }); await say(page, 'hello'); await has(page, 'Before sleep.'); await idle(page);
  await page.waitForTimeout(400);
  for (const path of ['', 'mail', 'app']) {
    await page.goto('about:blank'); await app.kill();
    await page.goto(`http://shop.test/${path}`);
    await has(page, 'Before sleep.');
  }
  play({ text: 'Awake again.' }); await say(page, 'still there?'); await has(page, 'Awake again.'); await idle(page);
  { const found = await app.errors(); assert.ok(!found.length, found.join(' ## ')); }
});

await test('Chrome lists no errors for the extension', async () => {
  // Back/forward cache and closing tabs mid-connection are what usually leaves errors behind.
  await page.goto('http://shop.test/'); await until('chat', () => text(page));
  await page.evaluate(() => { window.kept = true; });
  await page.goto('http://shop.test/mail'); await until('chat', () => text(page));
  play({ text: 'Said on the second page.' }); await say(page, 'second page'); await has(page, 'Said on the second page.'); await idle(page);
  await page.goBack({ waitUntil: 'commit' });
  assert.equal(await page.evaluate(() => window.kept), true, 'the page came back from the cache');
  // The page that comes back shows what was said since.
  await has(page, 'Said on the second page.'); await page.goForward({ waitUntil: 'commit' });
  const other = await app.context.newPage(); await other.goto('http://shop.test/'); await other.close();
  await page.bringToFront(); await page.waitForTimeout(500);
  { const found = await app.errors(); assert.ok(!found.length, found.join(' ## ')); }
});

await test('a site owner can embed the agent, and it survives navigation there', async () => {
  // Without the extension, as a visitor would have it.
  await app.root.send('Extensions.uninstall', { id: app.id });
  page = await app.context.newPage();
  await page.goto('http://owner.test/');
  await until('bar', () => ui(page, root => root.querySelector('.hit')?.title === 'Ask Helper'));
  await page.waitForTimeout(200);
  await ui(page, root => root.querySelector('.hit').click());
  await press(page, 'Allow');
  model(({ role, last, request, text: flat }) => {
    assert.match(flat(request.messages[0]), /Sells widgets/);
    if (role === 'user') return act({ click: 'See pricing' });
    return /Pro costs 12/.test(last) ? { text: 'Pro is 12 a month.' } : { tool: 'read', args: { what: 'text' } };
  });
  await say(page, 'what does pro cost?');
  await has(page, 'Pro is 12 a month.', 20000);
  assert.equal(new URL(page.url()).pathname, '/pricing');
});

await app.close();
console.log(`${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
