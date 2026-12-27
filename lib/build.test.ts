import { expect, it } from 'vitest';
import { entryOf, pin, splitImport } from './build';

it('knows when code needs compiling', () => {
  const at = (path: string, text = '') => ({ path: `/mods/a/${path}`, text });
  expect(entryOf([at('main.tsx')], '/mods/a')).toBe('/mods/a/main.tsx');
  expect(entryOf([at('main.js', 'await mod.ready;\nconst x = await import("y");')], '/mods/a')).toBeUndefined();
  expect(entryOf([at('main.js', "import * as d3 from 'd3';")], '/mods/a')).toBe('/mods/a/main.js');
});
it('splits package names from what is inside', () => {
  expect(splitImport('@scope/pkg/deep/x.css')).toEqual({ name: '@scope/pkg', inner: '/deep/x.css' });
  expect(splitImport('react-dom/client')).toEqual({ name: 'react-dom', inner: '/client' });
});
it('keeps one copy of a shared library', () => {
  expect(pin('https://esm.sh/react@^19.0.0/jsx-runtime?target=es2022', { react: '19.1.0' })).toBe('https://esm.sh/react@19.1.0/jsx-runtime?target=es2022');
  expect(pin('https://esm.sh/@a/b@2/es2022/b.mjs', { '@a/b': '2.0.1' })).toBe('https://esm.sh/@a/b@2.0.1/es2022/b.mjs');
  expect(pin('https://esm.sh/other@1.0.0', { react: '19.1.0' })).toBe('https://esm.sh/other@1.0.0');
});
