import { expect, test } from 'vitest';
import { kindOf, memoryFor } from './learn';
const store = () => { const data = new Map<string, any>(); return { get: async (key: string) => structuredClone(data.get(key)), set: async (key: string, value: unknown) => void data.set(key, value) }; };
const at = 'https://shop.test';

test('steps repeated a third time are offered as a tool, once, whatever the jobs were', async () => {
  const memory = memoryFor(store()), filter = ['clicked button "Filter"', 'set "Brand"', 'pressed Enter'];
  expect(await memory.repeated(at, 'find oats', [{ steps: ['opened https://shop.test/list/1', ...filter] }])).toBeUndefined();
  expect(await memory.repeated(at, 'compare milk', [{ steps: [...filter, 'clicked link "Milk 12"'], code: 'await browser.click("Filter")' }])).toBeUndefined();
  const habit = await memory.repeated(at, 'cheapest tea', [{ steps: ['clicked button "Menu"', ...filter] }]);
  expect(habit).toMatchObject({ steps: filter, times: 3, code: 'await browser.click("Filter")' });
  expect(habit!.goals).toEqual(['find oats', 'compare milk', 'cheapest tea']);
  expect(await memory.repeated(at, 'again', [{ steps: filter }])).toBeUndefined();
  expect(await memory.repeated('https://other.test', 'again', [{ steps: filter }])).toBeUndefined();
});
test('a script that goes to pages and reads them counts, a single loose click does not', async () => {
  const memory = memoryFor(store()), look = (page: string) => [{ steps: [`opened https://w.test/wiki/${page}`, 'read'], code: 'x' }];
  await memory.repeated(at, 'a', look('V8')); await memory.repeated(at, 'b', look('Rust'));
  expect((await memory.repeated(at, 'c', look('Go')))?.steps).toEqual(['opened w.test/wiki/*', 'read']);
  for (const goal of ['d', 'e', 'f']) expect(await memory.repeated(at, goal, [{ steps: ['clicked button "Next"', 'opened https://w.test/x'] }])).toBeUndefined();
});
test('what differs is left out, and forgetting a job forgets its steps', async () => {
  expect(kindOf('opened https://w.test/orders/12345/items?page=2&q=x')).toBe('opened w.test/orders/*/*?page&q');
  expect(kindOf('clicked row "Order 981"')).toBe('clicked row "Order #"');
  const memory = memoryFor(store());
  await memory.remember(at, 'secret job', 'x'); await memory.repeated(at, 'secret job', [{ steps: ['set "a"', 'pressed Enter'] }]);
  await memory.clear(at);
  expect(JSON.stringify(await memory.load(at))).not.toContain('secret');
});
