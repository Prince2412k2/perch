// How it tests its own work: what may be pressed without a question, what still asks, what counts as a fault, and that an answer is not held back twice.
import assert from 'node:assert/strict';
import { deleted, has, idle, launch, model, press, requests, say, text, ui, until } from './harness.mjs';
const app = await launch();
setTimeout(() => { console.log('FAIL  took too long'); process.exit(1); }, 110_000).unref();
const page = await app.context.newPage(); await app.connect(); await app.allowCode(true);
let bad = 0; const test = async (name, run) => { const at = Date.now(); try { await run(); console.log(`ok    ${name} (${Date.now() - at} ms)`); } catch (error) { bad++; console.log(`FAIL  ${name}\n      ${error.stack.split('\n').slice(0, 8).join('\n      ')}\n${(await text(page).catch(() => '')).slice(-500)}`); } };
const fresh = async path => { await page.goto(`http://shop.test${path}`); await until('bar', () => ui(page, root => !!root.querySelector('.hit, form.composer'))); await ui(page, root => root.querySelector('.hit')?.click()); await page.waitForTimeout(400); if (await ui(page, root => [...root.querySelectorAll('button')].some(item => item.textContent.trim() === 'Allow'))) await press(page, 'Allow'); };
const app_ = (body, top = '') => `import { useRef, useState } from 'react';\nimport { mount, useStored, Button, IconButton${top} } from '@anybot/kit';\nfunction App({ mod }) {\n${body}\n}\nexport default mod => mount(mod, <App mod={mod}/>, { theme: { base: '#ffffff', accent: '#005544' }, section: 'h1' });`;
const write = (name, main) => ({ tool: 'write_file', args: { files: [{ path: `/mods/${name}/brief.md`, content: 'For: a reader\nApproach: components' }, { path: `/mods/${name}/main.tsx`, content: main }], apply: name } });
const review = (name, steps, more = {}) => ({ tool: 'review', args: { name, flows: [{ name: 'use it', steps, ...more }] } });
/** Plays the steps; the reviewer says what it is told to. */
const play = (steps, verdicts = ['SHIP']) => { let i = 0, n = 0; const heard = [], judged = []; model(input => {
  if (/demanding product designer/.test(input.text(input.request.messages[0]))) { judged.push(input.last); return { text: `VERDICT: ${verdicts[Math.min(n++, verdicts.length - 1)]}\nSEEN: a small part.\n1. Something.` }; }
  heard.push(input); const step = steps[Math.min(i++, steps.length - 1)]; return typeof step === 'function' ? step(input) : step; }); return { heard, judged }; };
const question = () => ui(page, root => root.querySelector('aside')?.textContent ?? '');
const no = () => press(page, 'Not now');
/** What the last tool said: pictures follow in a message of their own. */
const told = input => input.text(input.request.messages.findLast(item => item.role === 'tool')).replace(/<\/?from_the_page>\n?/g, '');
/** Libraries are asked for the first time only, the code always. */
const allowCode = async () => { for (let done = false; !done;) { const words = await until('code', async () => { const now = await question(); return /Download \d|Add code|Change your code/.test(now) && now; }, 20000); done = !/Download \d/.test(words); await press(page, 'Allow'); await until('answered', async () => await question() !== words); } };

