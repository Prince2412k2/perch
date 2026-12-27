import { expect, it } from 'vitest';
import { contrast, parse, tokens } from '../kit/theme';
import { verdictOf } from './review';
import { trimOld } from './compact';
import { bundled } from './bundled';
import { kitTypes } from './kit';

it('every theme stays legible, whatever colors are chosen', () => {
  const colors = ['#000000', '#ffffff', '#10201b', '#f4efe6', '#777777', '#ff0000', '#0a0a40', '#ffe600', '#2b2b2b', '#c0c0c0'];
  for (const base of colors) for (const accent of colors) {
    const made = tokens({ base, accent }), on = (text: string, ground: string) => contrast(parse(made[text]!), parse(made[ground]!));
    const name = `${base} ${accent}`;
    for (const ground of ['--bg', '--raised', '--hover']) { expect(on('--ink', ground), `ink ${ground} ${name}`).toBeGreaterThan(4.5); expect(on('--muted', ground), `muted ${ground} ${name}`).toBeGreaterThan(3.8); }
    expect(on('--on-accent', '--accent'), `button ${name}`).toBeGreaterThan(4.4);
  }
});
it('reads the verdict and defaults to more work', () => {
  expect(verdictOf('VERDICT: SHIP\nSEEN: x').ship).toBe(true);
  expect(verdictOf('**VERDICT: REVISE**\n1. x').ship).toBe(false);
  expect(verdictOf('Looks fine, ship it').ship).toBe(false);
});
it('old screenshots are not sent again', () => {
  const picture = { role: 'toolResult', toolCallId: 'a', toolName: 'screenshot', isError: false, timestamp: 1, content: [{ type: 'image', data: 'AAAA', mimeType: 'image/jpeg' }] } as any;
  const user = { role: 'user', content: 'next', timestamp: 1 } as any;
  expect(JSON.stringify(trimOld([picture, user]))).not.toContain('AAAA');
  expect(JSON.stringify(trimOld([user, picture]))).toContain('AAAA');
});
it('ships skills and components as files', () => {
  const paths = bundled.map(file => file.path);
  for (const path of ['/skills/ui-direction.md', '/skills/ui-review.md', '/kit/README.md', '/kit/index.tsx', '/kit/kit.css']) expect(paths).toContain(path);
  // Every component the notes promise exists.
  const index = bundled.find(file => file.path === '/kit/index.tsx')!.text!;
  for (const name of ['mount', 'Graph', 'Window', 'Split', 'Command', 'List', 'useSite', 'operate']) expect(index).toContain(name);
});
it('guides outlast the page output they came with', () => {
  const start = { role: 'toolResult', toolCallId: 'a', toolName: 'start_design', isError: false, timestamp: 1, content: [{ type: 'text', text: '<guides>\nKeep me' }, { type: 'text', text: `Layout ${'x'.repeat(900)}END` }, { type: 'image', data: 'AAAA', mimeType: 'image/jpeg' }] } as any;
  const later = JSON.stringify(trimOld([start, { role: 'user', content: 'next', timestamp: 1 } as any]));
  expect(later).toContain('Keep me'); expect(later).toContain('Layout'); expect(later).not.toContain('END'); expect(later).not.toContain('AAAA');
});
it('the types of the kit are complete enough to use it unread', () => {
  const types = kitTypes(bundled);
  for (const part of ['mount(mod: Mod, ui: ReactNode', 'type MountOptions = {', 'type Theme = {', 'density?:', 'List<T>({ items', 'type RowProps', 'Graph({ nodes', 'type GraphNode', 'Window({ mod', 'useStored<T>(', 'operate(', 'IconName: search close', 'type Action']) expect(types).toContain(part);
  expect(types).not.toMatch(/parse\(|createContext|luminance/);
  expect(types.length).toBeLessThan(9000);
});
