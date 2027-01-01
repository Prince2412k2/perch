// What is sent while it works: folded in, a change of course, a job in line, another job instead, a question. With SHOTS=<folder>
// it also leaves pictures. The stand-in model decides by the words of the message, so this tests what follows from a decision.
import { has, idle, launch, model, press, say, text, ui, until } from './harness.mjs';
const app = await launch(), shots = process.env.SHOTS, mode = process.env.DARK ? 'dark' : 'light';
setTimeout(() => process.exit(1), 85_000).unref();
const page = await app.context.newPage(); await page.setViewportSize({ width: 1100, height: 760 });
await app.connect(); await page.goto('http://shop.test/story');
await until('bar', () => ui(page, root => root.querySelector('.hit')?.title === 'Ask Perch'));
await ui(page, root => root.querySelector('.hit').click()); await press(page, 'Allow'); await page.waitForTimeout(1000);
let bad = 0, asked = [];
const check = (name, good, more = '') => { if (!good) bad++; console.log(good ? 'ok   ' : 'WRONG', name, good ? '' : typeof more === 'string' ? more : JSON.stringify(more)); };
const step = async (name, run) => { try { await run(); } catch (error) { check(name, false, `${error.message.slice(0, 400)}\n${(await text(page).catch(() => '')).slice(-1500)}`); } };
const shot = async name => { if (!shots) return; await page.waitForTimeout(300); const box = await ui(page, root => { const b = root.querySelector('.shell').getBoundingClientRect(); return { x: b.x - 14, y: b.y - 14, width: b.width + 28, height: b.height + 28 }; }); await page.screenshot({ path: `${shots}/${mode}-${name}.png`, clip: box }); };
const verdicts = { 'also the last one': ['ADD', 'Taking the last one along.'], 'then sum it up': ['LATER', ''], 'and say hello': ['LATER', ''], 'only bold ones': ['CORRECT', 'Only the bold ones, from here.'], 'no, open the mail': ['SWITCH', 'Two rows are done. Opening your mail.'], 'how far are you': ['ANSWER', 'Two rows so far.'], 'one more thing': ['ADD', 'Adding that.'] };
/** `plan` is the working agent, told apart by what the user said last. */
const play = plan => model(async input => {
  const first = input.text(input.request.messages[0]);
  if (!/Decide what it means for your work/.test(first)) return plan(input);
  asked.push(input.last);
  await new Promise(done => setTimeout(done, 250));
  const message = /<new_message>\n([\s\S]*?)\n<\/new_message>/.exec(input.last)[1], [what, words] = verdicts[message];
  return { text: `DO: ${what}\nSAY: ${words}` };
});
// Each scroll is a step that can be seen from outside.
const slow = (n, extra = '') => ({ tool: 'run_script', say: 'Going through the rows one by one.', args: { purpose: 'Going through the rows', code: `for (let i = 0; i < ${n}; i++) { try { await browser.scroll(i % 2 ? 'top' : 'bottom'); await browser.wait('0.3 s'); } catch {} }\n${extra}\nreturn 'all rows';` } });
const went = input => /Returned|The script/.test(input.last);
const running = () => until('a running script', () => ui(page, root => !!root.querySelector('.step.running')));
const queue = () => ui(page, root => [...root.querySelectorAll('.queue li > span')].map(item => item.textContent));

