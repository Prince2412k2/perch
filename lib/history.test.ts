import { expect, test } from 'vitest';
import { commit, graph, versioned, type History } from './history';
import type { Change } from './site';

const change = (id: string, css = 'a{}'): Change => ({ id, name: id, css, inserts: [], path: '/', on: true, at: 1 });
const memory = () => { const map = new Map<string, unknown>(); return { get: async <T>(key: string) => map.get(key) as T | undefined, set: async (key: string, value: unknown) => void map.set(key, value) }; };

test('going back and changing something starts a branch', () => {
  let history: History = commit({ versions: [] }, []);
  history = commit(history, [change('dark')]);
  const dark = history.head!;
  history = commit(history, [change('dark', 'b{}')]);
  history = commit({ ...history, head: dark }, [change('dark'), change('wide')]);
  const rows = graph(history);
  expect(rows.map(row => row.label)).toEqual(['Added wide', 'Edited dark', 'Added dark', 'Changed the site']);
  expect(rows.map(row => row.lane)).toEqual([1, 0, 0, 0]);
  expect(rows.filter(row => row.current).map(row => row.label)).toEqual(['Added wide']);
  expect(commit(history, [change('wide'), change('dark')]).versions).toHaveLength(4);
});

test('every save can be gone back to', async () => {
  let saved: Change[] = [];
  const sites = versioned({ get: async () => saved, set: async (_origin: string, next: Change[]) => { saved = next; } }, memory());
  await sites.set('o', [change('dark')]);
  await sites.set('o', []);
  const rows = await sites.rows('o');
  expect(rows.map(row => row.label)).toEqual(['Removed dark', 'Added dark', 'Original site']);
  expect(await sites.restore('o', rows[1]!.id)).toEqual(['dark']);
  expect(saved.map(item => item.id)).toEqual(['dark']);
  expect((await sites.rows('o')).find(row => row.current)!.label).toBe('Added dark');
});
