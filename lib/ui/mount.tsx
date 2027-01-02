// Puts the chat and its page tools on a page, inside a closed shadow root.
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { Attachment, View } from '../session';
import type { applyChanges, Change } from '../site';
import type { Picked } from '../page';
import type { ModelChoice } from '../labels';
import { uid } from '../kv';
import { App, type Mode, type PageTool, type Site, type UiCommand } from './App';
import { Drawer } from './Drawer';
import { Picker } from './Picker';
import { shrink } from './pictures';
import { Lesson, type LessonStep } from './Lesson';
import { Working, type Work } from './Working';
import { brand } from '../brand';
import { followTheme, type savedTheme, type Theme } from '../theme';
import css from './ui.css?inline';

export type Surface = {
  send(command: UiCommand): void; connect(): void; name?: string;
  attach(items: Attachment[]): void; keep(change: Change): void; changes: ReturnType<typeof applyChanges>;
  /** Tries at once to reach whoever keeps the conversation. */ retry?(): void;
  /** Where the choice of light or dark is kept. Without it the chat goes by the system. */ theme?: typeof savedTheme;
  /** A picture of the visible page. Without it nothing can be drawn. */
  snap?(): Promise<Blob>;
};

const blank = (): View => ({ lines: [], status: 'idle', activity: '', partial: '', draft: '', attachments: [], images: [], panel: { open: false }, mode: 'risky', consent: false });

