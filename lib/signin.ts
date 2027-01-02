// Signing in to a ChatGPT plan with a device code. The waiting is done here, in the background, and not by a page: OpenAI may open in
// the very tab that showed the code, the user may close it, and the browser may stop the background in between.
import type { CodexSettings, Device } from './device';

/** OpenAI's codes are good for a quarter of an hour. */
export const patience = 15 * 60_000;
type Pending = { device: Device; model: string; until: number; /** The tab with our page, and the one with OpenAI's. */ page?: number; opened?: number };
type Kept = { pending?: Pending; done?: boolean; problem?: string };
/** What the page may know. What the code is asked about with stays here. */
export type SignIn = { state: 'none' | 'waiting' | 'done' | 'failed'; code?: string; problem?: string };

export function createSignIn(options: {
  /** Outlives the background, not the browser. */
  store: { get(): Promise<Kept | undefined>; set(value: Kept): Promise<void> };
  start(signal: AbortSignal): Promise<Device>; poll(device: Device, model: string, signal: AbortSignal): Promise<CodexSettings | undefined>;
  save(settings: CodexSettings): Promise<void>;
  /** It is over, and the user may be on another page by now. */
  finished(pending: Pending): void;
  /** Keeps the background awake, or has it woken again. */
  awake(on: boolean): void; log(event: 'ready' | 'ok' | 'failed' | 'timeout' | 'stopped'): void;
  sleep?(ms: number): Promise<void>; now?(): number;
}) {
  const { store } = options, now = options.now ?? Date.now, sleep = options.sleep ?? (ms => new Promise<void>(done => setTimeout(done, ms)));
  let kept: Promise<Kept> | undefined, turn = 0, loop: Promise<void> | undefined;
  const load = () => kept ??= store.get().catch(() => undefined).then(value => value ?? {});
  const keep = async (value: Kept) => { kept = Promise.resolve(value); await store.set(value).catch(() => {}); };

  async function wait(mine: number) {
    options.awake(true);
    try {
      for (;;) {
        const { pending } = await load();
        if (!pending || mine !== turn) return;
        if (now() >= pending.until) { options.log('timeout'); return await keep({ problem: 'The code expired. Start again for a new one.' }); }
        let settings: CodexSettings | undefined;
        try { settings = await options.poll(pending.device, pending.model, AbortSignal.timeout(20_000)); }
        catch (error) {
          if (mine !== turn) return;
          // A lost connection is no answer: the code is still good.
          if (!(error instanceof TypeError) && !/^(TimeoutError|AbortError)$/.test((error as Error)?.name)) { options.log('failed'); return await keep({ problem: (error as Error).message }); }
        }
        // Cancelled or begun anew while OpenAI was answering.
        if (mine !== turn) return;
        if (settings) {
          const latest = (await load()).pending ?? pending;
          await options.save({ ...settings, model: latest.model });
          await keep({ done: true });
          options.log('ok');
          return options.finished(latest);
        }
        await sleep(pending.device.interval);
      }
    } finally { if (mine === turn) { loop = undefined; options.awake(false); } }
  }
  const begin = () => { const mine = ++turn; loop = wait(mine).catch(async () => { if (mine === turn) await keep({ problem: 'The sign-in could not be saved. Try again.' }); }); };

  return {
    /** Goes on waiting after the browser has stopped the background. */
    async resume() { if (loop) return; if (!(await load()).pending) options.awake(false); else if (!loop) begin(); },
    async view(): Promise<SignIn> {
      const { pending, done, problem } = await load();
      return pending ? { state: 'waiting', code: pending.device.code } : done ? { state: 'done' } : problem ? { state: 'failed', problem } : { state: 'none' };
    },
    async start(model: string, page?: number) {
      const mine = ++turn;
      loop = undefined;
      await keep({});
      try {
        const device = await options.start(AbortSignal.timeout(20_000));
        if (mine !== turn) return;
        await keep({ pending: { device, model, until: now() + patience, page } });
        options.log('ready');
        begin();
      } catch (error) {
        if (mine !== turn) return;
        options.log('failed');
        await keep({ problem: error instanceof TypeError || /^(TimeoutError|AbortError)$/.test((error as Error)?.name) ? 'Could not reach OpenAI. Check your connection and try again.' : (error as Error).message });
      }
    },
    /** Which tabs belong to it, or another model meanwhile. */
    async note(more: Partial<Pick<Pending, 'page' | 'opened' | 'model'>>) { const now = await load(); if (now.pending) await keep({ pending: { ...now.pending, ...more } }); },
    async cancel() { turn++; loop = undefined; options.awake(false); if ((await load()).pending) options.log('stopped'); await keep({}); },
    /** The last result was seen; the next visit starts afresh. */
    async forget() { if (!(await load()).pending) await keep({}); },
  };
}
