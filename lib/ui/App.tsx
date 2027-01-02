import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { brand } from '../brand';
import type { SiteTool } from '../learn';
import { modelLabel, shortModel, type ModelChoice } from '../labels';
import type { Row } from '../history';
import type { Run } from '../learn';
import { Menu, type Tab } from './Menu';
import type { Command, Line, Panel, View } from '../session';
import { paused, type Change } from '../site';
import type { FileStats } from '../files';
import { clamp, Icon, IconButton, reduced, type IconName } from './art';
import { beats } from './beats';
import { createFace, type Mood } from './face';
import { ball, createBody, createThrow, least, typeScale, usual, type Body, type Kind } from './motion';
import type { Theme } from '../theme';
import { filesIn, readFile, Thumb } from './pictures';
import { tintOf } from './tint';
import { Steps, Talk, Thinking, turns } from './talk';

export type Site = { origin: string; changes: Change[]; tools: SiteTool[]; files?: FileStats; versions?: Row[]; learned?: Run[];
  /** What it can do on every site: its guides, and its tools. */
  skills?: { id: string; name: string }[]; /** The parts of the site's own design that were measured. */ parts?: { kind: string; edited: boolean }[]; abilities?: { name: string; label: string }[] };
export type SiteCommand = { type: 'toggle-change' | 'toggle-all' | 'remove-change' | 'forget-tool' | 'forget-part' | 'clear-files' | 'restore' | 'forget-learned'; id: string };
export type ModelCommand = { type: 'models' } | { type: 'model'; id: string };
export type UiCommand = Command | SiteCommand | ModelCommand;
export type PageTool = 'pick' | 'draw';
/** While something on the page is being selected or drawn, the chat is a small bar with these. */
export type Mode = { hint: string; buttons: { icon?: IconName; pen?: string; label: string; on?: boolean; run(): void }[]; cancel(): void; done(): void };
export type Props = {
  view: View; site?: Site; surface: 'overlay' | 'panel'; name?: string; models?: ModelChoice[];
  send(command: UiCommand): void; connect(): void; start(tool: PageTool): void; canDraw?: boolean; mode?: Mode; hidden?: boolean; /** Out on the page, explaining something. */ away?: boolean;
  /** Set while nobody answers: tries again at once. */ retry?(): void;
  theme?: Theme; setTheme?(next: Theme): void;
  /** Tells the eyes where on the page something is being done. */
  watch?(look: (x: number, y: number) => void): void;
};

const approvals: { id: View['mode']; name: string; icon: IconName }[] = [
  { id: 'risky', name: 'Ask before risky actions', icon: 'shield' },
  { id: 'all', name: 'Ask before every action', icon: 'every' },
  { id: 'off', name: 'Never ask', icon: 'never' },
];
const starters = ['Sum up this page', 'Give this site a new look'];

function Entry({ line }: { line: Line }) {
  if (line.kind === 'note') return <p class="row aside note">{line.text}</p>;
  if (line.kind === 'error') return <div class="row them trouble error" role="alert">{line.text}</div>;
  return <>{!!line.images?.length && <div class="row me user"><div class="with">{line.images.map((data, i) => <div class="file"><Thumb key={i} data={data}/></div>)}</div></div>}
    {line.text && <article class="row me user"><div class="pill">{line.text}</div></article>}</>;
}

/** The functions that changes added to this site. */
export const functionsIn = (site: Site) => site.changes.filter(change => change.on).flatMap(change => change.functions ?? []);

/** Stays for a moment after it is closed, so that it can go softly. */
function Popup({ open, class: name, children, ...rest }: { open: boolean; class: string; children: ComponentChildren; [more: string]: unknown }) {
  const [here, stay] = useState(open), kept = useRef(children);
  if (open) kept.current = children;
  useEffect(() => { if (open) { stay(true); return; } const timer = setTimeout(() => stay(false), reduced.matches ? 0 : 130); return () => clearTimeout(timer); }, [open]);
  return open || here ? <div class={`popup ${name}${open ? '' : ' going'}`} inert={!open} {...rest}>{kept.current}</div> : null;
}

