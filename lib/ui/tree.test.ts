import { expect, test, vi } from 'vitest';
vi.stubGlobal('matchMedia', () => ({ matches: false }));
const { pageName, place, strokes } = await import('./Tree');
const { commit, graph } = await import('../history');
const { shortModel } = await import('../labels');
const { took } = await import('./talk');
const change = (id: string, css = 'a{}') => ({ id, name: id, css, inserts: [], path: '/', on: true, at: 1 });

test('working on from an older version grows a branch out of its dot, and the old line stays', () => {
  let history = commit({ versions: [] }, []);
  history = commit(history, [change('a')]); const a = history.head!;
  history = commit(history, [change('a'), change('b')]);
  history = { ...history, head: a };
  history = commit(history, [change('a'), change('c')]);
  const rows = graph(history), lanes = 2;
  expect(rows.map(row => [row.label, row.lane, row.current])).toEqual([['Added c', 1, true], ['Added b', 0, false], ['Added a', 0, false], ['Changed the site', 0, false]]);
  // Past b in its own lane, then into a's dot.
  expect(strokes(rows[1]!, lanes).map(item => item.path)).toContain(`M${place(1, lanes)} 0V52`);
  expect(strokes(rows[2]!, lanes).some(item => item.path.startsWith(`M${place(1, lanes)} 0V11`) && item.path.endsWith(`H${place(0, lanes)}`))).toBe(true);
});
test('many branches still fit', () => { expect(place(11, 12)).toBeLessThanOrEqual(71); });
test('pages and times read like words', () => {
  expect([pageName('https://a.test/'), pageName('https://a.test/caf%C3%A9?x=1'), pageName('/board'), pageName()]).toEqual(['Home page', '/café', '/board', '']);
  expect([300, 15200, 159000, 74000].map(took)).toEqual(['', '15s', '2m 39s', '1m 14s']);
});
test('model names fit the bar', () => {
  expect(['Claude Sonnet 5.6', 'GPT-5.6 Terra', 'Gemini 3 Pro (preview)', 'llama3'].map(shortModel)).toEqual(['Sonnet 5.6', '5.6 Terra', 'Gemini 3 Pro', 'llama3']);
});
