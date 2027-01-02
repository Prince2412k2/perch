// Whether something can be done at all, judged by what this browser and this site really offer and not by a feeling.
import type { Host } from './driver';

/** What this copy of the agent has, as facts. `code`: whether its code can run in pages, `switch` when the user has to allow it first. */
export type Means = { code: 'yes' | 'switch' | 'no'; input: boolean; tabs: boolean; downloads: boolean; design: boolean };
export async function meansOf(host: Host, design = false): Promise<Means> {
  return { code: !host.code ? 'no' : await host.code.ready().catch(() => false) ? 'yes' : 'switch', input: !!host.input, tabs: !!host.tabs, downloads: !!host.download, design };
}

/** For the instructions: the same for a whole task, so that it costs nothing but its few words. */
export const limits = (means: Means) => `What is possible here
- ${means.code === 'no' ? 'This browser cannot run your code in pages. A site can be changed with css and inserted html only: looks, layout, hiding, fixed content. Nothing that reacts, loads or calculates.'
  : means.code === 'switch' ? 'Your code can run in pages once the user has turned on one switch; you are asked to do that when you first save code. Count it as possible.'
  : 'Your code can run in pages: new interface, features and functions, on the site’s own data.'}
- ${means.input ? 'Clicks and typing are real input.' : 'Clicks and typing are scripted here. A few sites ignore that; try before you say so.'}${means.tabs ? ' Other tabs and sites are within reach.' : ' Only this site is within reach.'}
- Never possible, on any site: anything that must go on while the browser is closed or the page is not open (watching, schedules, alerts at night), a server or database of its own, changes that other visitors see, getting past a login, a paywall or a limit of the site, data that neither the page nor its servers give this user.
- Before a job that builds something, or has many steps and may not work, call check_possible in the same turn as your first look. That is every build and every long job; never questions, single steps or restyles.
- possible: go on, and say nothing about it. partly: tell the user in one bubble what will work and what will not, then do the part that works, unless that part alone is of no use to them; then ask. Say once more in your last message what does not work: what you say along with a step folds away. not: one plain reason and the nearest thing that does work, as an offer.
- Hard, long, new to you or ugly is not impossible. If you are not sure, run one small test before you say no. Never say no because of what a site usually does.`;

export type Finding = { verdict: 'possible' | 'partly' | 'not'; works?: string; missing?: string; needs?: string[]; tested?: string; /** The control or request that does what has to change on the site. */ by?: string };
/** What an idea can need, and what is true about it here. Nothing: no objection. */
const needs: Record<string, (means: Means, site: { calls: number; by?: string; found?: boolean }) => string> = {
  code: means => means.code === 'no' ? 'NO: this browser cannot run code in pages. Css and fixed html still work.' : means.code === 'switch' ? 'YES, after the user turns on one switch. That is asked for when you save.' : 'YES: code runs in pages here.',
  site_data: (_means, { calls }) => calls ? `LIKELY: the shape of ${calls} of the site’s own requests is known. Look at network action="map".` : 'UNKNOWN: none of the site’s requests were seen yet. Use the page or reload it, then look at network; or read what the page shows.',
  other_site: means => means.tabs ? 'YES for you, by going there. NO for code that stays in the page: it can only use its own site.' : 'NO: only this site is within reach.',
  many_pages: () => 'YES: one run_script can go through them.',
  send_or_change: (_means, { by, found }) => found ? `YES: “${by}” is there. Use it, or a function with @writes, after the user’s approval. Pipelines only read.`
    : `NOT SEEN: ${by ? `no control on this page and no known request is called “${by}”` : 'no control or request was named that does it'}. Only what the site itself offers can change something there.`,
  files: means => means.downloads ? 'YES: save_file, and upload of files the user gave.' : 'PARTLY: files the user gave can be used; saving to the computer depends on the browser.',
  login: () => 'ONLY if the user is signed in already, or signs in themselves. Ask them to, then go on.',
  always_on: () => 'NO: nothing runs while the browser is closed or the page is not open. Nearest: do it each time the page is opened, or whenever they ask.',
  server: () => 'NO: there is no server. Nearest: keep it in this browser, for this user.',
  other_people: () => 'NO: changes show only in this browser. Nearest: a file, or text to send them.',
};
export const needNames = Object.keys(needs);

/** The facts beside the verdict, and what follows from it. A no that the facts do not carry is sent back. */
export function weigh({ verdict, works, missing, needs: named = [], tested, by }: Finding, means: Means, calls: number, found = false): string {
  const known = named.filter(name => Object.hasOwn(needs, name)), facts = known.map(name => ({ name, is: needs[name]!(means, { calls, by: by?.trim().slice(0, 80), found }) }));
  const blocked = facts.filter(({ is }) => /^(NO|ONLY)\b/.test(is)), list = facts.map(({ name, is }) => `- ${name}: ${is}`).join('\n');
  const unseen = facts.some(({ is }) => is.startsWith('NOT SEEN'));
  const after = verdict === 'possible' ? blocked.length ? 'Not all of it, by these facts. Leave out or replace what is marked NO and tell the user in one bubble, before you build.' : unseen ? 'Not settled yet. Look for the site’s own control for it (read with find, open its menus or the item itself) or the request (network), then call this again with its exact name in by. If there is none, the verdict is partly or not: keeping it in this browser only is not the same, so say so.' : 'Go on. Do not mention this check.'
    : !blocked.length && !tested?.trim() ? `Nothing above rules it out, and nothing was tested. Run one small test of the doubtful part now (${missing?.trim().slice(0, 160) || 'what you doubt'}), then decide by what it shows.`
    : verdict === 'partly' ? `Tell the user in one bubble: what works${works?.trim() ? ` (${works.trim().slice(0, 200)})` : ''}, and what does not and why. Then do the part that works, unless it is of no use alone; then ask.`
    : 'Tell the user the one reason in plain words and offer the nearest thing that works. Do not start on something else unasked.';
  return [...(list ? ['By what is true here:', list] : []), after].join('\n');
}

/** What stands in the way, without what differs from try to try: references and numbers. Names stay, so that two missing buttons are two things. */
export const wall = (error: string) => (error.split('\n').find(line => line.includes('FAILED')) ?? error.split('\n').find(line => line.trim()) ?? '').replace(/^\d+\. /, '').replace(/\b[a-z]{2}\d+\b/g, '*').replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().slice(0, 200).toLowerCase();
/** Said with the second and every later run into the same thing, however it was tried. */
export const facing = (times: number) => times < 2 ? '' : times === 2
  ? 'This is the second time the same thing stands in the way. Do not try it in that form again. If there is a really different route, take it once. If not, stop here and tell the user what is done, what blocks the rest, and the nearest thing that works.'
  : `The same thing has stood in the way ${times} times. Stop trying. Tell the user now what is done, what blocks the rest, and the nearest thing that works.`;
/** What the reviewer may take as settled: only a no that the facts or a test carry. */
export function ruledOut({ verdict, missing, needs: named = [], tested }: Finding, means: Means): string {
  const firm = !!tested?.trim() || named.some(name => Object.hasOwn(needs, name) && /^(NO|ONLY)\b/.test(needs[name]!(means, { calls: 0 })));
  return verdict !== 'possible' && firm ? missing?.trim().slice(0, 400) ?? '' : '';
}
