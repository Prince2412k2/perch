// One part of a page is rebuilt in place, and the rest goes on as it was: above all the scrolling.
import assert from 'node:assert/strict';
import { has, idle, launch, model, press, say, text, ui, until } from './harness.mjs';
const app = await launch(), shots = process.env.SHOTS, only = process.argv[2];
setTimeout(() => { console.log('FAIL  took too long'); process.exit(1); }, 140_000).unref();
const page = await app.context.newPage(); await page.setViewportSize({ width: 1200, height: 800 });
await app.allowCode(true); await app.connect(); await page.goto('http://town.test/feed');
await until('bar', () => ui(page, root => root.querySelector('.hit')?.title === 'Ask Perch')); await ui(page, root => root.querySelector('.hit').click()); await press(page, 'Allow'); await page.waitForTimeout(500);
let bad = 0; const errors = []; page.on('pageerror', error => errors.push(error.message));
const test = async (name, run) => { if (only && !new RegExp(only).test(name)) return; const at = Date.now(); try { await run(); console.log(`ok    ${name} (${Date.now() - at} ms)`); } catch (error) { bad++; if (shots) await page.screenshot({ path: `${shots}/FAIL.png` }); console.log(`FAIL  ${name}\n      ${error.stack.split('\n').slice(0, 5).join('\n      ')}\n      chat: ${(await text(page).catch(() => '')).replace(/^[^]*@media print\{[^}]*\}\}/, '').slice(-500)}`); if (!process.env.ALL) { await app.close(); process.exit(1); } } };
const shot = async name => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const tools = []; const run = async (ask, done, ...steps) => { let i = 0; tools.length = 0; model(input => { if (/demanding product designer/.test(JSON.stringify(input.request.messages[0]))) return { text: 'VERDICT: SHIP\nSEEN: fits.' }; tools.push(...input.request.messages.slice(input.request.messages.findLastIndex(m => m.role === 'assistant') + 1).filter(m => m.role === 'tool').map(input.text)); const step = steps[Math.min(i++, steps.length - 1)]; return typeof step === 'function' ? step(input) : step; });
  await say(page, ask); const end = Date.now() + 30000; while (Date.now() < end && !(await text(page).catch(() => '')).includes(done)) { if (await ui(page, root => !!root.querySelector('aside .all')).catch(() => false)) await press(page, 'Allow all in this task'); await page.waitForTimeout(150); } await has(page, done); await idle(page); };
const write = (name, files, flows) => ({ tool: 'write_file', args: { files: Object.entries({ 'brief.md': 'For: a neighbour\nApproach: components', ...files }).map(([file, content]) => ({ path: `/mods/${name.toLowerCase().replace(/ /g, '-')}/${file}`, content })), apply: name }, ...(flows && { also: [{ tool: 'review', args: { name, flows } }] }) });
const open = async path => { await page.goto(`http://town.test${path}`); await until('chat', () => text(page)); if (!await ui(page, root => !!root.querySelector('.open'))) { await ui(page, root => root.querySelector('.hit').click()); await page.waitForTimeout(300); } };
const box = selector => page.evaluate(at => { const el = document.querySelector(at), b = el.getBoundingClientRect(); return [b.left, b.top + scrollY, b.width, b.height].map(Math.round); }, selector);
const wheel = async (x, y, by) => { await page.mouse.move(x, y); await page.mouse.wheel(0, by); await page.waitForTimeout(250); };