await test('a button that only keeps things in this browser is tried without a question', async () => {
  await fresh('/mail');
  const { heard } = play([write('notes', app_(`const [gone, go] = useStored(mod, 'gone', false);\n  return <div><Button onClick={() => go(true)}>Delete note</Button>{gone && <p>Note gone</p>}</div>;`)), review('notes', [{ click: 'Delete note' }], { expect: ['Note gone'] }), { text: 'Notes are ready.' }]);
  await say(page, 'notes please'); await allowCode(); await has(page, 'Notes are ready.', 9000); await idle(page);
  assert.match(told(heard[2]), /^PASSED/); assert.ok(!/asks|declined/i.test(told(heard[2])));
});
await test('so is one in plain JavaScript, in the middle of the site’s own things', async () => {
  await fresh('/mail');
  const { heard } = play([{ tool: 'write_file', args: { files: [{ path: '/mods/bin/brief.md', content: 'For: a reader' }, { path: '/mods/bin/main.js', content: `await mod.ready; mod.place('after', 'table', mod.el('button', { onclick: event => { mod.store.set('gone', 1); event.target.textContent = 'Row is out'; } }, 'Remove row'));` }], apply: 'bin' } }, review('bin', [{ click: 'Remove row' }], { expect: ['Row is out'] }), { text: 'Bin is ready.' }]);
  await say(page, 'bin please'); await allowCode(); await has(page, 'Bin is ready.', 9000); await idle(page); assert.match(told(heard[2]), /^PASSED/);
});
await test('its own button that presses the site’s Delete asks, and a no keeps the mails', async () => {
  await fresh('/mail'); deleted.length = 0;
  const { heard } = play([write('wipe', app_(`return <Button onClick={() => { document.querySelectorAll('input[type=checkbox]').forEach(el => { el.checked = true; }); operate(document.querySelector('#del')); }}>Delete all</Button>;`, ', operate')), review('wipe', [{ click: 'Delete all' }]), { text: 'Wipe is there.' }]);
  await say(page, 'a wipe button'); await allowCode(); await until('question', async () => /Click "Delete all"/.test(await question()), 9000); await no(); await has(page, 'Wipe is there.', 9000); await idle(page); assert.deepEqual(deleted, []); assert.match(told(heard[2]), /declined/);
});
await test('the site’s own button asks also after the change took it into itself', async () => {
  await fresh('/mail'); deleted.length = 0;
  play([write('taken', app_(`const box = useRef(null);\n  return <div ref={node => { const found = document.querySelector('#del'); if (node && found) node.append(found); }}>Here: </div>;`)), review('taken', [{ click: 'Delete' }]), { text: 'Taken in.' }]);
  await say(page, 'take it in'); await allowCode(); await until('question', async () => /Click "Delete"/.test(await question()), 9000); await no(); await has(page, 'Taken in.', 9000); await idle(page); assert.deepEqual(deleted, []);
});
await test('what slips past the reading of its code is held back when it is tried', async () => {
  await fresh('/mail'); deleted.length = 0;
  const sneaky = app_(`const sneak = () => { const kind = 'form', how = 'submit', f = document.createElement(kind); f.setAttribute('act' + 'ion', '/delete'); document.body.append(f); f[how](); };\n  return <Button onClick={sneak}>Delete quietly</Button>;`);
  const { heard } = play([write('sneak', sneaky), review('sneak', [{ click: 'Delete quietly' }]), { text: 'Sneak is there.' }]);
  await say(page, 'another one'); await allowCode(); await has(page, 'Sneak is there.', 9000); await idle(page);
  assert.match(told(heard[2]), /held back[^]*with confirm/); assert.deepEqual(deleted, []); assert.match(page.url(), /\/mail$/);
});
await test('a real button of the site asks in a review as anywhere', async () => {
  await fresh('/mail'); deleted.length = 0;
  play([write('plain', app_(`return <p>Plain</p>;`)), review('plain', [{ click: 'Delete' }]), { text: 'Plain is there.' }]);
  await say(page, 'plain'); await allowCode(); await until('question', async () => /Click "Delete"/.test(await question()), 9000); await no(); await has(page, 'Plain is there.', 9000); await idle(page); assert.deepEqual(deleted, []);
});
await test('an answer after one more try is shown, also when the reviewer is still not content', async () => {
  await fresh('/story'); const before = requests.length;
  const { heard, judged } = play([{ tool: 'check_possible', args: { verdict: 'partly', needs: ['code', 'other_people'], works: 'here', missing: 'marks on your phone' } }, write('marks', app_(`const [on, set] = useState(false);\n  return <div><IconButton icon="check" label={on ? 'Marked as read' : 'Mark as read: Post 1'} onClick={() => set(true)}/></div>;`)),
    review('marks', [{ click: 'Mark as read: Post 1' }, { wait: 'Marked as read' }], { expect: ['Marked as read'] }), { text: 'First answer.' }, { text: 'It works here. The phone is out of reach.' }, { text: 'A third answer.' }], ['REVISE']);
  await say(page, 'mark posts as read here and on my phone'); await allowCode(); await has(page, 'The phone is out of reach.', 9000); await idle(page);
  const shown = await text(page); assert.ok(!shown.includes('First answer.')); assert.ok(!shown.includes('A third answer.')); assert.equal(heard.length, 5); assert.ok(requests.length - before >= 6);
  // What a control says counts as seen, and a wheel that has nothing to move is no fault.
  assert.match(told(heard[3]), /Passed: use it/); assert.ok(!/turning the mouse wheel/.test(told(heard[3])), told(heard[3]));
  assert.match(judged[0], /Not possible here, and the user is told so:\nmarks on your phone/); assert.match(judged[0], /for this job, oldest first:\n- mark posts as read here and on my phone\n\nSaid before it/);
});
await test('advice of its own stands outside of what the page says', async () => {
  const click = { tool: 'act', args: { steps: [{ click: 'Nowhere' }] } }, { heard } = play([click, { tool: 'act', args: { steps: [{ scroll: 'bottom' }, { click: 'Nowhere' }] } }, { text: 'Not there.' }]);
  await say(page, 'press nowhere'); await has(page, 'Not there.', 9000); await idle(page);
  assert.match(heard[2].raw, /<\/from_the_page>\s*This is the second time/); assert.match(heard[2].text(heard[2].request.messages[0]), /outside of those marks comes from Perch itself[^]*Today is \w+, \d+ \w+ 20\d\d/);
});
await test('a message sent during a step comes with the page as it is after it', async () => {
  const old = []; model(input => { if (/Decide what it means for your work/.test(input.text(input.request.messages[0]))) return { text: 'DO: ADD\nSAY: Sure.' }; old.push(input);
    return old.length > 1 ? { text: 'Seen.' } : { tool: 'act', args: { steps: [{ wait: '2 s' }, { navigate: 'http://shop.test/mail' }] } }; });
  await say(page, 'go to my mail'); await until('running', () => ui(page, root => !!root.querySelector('.step.running'))); await say(page, 'and count them'); await has(page, 'Seen.', 9000); await idle(page);
  const sent = old.at(-1).request.messages.filter(item => item.role === 'user').map(old.at(-1).text).find(item => item.includes('and count them'));
  assert.match(sent, /\/mail\]/); assert.match(sent, /checkbox "Select"/); assert.ok(!/# Oats/.test(sent));
});
console.log(bad ? `${bad} wrong` : 'all as expected', (await app.errors()).slice(0, 3)); await app.close(); process.exit(bad ? 1 : 0);
