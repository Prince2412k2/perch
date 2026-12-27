import { describe, expect, it, vi } from 'vitest';
import { cloneSite, cssLinks, pathFor, unpack } from './clone';
import { redact } from './input';
import { acts, bundle, fromFiles, functionsFor, program, toFiles } from './mods';
import type { Change } from './site';

const change: Change = { id: '1', name: 'Better List!', css: '.a{}', inserts: [{ selector: 'ul', position: 'before', html: '<b>x</b>' }], path: '/list', on: true, at: 5,
  js: 'await mod.ready;', functions: [{ name: 'findItems', description: 'Finds items.\nFast.', params: { q: 'text to find' }, code: 'return args.q;', writes: true }] };

describe('site code', () => {
  it('survives being written as files and read back', () => {
    const { id, on, at, ...rest } = change;
    expect(toFiles(change).map(file => file.path)).toContain('/mods/better-list/functions/findItems.js');
    expect(fromFiles(toFiles(change), 'Better List!')).toEqual(rest);
  });
  it('counts as unchanged after storage reordered its fields', () => {
    const sorted = (value: any): any => Array.isArray(value) ? value.map(sorted) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sorted(value[key])])) : value;
    const again = fromFiles(toFiles({ ...change, css: 'new' }), change.name);
    expect(program(again)).toBe(program(sorted(change)));
    expect(program({ ...again, js: 'other()' })).not.toBe(program(change));
  });
  it('is only bundled when switched on, and offered only on its path', () => {
    expect(bundle('https://a.test', [{ ...change, on: false }])).toBe('');
    expect(() => new Function(bundle('https://a.test', [change]))).not.toThrow();
    expect(functionsFor([change], '/list/2').length).toBe(1);
    expect(functionsFor([change], '/').length).toBe(0);
  });
  it('recognizes code that acts on the world', () => {
    for (const code of ["fetch('/x', { method: 'POST' })", 'button.click()', 'fetch(url, { method, body })']) expect(acts(code)).toBe(true);
    expect(acts("return (await fetch('/api/items')).json()")).toBe(false);
  });
  it('hides credentials in requests', () => {
    expect(redact('q=milk&csrf_token=abc123&x=1')).toBe('q=milk&csrf_token=[hidden]&x=1');
    expect(redact('{"password":"hunter2","author":"Ann"}')).toBe('{"password":[hidden],"author":"Ann"}');
  });
});

describe('copying a site', () => {
  it('maps addresses to files that stay inside the copy', () => {
    expect(pathFor('https://a.test/', 'https://a.test', true)).toBe('/site/index.html');
    expect(pathFor('https://a.test/js/a.js?v=2', 'https://a.test')).toBe('/site/js/a@v=2.js');
    expect(pathFor('https://cdn.test:8080/x.css', 'https://a.test')).toBe('/site/_other/cdn.test_8080/x.css');
    expect(pathFor('https://a.test/%2e%2e%2f%2e%2e%2fmods/x', 'https://a.test')).not.toContain('..');
  });
  it('finds what styles refer to, and original sources', () => {
    expect(cssLinks('@import "b.css"; .a{background:url(/i.png)} .c{src:url("data:x")}', 'https://a.test/css/a.css')).toEqual(['https://a.test/css/b.css', 'https://a.test/i.png']);
    expect(unpack(JSON.stringify({ sources: ['webpack:///./src/app.ts', '../node_modules/x.js'], sourcesContent: ['let a', 'no'] }))).toEqual([{ path: '/site/_sources/src/app.ts', text: 'let a' }]);
  });
  it('follows references but leaves private machines alone', async () => {
    const fetcher = vi.fn(async (url: string) => url.endsWith('a.css') ? new Response('.a{background:url(i.png)}', { headers: { 'content-type': 'text/css' } })
      : url.endsWith('i.png') ? new Response(new Uint8Array([1, 2]), { headers: { 'content-type': 'image/png' } }) : new Response('', { status: 404 }));
    const { entries, skipped } = await cloneSite({ signal: new AbortController().signal, fetch: fetcher,
      page: { url: 'https://a.test/', html: '<p>', css: '', assets: ['https://a.test/a.css', 'http://192.168.0.1/admin.js', 'https://a.test/gone.js'] } });
    expect(entries.map(entry => entry.path).sort()).toEqual(['/site/_index.txt', '/site/a.css', '/site/i.png', '/site/index.html']);
    expect(skipped.length).toBe(1);
    expect(fetcher.mock.calls.some(([url]) => url.includes('192.168'))).toBe(false);
  });
});