const planner = `import { useState } from 'react';
import { mount, useStored, text, Button, Dialog, Input } from '@anybot/kit';
import css from './app.css?inline';
const start = [...document.querySelectorAll('.week button')].map(el => text(el));
function App({ mod }) {
  const [plans, save] = useStored(mod, 'plans', {}), [day, open] = useState(''), [title, type] = useState('');
  const weeks = [0, 1, 2, 3].map(week => start.map(name => { const [a, b] = name.split(' '); return a + ' ' + (Number(b) + week * 7); }));
  return <div className="month">{weeks.flat().map(name => <button key={name} className="day" onClick={() => { open(name); type(''); }}><span>{name}</span>{(plans[name] ?? []).map(item => <em key={item}>{item}</em>)}</button>)}
    {day && <Dialog label={'Plan for ' + day} width={320} onClose={() => open('')}><form className="plan" onSubmit={event => { event.preventDefault(); save(old => ({ ...old, [day]: [...(old[day] ?? []), title] })); open(''); }}><Input placeholder="What is planned?" value={title} onChange={event => type(event.target.value)}/><Button kind="solid" type="submit">Add plan</Button></form></Dialog>}</div>;
}
export default mod => mount(mod, <App mod={mod}/>, { theme: { light: { base: '#fbfaf7', accent: '#0f766e' }, dark: { base: '#14181d', accent: '#2dd4bf' } }, css, section: '.week' });`;
const plannerCss = '.month{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;padding-bottom:24px}.day{display:flex;flex-direction:column;min-height:72px;padding:8px;border:1px solid var(--line);border-radius:var(--r-sm)}.day:hover{background:var(--hover)}.day em{font-style:normal;color:var(--accent-text)}.plan{display:grid;gap:12px;padding:16px}';

