import { expect, test, vi } from 'vitest';
vi.stubGlobal('matchMedia', () => ({ matches: false }));
const { layout } = await import('./Timeline');
const { commit, graph } = await import('../history');
const { shortModel } = await import('../labels');
const change = (id: string, css = 'a{}') => ({ id, name: id, css, inserts: [], path: '/', on: true, at: 1 });

test('working on from an older version starts a second line at its dot, and the old one stays', () => {
  let history = commit({ versions: [] }, [], 1);
  const origin = history.head!;
  history = commit(history, [change('a')], 2); const a = history.head!;
  history = commit(history, [change('a'), change('b')], 3); const b = history.head!;
  // Going there only moves the head.
  history = { ...history, head: a };
  expect(history.versions).toHaveLength(3);
  history = commit(history, [change('a'), change('c')], 4); const c = history.head!;
  const { dots, strokes } = layout(graph(history), 300), at = (id: string) => dots.find(dot => dot.id === id)!;
  expect(dots.map(dot => dot.id)).toEqual([origin, a, b, c]);
  expect(at(b).y).toBe(at(a).y);
  expect(at(c).y).toBeGreaterThan(at(a).y);
  expect(strokes).toHaveLength(3);
  expect(strokes[2]).toContain(`M${at(a).x} ${at(a).y}C`);
  expect(at(c).current).toBe(true);
});
test('forty versions keep their distance, and scroll', () => {
  let history = commit({ versions: [] }, [], 1);
  for (let i = 0; i < 39; i++) history = commit(history, [change('a', `a{top:${i}px}`)], i + 2);
  const { dots, width } = layout(graph(history), 280);
  expect(dots).toHaveLength(40); expect(dots[1]!.x - dots[0]!.x).toBe(17); expect(width).toBeGreaterThan(600);
});
test('model names fit the bar', () => {
  expect(['Claude Sonnet 5.6', 'GPT-5.6 Terra', 'Gemini 3 Pro (preview)', 'llama3'].map(shortModel)).toEqual(['Sonnet 5.6', '5.6 Terra', 'Gemini 3 Pro', 'llama3']);
});
