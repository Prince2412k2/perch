import { expect, it } from 'vitest';
import { callOf, learnCalls, listCalls } from './shapes';
import { bundle, fromFiles, pipelineFault, stepsOf, toFiles } from './mods';

const reply = JSON.stringify({ items: [{ id: 7, title: 'Ann’s party', when: '2027-01-04', owner: { login: 'ann', email: 'ann@town.test' } }, { id: 8, title: 'x', place: 3 }], token: 'tok_123secret', next: null });
it('keeps the shape of a request and none of its values', () => {
  const call = callOf({ method: 'GET', url: 'https://a.test/api/users/ann/events/12345?page=2&q=party&api_key=zzz999', body: '' }, reply)!, all = JSON.stringify(call) + listCalls([call]);
  expect(call.path).toBe('/api/users/{login}/events/{id}'); expect(call.query).toEqual({ page: 'number', q: 'text', api_key: 'hidden' }); expect(call.reads).toBe(true);
  for (const word of ['Ann', 'party', 'ann@', 'tok_123', 'zzz999', '2027', '"ann"', '12345']) expect(all).not.toContain(word);
  expect(listCalls([call])).toContain('gives {items [{id: number, title: text, when: date, owner {login: text, email: text}, place: number}], token: hidden, next: nothing}');
});
it('tells a question from a change, and learns more each time', () => {
  const ask = callOf({ method: 'POST', url: 'https://a.test/graphql', body: JSON.stringify({ operationName: 'List', query: 'query List { a }', variables: { first: 5 } }) }, '{"data":{"a":1}}')!, change = callOf({ method: 'POST', url: 'https://a.test/graphql', body: JSON.stringify({ operationName: 'Del', query: 'mutation Del { a }' }) }, '{"data":{}}')!;
  expect([ask.reads, change.reads]).toEqual([true, false]);
  const more = learnCalls([ask], [{ ...ask, reply: { data: { b: 'text' } } }, change]); expect(more.length).toBe(2); expect(more[0]!.reply ?? more[1]!.reply).toBeTruthy(); expect(more.find(call => call.reads)).toMatchObject({ seen: 2, reply: { data: { a: 'number', b: 'text' } } });
});
it('a pipeline has steps, only reads, and survives as a file', () => {
  const code = "step('Read the list', () => api.get('/api/items'));\nstep(\"Keep what is cheap\", items => items.filter(item => item.price < args.max));";
  expect(stepsOf(code)).toEqual(['Read the list', 'Keep what is cheap']);
  const item = { name: 'cheap', description: 'Cheap things.', params: { max: 'highest price' }, code, pipeline: true };
  expect(pipelineFault(item)).toBeUndefined();
  for (const bad of ["fetch('/x', { method: 'DELETE' })", "document.querySelector('a').click()", 'document.cookie', "new Image().src = 'https://x.test'", "window['fet' + 'ch']('/x')", "location.href = '/logout'", "mod.site.remove()"]) expect(pipelineFault({ ...item, code: `step('a', () => ${bad});` }), bad).toBeTruthy();
  expect(pipelineFault({ ...item, writes: true })).toMatch(/only read/); expect(pipelineFault({ ...item, code: 'return 1' })).toMatch(/no steps/);
  const change: any = { id: '1', name: 'Deals', css: '', inserts: [], path: '/', on: true, at: 1, functions: [item] };
  expect(toFiles(change).map(file => file.path)).toContain('/mods/deals/pipelines/cheap.js'); expect(fromFiles(toFiles(change), 'Deals').functions).toEqual([item]); expect(() => new Function(bundle('https://a.test', [change]))).not.toThrow();
});
