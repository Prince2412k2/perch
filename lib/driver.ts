// Turns the model's steps into page actions, whatever is hosting the page.
import { evaluated } from './mods';
import { clip, type PageCommands, type Result, type Step, type Target, type Upload } from './page';
import type { Dialog, Seen } from './input';
import { riskyClick, riskyPress, riskyQuestion, type ApprovalMode, carriesData } from './risk';
import type { Guard } from './guard';
import { hold, release } from './quiet';

export type TabInfo = { id: number; title: string; url: string; active: boolean; current: boolean };
export type Host = {
  /** Runs a page command in the agent's current tab, waiting for the page to exist. */
  page<K extends keyof PageCommands>(command: K, arg?: Parameters<PageCommands[K]>[0]): Promise<Awaited<ReturnType<PageCommands[K]>>>;
  where(): Promise<{ title: string; url: string }>;
  /** The small icon of the site it is on, PNG in base64. */
  icon?(): Promise<string | undefined>;
  navigate(url: string): Promise<void>;
  reload(): Promise<void>;
  /** One page back or forward. */
  travel?(by: 'back' | 'forward'): Promise<void>;
  /** Whether it can draw over the page, with its face beside it. */
  draws?: boolean;
  /** Tabs, downloads and messages that came from the page itself since the last time. */
  news?(): string[];
  /** Saves an address with the user's downloads and says under which name. */
  download?(url: string): Promise<string>;
  /** Resolves when the current tab has finished navigating. */
  loaded(): Promise<void>;
  tabs?: { list(): Promise<TabInfo[]>; open(url: string, background: boolean): Promise<number>; use(id: number, show: boolean): Promise<void>; close(id: number): Promise<void> };
  /** Real mouse and keyboard input, when the browser offers it. */
  input?: { ready(): Promise<boolean>; click(x: number, y: number, how?: string): Promise<void>; wheel(x: number, y: number, by: number): Promise<void>; move(x: number, y: number): Promise<void>; drag(from: { x: number; y: number }, to: { x: number; y: number }): Promise<void>; width(width?: number): Promise<void>; type(text: string): Promise<void>; key(combo: string): Promise<void>;
    /** Waits for the requests the last input caused. False when some are still open. */
    idle(): Promise<boolean>;
    dialog(): Dialog | undefined; answer(accept: boolean, text?: string): Promise<void>; answeredByUser(ms: number, signal: AbortSignal): Promise<string | undefined>;
    console(): Promise<string[]>; pdf(): Promise<string>;
    requests(): Seen[]; body(id: number): Promise<{ seen: Seen; text: string }> };
  /** Runs code inside the page itself, when the browser and the user allow it. */
  code?: { ready(): Promise<boolean>; /** Takes the user to the browser's switch and waits for it. */ setup(signal: AbortSignal): Promise<boolean>;
    run(code: string): Promise<{ value?: string; error?: string; logs: string[] }> };
  screenshot?(how?: { /** Through real input where possible: not limited to a few a second. */ direct: boolean }): Promise<{ data: string; mimeType: string }>;
};
export class Declined extends Error { constructor() { super('The user declined this action.'); } }

/** Allowing code for a task does not allow risky clicks, and the other way round. `setup` always asks. */
export type AskKind = 'action' | 'code' | 'setup';
export type Gate = { mode: (kind?: AskKind) => ApprovalMode; ask(title: string, detail: string, signal: AbortSignal, kind?: AskKind): Promise<boolean>;
  /** Before anything is done: waits until a message that just came in is understood, and throws if it changes the plan. */ turn?(): Promise<void>;
  /** Gives up waiting for `work` once the plan has changed. */ unless?<T>(work: Promise<T>): Promise<T> };
/** What the user is told about an address that takes something along. */
export const outgoing = (url: URL, brings?: { what: string; from?: string }) => `${brings ? `The address holds “${clip(brings.what, 60)}”${brings.from ? `, read on ${brings.from}` : ''}.` : 'The address holds a lot of text.'}\n${clip(url.href, 300)}`;
export type AgentStep = Step & { confirm?: string };

const quote = (text: string) => JSON.stringify(text);
const codes: Record<string, string> = { ' ': 'Space', space: 'Space' };

