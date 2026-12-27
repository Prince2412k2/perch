import { expect, test, vi } from 'vitest';
import type { AgentMessage } from '@earendil-works/pi-agent-core';
import { compact, repair, trimOld } from './compact';
import { memoryFor, similar } from './learn';
import { addedLines } from './page';
import { riskyClick, riskyPress } from './risk';
import { checkScript, runScript } from './script';
import { covers } from './site';
import { outcomeTitle } from './session';

const user = (text: string) => ({ role: 'user', content: [{ type: 'text', text }], timestamp: 1 }) as AgentMessage;
const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const call = (id: string, stopReason = 'toolUse') => ({ role: 'assistant', api: 'x', provider: 'x', model: 'x', usage, stopReason, timestamp: 1,
  content: [{ type: 'toolCall', id, name: 'act', arguments: {} }] }) as unknown as AgentMessage;
const result = (id: string, text: string) => ({ role: 'toolResult', toolCallId: id, toolName: 'act', isError: false, timestamp: 1, content: [{ type: 'text', text }] }) as AgentMessage;
const run = (code: string, more: object = {}) => runScript({ code, signal: new AbortController().signal, call: async () => null, ...more });

test('page output from earlier requests is dropped, the current request keeps its own', () => {
  const page = 'x'.repeat(5000);
  const trimmed = trimOld([user('one'), call('a'), result('a', page), user('two'), call('b'), result('b', page)]);
  expect(JSON.stringify(trimmed[2]).length).toBeLessThan(600);
  expect(JSON.stringify(trimmed[5])).toContain(page);
});

test('a cut-off conversation gets an answer for every call and forgets half-written ones', () => {
  const fixed = repair([user('go'), call('a'), result('a', 'ok'), call('b'), call('c', 'aborted')], 'unknown outcome');
  expect(fixed.map(message => message.role)).toEqual(['user', 'assistant', 'toolResult', 'assistant', 'toolResult']);
  expect(JSON.stringify(fixed.at(-1))).toContain('unknown outcome');
});

test('compaction summarizes old turns and never strands a tool result', async () => {
  const messages = Array.from({ length: 40 }, (_, i) => [user(`task ${i} ${'word '.repeat(300)}`), call(`c${i}`), result(`c${i}`, 'done')]).flat();
  const summarize = vi.fn(async () => 'what happened');
  expect(await compact(messages, 1e6, summarize)).toBeUndefined();
  const shorter = (await compact(messages, 5000, summarize))!;
  expect(shorter.length).toBeLessThan(messages.length / 2);
  expect(JSON.stringify(shorter[0])).toContain('what happened');
  expect(shorter[1]!.role).not.toBe('toolResult');
});

test('risky actions stop for approval, ordinary ones do not', () => {
  const button = (name: string, kind = 'button') => riskyClick({ name, kind });
  for (const name of ['Delete', 'Send', 'Place your order', 'Pay $12', 'Move to trash', 'Publish now']) expect(button(name), name).toBe(true);
  for (const name of ['Search', 'Next page', 'Sent', 'Reply', 'Open', 'Select']) expect(button(name), name).toBe(false);
  expect(button('How to delete a file', 'link')).toBe(false);
  const field = { kind: 'text', form: 'Search', editable: true, multiline: false };
  expect(riskyPress('Enter', field)).toBe(false);
  expect(riskyPress('Enter', { ...field, form: 'Send' })).toBe(true);
  expect(riskyPress('Enter', { ...field, multiline: true })).toBe(true);
  expect(riskyPress('#', { kind: 'page', form: '', editable: false, multiline: false })).toBe(true);
  expect(riskyPress('Escape', { kind: 'page', form: '', editable: false, multiline: false })).toBe(false);
});

test('scripts have logic and browser calls but no way out', async () => {
  const calls: unknown[] = [];
  const done = await run(`let sum = 0; for (const x of args.list) { await browser.click('b' + x); sum += x; } console.log('sum', sum); return { sum, fetch: typeof fetch, chrome: typeof chrome, document: typeof document };`,
    { args: { list: [1, 2, 3] }, call: async (_name: string, arg: unknown) => { calls.push(arg); return 'ok'; } });
  expect(done).toEqual({ value: { sum: 6, fetch: 'undefined', chrome: 'undefined', document: 'undefined' }, logs: ['sum 6'] });
  expect(calls).toEqual([{ click: 'b1' }, { click: 'b2' }, { click: 'b3' }]);
});

test('scripts report failures and cannot run forever', async () => {
  expect((await run('await browser.click("x")', { call: async () => { throw new Error('no such control'); } })).error).toBe('no such control');
  expect((await run('try { await browser.click("x") } catch (e) { return "caught " + e.message }', { call: async () => { throw new Error('nope'); } })).value).toBe('caught nope');
  expect((await run('while (true) {}')).error).toBeTruthy();
  expect((await run('for (;;) await browser.text()', { maxCalls: 20 })).error).toContain('more than 20');
  expect(await checkScript('return 1 +')).toContain('SyntaxError');
  expect(await checkScript('await browser.click(args.a); return 1')).toBeUndefined();
}, 15000);

test('the same job with other details is recognized as repeated', async () => {
  expect(similar('delete mails from Shop', 'please delete the mails from Bob')).toBe(true);
  expect(similar('delete mails from Shop', 'summarize this article')).toBe(false);
  const data = new Map<string, any>();
  const memory = memoryFor({ get: async key => data.get(key), set: async (key, value) => void data.set(key, value) });
  expect(await memory.remember('https://a.test', 'delete mails from Shop', 'one')).toBeUndefined();
  expect(await memory.remember('https://b.test', 'delete mails from Bob', 'two')).toBeUndefined();
  expect((await memory.remember('https://a.test', 'delete mails from Bob', 'two'))?.goal).toBe('delete mails from Shop');
});

test('page differences count repeated lines', () => {
  expect(addedLines(['a', 'b', 'a'], ['a', 'c', 'b', 'a', 'a'])).toEqual(['c', 'a']);
});

test('site changes apply under their path', () => {
  const change = { id: '1', name: '', css: '', inserts: [], path: '/feed*', on: true, at: 0 };
  expect(covers(change, '/feed/top')).toBe(true);
  expect(covers(change, '/')).toBe(false);
  expect(covers({ ...change, path: '/' }, '/any')).toBe(true);
});

test('finished steps are labelled by what they touched and why they stopped', () => {
  expect(outcomeTitle('1. clicked button "Go"\n2. FAILED: No field is named "Find".\n(1 later steps were not run)\n\npage: x'))
    .toBe('clicked button "Go", could not continue: No field is named "Find".');
});