export function mount(surface: Surface) {
  const host = document.createElement('any-bot');
  // Inline and important: a site's own CSS must not hide or move the host.
  host.style.cssText = 'all:initial!important;position:static!important;display:contents!important';
  const root = host.attachShadow({ mode: 'closed' });
  let view: View | undefined, site: Site | undefined, models: ModelChoice[] | undefined, saved: Change[] = [];
  let tool: PageTool | undefined, mode: Mode | undefined, hidden = false;
  /** Nobody answers. Then the face is there all the same, and says so. */
  let lost = false, theme: Theme = 'auto', night = false;
  /** Set from the first thing the agent does on this very page until its task ends. */
  let work: Work | undefined, shy: ReturnType<typeof setTimeout> | undefined;
  /** What it explains on the page right now. The chat waits in the corner for it to come back. */
  let lesson: { steps: LessonStep[]; id: number } | undefined;
  let redraw = () => {};
  let look = (_x: number, _y: number) => {};
  const watch = (next: typeof look) => { look = next; };

  // Typing here must not trigger the site's keyboard shortcuts.
  for (const name of ['keydown', 'keyup', 'keypress', 'input', 'beforeinput', 'paste', 'copy', 'cut', 'submit', 'focusin', 'focusout', 'wheel', 'dragenter', 'dragover', 'dragleave', 'drop']) {
    root.addEventListener(name, event => event.stopPropagation());
  }
  // Some sites (ChatGPT is one) hear every key before it arrives and pull the cursor into their own box.
  // So what is typed in the chat is held at the window, before the site hears it, and handed on inside the chat.
  const shield = (event: KeyboardEvent | ClipboardEvent) => {
    const inner = event.target === host && root.activeElement;
    if (!inner) return;
    event.stopImmediatePropagation();
    const base = { bubbles: true, cancelable: true, composed: false };
    const copy = event instanceof KeyboardEvent
      ? new KeyboardEvent(event.type, { ...base, key: event.key, code: event.code, location: event.location, repeat: event.repeat, isComposing: event.isComposing,
        ctrlKey: event.ctrlKey, shiftKey: event.shiftKey, altKey: event.altKey, metaKey: event.metaKey })
      : new ClipboardEvent(event.type, { ...base, clipboardData: event.clipboardData });
    if (!inner.dispatchEvent(copy)) event.preventDefault();
  };
  const shielded = ['keydown', 'keypress', 'keyup', 'paste'] as const;
  for (const name of shielded) addEventListener(name, shield, true);
  const preview = (rule: string) => surface.changes.update(rule
    ? [...saved, { id: 'preview', name: '', css: rule, inserts: [], path: '/', on: true, at: 0 }] : saved);
  const start = (next?: PageTool) => { tool = next; mode = undefined; hidden = false; redraw(); };
  const bar = (next: Mode) => { mode = next; redraw(); };
  const attach = (items: { info: Picked; comment: string }[]) => surface.attach(items.map(({ info, comment }) => ({ ...info, comment, url: location.href, id: uid() })));

  /** What the user does to the chat itself shows at once: whoever keeps the conversation may be asleep or busy. */
  let own: { panel: View['panel']; at: number } | undefined;
  const send = (command: UiCommand) => {
    if (command.type === 'ui' && view) {
      if (command.patch.panel) own = { panel: command.patch.panel, at: Date.now() };
      view = { ...view, ...command.patch };
      redraw();
    }
    surface.send(command);
  };
  const still = (on: boolean) => {
    clearTimeout(shy);
    // It comes back by itself if the picture was never taken.
    if (on) shy = setTimeout(() => still(false), 6000);
    if (work && work.still !== on) { work = { ...work, still: on }; redraw(); }
  };
  const pressed = (event: PointerEvent) => {
    const at = work?.point;
    if (at && Math.hypot(event.clientX - at.x, event.clientY - at.y) < 4) { work = { ...work!, presses: work!.presses + 1 }; redraw(); }
  };
  addEventListener('pointerdown', pressed, { capture: true, passive: true });

  /** The chat steps out of the picture, the marks stay in it. */
  async function finishDrawing(marked: Picked[]) {
    hidden = true; redraw();
    await Promise.race([new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))), new Promise(done => setTimeout(done, 2000))]);
    try { surface.send({ type: 'image', image: await shrink(await surface.snap!()) }); }
    catch { /* The marked elements still go along. */ }
    if (marked.length) attach(marked.map(info => ({ info, comment: '' })));
    start();
  }

  // The card follows at once: while it faded, the new text stood on the old colour.
  let turning: ReturnType<typeof setTimeout> | undefined;
  const shade = followTheme((next, dark) => { theme = next; if (night !== dark) { clearTimeout(turning); turning = setTimeout(() => { turning = undefined; redraw(); }, 150); } night = dark; redraw(); }, surface.theme?.watch);

  const teach = (steps: LessonStep[]) => { lesson = { steps, id: (lesson?.id ?? 0) + 1 }; redraw(); };
  const home = () => { const { side = 'right', x = 20, y = 20 } = view!.panel.side ? view!.panel : {}; const from = Math.max(8, Math.min(x, innerWidth - 68)) + 30; return { x: side === 'right' ? document.documentElement.clientWidth - from : from, y: innerHeight - Math.max(8, Math.min(y, innerHeight - 68)) - 30 }; };

  function Root() {
    const [, count] = useState(0);
    useEffect(() => { redraw = () => count(value => value + 1); redraw(); }, []);
    if (!view) return null;
    return <div class="root" data-night={night ? '' : undefined} data-turning={turning ? '' : undefined}>
      {tool === 'pick' && <Picker host={host} corner={{ side: view.panel.side ?? 'right', x: view.panel.side ? view.panel.x ?? 20 : 20, y: view.panel.side ? view.panel.y ?? 20 : 20 }} bar={bar} cancel={() => start()} preview={preview} attach={items => { attach(items); start(); }}
        save={(name, rule) => { surface.keep({ id: uid(), name, css: rule, inserts: [], path: '/', on: true, at: Date.now() }); start(); }}/>}
      {tool === 'draw' && <Drawer host={host} bar={bar} cancel={() => start()} finish={marked => void finishDrawing(marked)}/>}
      {lesson && !view.approval && !tool && <Lesson key={lesson.id} steps={lesson.steps} home={home()} end={() => { lesson = undefined; redraw(); }}/>}
      {work && !lesson && view.status === 'running' && <Working work={hidden ? { ...work, still: true } : work} name={surface.name ?? brand} waiting={!!view.approval} closed={!tool && (!view.panel.open || !!view.aside)} stop={() => surface.send({ type: 'stop' })}/>}
      <App view={view} site={site} models={models} surface="overlay" name={surface.name} send={send} connect={surface.connect} retry={lost ? surface.retry : undefined} theme={surface.theme && theme} setTheme={next => { shade.set(next); surface.theme!.save(next); }} start={start} canDraw={!!surface.snap} mode={tool && mode} hidden={hidden} away={!!lesson && !view.approval && !tool} watch={watch}/>
    </div>;
  }
  render(<><style>{css}</style><Root/></>, root);
  // Some sites replace the whole document while starting up.
  let on: Element | undefined;
  const keeper = new MutationObserver(put);
  function put() {
    const top = document.documentElement;
    if (!top) return;
    if (!host.isConnected) top.append(host);
    if (on !== top) { on = top; keeper.observe(top, { childList: true }); }
  }
  keeper.observe(document, { childList: true });
  put();

  return {
    host,
    /** With `full` it is the whole state, maybe of another chat: nothing of the last one stays. */
    view(patch: Partial<View>, full = false) {
      if (full) { if (view && patch.panel?.open !== view.panel.open) own = undefined; view = undefined; }
      // A state from before the user's last word on it. A question to the user still opens the chat.
      if (patch.panel && own && Date.now() - own.at < 2500 && patch.panel.open !== own.panel.open && !patch.approval) patch = { ...patch, panel: own.panel };
      if (patch.status && patch.status !== 'running') { work = undefined; clearTimeout(shy); } view = { ...view!, ...patch, ...('approval' in patch && !patch.approval && { approval: undefined }) }; redraw(); },
    /** Whether anyone answers. Before the first word the face then comes up by itself, instead of leaving the page without it. */
    reach(there: boolean) { if (lost !== !there) { lost = !there; if (lost) view ??= blank(); redraw(); } },
    site(next: Site) { site = next; redraw(); },
    changes(next: Change[]) { saved = next; surface.changes.update(next); },
    models(next: ModelChoice[]) { models = next; redraw(); },
    start, teach,
    /** Runs a command on the page, with the eyes on whatever it is about. */
    async follow<T>(command: string, result: Promise<T>): Promise<T> {
      if (!work) { work = { still: false, presses: 0 }; redraw(); }
      if (command === 'frame') still(true);
      if (command === 'pictured') still(false);
      const done = await result, at = done as { x?: unknown; y?: unknown } | null;
      if (typeof at?.x === 'number' && typeof at.y === 'number') { look(at.x, at.y); if (work) { work = { ...work, point: { x: at.x, y: at.y } }; redraw(); } }
      // Until it has faded.
      if (command === 'frame') await new Promise(rest => setTimeout(rest, 130));
      return done;
    },
    remove() { keeper.disconnect(); shade.stop(); clearTimeout(shy); for (const name of shielded) removeEventListener(name, shield, true); removeEventListener('pointerdown', pressed, true); render(null, root); host.remove(); },
  };
}