/** Any model of the connected account. What is typed can also be used as it is, for a model that is not listed yet. */
function ModelMenu({ account, models, choose, settings }: { account: NonNullable<View['account']>; models?: ModelChoice[]; choose(id: string): void; settings(): void }) {
  const [find, setFind] = useState(''), [at, move] = useState(0);
  const list = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null);
  const wanted = find.trim().toLowerCase().split(/\s+/);
  const known = models ?? [];
  const all = known.some(item => item.id === account.model) ? known : [{ id: account.model, name: modelLabel(account.model) }, ...known];
  // A short list needs no search.
  const long = all.length > 7;
  const found = all.filter(item => wanted.every(part => `${item.name} ${item.id}`.toLowerCase().includes(part)))
    .sort((a, b) => Number(b.id === account.model) - Number(a.id === account.model)).slice(0, 80);
  const shown = !found.length && find.trim() ? [{ id: find.trim(), name: `Use “${find.trim()}”` }] : found;
  useEffect(() => { list.current?.children[at]?.scrollIntoView({ block: 'nearest' }); }, [at]);
  useEffect(() => { (box.current?.querySelector<HTMLElement>('input') ?? box.current)?.focus({ preventScroll: true }); }, [long]);
  return <div class="models" ref={box} tabIndex={-1} onKeyDown={event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); move(clamp(at + (event.key === 'ArrowDown' ? 1 : -1), 0, shown.length - 1)); }
    if (event.key === 'Enter' && !event.isComposing && !(event.target instanceof HTMLButtonElement)) { event.preventDefault(); if (shown[at]) choose(shown[at]!.id); }
  }}>
    {long && <input value={find} placeholder="Find a model" aria-label="Find a model" spellcheck={false} autoComplete="off" onInput={event => { setFind(event.currentTarget.value); move(0); }}/>}
    <div class="list" ref={list} role="listbox" aria-label="Models">{shown.map((item, i) => <button type="button" role="option" class={i === at ? 'pick at' : 'pick'} key={item.id} aria-selected={item.id === account.model} title={item.id} onPointerMove={() => { if (at !== i) move(i); }} onClick={() => choose(item.id)}>
      <span>{item.name}</span></button>)}</div>
    {!models && <p role="status">Loading the list…</p>}
    <button type="button" class="pick more" onClick={settings}><span>{account.provider}</span></button>
  </div>;
}

/** Phones lay their keyboard over the page, and small windows leave little room for a face. */
function useRoom() {
  const measure = () => { const seen = window.visualViewport, height = seen?.height ?? innerHeight; return { width: document.documentElement.clientWidth || innerWidth, height, keyboard: Math.max(0, seen ? innerHeight - height - seen.offsetTop : 0) }; };
  const [room, set] = useState(measure);
  useEffect(() => {
    const again = () => set(old => { const next = measure(); return Math.abs(next.width - old.width) + Math.abs(next.height - old.height) + Math.abs(next.keyboard - old.keyboard) < 1 ? old : next; });
    const seen = window.visualViewport;
    addEventListener('resize', again); seen?.addEventListener('resize', again); seen?.addEventListener('scroll', again);
    return () => { removeEventListener('resize', again); seen?.removeEventListener('resize', again); seen?.removeEventListener('scroll', again); };
  }, []);
  return room;
}