await step('folded in, and a job in line', async () => {
  let heard = '', runs = 0;
  play(input => { if (input.role === 'user' && /sum it up/.test(input.last)) return { text: 'Oats are good. That is the sum of it.' }; if (/last one/.test(input.last)) { heard = input.last; return { text: 'All rows are through, and the last one too.' }; } runs++; return went(input) ? { text: 'early end' } : slow(8); });
  await say(page, 'go through the rows'); await running(); await page.waitForTimeout(600);
  await Promise.all([say(page, 'also the last one')]); await say(page, 'then sum it up');
  await has(page, 'Taking the last one along.'); await until('in line', async () => (await queue()).length === 1);
  check('the script goes on meanwhile', await ui(page, root => !!root.querySelector('.step.running'))); await shot('1-steering');
  check('the input stays open', await ui(page, root => !root.querySelector('textarea').disabled && !!root.querySelector('.stop')));
  await has(page, 'That is the sum of it.'); await idle(page);
  const all = await text(page); check('first the job, then the one in line', all.indexOf('the last one too') < all.indexOf('the sum of it') && all.indexOf('then sum it up') > all.indexOf('the last one too'), all.slice(-400));
  check('the script ran once', runs === 1, String(runs)); check('the agent heard it as a part of the job', /belongs to the job under way/.test(heard)); check('the model was told what is done', /Done so far[\s\S]*Going through the rows|Doing right now: Going through/.test(asked[0]), asked[0]);
});
await step('a job can be taken out of the line', async () => {
  play(input => went(input) ? { text: 'Through.' } : slow(5)); await say(page, 'go again'); await running(); await say(page, 'and say hello'); await until('in line', async () => (await queue()).length === 1);
  await press(page, 'Take it out of the line'); await until('gone', async () => !(await queue()).length); await has(page, 'Through.'); await idle(page); check('it is not done', !/and say hello/.test(await text(page)));
});
await step('a change of course', async () => {
  play(input => /only bold/.test(input.last) ? { text: 'Just the bold ones now.' } : slow(40)); const begun = Date.now(); await say(page, 'mark the rows'); await running(); await page.waitForTimeout(500);
  await say(page, 'only bold ones'); await has(page, 'Just the bold ones now.'); await idle(page); check('the script ended early', Date.now() - begun < 6000, String(Date.now() - begun));
});
await step('a question', async () => {
  let turns = 0; play(input => { turns++; return went(input) ? { text: 'Finished them.' } : slow(6); }); await say(page, 'once more'); await running(); await say(page, 'how far are you'); await has(page, 'Two rows so far.');
  check('it still works', await ui(page, root => !!root.querySelector('.stop'))); await has(page, 'Finished them.'); await idle(page); check('no extra turn', turns === 2, String(turns));
});
await step('a switch while an approval waits', async () => {
  await page.goto('http://shop.test/mail'); await until('chat', () => ui(page, root => !!root.querySelector('.composer')));
  const rows = () => page.evaluate(() => document.querySelector('[role=status]').textContent);
  play(input => /open the mail/.test(input.last) ? { text: 'Here is your mail.' } : { tool: 'run_script', args: { purpose: 'Deleting a mail', code: `try { await browser.click('Delete', {confirm: 'Delete 1 mail'}); } catch {} try { await browser.click('Delete'); } catch {} return 1;` } });
  await say(page, 'delete the first'); await until('asked', () => ui(page, root => !!root.querySelector('.ask .yes'))); await shot('2-approval');
  await say(page, 'no, open the mail'); await ui(page, root => root.querySelector('.ask .yes')?.click());
  await has(page, 'Here is your mail.'); await idle(page); check('nothing was deleted, though Allow was pressed late', !await rows(), await rows()); check('the question is gone', !await ui(page, root => !!root.querySelector('.ask')));
});
await step('during a page load, and at the very end', async () => {
  play(input => /one more/.test(input.last) ? { text: 'That too.' } : went(input) ? { text: 'There.' } : { tool: 'run_script', args: { purpose: 'Going to the story', code: `await browser.navigate('http://shop.test/story'); await browser.navigate('http://shop.test/mail'); await browser.navigate('http://shop.test/story'); return 1;` } });
  await say(page, 'go to the story'); await page.waitForTimeout(250);
  // The stand-in drops what is sent in the very instant a page is replaced; Chrome hands it on. So it is sent until it shows.
  await until('sent', async () => { try { await say(page, 'one more thing'); await page.waitForTimeout(400); return (await text(page)).includes('one more thingAdding') || (await ui(page, root => [...root.querySelectorAll('.me')].at(-1)?.textContent)) === 'one more thing'; } catch { return false; } }); await has(page, 'That too.'); await idle(page); check('heard during a load', true);
  let sent; play(input => { if (/one more/.test(input.last)) return { text: 'Late, but done.' }; sent = until('sent', async () => { await say(page, 'one more thing'); return true; }); return { ms: 300, text: 'The end.' }; });
  await say(page, 'quick one'); await has(page, 'Late, but done.'); await sent; await idle(page); check('heard at the end', true);
});
console.log(bad ? `${bad} wrong` : 'all as expected', (await app.errors()).slice(0, 4)); await app.close(); process.exit(bad ? 1 : 0);
