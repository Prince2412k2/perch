import { expect, it } from 'vitest';
import type { CodexSettings } from './device';
import { createSignIn, patience } from './signin';

const device = { id: 'secret-device-id', code: 'ABCD-1234', interval: 8000 };
const settings = { provider: 'codex', model: 'asked', secret: 'token', refresh: 'again', expires: 1 } as CodexSettings;
/** A browser whose background can be stopped: `boot` starts a new one on what was stored. */
function browserWith(answer: (times: number) => CodexSettings | undefined | Promise<CodexSettings | undefined>) {
  let stored: any, clock = 0, polls = 0, alive = 0;
  const saved: CodexSettings[] = [], ended: any[] = [], log: string[] = [], awake: boolean[] = [];
  const boot = () => { const me = ++alive; return createSignIn({
    store: { get: async () => structuredClone(stored), set: async value => { stored = structuredClone(value); } },
    start: async () => device, poll: async () => answer(++polls), save: async value => void saved.push(value), finished: value => ended.push(value), awake: on => awake.push(on), log: event => log.push(event),
    now: () => clock, sleep: ms => new Promise(done => setTimeout(() => { clock += ms; if (me === alive) done(); })) }); };
  return { boot, saved, ended, log, awake, polls: () => polls, late: (ms: number) => { clock += ms; } };
}
const until = async (what: () => boolean) => { for (let i = 0; i < 4000 && !what(); i++) await new Promise(done => setTimeout(done)); expect(what()).toBe(true); };

it('logs in after a slow approval, and the page never gets what the code is asked about with', async () => {
  const all = browserWith(times => times > 60 ? settings : undefined), login = all.boot();
  await login.start('gpt', 7); await login.note({ opened: 8 });
  expect(await login.view()).toEqual({ state: 'waiting', code: 'ABCD-1234' });
  await until(() => all.saved.length === 1);
  await until(() => all.ended.length === 1);
  expect(all.saved[0]!.model).toBe('gpt'); expect(all.ended[0]).toMatchObject({ page: 7, opened: 8 }); expect(await login.view()).toEqual({ state: 'done' });
  await login.forget(); expect(await login.view()).toEqual({ state: 'none' }); expect(all.awake.at(-1)).toBe(false);
});
it('goes on after the browser stopped the background, once', async () => {
  let yes = false; const all = browserWith(() => yes ? settings : undefined);
  await all.boot().start('gpt'); await until(() => all.polls() > 2);
  const next = all.boot(); await Promise.all([next.resume(), next.resume()]); yes = true;
  await until(() => all.saved.length === 1); await new Promise(done => setTimeout(done, 30)); expect(all.saved.length).toBe(1);
});
it('a lost connection is not the end, a refusal is', async () => {
  const all = browserWith(times => { if (times < 4) throw new TypeError('Failed to fetch'); return settings; });
  await all.boot().start('gpt'); await until(() => all.saved.length === 1);
  const refused = browserWith(() => { throw new Error('Device verification stopped (400).'); }), login = refused.boot();
  await login.start('gpt'); await until(() => refused.log.includes('failed')); await new Promise(done => setTimeout(done, 5)); expect(await login.view()).toEqual({ state: 'failed', problem: 'Device verification stopped (400).' });
});
it('the code runs out, and what was cancelled is never saved', async () => {
  const all = browserWith(() => undefined), login = all.boot();
  await login.start('gpt'); all.late(patience); await until(() => all.log.includes('timeout')); await new Promise(done => setTimeout(done, 5)); expect((await login.view()).state).toBe('failed');
  let give = (_: CodexSettings) => {}; const slow = browserWith(() => new Promise(done => { give = done; })), other = slow.boot();
  await other.start('gpt'); await until(() => slow.polls() === 1); await other.cancel(); give(settings); await new Promise(done => setTimeout(done, 20));
  expect(slow.saved).toEqual([]); expect(await other.view()).toEqual({ state: 'none' });
});
