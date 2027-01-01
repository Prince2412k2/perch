import 'fake-indexeddb/auto';
import { expect, test } from 'vitest';
import { workspace } from './files';

test('a new copy of a site takes the place of the old one and touches nothing else', async () => {
  const held = new Map<string, string>();
  class Files { put(path: string, text: string) { held.set(path, text); } put_binary(path: string) { held.set(path, ''); } remove(path: string) { for (const name of [...held.keys()]) if (name === path || name.startsWith(`${path}/`)) held.delete(name); } run() { return [...held.keys()].sort().join(' '); } free() {} }
  const files = workspace(async () => ({ Files: Files as any })), a = 'https://a.test', b = 'https://b.test';
  await files.write(a, [{ path: '/site/old.js', text: '1' }, { path: '/site/both.js', text: 'old' }, { path: '/mods/x/style.css', text: 'x' }, { path: '/notes/n.md', text: 'n' }, { path: '/libs/l.js', text: 'l' }, { path: '/sitemap.txt', text: 's' }]);
  await files.write(b, [{ path: '/site/old.js', text: 'b' }]);
  expect(await files.shell(a, 'ls')).toContain('/site/old.js');
  await files.replace(a, '/site', [{ path: '/site/both.js', text: 'new' }, { path: '/site/new.js', text: '2' }]);
  expect(await files.shell(a, 'ls')).toBe('/libs/l.js /mods/x/style.css /notes/n.md /site/both.js /site/new.js /sitemap.txt');
  expect((await files.below(a, '/')).map(entry => entry.path).sort()).toEqual(['/libs/l.js', '/mods/x/style.css', '/notes/n.md', '/site/both.js', '/site/new.js', '/sitemap.txt']);
  expect((await files.read(a, '/site/both.js'))?.text).toBe('new');
  expect((await files.read(b, '/site/old.js'))?.text).toBe('b');
});
