import { afterEach, expect, it, vi } from 'vitest';
import { followTheme, nextTheme, themeOf } from './theme';
afterEach(() => vi.unstubAllGlobals());
it('follows the system until the user chooses, and again after auto', () => {
  const heard = new Set<() => void>(), system = { matches: false, addEventListener: (_: string, work: () => void) => heard.add(work), removeEventListener: (_: string, work: () => void) => heard.delete(work) };
  vi.stubGlobal('matchMedia', () => system);
  const nights: boolean[] = [], turn = (on: boolean) => { system.matches = on; heard.forEach(work => work()); };
  const shade = followTheme((_, night) => nights.push(night));
  turn(true); shade.set('light'); turn(true); shade.set('dark'); turn(false); shade.set('auto'); shade.stop();
  expect(nights).toEqual([false, true, false, false, true, true, false]); expect(heard.size).toBe(0);
  expect([themeOf('x'), themeOf('dark'), nextTheme('auto'), nextTheme('light'), nextTheme('dark')]).toEqual(['auto', 'dark', 'light', 'dark', 'auto']);
});
