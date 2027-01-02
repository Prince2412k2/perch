// The check on what is possible: what the agent is told, and that it does not get in the way. The model is played, so its own judgement is not tested here.
import assert from 'node:assert/strict';
import { has, idle, launch, model, press, requests, say, ui, until } from './harness.mjs';
const app = await launch();
setTimeout(() => { console.log('FAIL  took too long'); process.exit(1); }, 60_000).unref();
const page = await app.context.newPage(); await app.connect(); await app.allowCode(true); await page.goto('http://shop.test/');
let bad = 0; const test = async (name, run) => { const at = Date.now(); try { await run(); console.log(`ok    ${name} (${Date.now() - at} ms)`); } catch (error) { bad++; console.log(`FAIL  ${name}\n      ${error.stack.split('\n').slice(0, 5).join('\n      ')}`); } };
await until('bar', () => ui(page, root => !!root.querySelector('.hit'))); await ui(page, root => root.querySelector('.hit').click()); await press(page, 'Allow');
const play = (...steps) => { let i = 0; const heard = []; model(({ last }) => { heard.push(last); return steps[Math.min(i++, steps.length - 1)]; }); return heard; };

await test('a simple question takes one request, as before', async () => { const before = requests.length; play({ text: 'It is a shop.' }); await say(page, 'what is this'); await has(page, 'It is a shop.'); await idle(page); assert.equal(requests.length - before, 1); const system = JSON.stringify(requests.at(-1).messages[0]); assert.match(system, /What is possible here/); assert.match(system, /Your code can run in pages: new/); });
await test('a check goes along with the first look, in the same turn', async () => {
  const before = requests.length, heard = play({ tool: 'check_possible', args: { verdict: 'possible', needs: ['code', 'many_pages'] }, also: [{ tool: 'read', args: {} }] }, { text: 'Built.' });
  await say(page, 'build me a planner'); await has(page, 'Built.'); await idle(page); assert.equal(requests.length - before, 2); const results = requests.at(-1).messages.filter(item => item.role === 'tool').map(item => JSON.stringify(item.content)).join(); assert.match(results, /Go on\. Do not mention/); assert.ok(heard.length === 2);
});
await test('a no without a reason comes back, one with a reason stands', async () => {
  const heard = play({ tool: 'check_possible', args: { verdict: 'not', needs: ['code'], missing: 'looks hard' } }, { tool: 'check_possible', args: { verdict: 'not', needs: ['always_on'] } }, { text: 'I can’t watch it while the browser is closed.' });
  await say(page, 'alert me at night'); await has(page, 'while the browser is closed'); await idle(page); assert.match(heard[1], /nothing was tested[\s\S]*looks hard/); assert.match(heard[2], /NO: nothing runs[\s\S]*nearest thing that works/);
});
await test('the same thing in the way twice is said so', async () => {
  const click = { tool: 'act', args: { steps: [{ click: 'Checkout now' }] } }, heard = play(click, { tool: 'act', args: { steps: [{ scroll: 'bottom' }, { click: 'Checkout now' }] } }, { text: 'There is no checkout here.' });
  await say(page, 'check out'); await has(page, 'There is no checkout here.'); await idle(page); assert.ok(!/second time/.test(heard[1]), heard[1]); assert.match(heard[2], /second time the same thing/);
});
console.log(bad ? `${bad} wrong` : 'all as expected', (await app.errors()).slice(0, 3)); await app.close(); process.exit(bad ? 1 : 0);