export function createDriver(host: Host, gate: Gate, fileFor?: (name: string) => Promise<Upload>, activity?: (text: string) => void, guard?: Guard) {
  /** Whether the user has just agreed to the step that the page now asks about once more. */
  let agreed = false;
  const asking = () => { const open = host.input?.dialog(); return open && `The page asks (${open.type === 'beforeunload' ? 'before leaving; unsaved changes would be lost' : open.type}): ${JSON.stringify(open.message)}`; };
  async function allow(risky: boolean, title: string, why: string, signal: AbortSignal) {
    const mode = gate.mode();
    if (mode === 'off' || mode === 'risky' && !risky) return;
    const place = await host.where();
    // What the model gives as its reason is marked as its words: a page may have talked it into them.
    if (!await gate.ask(title, [why && why === reason ? `It says: ${why}` : why, `On ${new URL(place.url).host}`].filter(Boolean).join('\n'), signal)) throw new Declined();
    agreed = true;
  }
  let loading = false, reason = '';
  const must = <T extends Result<{}>>(value: T) => { if (value?.error) throw new Error(value.error); return value; };

  /** Real pointer input at a place the chat may cover: it lets the pointer pass for that moment. */
  async function through(work: (real: boolean) => Promise<unknown>) {
    const real = !!host.input && await host.input.ready();
    await host.page('veil', { how: 'through' });
    try { await work(real); } finally { await host.page('veil', { how: '' }).catch(() => {}); }
  }

  /** During a review: the change whose own controls keep everything in this browser, so that trying them needs no question. */
  let quiet = '';
  /** Presses such a control. What it still tries to send or to press elsewhere is held back, and then it is a case for the user after all. */
  async function held(work: () => Promise<unknown>) {
    const run = async (code: string) => { const reply = await host.code!.run(evaluated(code)); if (reply.error) throw new Error(reply.error); return reply.value; };
    await run(hold(quiet));
    let hits: string[] = [];
    try { await work(); await new Promise(done => setTimeout(done, 250)); }
    finally { hits = JSON.parse(await run(release).catch(() => undefined) ?? '[]') as string[]; }
    if (hits.length) throw new Error(`This does more than keep something in the browser (${[...new Set(hits)].join(', ')}), so it was held back. To try it for real, give the step with confirm: the user is asked then.`);
  }

  /** Runs one step and returns what was done. Throws when it could not be done. */
  async function step(item: AgentStep, signal: AbortSignal): Promise<string> {
    signal.throwIfAborted();
    await gate.turn?.();
    if (item.dialog !== undefined) return answer(item, signal);
    const question = asking();
    if (question) throw new Error(`${question}. The page stands still until it is answered: use the step {"dialog": "accept"} or {"dialog": "dismiss"}.`);
    agreed = false;
    // The browser's own shortcut does not reach the browser from here, and differs between systems.
    if (item.navigate === 'reload' || /^((control|ctrl|meta|cmd|command)\+(shift\+)?r|f5)$/i.test(item.press ?? '')) {
      await allow(!!item.confirm, 'Reload the page', item.confirm ?? '', signal);
      await host.reload();
      await settle();
      return 'reloaded the page';
    }
    const why = reason = item.confirm ?? '';
    if (item.click !== undefined) {
      const at = must(await host.page('target', { target: item.click })) as Target;
      const spot = /^\s*\d+\s*,\s*\d+\s*$/.test(item.click);
      const risky = riskyClick(at), local = risky && !why && !!quiet && at.own === quiet;
      await allow(!!why || risky && !local, `Click ${quote(at.name || at.kind)}`, why, signal);
      signal.throwIfAborted();
      // The user stays in their tab, and so does the agent.
      if (at.newTab && host.tabs && !item.how) {
        await host.navigate(at.newTab);
        await settle();
        return `clicked ${quote(at.name)}, a link for a new tab, and opened it in this tab instead`;
      }
      const press = async () => {
        if (spot) await through(async real => real ? host.input!.click(at.x, at.y, item.how) : void await host.page('click', { ref: at.ref, how: item.how }));
        else if (at.hittable && host.input && await host.input.ready()) {
          // The approval may have taken a while and attaching can move the layout: aim again.
          const now = must(await host.page('target', { target: at.ref })) as Target;
          if (now.hittable) await host.input.click(now.x, now.y, item.how);
          else must(await host.page('click', { ref: at.ref, how: item.how }));
        } else must(await host.page('click', { ref: at.ref, how: item.how }));
        if (local) await settle();
      };
      await (local ? held(press) : press());
      await settle();
      return `${item.how === 'double' ? 'double-clicked' : item.how === 'right' ? 'right-clicked' : 'clicked'} ${at.name ? `${at.kind} ${quote(at.name)}` : `an unnamed ${at.kind}`}${item.how === 'shift' || item.how === 'control' ? ` holding ${item.how}` : ''}${at.cover ? ` (it was covered by ${quote(at.cover)})` : ''}`;
    }
    if (item.hover !== undefined || item.drag !== undefined) {
      const at = must(await host.page('aim', { target: (item.drag ?? item.hover)! })) as Target;
      const name = quote(at.name || at.kind);
      if (item.drag !== undefined) {
        const to = String(item.to ?? '');
        const by = /^\s*([+-]\d+)\s*,\s*([+-]\d+)\s*$/.exec(to);
        const end = by ? { x: at.x + Number(by[1]), y: at.y + Number(by[2]) } : to ? must(await host.page('aim', { target: to })) as Target : undefined;
        if (!end) throw new Error('drag needs "to": "+120,-40" to move by, a "x,y" point, or a target.');
        await allow(!!why, `Drag ${name}`, why, signal);
        await through(async real => real ? host.input!.drag({ x: at.x, y: at.y }, { x: end.x, y: end.y }) : host.page('pointer', { from: at, to: { x: end.x, y: end.y } }));
        await settle();
        return `dragged ${name} to ${Math.round(end.x)},${Math.round(end.y)}`;
      }
      await through(async real => real ? host.input!.move(at.x, at.y) : host.page('pointer', { from: at }));
      await host.page('settle', { max: 700 });
      return `pointed at ${name}`;
    }
    if (item.set !== undefined) {
      const value = item.to ?? '';
      const at = must(await host.page('target', { target: item.set, fields: true })) as Target;
      if (at.secret) throw new Error('Passwords, card details and login codes are for the user to enter. Ask them to do it.');
      const place = (await host.where()).url, brought = guard?.typed(place, String(value));
      await allow(!!why || !!brought, `Set ${quote(at.name || at.kind)} to ${quote(String(value))}`, brought ? `“${clip(brought.what, 60)}” was read on ${brought.from}. This would type it into ${new URL(place).host}.` : why, signal);
      const typed = at.hittable && !!host.input && await host.input.ready();
      const result = must(await host.page('set', { ref: at.ref, value, typed }));
      if (result.type) await host.input!.type(String(value));
      const held = await host.page('valueOf', { ref: at.ref });
      const changed = typeof value === 'string' && held !== value.replace(/\s+/g, ' ').trim() && /^(text|search|textarea|email|url|tel|number|searchbox|textbox)$/.test(at.kind);
      return `set ${quote(at.name || at.kind)}${changed ? ` (the field now holds ${quote(held.slice(0, 200))})` : ''}`;
    }
    if (item.press !== undefined) {
      const focus = await host.page('focus');
      const risky = riskyPress(item.press, focus), local = risky && !why && !!quiet && focus.own === quiet && /^enter$/i.test(item.press);
      await allow(!!why || risky && !local, `Press ${item.press}${focus.name ? ` in ${quote(focus.name)}` : ''}`, why, signal);
      signal.throwIfAborted();
      const press = async () => {
        if (host.input && await host.input.ready()) await host.input.key(item.press!);
        else {
          const parts = item.press!.length > 1 ? item.press!.split('+') : [item.press!];
          const key = parts.pop()!;
          const name = key.toLowerCase() === 'space' ? ' ' : key;
          await host.page('press', { key: name, code: codes[name] ?? (name.length === 1 ? `Key${name.toUpperCase()}` : name), modifiers: parts });
        }
        if (local) await settle();
      };
      await (local ? held(press) : press());
      await settle();
      return `pressed ${item.press}`;
    }
    if (item.upload !== undefined) {
      if (!fileFor) throw new Error('No files can be uploaded here.');
      const at = must(await host.page('chooser', { target: item.upload })) as { ref: string; name: string };
      const file = await fileFor(String(item.to ?? ''));
      await allow(true, `Give this site the file ${quote(file.name)}`, why || `For the field ${quote(at.name || 'file')}`, signal);
      must(await host.page('attach', { ref: at.ref, files: [file] }));
      await settle();
      return `chose the file ${quote(file.name)}${at.name ? ` for ${quote(at.name)}` : ''}`;
    }
    if (item.navigate === 'back' || item.navigate === 'forward') {
      if (!host.travel) throw new Error('Use a link or an address here.');
      await allow(!!why, `Go ${item.navigate}`, why, signal);
      await host.travel(item.navigate);
      await settle();
      return `went ${item.navigate}`;
    }
    if (item.navigate !== undefined) {
      const url = new URL(item.navigate, (await host.where()).url);
      if (!/^https?:$/.test(url.protocol)) throw new Error('Only http and https pages can be opened.');
      const from = (await host.where()).url, brings = guard?.carried(from, url.href), sends = !!brings || carriesData(from, url.href);
      await allow(!!why || sends, sends ? `Send information to ${url.host}` : `Open ${url.href}`, sends ? outgoing(url, brings) : why, signal);
      await host.navigate(url.href);
      await settle();
      return `opened ${url.href}`;
    }
    if (item.wait !== undefined) {
      const gone = item.to === 'gone';
      const waited = host.page('wait', { for: item.wait, gone });
      must(await (gate.unless?.(waited) ?? waited));
      return `waited for ${JSON.stringify(item.wait)}${gone ? ' to go' : ''}`;
    }
    if (item.scroll !== undefined) {
      must(await host.page('scroll', { to: item.scroll, ...(item.to && { inside: String(item.to) }) }));
      await host.page('settle', { max: 1200 });
      return `scrolled ${item.scroll}`;
    }
    throw new Error('A step needs one of: click, set, press, hover, drag, scroll, wait, upload, dialog, navigate.');
  }

  /** Answers the page's own dialog. The chat stands still with the page, so what needs the user is left to them right there. */
  async function answer(item: AgentStep, signal: AbortSignal) {
    const open = host.input?.dialog();
    if (!open) throw new Error('No dialog is open.');
    const accept = !/^(dismiss|cancel|no|close)$/i.test(item.dialog!);
    let done = accept ? 'accepted' : 'dismissed';
    const mode = gate.mode();
    if (accept && mode !== 'off' && !agreed && (mode === 'all' || !!item.confirm || open.type === 'beforeunload' || riskyQuestion(open.message))) {
      activity?.('Waiting for your answer in the page’s dialog');
      const reply = await host.input!.answeredByUser(120_000, signal);
      signal.throwIfAborted();
      if (!reply) throw new Error('The user has not answered the dialog of the page. Tell them that it is waiting for them.');
      if (reply === 'dismissed') { await freed(); throw new Declined(); }
      done = 'accepted by the user';
    } else await host.input!.answer(accept, open.type === 'prompt' && accept ? String(item.to ?? '') : undefined);
    await freed();
    await settle();
    return `answered ${quote(open.message)}: ${done}`;
  }
  // A click at a point leaves the chat open to the pointer when a dialog interrupts it.
  const freed = () => host.page('veil', { how: '' }).catch(() => {});

  async function settle() {
    if (asking()) return;
    try { await calm(); } catch (error) { if (!asking()) throw error; }
  }
  async function calm() {
    await host.loaded();
    let done = await host.page('settle', {});
    if (host.input) {
      const quiet = await host.input.idle();
      await host.page('settle', { max: 1000 });
      done &&= quiet;
    }
    loading = !done;
  }

  async function act(steps: AgentStep[], signal: AbortSignal, own = '') {
    quiet = own;
    try { return await row(steps, signal); } finally { quiet = ''; }
  }
  async function row(steps: AgentStep[], signal: AbortSignal) {
    const log: string[] = [];
    let failed = false, declined = false;
    loading = false;
    for (const [i, item] of steps.entries()) {
      try {
        log.push(`${i + 1}. ${await step(item, signal)}`);
        if (asking()) { if (i + 1 < steps.length) log.push(`(${steps.length - i - 1} later steps were not run)`); break; }
      }
      catch (error) {
        signal.throwIfAborted();
        failed = true;
        declined = error instanceof Declined;
        log.push(`${i + 1}. FAILED: ${(error as Error).message}`);
        if (i + 1 < steps.length) log.push(`(${steps.length - i - 1} later steps were not run)`);
        break;
      }
    }
    const question = asking();
    if (question) return { text: `${log.join('\n')}\n\n${question}. The page stands still until it is answered: use the step {"dialog": "accept"} or {"dialog": "dismiss"}${host.input!.dialog()!.type === 'prompt' ? ', with the text in "to"' : ''}.`, failed, declined };
    const changes = await host.page('changes'), news = host.news?.() ?? [];
    return { text: `${log.join('\n')}\n\n${news.length ? `${news.join('\n')}\n\n` : ''}${changes}${loading ? '\n(The page may still be loading. Use wait or read again before judging the result.)' : ''}`, failed, declined };
  }
  return { step, act };
}
export type Driver = ReturnType<typeof createDriver>;
