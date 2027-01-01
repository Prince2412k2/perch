import { expect, test } from 'vitest';
import { commit, graph, pageOf, versioned, type History } from './history';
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
  expect(await sites.restore('o', rows[1]!.id)).toEqual({ names: ['dark'], page: undefined });
  expect(saved.map(item => item.id)).toEqual(['dark']);
  expect((await sites.rows('o')).find(row => row.current)!.label).toBe('Added dark');
});

test('one task is one version, however often it saves', async () => {
  let saved: Change[] = [];
  const kept = new Map<string, unknown>(), assets = { get: async (id: string) => kept.get(id) as any, set: async (id: string, value: unknown) => void (value ? kept.set(id, value) : kept.delete(id)) };
  const sites = versioned({ assets, get: async () => saved, set: async (_origin: string, next: Change[]) => { saved = next; } }, memory());
  const first = { task: 't1', label: 'add this in bg', page: 'https://a.test/tasks?id=4' };
  await assets.set('one', {}); await assets.set('two', {});
  await sites.set('o', [{ ...change('bg'), assets: { '/files/a.png': 'one' } }], first);
  await sites.set('o', [{ ...change('bg', 'b{}'), assets: { '/files/b.png': 'two' } }], first);
  await sites.set('o', [{ ...change('bg', 'b{}'), assets: { '/files/b.png': 'two' } }, change('wide')], first);
  let rows = await sites.rows('o');
  expect(rows.map(row => [row.label, row.what])).toEqual([['add this in bg', 'Added bg, Added wide'], ['Original site', undefined]]);
  expect([...kept.keys()]).toEqual(['two']);
  await sites.set('o', [change('bg')], { task: 't2', label: 'plain again', page: 'https://a.test/' });
  rows = await sites.rows('o');
  expect(rows.map(row => row.label)).toEqual(['plain again', 'add this in bg', 'Original site']);
  expect(await sites.restore('o', rows[1]!.id)).toEqual({ names: ['bg', 'wide'], page: 'https://a.test/tasks?id=4' });
  await sites.set('o', [], { task: 't3', label: 'start over' });
  expect((await sites.rows('o')).map(row => row.lane)).toEqual([1, 0, 0, 0]);
  // A task that takes back all it did leaves no version behind.
  await sites.set('o', rows.length ? [{ ...change('bg', 'b{}'), assets: { '/files/b.png': 'two' } }, change('wide')] : [], { task: 't3', label: 'start over' });
  expect((await sites.rows('o')).filter(row => row.current).map(row => row.label)).toEqual(['add this in bg']);
});

test('the site as it was is always there to go back to', () => {
  let history: History = commit({ versions: [] }, []);
  const first = history.head;
  for (let i = 0; i < 90; i++) history = commit(history, [change('dark', `a{top:${i}px}`)]);
  expect(history.versions).toHaveLength(60);
  expect(history.versions[0]!.id).toBe(first);
  expect(history.versions[1]!.parent).toBe(first);
});

test('a version from before pages were written down leads to where its change applies', () => {
  let history: History = commit({ versions: [] }, []);
  history = commit(history, [{ ...change('board'), path: '/board*' }]);
  expect(pageOf(history, history.head!)).toBe('/board');
});