await test('a small calendar strip becomes a planning calendar, and the page around it stays as it was', async () => {
  const before = { head: await box('header'), side: await box('.side'), week: await box('.week') };
  await run('turn the week strip into a planning calendar', 'You can plan now.', write('Planner', { 'main.tsx': planner, 'app.css': plannerCss, 'style.css': '', 'mod.json': '{"path":"/feed"}' }, [{ name: 'plan a day', steps: [{ click: 'Wed 13' }, { set: 'What is planned?', to: 'Street party' }, { click: 'Add plan' }], expect: ['Street party'] }]), { text: 'You can plan now.' });
  assert.match(tools.join('\n'), /^PASSED/m, tools.join('\n').slice(0, 1500)); assert.match(tools.join('\n'), /Passed: the page scrolls as it did/);
  const now = await until('calendar', () => page.evaluate(() => document.querySelector('[data-anybot-section]')?.shadowRoot.querySelectorAll('.day').length === 28));
  assert.ok(now); assert.deepEqual(await box('header'), before.head); assert.deepEqual(await box('.side'), before.side);
  const host = await box('[data-anybot-section]'); assert.deepEqual([host[0], host[1], host[2]], before.week.slice(0, 3)); assert.ok(host[3] > 290, `as tall as its content: ${host[3]}`); assert.ok((await box('.posts'))[1] >= host[1] + host[3], 'the list moved down');
  await page.waitForTimeout(500); await shot('planner');
});
await test('the page with the calendar still scrolls, its bar stays on top, and its endless list goes on', async () => {
  const posts = () => page.locator('.posts article').count(), first = await posts();
  for (let i = 0; i < 6; i++) await wheel(500, 500, 900);
  assert.ok(await page.evaluate(() => scrollY) > 1500); assert.equal(await page.evaluate(() => document.querySelector('header').getBoundingClientRect().top), 0); assert.ok(await posts() > first, 'more posts came');
  await page.evaluate(() => scrollTo(0, 0)); await wheel(600, 220, 300); assert.ok(await page.evaluate(() => scrollY) > 200, 'over the calendar the page scrolls too');
  // Its own window opens over everything and does not move the page.
  const at = await page.evaluate(() => scrollY); await page.evaluate(() => document.querySelector('[data-anybot-section]').shadowRoot.querySelector('.day').click()); await page.waitForTimeout(150); assert.equal(await page.evaluate(() => scrollY), at);
  await page.keyboard.press('Escape');
});
for (const zoom of [1.1, 1.25]) await test(`the calendar sits in its place at ${zoom * 100}% zoom and after the window changed`, async () => {
  const cdp = await page.context().newCDPSession(page); await cdp.send('Emulation.setDeviceMetricsOverride', { width: Math.round(1200 / zoom), height: Math.round(800 / zoom), deviceScaleFactor: zoom, mobile: false }); await page.waitForTimeout(300);
  const host = await box('[data-anybot-section]'), posts = await box('.posts'); assert.equal(host[0], posts[0]); assert.equal(host[2], posts[2]); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  if (zoom > 1.2) { await page.evaluate(() => scrollTo(0, 0)); await shot('planner-125'); } await cdp.send('Emulation.clearDeviceMetricsOverride'); await page.waitForTimeout(200);
});
await test('a change that takes hold of the page’s scrolling is refused, or taken back', async () => {
  await run('hide the topics', 'None of it stayed.', { tool: 'customize', args: { action: 'save', name: 'Lock', css: 'body{overflow:hidden;height:100vh}.side{opacity:.5}' } },
    ({ last }) => { assert.match(last, /Not saved[^]*body sets[^]*overflow/); return { tool: 'customize', args: { action: 'save', name: 'Lock', js: "await mod.ready; document.body.style.overflow = 'hidden';" } }; },
    ({ last }) => { assert.match(last, /Not saved[^]*document\.body\.style\.overflow/); return { tool: 'customize', args: { action: 'save', name: 'Lock', js: "await mod.ready; const s = new CSSStyleSheet(); s.replaceSync('html{overflow:hidden!important}'); document.adoptedStyleSheets = [...document.adoptedStyleSheets, s]; mod.cleanup(() => { document.adoptedStyleSheets = document.adoptedStyleSheets.filter(x => x !== s); });" } }; },
    ({ last }) => { assert.match(last, /Taken back[^]*html or body/); return { text: 'None of it stayed.' }; });
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).overflowY), 'visible'); assert.ok(await page.evaluate(() => !!document.querySelector('[data-anybot-section]')), 'the calendar is still there');
});
await test('the original comes back from History, exactly as it was', async () => {
  const day = await page.evaluate(() => document.querySelector('.week').getAttribute('style'));
  assert.match(day, /display: none !important/);
  await press(page, 'Menu'); await page.waitForTimeout(400); await ui(page, root => [...root.querySelectorAll('.version')].at(-1).click());
  await until('the strip', () => page.evaluate(() => !document.querySelector('[data-anybot-ui]') && document.querySelector('.week').getBoundingClientRect().height === 64)); assert.equal(await page.evaluate(() => document.querySelector('.week').getAttribute('style') || ''), '');
  await press(page, 'Back to chat');
});
await test('a sidebar becomes a modal with everything it could do', async () => {
  await run('put the sidebar in a modal', 'Topics open from the top now.', { tool: 'customize', args: { action: 'save', name: 'Topics', css: '.page{grid-template-columns:minmax(0,1fr)}', js: "await mod.ready; const topics = mod.popup('.side', { width: 320 }); mod.place('append', 'header', mod.el('button', { onclick: topics.toggle }, 'Topics'));" } },
    { tool: 'act', args: { steps: [{ click: 'Topics' }, { click: 'Topic 3' }] } }, { text: 'Topics open from the top now.' });
  assert.match(tools.join('\n'), /runs without errors/); assert.equal(await page.textContent('#picked'), 'Topic 3'); assert.equal(await page.evaluate(() => !!document.querySelector('.side:popover-open')), false, 'closed once a topic was chosen');
  await page.evaluate(() => scrollTo(0, 400)); await page.click('header button:last-child'); await page.waitForTimeout(150); const at = await box('.side'); assert.ok(at[0] > 300 && at[2] === 320, String(at)); assert.equal(await page.evaluate(() => scrollY), 400); await shot('sidebar-modal');
  await page.keyboard.press('Escape'); await page.waitForTimeout(100); assert.equal(await page.evaluate(() => !!document.querySelector('.side:popover-open')), false); await wheel(500, 500, 300); assert.ok(await page.evaluate(() => scrollY) > 600);
});
await test('what is added looks like the site: its look is measured, kept as parts and followed', async () => {
  await open('/feed'); const at = name => `/mods/poll/${name}`, main = `import { mount } from '@anybot/kit';
import button from '/design/parts/button.css?inline';
export default mod => mount(mod, <p><button className="site-button-2 mine">Vote</button></p>, { theme: THEME, css: button, into: '.week', position: 'before' });`; let theme = '';
  await run('add a vote button', 'Added.', { tool: 'start_design', args: { name: 'Poll', parts: ['button', 'card'] } }, ({ request, text: flat }) => { const all = flat(request.messages.findLast(m => m.role === 'tool')); theme = /theme \((?:light|dark)\): (\{.*\})/.exec(all)[1]; assert.match(all, /--brand: #0f766e/); assert.match(all, /site-button[^]*:hover \{[^}]*#eef4f3|:hover \{[^}]*rgb\(238, 244, 243\)/); assert.match(all, /site-card/); assert.ok(!/Topic 1\b[^]*site-button/.test(all.slice(all.indexOf('How this site looks'), all.indexOf('Layout:'))), 'no words of the page');
    return { tool: 'write_file', args: { files: [{ path: at('brief.md'), content: 'Approach: components\nLook: the site’s own' }, { path: at('main.tsx'), content: main.replace('THEME', theme) }], apply: 'Poll' }, also: [{ tool: 'review', args: { name: 'Poll', flows: [{ name: 'vote', steps: [{ click: 'Vote' }], expect: ['Vote'] }] } }] }; }, { text: 'Added.' });
  const made = JSON.parse(theme); assert.equal(made.base, '#fbfaf7'); assert.equal(made.ink, '#1c2430'); assert.equal(made.accent, '#0f766e'); assert.match(made.font, /Georgia/); assert.equal(made.size, 15); assert.ok([4, 6].includes(made.radius), made.radius);
  const same = await page.evaluate(() => { const mine = [...document.querySelectorAll('[data-anybot-ui]')].map(el => el.shadowRoot?.querySelector('.mine')).find(Boolean), site = document.querySelector('header button.main'), look = el => { const s = getComputedStyle(el); return [s.backgroundColor, s.color, s.borderRadius, s.fontFamily, s.fontSize, s.paddingLeft].join(); }; return [look(mine), look(site)]; }); assert.equal(same[0], same[1]);
  // A part that was edited changes what was built with it, and is not measured over.
  await run('round buttons please', 'Rounder.', { tool: 'edit_file', args: { path: '/design/parts/button.css', old: '/* 1. ', new: '.site-button-2 { border-radius: 20px !important }\n/* 1. ' } }, ({ last }) => { assert.match(last, /These changes use that part: Poll/); return { tool: 'customize', args: { action: 'apply', name: 'Poll' } }; }, { tool: 'start_design', args: { name: 'Other' } }, ({ last, request, text: flat }) => { assert.match(flat(request.messages.findLast(m => m.role === 'tool')), /Edited here since it was measured, and kept that way: button/); return { text: 'Rounder.' }; }, { text: 'Rounder.' });
  await until('rounder', () => page.evaluate(() => [...document.querySelectorAll('[data-anybot-ui]')].some(el => { const b = el.shadowRoot?.querySelector('.mine'); return b && getComputedStyle(b).borderRadius === '20px'; })));
});
const pipe = `// The events of the town with the place of each.
// @param place only this place
step('Read all events', () => api.pages(async page => (await api.get('/api/events', { page })).items));
step('Look up their places', events => api.each(events, async event => ({ ...event, place: (await api.get('/api/places/' + event.place)).name })));
step('Keep the ones asked for', events => args.place ? events.filter(event => event.place === args.place) : events);`;
const agenda = `import { useEffect, useState } from 'react';
import { mount, List, Empty, Skeleton, Button } from '@anybot/kit';
function App({ mod }) { const [items, set] = useState(), [error, fail] = useState('');
  const load = () => { fail(''); mod.site.townEvents().then(set, problem => fail(problem.message)); }; useEffect(load, []);
  return error ? <Empty title={error}><Button onClick={load}>Try again</Button></Empty> : !items ? <Skeleton rows={3}/> : <List label="Agenda" items={items} id={item => String(item.id)} row={item => ({ title: item.title, note: item.place, meta: 'day ' + item.day })}/>; }
export default mod => mount(mod, <App mod={mod}/>, { theme: { base: '#fbfaf7', accent: '#0f766e' }, section: '.week' });`;
await test('a feature is built from the site’s own requests: their shape is known, a pipeline chains them, and a list shows what comes', async () => {
  await open('/feed'); const at = name => `/mods/agenda/${name}`; let seen = '';
  await run('show an agenda of all events with their places', 'Your agenda is there.', { tool: 'network', args: { action: 'map' } }, { tool: 'run_code', args: { code: "return [await (await fetch('/api/events?page=1')).json(), await (await fetch('/api/places/7')).json()].length", purpose: 'Looks at the events' } }, { tool: 'network', args: { action: 'map' } },
    ({ last }) => { seen = last; return { tool: 'write_file', args: { files: [{ path: at('pipelines/townEvents.js'), content: pipe.replace("() => api.pages", "() => fetch('/x') && api.pages") }, { path: at('mod.json'), content: '{"path":"/feed"}' }], apply: 'Agenda' } }; },
    ({ last }) => { assert.match(last, /Not saved\. townEvents uses fetch/); return { tool: 'write_file', args: { files: [{ path: at('brief.md'), content: 'Approach: components\nLook: the site’s own' }, { path: at('pipelines/townEvents.js'), content: pipe }, { path: at('main.tsx'), content: agenda }], apply: 'Agenda' } }; },
    ({ request }) => { const tool = request.tools.find(item => item.function.name === 'page_townEvents').function; assert.match(tool.description, /a pipeline you built here: Read all events, then Look up their places, then Keep the ones asked for/); return { tool: 'page_townEvents', args: { place: 'Hall 7' } }; },
    ({ last }) => { assert.match(last, /Budget vote[^]*Hall 7[^]*Choir/); assert.ok(!/Market/.test(last)); return { tool: 'review', args: { name: 'Agenda', flows: [{ name: 'see all', steps: [{ wait: 'Clean-up' }], expect: ['Hall 9', 'Market'] }] } }; }, { text: 'Your agenda is there.' });
  assert.match(seen, /GET \/api\/events \? page=number[^]*items \[\{id: number, day: number, title: text, place: number\}\], total: number, token: hidden/); assert.match(seen, /GET \/api\/places\/\{id\}/); assert.ok(!/Budget|ann@|tok_/.test(seen), seen); assert.match(tools.join('\n'), /^PASSED/m, tools.join('\n').slice(-1500));
  const rows = () => page.evaluate(() => [...document.querySelector('[data-anybot-section]')?.shadowRoot.querySelectorAll('.k-row') ?? []].length); await until('four events', async () => await rows() === 4); await page.waitForTimeout(300); await shot('agenda');
  await press(page, 'Menu'); await press(page, 'Tools'); await has(page, 'town events'); await has(page, 'Steps: Read all events, then Look up their places'); await press(page, 'Back to chat');
});
await test('a pipeline stays on its site, only reads, and says which step failed', async () => {
  const call = code => page.evaluate(body => (async () => { const key = Symbol.for('anybot.mods'), mod = window[key]; try { return await mod.call('townEvents', { place: body }); } catch (error) { return error.message; } })(), code);
  await page.route('**/api/places/9', route => route.fulfill({ status: 403, body: 'no' })); assert.equal(await call(''), 'Step 2, “Look up their places”, failed: The site does not allow this here (403): /api/places/9'); await page.unroute('**/api/places/9');
  let tries = 0; await page.route('**/api/places/9', route => ++tries < 2 ? route.fulfill({ status: 429, headers: { 'retry-after': '1' }, body: '' }) : route.continue()); assert.equal((await call('')).length, 4); assert.equal(tries, 2, 'it waited when the site asked for it'); await page.unroute('**/api/places/9');
  await run('try two bad ones', 'Neither works.', { tool: 'customize', args: { action: 'save', name: 'Bad', path: '/feed', functions: [{ name: 'away', description: 'x', params: {}, code: 'return 1' }] } }, { text: 'Neither works.' });
  const bad = await page.evaluate(async () => { const said = []; for (const [address, how] of [['https://other.test/x', 'get'], ['/account/delete/4', 'get'], ['/graphql', 'graphql']]) { try { await new Promise((done, fail) => { const mods = window[Symbol.for('anybot.mods')]; mods.update([{ id: 'z', name: 'z', path: '/', at: Math.random(), functions: { probe: (args, mod) => mod.pipe((step, api) => { step('ask', () => how === 'get' ? api.get(address) : api.graphql(address, 'mutation { drop }')); }) } }]); mods.call('probe', {}).then(done, fail); }); said.push('went through'); } catch (error) { said.push(error.message); } } return said; });
  assert.match(bad[0], /other\.test is another one/); assert.match(bad[1], /looks like it changes something/); assert.match(bad[2], /a mutation has no place/);
});
const tickets = `import { mount, useSite, text, List, Button } from '@anybot/kit';
function App() { const items = useSite(() => [...document.querySelectorAll('.ticket')].map(el => ({ id: el.dataset.id, title: text(el.querySelector('b')), note: text(el.querySelector('p')) })));
  return <List label="Tickets" items={items} id={item => item.id} row={item => ({ title: item.title, note: item.note })}/>; }
export default mod => mount(mod, <App/>, { theme: { base: '#ffffff', accent: '#0f766e' }, section: '.tickets' });`;
await test('inside an app with its own scrolling boxes, a rebuilt list scrolls in its place and the page does not', async () => {
  await open('/shell'); const was = await box('.tickets');
  await run('make the tickets a tidy list', 'Tidy.', write('Tickets', { 'main.tsx': tickets, 'mod.json': '{"path":"/shell"}' }, [{ name: 'see tickets', steps: [{ wait: 'Ticket 1' }], expect: ['Ticket 1'] }]), { text: 'Tidy.' });
  assert.match(tools.join('\n'), /^PASSED/m, tools.join('\n').slice(0, 1800)); await until('list', () => page.evaluate(() => !!document.querySelector('[data-anybot-section]'))); assert.deepEqual(await box('[data-anybot-section]'), was);
  await wheel(700, 400, 600); const state = await page.evaluate(() => { const root = document.querySelector('[data-anybot-section]').shadowRoot; return { page: scrollY, tall: document.documentElement.scrollHeight - innerHeight, inner: [...root.querySelectorAll('*')].reduce((top, el) => Math.max(top, el.scrollTop), 0), boxes: [...root.querySelectorAll('*')].filter(el => el.scrollHeight > el.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(el).overflowY)).length }; });
  assert.ok(state.inner > 300, JSON.stringify(state)); assert.equal(state.page, 0); assert.equal(state.tall, 0); assert.equal(state.boxes, 1, 'one scrollbar'); await shot('tickets');
});
await test('in an app that changes pages by itself the section comes and goes with its part', async () => {
  await open('/spa/list'); const was = await box('.notes');
  await run('rework the notes', 'Reworked.', { tool: 'customize', args: { action: 'save', name: 'Notes', path: '/spa', js: "await mod.ready; mod.section('.notes').append(mod.el('p', { class: 'mine' }, 'My notes'));" } }, { text: 'Reworked.' });
  const mine = () => page.evaluate(() => { const el = document.querySelector('.mine'); return el ? [Math.round(el.getBoundingClientRect().left), Math.round(el.parentElement.getBoundingClientRect().width)] : undefined; });
  assert.deepEqual(await mine(), [was[0], was[2]]); await page.click('[data-to=about]'); await until('gone', async () => !await mine()); await page.click('[data-to=list]'); await until('back', async () => String(await mine()) === String([was[0], was[2]]));
  await page.evaluate(() => { for (let i = 0; i < 5; i++) again(); }); await until('after a new render', async () => String(await mine()) === String([was[0], was[2]])); assert.equal(await page.evaluate(() => document.querySelectorAll('.mine').length), 1);
  await page.evaluate(() => document.querySelector('.notes').setAttribute('style', 'width:40%;margin:0 auto')); await until('follows', async () => (await mine())?.[1] === Math.round(1200 * 0.4)); assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.notes')).display), 'none');
});
assert.deepEqual(errors, []);
console.log(bad ? `${bad} wrong` : 'all as expected', (await app.errors()).slice(0, 3)); await app.close(); process.exit(bad ? 1 : 0);
