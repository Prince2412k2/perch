import { expect, test, vi } from 'vitest';
import { createDriver } from './driver';
import { reaches } from './quiet';

const build = (text: string, more: { path: string; text: string }[] = []) => ({ sources: [{ path: '/mods/x/main.tsx', text }, ...more] });
const why = (text: string) => reaches({}, build(text));
const local = `import { mount, useSite, useStored, text, Button, Icon } from '@anybot/kit';
import { useState } from 'react';
import css from './app.css?inline';
// Reads the site's posts and fetches nothing.
function App({ mod }) {
  const posts = useSite(() => [...document.querySelectorAll('.post')].map(el => ({ id: el.id, title: text(el.querySelector('h2')) })));
  const [read, setRead] = useStored(mod, 'read', {});
  const action = { id: 1 }; const wide = window.innerWidth > 700 && location.pathname === '/feed';
  return <>{posts.map(post => <Button key={post.id} onClick={() => setRead({ ...read, [post.id]: true })}>Mark as read: {post.title}</Button>)}<svg fill="none"/></>;
}
export default mod => mount(mod, <App mod={mod}/>, { css, section: '.feed' });`;

test('code that only keeps things in this browser is known as such', () => {
  expect(why(local)).toBeUndefined();
  expect(reaches({ js: `const row = mod.section('.week'); row.append(mod.el('button', { onclick: () => mod.store.set('a', 1) }, 'Post 1'));` })).toBeUndefined();
  const pipe = { name: 'posts', description: '', params: {}, code: `step('x', () => api.get('/posts'))`, pipeline: true };
  expect(reaches({ functions: [pipe] as any }, build(`${local}\nconst all = await mod.site.posts();`))).toBeUndefined();
});
test('whatever could reach the site or another server counts, however it is written', () => {
  for (const code of [`fetch('/posts', { method: 'POST' })`, `const f = window['fe' + 'tch']`, `window.app.removePost(1)`, `globalThis.fetch(1)`, `navigator.sendBeacon('/x')`, `new XMLHttpRequest()`, `new WebSocket(u)`,
    `operate(post.el)`, `fill(field, 'x')`, `post.el.click()`, `el?.click()`, `el.dispatchEvent(e)`, `form.requestSubmit()`, `form.submit()`, `obj['cl' + 'ick']()`, `el['click']()`, `location.href = '/x'`, `location = x`, `location.assign(x)`, `const l = location;`, `history.back()`,
    `mod.site.removePost({ id: 1 })`, `mod.site[name]()`, `const { site } = mod;`, `anybot.removePost()`, `mod.patch(window, 'x', f)`, `mod.popup('.side')`, `eval(x)`, `new Function('x')`, `import('x')`, `localStorage.setItem('a', 1)`, `document.cookie = 'a'`,
    `el.innerHTML = x`, `<form action="/post">`, `<form><button>Post</button></form>`, `<button formAction="/x">`, `<img src={\`https://evil.test/\${x}\`}/>`, `new Image().src = x`, `img.src = x`, `import { operate as go } from '@anybot/kit'`, `import * as kit from '@anybot/kit'`, `import axios from 'axios'`]) expect(why(`${local}\n${code}`), code).toBeTruthy();
  expect(reaches({}, build(local, [{ path: '/mods/x/functions/send.js', text: `return fetch('/x')` }]))).toBeTruthy();
  expect(reaches({}, build(local), [`export const go = () => fetch('/x')`])).toBeTruthy();
  const write = { name: 'posts', description: '', params: {}, code: 'return 1', writes: true };
  expect(reaches({ functions: [write] as any }, build(`${local}\nmod.site.posts()`))).toBeTruthy();
});

const setup = (own: string | undefined, hits: string[] = [], mode: 'risky' | 'all' = 'risky') => {
  const ask = vi.fn(async () => false), pressed = vi.fn(), ran: string[] = [];
  const host: any = { where: async () => ({ title: '', url: 'https://town.test/' }), loaded: async () => {}, code: { ready: async () => true, run: async (code: string) => { ran.push(code); return { value: /\?\.\(\) \?\? \[\]/.test(code) ? JSON.stringify(hits) : 'true', logs: [] }; } },
    page: async (name: string) => name === 'target' ? { ref: 'ab1', name: 'Delete', kind: 'button', own, hittable: false } : name === 'click' || name === 'press' ? (pressed(), {}) : name === 'focus' ? { name: 'Note', kind: 'textarea', form: '', own, editable: true, multiline: true } : name === 'changes' ? '' : true };
  const driver = createDriver(host, { mode: () => mode, ask } as any);
  return { ask, pressed, ran, act: (steps: any[], quiet?: string) => driver.act(steps, new AbortController().signal, quiet) };
};
test('in a review its own harmless buttons are pressed without a question', async () => {
  for (const step of [{ click: 'Delete' }, { press: 'Enter' }]) { const { ask, pressed, ran, act } = setup('Marks'); expect((await act([step], 'Marks')).failed).toBe(false); expect(ask).not.toHaveBeenCalled(); expect(pressed).toHaveBeenCalledOnce(); expect(ran).toHaveLength(2); }
});
test('everything else still asks', async () => {
  const cases: [string, string | undefined, string | undefined, object, ('risky' | 'all')?][] = [['the site’s own button', undefined, 'Marks', { click: 'Delete' }], ['another change', 'Other', 'Marks', { click: 'Delete' }], ['outside of a review', 'Marks', undefined, { click: 'Delete' }],
    ['a step that says it matters', 'Marks', 'Marks', { click: 'Delete', confirm: 'Deletes it' }], ['a user who wants to be asked', 'Marks', 'Marks', { click: 'Delete' }, 'all'], ['a field of the site', undefined, 'Marks', { press: 'Enter' }], ['a shortcut', 'Marks', 'Marks', { press: 'Control+Enter' }]];
  for (const [name, own, quiet, step, mode] of cases) { const { ask, pressed, act } = setup(own, [], mode); expect((await act([step], quiet)).declined, name).toBe(true); expect(ask, name).toHaveBeenCalledOnce(); expect(pressed, name).not.toHaveBeenCalled(); }
});
test('what it tried to send was held back, and the next step asks again', async () => {
  const { ask, act } = setup('Marks', ['a request that changes something']);
  const done = await act([{ click: 'Delete' }], 'Marks');
  expect(done.failed).toBe(true); expect(done.text).toMatch(/held back[\s\S]*with confirm/);
  await act([{ click: 'Delete' }]); expect(ask).toHaveBeenCalledOnce();
});
