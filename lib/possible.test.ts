import { expect, it } from 'vitest';
import { facing, limits, meansOf, ruledOut, wall, weigh, type Means } from './possible';

const chrome: Means = { code: 'yes', input: true, tabs: true, downloads: true, design: true }, safari: Means = { code: 'no', input: false, tabs: true, downloads: false, design: false };
it('a job that can be done goes on without a word, hard ones too', () => {
  for (const needs of [['code', 'site_data', 'many_pages'], ['code', 'send_or_change', 'files'], []]) expect(weigh({ verdict: 'possible', needs, by: 'Move to' }, chrome, 3, true)).toMatch(/Go on\. Do not mention this check\.$/);
  expect(weigh({ verdict: 'possible', needs: ['code'] }, { ...chrome, code: 'switch' }, 0)).toMatch(/Go on/);
});
it('a no that the facts do not carry is sent back for a test', () => {
  const said = weigh({ verdict: 'not', needs: ['code', 'site_data'], missing: 'the board cannot be rebuilt' }, chrome, 0);
  expect(said).toContain('nothing was tested'); expect(said).toContain('the board cannot be rebuilt');
  expect(weigh({ verdict: 'partly', needs: ['many_pages'] }, chrome, 0)).toContain('Run one small test');
  expect(weigh({ verdict: 'not', needs: ['site_data'], tested: 'the list is empty for this account' }, chrome, 2)).toMatch(/^By what[\s\S]*Tell the user the one reason/);
});
it('what this browser or any browser cannot do stands', () => {
  expect(weigh({ verdict: 'not', needs: ['always_on'] }, chrome, 0)).toMatch(/always_on: NO[\s\S]*nearest thing that works/);
  expect(weigh({ verdict: 'possible', needs: ['code'] }, safari, 0)).toMatch(/Not all of it/);
  expect(weigh({ verdict: 'partly', needs: ['code', 'server'], works: 'a list in this browser' }, chrome, 0)).toContain('what works (a list in this browser)');
});
it('changing something on the site needs a control or request that was really seen', () => {
  const job = { verdict: 'possible' as const, needs: ['code', 'send_or_change'] };
  for (const by of [undefined, 'Move to floor']) { const said = weigh({ ...job, by }, chrome, 3); expect(said).toMatch(/NOT SEEN/); expect(said).toMatch(/Not settled yet/); expect(said).not.toMatch(/Go on\./); }
  expect(weigh({ ...job, by: 'Move to floor' }, chrome, 3, true)).toMatch(/“Move to floor” is there[\s\S]*Go on\./);
});
it('the reviewer takes only a no that facts or a test carry', () => {
  expect(ruledOut({ verdict: 'partly', needs: ['code', 'other_people'], missing: 'marks on the phone' }, chrome)).toBe('marks on the phone');
  expect(ruledOut({ verdict: 'partly', needs: ['code'], missing: 'looks hard' }, chrome)).toBe('');
  expect(ruledOut({ verdict: 'partly', needs: ['code'], missing: 'no such data', tested: 'looked' }, chrome)).toBe('no such data');
  expect(ruledOut({ verdict: 'possible', needs: ['server'], missing: 'x' }, chrome)).toBe('');
});
it('names that are not needs are left out, whatever they are', () => { expect(weigh({ verdict: 'possible', needs: ['toString', 'x'] }, chrome, 0)).toBe('Go on. Do not mention this check.'); });
it('the instructions say what this very browser can do', async () => {
  const host = { page: async () => '', where: async () => ({ title: '', url: '' }) } as any;
  expect(limits(await meansOf(host))).toContain('cannot run your code');
  expect((await meansOf({ ...host, code: { ready: async () => { throw new Error('off'); } } })).code).toBe('switch');
  expect(limits(chrome)).toContain('Your code can run in pages:');
});
it('the same wall is known again behind other references, and another name is another thing', () => {
  expect(wall('1. clicked “Go”\n2. FAILED: ab12 is covered by qk7 at 120, 44\nmore')).toBe(wall('1. FAILED: zz9 is covered by mm33 at 10, 4'));
  expect(wall('1. FAILED: No control matches "Save"')).not.toBe(wall('1. FAILED: No control matches "Send"'));
  expect(facing(1)).toBe(''); expect(facing(2)).toContain('second time'); expect(facing(3)).toContain('Stop trying');
});
