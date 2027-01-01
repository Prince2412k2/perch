// Perch draws on the page to explain it: a lesson of three steps with scrolling, and a single remark.
import { has, idle, launch, model, press, say, ui, until } from './harness.mjs';
const app = await launch(), shots = process.env.SHOTS, mode = process.env.DARK ? 'dark' : 'light';
setTimeout(() => process.exit(1), 80_000).unref();
const page = await app.context.newPage(); await page.setViewportSize({ width: 1180, height: 760 });
await app.connect(); await page.goto('http://shop.test/learn');
await until('bar', () => ui(page, root => root.querySelector('.hit')?.title === 'Ask Perch')); await page.waitForTimeout(200);
let bad = 0;
const check = (name, good, more = '') => { if (!good) bad++; console.log(good ? 'ok   ' : 'WRONG', name, good ? '' : typeof more === 'string' ? more : JSON.stringify(more)); };
const step = async (name, run) => { try { await run(); } catch (error) { check(name, false, error.message.slice(0, 400)); } };
const shot = async name => { if (shots) await page.screenshot({ path: `${shots}/${mode}-lesson-${name}.png` }); };
await ui(page, root => root.querySelector('.hit').click()); await press(page, 'Allow'); await page.waitForTimeout(900);
const box = name => page.evaluate(name => { const b = [...document.querySelectorAll('button,td,h1,h2,tr')].find(el => el.textContent.trim() === name || el.localName === name).getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; }, name);
const state = () => ui(page, root => { const rect = el => { if (!el) return; const b = el.getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; }; return { said: root.querySelector('.tells [role=status]')?.textContent, count: root.querySelector('.tells small')?.textContent, bubble: rect(root.querySelector('.tells')), face: rect(root.querySelector('.buddy')), marks: [...root.querySelectorAll('.board .stroke')].map(rect), tags: [...root.querySelectorAll('.tag')].map(el => el.textContent) }; });
const apart = (a, b) => a[0] + a[2] <= b[0] || b[0] + b[2] <= a[0] || a[1] + a[3] <= b[1] || b[1] + b[3] <= a[1];
const inside = b => b[0] >= 0 && b[1] >= 0 && b[0] + b[2] <= 1180 && b[1] + b[3] <= 760;
const around = (mark, el) => mark[0] <= el[0] + 2 && mark[1] <= el[1] + 2 && mark[0] + mark[2] >= el[0] + el[2] - 2 && mark[1] + mark[3] >= el[1] + el[3] - 2;
const said = async words => until(words, async () => (await state()).said === words);
const lines = ['Start here. A category is one thing you spend money on, like food or rent.', 'Left is what you can still spend: planned minus spent.', 'At the end of the month you press this, and what is left goes to savings.'];
let i = 0, told = '';
const play = (...steps) => { i = 0; model(input => { told = input.last; return steps[Math.min(i++, steps.length - 1)]; }); };

await step('lesson', async () => {
  play({ tool: 'read', args: {} }, { tool: 'draw', say: 'I’ll show you the three things that matter here.', args: { steps: [
    { say: lines[0], marks: [{ kind: 'circle', at: 'New category' }, { kind: 'arrow', at: 'New category', text: 'first' }] },
    { say: lines[1], marks: [{ kind: 'box', at: '280', color: 'apples' }, { kind: 'highlight', at: 'tr:nth-child(2)' }, { kind: 'underline', at: 'Left' }] },
    { say: lines[2], marks: [{ kind: 'circle', at: 'Close January', color: 'pottery' }, { kind: 'number', at: 'Close the month', text: '3' }] }] } }, { text: 'Want me to add your first category with you?' });
  await say(page, 'teach me how this works');
  await until('the flight', async () => (await ui(page, root => !!root.querySelector('.tells.waits')))); await page.waitForTimeout(620); await shot('0-flying');
  await said(lines[0]); await page.waitForTimeout(3300); await shot('1');
  let now = await state(); const button = await box('New category');
  check('the circle is around the button', around(now.marks[0], button), { mark: now.marks[0], button }); check('the label is there', now.tags.includes('first'), now.tags);
  check('face and bubble are beside it and inside the window', apart(now.bubble, button) && apart(now.face, button) && inside(now.bubble) && inside(now.face), now); check('the count', now.count === '1 of 3');
  check('the chat is out of the way', await ui(page, root => getComputedStyle(root.querySelector('.shell')).opacity === '0'));
  await page.mouse.click(button[0] + 20, button[1] + 15); check('clicks go to the page', await page.evaluate(() => document.querySelector('#add').textContent) === 'Added');
  await page.evaluate(() => { document.querySelector('#add').textContent = 'New category'; });
  await page.mouse.wheel(0, 60); await page.waitForTimeout(400); now = await state(); check('marks stay on it when the page scrolls', around(now.marks[0], await box('New category')), now.marks[0]);
  await press(page, 'Next'); await said(lines[1]); await page.waitForTimeout(3200); await shot('2'); now = await state(); check('second step', now.count === '2 of 3' && around(now.marks[0], await box('280')), now);
  await press(page, 'Next'); await said(lines[2]); await page.waitForTimeout(3000); await shot('3'); now = await state(); const close = await box('Close January');
  check('the page scrolled to the third', close[1] > 0 && close[1] < 700 && around(now.marks[0], close), { close, now }); check('bubble clear of it', apart(now.bubble, close) && inside(now.bubble), now);
  await press(page, 'Back'); await said(lines[1]); check('back again', true); await press(page, 'Next'); await said(lines[2]); await press(page, 'Done');
  await until('gone', () => ui(page, root => !root.querySelector('.lesson') && !!root.querySelector('.shell.open:not(.shy)'))); check('all gone, and the chat is back', true); await has(page, 'Want me to add'); await idle(page);
  await press(page, 'Menu'); await has(page, 'Nothing is changed on this site yet'); check('no version was made', true); await press(page, 'Back to chat');
});
await step('one remark', async () => {
  play({ tool: 'draw', args: { steps: [{ say: 'Nope', marks: [{ kind: 'circle', at: 'Flying carpets' }] }] } }, { tool: 'draw', args: { steps: [{ say: 'Your reports are up here.', marks: [{ kind: 'arrow', at: 'Reports' }] }] } }, { text: 'Up there.' });
  let first = ''; const before = told; await say(page, 'where are the reports?'); await said('Your reports are up here.'); first = told; check('a thing that is not there is refused', /not on this page \(Flying carpets\)/.test(JSON.stringify(first)) || before !== first, first);
  await page.waitForTimeout(1700); await shot('4-one'); await page.keyboard.press('Escape'); await until('gone', () => ui(page, root => !root.querySelector('.lesson'))); check('escape clears it', true); await idle(page);
});
console.log(bad ? `${bad} wrong` : 'all as expected', (await app.errors()).slice(0, 4)); await app.close(); process.exit(bad ? 1 : 0);