export function App({ view, site, surface, name = brand, models, send, start, connect, canDraw, mode, hidden, away, watch, retry, theme, setTheme }: Props) {
  const [draft, edit] = useState(view.draft);
  const [menu, setMenu] = useState<'model' | 'mode'>();
  const [moving, move] = useState<Panel>();
  const [more, setMore] = useState(false);
  /** What it says from the corner while the chat is closed. */
  const [peek, setPeek] = useState('');
  const [mood, setMood] = useState<Mood>('idle');
  const [problem, warn] = useState('');
  useEffect(() => { if (!problem) return; const timer = setTimeout(() => warn(''), 7000); return () => clearTimeout(timer); }, [problem]);
  const face = useMemo(() => createFace(setMood), []);
  const field = useRef<HTMLTextAreaElement>(null), feed = useRef<HTMLDivElement>(null), rows = useRef<HTMLDivElement>(null), dock = useRef<HTMLDivElement>(null), shell = useRef<HTMLDivElement>(null), grip = useRef<HTMLDivElement>(null);
  const body = useRef<Body | undefined>(undefined), hand = useRef<{ vx: number; vy: number } | undefined>(undefined);
  const stick = useRef(true), dragged = useRef(false), openedHere = useRef(false);
  const later = useRef<ReturnType<typeof setTimeout> | undefined>(undefined), calm = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const typed = useRef(view.draft), editedAt = useRef(0);
  const adding = useRef<Promise<unknown>>(Promise.resolve());
  const room = useRoom();
  const patch = (value: Extract<Command, { type: 'ui' }>['patch']) => send({ type: 'ui', patch: value });

  const overlay = surface === 'overlay', open = !overlay || view.panel.open && !view.aside && !away, busy = view.status === 'running';
  const [shown, show] = useState(open);
  // Only what is said from now on arrives piece by piece.
  const seen = useRef({ shown: false, count: 0, known: 0 }), end = view.lines.at(-1)?.id ?? 0;
  // A whole conversation at once is one that was only loaded.
  if (seen.current.shown !== shown || view.lines.length - seen.current.count > 3) seen.current.known = end;
  Object.assign(seen.current, { shown, count: view.lines.length });
  const known = seen.current.known;
  const said = () => face.nudge(55, 1);
  useEffect(() => { if (open) { show(true); return; } const timer = setTimeout(() => show(false), 800); return () => clearTimeout(timer); }, [open]);

  /** Kept with the chat's place, so that the menu is still open on the page that a version leads to. */
  const tab = open && site && !view.approval ? view.panel.menu : undefined;
  /** Opened by keyboard, the menu is there at once. */
  const [swift, hurry] = useState(false);
  const setTab = (next?: Tab, event?: { detail?: number }) => { hurry(event?.detail === 0); if (view.panel.menu !== next) patch({ panel: { ...view.panel, menu: next } }); };
  // The menu stays until it has gone back down.
  const [last, keepTab] = useState(tab), page = tab ?? (open && !view.approval ? last : undefined);
  useEffect(() => { if (tab) { keepTab(tab); return; } const timer = setTimeout(() => keepTab(undefined), swift ? 0 : 230); return () => clearTimeout(timer); }, [tab, swift]);
  const turned = useRef(tab);
  useEffect(() => {
    if (!!turned.current === !!tab) return;
    turned.current = tab;
    if (!open || view.approval) return;
    if (tab) shell.current?.querySelector<HTMLElement>('[role=tab][aria-selected=true]')?.focus({ preventScroll: true });
    else if (matchMedia('(pointer: fine)').matches) field.current?.focus({ preventScroll: true });
  }, [tab]);

  // ---- Mood: the face shows what is going on.
  const state = useRef<Mood | undefined>(undefined);
  state.current = mode ? 'focus' : view.approval ? 'ask' : view.partial ? 'talk' : busy ? 'think' : undefined;
  function feel(next: Mood, ms?: number) {
    clearTimeout(calm.current);
    face.set(next);
    if (ms) calm.current = setTimeout(() => face.set(state.current ?? 'idle'), ms);
  }
  const was = useRef<{ state?: Mood; busy: boolean }>({ state: state.current, busy });
  useEffect(() => {
    const before = was.current;
    was.current = { state: state.current, busy };
    if (state.current) { if (state.current !== face.mood) feel(state.current); return; }
    if (!before.busy) { if (before.state) feel('idle'); return; }
    const task = view.lines.slice(view.lines.findLastIndex(line => line.kind === 'user') + 1);
    const final = task.at(-1);
    if (!open && final && /text|error/.test(final.kind)) setPeek(final.kind === 'error' ? 'That did not work.' : (beats(final.text)[0] ?? '').replace(/[*`#]|\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\s+/g, ' ').trim());
    if (task.at(-1)?.kind === 'error') feel('oops', 3800);
    else if (view.status === 'paused') feel('sad', 4000);
    else if (task.some(line => line.kind === 'tool' && line.state === 'ok') && task.at(-1)?.kind === 'text') feel('happy', 2600);
    else feel('idle');
  }, [state.current, busy]);
  useEffect(() => () => { face.stop(); clearTimeout(calm.current); }, []);
  useEffect(() => face.quiet(!open), [open]);
  useEffect(() => {
    let last = 0;
    const follow = (event: PointerEvent) => { if (event.timeStamp - last < 45) return; last = event.timeStamp; if (!/^(listen|sleep|fly|think)$/.test(face.mood)) face.lookAt(event.clientX, event.clientY); };
    addEventListener('pointermove', follow, { passive: true, capture: true });
    return () => removeEventListener('pointermove', follow, true);
  }, []);
  const wake = () => { if (/^(bored|sleep)$/.test(face.mood)) { feel('idle'); face.nudge(60, 1.2); } };
  useEffect(() => { watch?.((x, y) => face.lookAt(x, y, 1.4)); }, [watch]);
  useEffect(() => { if (open) setPeek(''); if (!peek) return; const timer = setTimeout(() => setPeek(''), 4500 + peek.length * 45); return () => clearTimeout(timer); }, [peek, open]);

  // The draft is shared between sites. What is being typed here wins over a late echo of it.
  useEffect(() => {
    if (view.draft === typed.current || Date.now() - editedAt.current < 1500) return;
    typed.current = view.draft;
    edit(view.draft);
  }, [view.draft]);
  const toEnd = () => { if (feed.current && stick.current) feed.current.scrollTop = feed.current.scrollHeight; };
  useLayoutEffect(toEnd, [view.lines, view.partial, view.approval, view.activity]);
  // A freshly opened chat starts at its end, whatever was scrolled to before; pictures and the message box change its height later.
  useLayoutEffect(() => {
    if (!shown || !rows.current) return;
    stick.current = true; toEnd();
    const growth = new ResizeObserver(toEnd);
    growth.observe(rows.current); growth.observe(feed.current!);
    return () => growth.disconnect();
  }, [shown, open]);
  // How a message arrives depends on the mood of that moment. Left to the styles, each later mood would make all of them arrive again.
  useLayoutEffect(() => {
    if (!shown || !rows.current) return;
    const set = (node: Node, quiet: boolean) => { if (node instanceof HTMLElement) node.style.animationName = quiet ? 'none' : getComputedStyle(node).getPropertyValue('--arrive').trim() || 'rise'; };
    rows.current.childNodes.forEach(node => set(node, true));
    const arrivals = new MutationObserver(records => { const added = records.flatMap(record => [...record.addedNodes]); added.forEach(node => set(node, added.length > 4)); });
    arrivals.observe(rows.current, { childList: true });
    return () => arrivals.disconnect();
  }, [shown]);
  // The chat makes room for a look at the page. Whoever was writing goes on where they were.
  const writing = useRef(false);
  useLayoutEffect(() => {
    if (view.aside) writing.current = !!field.current?.matches(':focus');
    else if (writing.current) { writing.current = false; field.current?.focus({ preventScroll: true }); }
  }, [!!view.aside]);
  // How the chat model read the last words. Only what is said from now on counts.
  const felt = useRef(view.feeling?.at);
  useEffect(() => {
    if (!view.feeling || view.feeling.at === felt.current) return;
    felt.current = view.feeling.at;
    if (!view.approval && !mode) feel(view.feeling.mood, view.feeling.mood === 'side' ? 2600 : 2200);
  }, [view.feeling?.at]);
  const fit = () => {
    const box = field.current;
    if (!box) return;
    box.style.height = 'auto';
    box.style.height = `${Math.min(130, Math.max(36, box.scrollHeight))}px`;
  };
  useLayoutEffect(fit, [draft]);
  // Text wraps differently in another width, and the chat may be laid out only after this box.
  useEffect(() => {
    if (!field.current) return;
    let width = 0;
    const change = new ResizeObserver(() => { const next = field.current?.clientWidth ?? 0; if (next !== width) { width = next; fit(); } });
    change.observe(field.current);
    return () => change.disconnect();
  }, [shown, !!view.account && view.consent]);
  useEffect(() => {
    if (!open || !openedHere.current) return;
    openedHere.current = false;
    if (!state.current) feel('hello', 1700);
    // On a phone the keyboard would cover the greeting.
    if (matchMedia('(pointer: fine)').matches) { const timer = setTimeout(() => field.current?.focus({ preventScroll: true }), 160); return () => clearTimeout(timer); }
  }, [open]);
  // A question to the user is never out of sight.
  useLayoutEffect(() => { if (view.approval) { stick.current = true; toEnd(); } }, [view.approval?.id]);
  useEffect(() => { if (view.approval || mode) setMenu(undefined); }, [!!view.approval, !!mode]);

  function type(value: string) {
    edit(value);
    typed.current = value;
    editedAt.current = Date.now();
    clearTimeout(later.current);
    later.current = setTimeout(() => patch({ draft: value }), 300);
    if (state.current) return;
    // The eyes read along.
    const wide = field.current?.clientWidth || 300, line = value.slice(0, field.current?.selectionStart ?? value.length).split('\n').at(-1)!;
    face.look(((line.length * 8) % wide) / wide * 1.8 - 0.9, 0.85, 3);
    feel('listen', 2600);
  }
  // Without a single word from the background nothing is known yet, not even whether a model is connected.
  const gate = retry && !view.account ? { title: `Waking ${name} up`, text: 'The browser put me to sleep. I keep trying. If this stays, reload the page.', yes: 'Try now', run: retry }
    : !view.account ? { title: 'Connect a model', text: `${name} runs in your browser and uses your own model account.`, yes: 'Connect', run: connect }
    : !view.consent ? { title: `Let ${name} use your pages?`, text: `When you ask for something, it reads and operates the page you are on, and other sites the task needs. What it reads goes to ${view.account.provider || 'the model'}. Nothing is sent until you ask.`, yes: 'Allow', run: () => { patch({ consent: true }); feel('happy', 2000); } } : undefined;
  /** Whether the user holds something over the chat. */
  const [held, hold] = useState(false);
  const leaving = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  function add(found: File[]) {
    if (!found.length || gate) return;
    warn(found.length > 8 ? 'Eight files at a time.' : '');
    // One after the other: they keep their order, and sending waits for them.
    for (const one of found.slice(0, 8)) adding.current = adding.current.then(async () => {
      const taken = await readFile(one);
      if ('problem' in taken) { warn(taken.problem); feel('oops', 2600); return; }
      send('image' in taken ? { type: 'image', image: taken.image, file: taken.file } : { type: 'file', file: taken.file });
      if (!state.current) feel('wink', 900);
    }).catch(() => { warn('That could not be read.'); feel('oops', 2600); });
    adding.current = adding.current.then(() => field.current?.focus());
  }
  function take(event: Event, data: DataTransfer | null) {
    const found = filesIn(data);
    if (found.length) event.preventDefault();
    add(found);
  }
  const over = (event: DragEvent) => {
    if (mode || !event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault(); event.dataTransfer.dropEffect = 'copy';
    clearTimeout(leaving.current); leaving.current = setTimeout(() => hold(false), 260);
    if (!held) hold(true);
  };
  const dropped = (event: DragEvent) => { hold(false); if (mode) return; if (overlay && !open) setOpen(true); take(event, event.dataTransfer); };
  const filled = !!draft.trim() || !!view.attachments.length || !!view.images.length || !!view.files?.length;
  function say(text: string) { stick.current = true; void adding.current.then(() => send({ type: 'send', text })); }
  function submit() {
    if (!filled) return;
    clearTimeout(later.current);
    say(draft);
    typed.current = '';
    edit('');
  }
  function setOpen(next: boolean) {
    openedHere.current = next;
    setMenu(undefined); setMore(false); setPeek('');
    if (next) face.nudge(40, 1.6); else face.blink();
    patch({ panel: { ...view.panel, open: next, menu: undefined }, ...(view.aside && { aside: false }) });
  }

  // ---- Place. It keeps its distance to the nearer side, and grows away from it.
  const own = moving ?? view.panel, side = own.side ?? 'right', placed = !!own.side;
  const kind: Kind = mode ? 'tool' : open ? 'open' : peek ? 'peek' : 'ball';
  const phone = room.width <= 480, big = kind === 'open' && !!view.panel.big && !phone;
  const most = { w: room.width - 24, h: room.height - 24 };
  const size = kind === 'ball' ? { w: ball, h: ball } : kind === 'tool' ? { w: Math.min(330, most.w), h: 52 }
    : kind === 'peek' ? { w: Math.min(280, most.w, 88 + peek.length * 6.6), h: ball }
    : big ? { w: Math.min(820, most.w), h: most.h }
    : { w: phone ? most.w : Math.min(placed && own.width || usual.w, most.w), h: Math.min(placed && own.height || usual.h, most.h) };
  const edge = big || phone && kind !== 'ball' ? 12 : 8;
  const inset = (wanted: number, space: number) => clamp(big || phone && kind !== 'ball' ? 12 : wanted, edge, Math.max(edge, space - edge));
  const x = inset(placed ? own.x ?? 20 : 20, room.width - size.w), y = inset(placed ? own.y ?? 20 : 20, room.height - size.h) + room.keyboard;
  const resizable = overlay && open && !mode && !big && !phone;
  const lastRoom = useRef(room), resizing = useRef(false);
  useLayoutEffect(() => {
    let wobble = 0;
    body.current ??= createBody(shell.current!, overlay, () => grip.current, (vx, vy) => {
      // It looks where it is going, and is shaken up on arrival.
      const fast = Math.hypot(vx, vy);
      if (face.mood === 'fly' && fast > 60) face.look(vx / 700, vy / 700, 0.4);
      if (wobble > 500 && fast < wobble * 0.5) { face.nudge(30, 1.4); wobble = 0; } else wobble = Math.max(wobble * 0.9, fast);
    });
  }, []);
  useLayoutEffect(() => {
    const changed = lastRoom.current !== room;
    lastRoom.current = room;
    body.current!.to(overlay ? { kind, side, x, y, ...size } : { kind: 'open', side: 'right', x: 0, y: 0, w: room.width, h: room.height }, { page: room.width, jump: changed || resizing.current || !overlay, throwing: hand.current });
    hand.current = undefined;
  }, [kind, side, x, y, size.w, size.h, room]);
  useLayoutEffect(() => body.current!.mood(), [mood, resizable]);
  useEffect(() => () => body.current?.stop(), []);
  const resize = (next: boolean) => { patch({ panel: { ...view.panel, big: next } }); face.nudge(next ? 60 : -30, 1.2); };
  function drag(event: PointerEvent, edge?: 'width' | 'height' | 'corner') {
    dragged.current = false;
    if (event.button || !overlay || mode || big) return;
    const target = event.currentTarget as HTMLElement, box = body.current!.now;
    const from = { x: event.clientX, y: event.clientY }, pace = createThrow();
    // At once: a fast pointer is off the handle before its first move is seen.
    target.setPointerCapture(event.pointerId);
    let next: Panel | undefined;
    const moved = (e: PointerEvent) => {
      // Some sites swallow the release before it gets here: without a pressed button nothing is held.
      if (!e.buttons) return done();
      const dx = e.clientX - from.x, dy = e.clientY - from.y;
      if (!next && Math.hypot(dx, dy) < 5) return;
      if (!next) { dragged.current = true; body.current!.hold(!edge); resizing.current = !!edge; if (!edge && !state.current) feel('fly'); }
      pace.add(e.clientX, e.clientY);
      const start = { side: box.side, x: box.x, y: box.y };
      next = { ...view.panel, ...start, ...(!edge ? { x: start.x + (box.side === 'right' ? -dx : dx), y: start.y - dy }
        : {
        ...(edge !== 'height' && { width: clamp(box.w + (box.side === 'right' ? -dx : dx), least.w, most.w) }),
        ...(edge !== 'width' && { height: clamp(box.h - dy, least.h, most.h) }) }) };
      move(next);
    };
    const done = () => {
      target.removeEventListener('pointermove', moved);
      target.removeEventListener('pointerup', done);
      target.removeEventListener('pointercancel', done);
      target.removeEventListener('lostpointercapture', done);
      body.current!.hold(false); resizing.current = false;
      // Only the click that ends this drag is not meant as one.
      setTimeout(() => { dragged.current = false; });
      if (!next) return;
      if (!edge) {
        // Let go in motion it flies on, and stays where it lands.
        const { vx, vy } = hand.current = pace.speed(), slide = 0.14;
        const left = clamp((box.side === 'right' ? room.width - next.x! - box.w : next.x!) + vx * slide, 8, Math.max(8, room.width - box.w - 8));
        const nearer = left + box.w / 2 < room.width / 2 ? 'left' as const : 'right' as const;
        next = { ...next, side: nearer, x: nearer === 'left' ? left : room.width - left - box.w, y: clamp(next.y! - vy * slide, 8, Math.max(8, room.height - box.h - 8)) };
        if (face.mood === 'fly') feel('fly', 450);
      }
      move(next);
      patch({ panel: next });
      setTimeout(() => move(undefined), 250);
    };
    target.addEventListener('pointermove', moved);
    target.addEventListener('pointerup', done);
    target.addEventListener('pointercancel', done);
    target.addEventListener('lostpointercapture', done);
  }
  const tap = (work: () => void) => () => { if (!dragged.current) work(); dragged.current = false; };

  const off = paused(site?.changes ?? []);
  const nudges: [string, () => void][] = gate || view.approval || busy ? [] : view.status === 'paused' ? [['Continue', () => send({ type: 'continue' })]]
    : view.lines.length ? [] : starters.map(text => [text, () => say(text)]);
  /** The face reacts to where the decision is heading. Only when the pointer really moves: the button may have appeared under a resting one. */
  const mind = (next: Mood) => ({ onPointerMove: () => { if (view.approval && face.mood !== next) face.set(next); }, onPointerLeave: () => { if (view.approval) face.set('ask'); } });
  const asking = approvals.find(item => item.id === view.mode)!;
  const tools = (key: string, label: string, icon: IconName, run: () => void): ComponentChildren => <IconButton key={key} name={icon} label={label} onClick={() => { setMenu(undefined); setMore(false); run(); }}/>;
  const list = turns(view.lines), busyNow = busy && !view.approval, ended = list.at(-1);

  /** Where the face is in the chat, as ui.css has it: from there it glides to its tab. */
  const scale = typeScale(), tall = overlay && room.height < 400 ? { w: 68 * scale, y: 34 * scale } : { w: 96 * scale, y: 52 * scale };
  const classes = ['shell', side, kind === 'peek' && 'peek', open && overlay && 'open', !overlay && 'panel open', mode && 'tool', big && 'big', overlay && room.height < 400 && 'short', moving && 'moving', (hidden || away) && 'shy', tab && 'folders', page && 'piled', swift && 'at-once'].filter(Boolean).join(' ');
  return <><div class={classes} ref={shell} data-mood={mood} data-c={tintOf({ mood, busy, needs: !!view.approval, points: !!mode })} onDragOver={over} onDrop={dropped} onPointerDown={wake} onKeyDown={event => {
    wake();
    if (event.key !== 'Escape' || mode) return;
    if (menu || more) { setMenu(undefined); setMore(false); field.current?.focus(); } else if (tab) setTab(undefined, { detail: 0 }); else if (big) resize(false); else if (overlay && open) setOpen(false);
  }}>
    <button type="button" class="face" aria-label={tab ? 'Back to chat' : 'Poke the assistant'} title={tab ? 'Back to chat' : undefined} tabIndex={open && !mode ? 0 : -1} onPointerDown={event => drag(event as any)}
      style={{ '--go': `${34 - Math.round(overlay ? size.w : room.width) / 2}px ${17 - tall.y}px`, '--small': 36 / tall.w }}
      onClick={event => tap(() => { if (tab) setTab(undefined, event); else if (state.current) face.blink(); else { clearTimeout(calm.current); face.poke(); } })()} ref={node => { if (node && face.node.parentNode !== node) node.append(face.node); }}/>
    <section class="in" role="dialog" aria-label={name} inert={!open || !!mode}>{shown && <>
      {open && !mode && <div class="grab" onPointerDown={event => drag(event as any)} onDblClick={() => overlay && !phone && resize(!big)} aria-hidden="true"/>}
      <div class="corner first" inert={!!tab}>
        {!!view.lines.length && <IconButton name="compose" label="New chat" onClick={() => { send({ type: 'clear' }); setTab(); feel('hello', 1400); }}/>}
        {site && !gate && <IconButton name="menu" label="Menu" aria-pressed={!!tab} onClick={event => setTab(tab ? undefined : 'history', event)}/>}</div>
      <div class="corner last" inert={!!tab}>
        {!!site?.changes.length && <IconButton name={off ? 'hidden' : 'eye'} label={off ? 'Show my changes' : 'Show original site'} aria-pressed={!off} onClick={() => send({ type: 'toggle-all', id: '' })}/>}
        {overlay && !phone && <IconButton name={big ? 'smaller' : 'bigger'} label={big ? 'Make it smaller' : 'Make it bigger'} onClick={() => resize(!big)}/>}
        {overlay && <IconButton name="close" label="Close chat" onClick={() => setOpen(false)}/>}</div>
      <main class="log" ref={feed} inert={!!tab} tabIndex={0} aria-label="Conversation" onScroll={event => { const box = event.currentTarget; stick.current = box.scrollHeight - box.scrollTop - box.clientHeight < 80; }}><div class="rows" ref={rows}>
        {gate ? <div class="row them"><div class="card"><strong>{gate.title}</strong><p>{gate.text}</p></div></div> : <>
          {!view.lines.length && <article class="row them text"><div class="bubble"><p>Hi! What can I do for you?</p></div></article>}
          {list.map(turn => 'steps' in turn ? <Steps key={turn.key} lines={turn.steps} icons={view.icons} now={busy && turn === ended && !view.partial ? view.thought || '' : undefined}/>
            : turn.line.kind === 'text' ? <Talk key={turn.key} text={turn.line.text} fresh={turn.key > known} said={said}/> : <Entry key={turn.key} line={turn.line}/>)}
          {view.partial && <Talk key={(view.lines.at(-1)?.id ?? 0) + 1} text={view.partial} live fresh said={said}/>}
          {busyNow && (view.partial || !ended || !('steps' in ended)) && <div class="row steps live"><Thinking text={view.partial ? 'Writing' : view.thought || (/^(Condensing|The model)/.test(view.activity) ? view.activity : 'Thinking')} seed={view.lines.at(-1)?.id ?? 0}/></div>}
          {view.approval && <aside class="row them" aria-live="assertive" aria-label="Approval needed"><div class="card"><strong>{view.approval.title}?</strong>
            {view.approval.detail && (view.approval.detail.split('\n').length > 6 ? <pre>{view.approval.detail}</pre> : <p>{view.approval.detail}</p>)}
            <div class="ask"><button type="button" class="all" onClick={() => send({ type: 'decide', id: view.approval!.id, choice: 'task' })}>Allow all in this task</button>
              <span {...mind('sad')}><IconButton name="close" class="no" label="Not now" onClick={() => send({ type: 'decide', id: view.approval!.id, choice: 'no' })}/></span>
              <span {...mind('happy')}><IconButton name="check" class="yes" label="Allow" onClick={() => send({ type: 'decide', id: view.approval!.id, choice: 'once' })}/></span></div></div></aside>}
          {retry && <p class="row aside" role="status">Reconnecting…</p>}
          {view.status === 'paused' && <p class="row aside">I stopped before this was finished.</p>}
        </>}
      </div></main>
      <div class="dock" ref={dock} inert={!!tab}>
        {!!nudges.length && <div class="nudges">{nudges.map(([label, run]) => <button type="button" key={label} onClick={run}>{label}</button>)}</div>}
        {gate ? <div class="ask"><button type="button" class="yes" onClick={gate.run}>{gate.yes}</button></div>
        : <>{!!view.queue?.length && <ul class="queue" aria-label="Next in line">{view.queue.map(item => <li key={item.id}><small>Next</small><span title={item.text}>{item.text}</span>
            {!busy && <IconButton name="next" class="small" label="Start this now" onClick={() => send({ type: 'queue', id: item.id, do: 'start' })}/>}
            <IconButton name="close" class="small" label="Take it out of the line" onClick={() => send({ type: 'queue', id: item.id, do: 'remove' })}/></li>)}</ul>}
          <form class="composer" onSubmit={event => { event.preventDefault(); submit(); }}
            onPaste={event => take(event, event.clipboardData)}>
            {problem && <p class="problem" role="alert">{problem}</p>}
            {!!(view.images.length + view.attachments.length + (view.files?.length ?? 0)) && <div class="tray">
              {view.images.map(item => <div class="file pictured" key={item.id}><Thumb data={item.thumb}/>
                <button type="button" class="remove" aria-label="Remove image" title="Remove" onClick={() => patch({ images: view.images.filter(other => other.id !== item.id) })}><Icon name="close"/></button></div>)}
              {view.files?.map(item => <div class="chip" key={item.id}><span title={item.name}><Icon name="notes"/><span>{item.name}</span><small>{item.size < 1024 * 1024 ? `${Math.max(1, Math.round(item.size / 1024))} KB` : `${(item.size / 1048576).toFixed(1)} MB`}</small></span>
                <IconButton name="close" label="Remove" onClick={() => patch({ files: view.files!.filter(other => other.id !== item.id) })}/></div>)}
              {view.attachments.map(item => <div class="chip" key={item.id}><span title={item.selector}><Icon name="pick"/><span>{item.comment || `${item.label} ${item.text}`}</span></span>
                <IconButton name="close" label="Remove" onClick={() => patch({ attachments: view.attachments.filter(other => other.id !== item.id) })}/></div>)}</div>}
            <div class={more ? 'line more' : 'line'}>
              <IconButton name="more" class="plus" label={more ? 'Fewer options' : 'More options'} aria-expanded={more} onClick={() => { setMenu(undefined); setMore(!more); }}/>
              <div class="extra" inert={!more}><div>
                {tools('pick', 'Select something on the page', 'pick', () => start('pick'))}
                {canDraw && tools('draw', 'Draw on the page', 'draw', () => start('draw'))}
                <IconButton name={asking.icon} class={view.mode === 'off' ? 'asking loose' : 'asking'} label={asking.name} aria-expanded={menu === 'mode'} aria-haspopup="true" onClick={() => setMenu(menu === 'mode' ? undefined : 'mode')}/></div></div>
          <Popup open={menu === 'mode' && more} class="for-asking" style={{ '--n': canDraw ? 3 : 2 }} role="radiogroup" aria-label="When to ask">{approvals.map(item => <IconButton key={item.id} name={item.icon} label={item.name} class={item.id === 'off' ? 'loose' : ''} role="radio" aria-checked={item.id === view.mode} data-tip={item.name}
            onClick={() => { patch({ mode: item.id }); setMenu(undefined); }}/>)}</Popup>
              <div class="bar" onPointerDown={event => { if (event.target === event.currentTarget) { event.preventDefault(); field.current?.focus(); } }}>
                <textarea ref={field} rows={1} value={draft} aria-label="Message" placeholder={more ? 'Ask away' : view.approval ? 'Yes, no, or a change' : busy ? 'Add, change, or ask for more' : mood === 'sleep' ? 'Zzz' : mood === 'bored' ? 'Still here if you need me' : mood === 'oops' ? 'Want to try that again?' : 'Ask, or give me a task'}
                  onFocus={() => { setMenu(undefined); setMore(false); }} onInput={event => type(event.currentTarget.value)}
                  onKeyDown={event => {
                    if (event.isComposing || event.keyCode === 229) return;
                    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); submit(); }
                  }}/>
                {view.account?.provider && !more && !busyNow && <button type="button" class="model" aria-haspopup="true" aria-expanded={menu === 'model'} aria-label={`Model: ${modelLabel(view.account.model, models)}`} title={modelLabel(view.account.model, models)}
                  onClick={() => { if (menu !== 'model') send({ type: 'models' }); setMenu(menu === 'model' ? undefined : 'model'); }}>{shortModel(modelLabel(view.account.model, models))}</button>}
                {view.account && <Popup open={menu === 'model' && !more && !busyNow} class="for-model" role="dialog" aria-label="Model"><ModelMenu account={view.account} models={models} settings={() => { setMenu(undefined); connect(); }}
                  choose={id => { setMenu(undefined); if (id !== view.account!.model) { send({ type: 'model', id }); feel('wink', 900); } field.current?.focus(); }}/></Popup>}
                <div class="go">{busyNow && <button type="button" class="stop" aria-label="Stop" title="Stop" onClick={() => send({ type: 'stop' })}><Icon name="stop"/></button>}
                  <button class={busyNow && !filled ? 'send away' : 'send'} aria-label="Send" title="Send" disabled={!filled}><Icon name="send"/></button></div>
              </div>
            </div>
          </form>
        </>}
      </div>
      {held && <div class="drop"><Icon name="notes"/></div>}
      {page && site && <Menu site={site} tab={page} leaving={!tab} tint={tintOf({ mood, busy, needs: false, points: false })} busy={busy} width={overlay ? size.w : room.width} height={overlay ? size.h : room.height} send={send} open={next => setTab(next)} theme={theme} setTheme={setTheme}/>}
    </>}</section>
    {mode && <div class="toolbar"><span role="status">{mode.hint}</span><div class="toolbar-kit">
      {mode.buttons.map(item => item.pen ? <button type="button" key={item.label} class="pen" style={{ '--pen': item.pen }} aria-label={item.label} aria-pressed={!!item.on} onClick={item.run}/>
        : <IconButton key={item.label} name={item.icon!} label={item.label} onClick={item.run}/>)}
      <IconButton name="close" label="Cancel" onClick={mode.cancel}/>
      <button type="button" class="done" aria-label="Done" title="Done" onClick={mode.done}><Icon name="check"/></button></div></div>}
    {kind === 'peek' && <p class="says" role="status">{peek}</p>}
    {overlay && !open && !mode && <button type="button" class="hit" aria-label="Open chat" title={busy ? view.activity || 'Working' : `Ask ${name}`} onPointerDown={event => drag(event as any)} onPointerEnter={wake} onClick={tap(() => setOpen(true))}/>}
    {resizable && <><div class="edge top" onPointerDown={event => drag(event as any, 'height')} aria-hidden="true"/><div class="edge side" onPointerDown={event => drag(event as any, 'width')} aria-hidden="true"/></>}
  </div>
    {/* Beside the chat, not in it: a rounded box cannot be grabbed at the very tip of its corner. */}
    {resizable && <div class={`grip ${side}`} ref={grip} onPointerDown={event => drag(event as any, 'corner')} aria-hidden="true"/>}</>;
}
