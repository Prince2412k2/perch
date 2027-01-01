import { expect, test } from 'vitest';
import { bundle } from './mods';
import { assetsOf, filesNamed, filled, type Change } from './site';

const leaf = { type: 'image/png', data: 'QUJD' };
const change = (more: Partial<Change>): Change => ({ id: 'a', name: 'a', css: '', inserts: [], path: '/', on: true, at: 1, assets: { '/files/leaf.png': 'x1' }, ...more });

test('a file the user gave is put in where it is named, and an address that only looks like one is left alone', () => {
  const css = 'body{background:url("/files/leaf.png")} i{background:url(https://a.test/files/leaf.png)} b{background:url(/files/other.png)}';
  expect(filesNamed(css)).toEqual(['/files/leaf.png', '/files/other.png']);
  const [done] = filled([change({ css, inserts: [{ selector: 'h1', position: 'after', html: '<img src="/files/leaf.png">' }] })], { x1: leaf });
  expect(done!.css).toBe('body{background:url("data:image/png;base64,QUJD")} i{background:url(https://a.test/files/leaf.png)} b{background:url(/files/other.png)}');
  expect(done!.inserts[0]!.html).toBe('<img src="data:image/png;base64,QUJD">');
  expect(assetsOf([change({}), change({})])).toEqual(['x1']);
  expect(bundle('https://a.test', [change({ js: 'mod.el("img", { src: "/files/leaf.png" })' })], {}, { x1: leaf })).toContain('src: "data:image/png;base64,QUJD"');
});
