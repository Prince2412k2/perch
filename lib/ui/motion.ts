// The chat is one soft body: a ball, a line of speech, a toolbar or the whole chat. It moves between them on springs, so it
// can be sent back halfway, pushed around and thrown. Only this file sets its size and place.
import { clamp, reduced } from './art';

export type Kind = 'ball' | 'peek' | 'tool' | 'open';
export type Side = 'left' | 'right';
/** `x` is the distance to `side`, `y` the one to the bottom. */
export type Place = { kind: Kind; side: Side; x: number; y: number; w: number; h: number };
export type Body = ReturnType<typeof createBody>;

const lerp = (from: number, to: number, part: number) => from + (to - from) * clamp(part);
export const ball = 60;
/** The chat's size until someone changes it, at which its text is as large as on most sites. */
export const usual = { w: 340, h: 520 };
export const least = { w: 290, h: 320 };
const names = ['x', 'y', 'w', 'h', 'r', 'fx', 'fy', 'fw'] as const;
type Name = typeof names[number];
/** Stiffness and damping, where 1 would never overshoot. It reaches up before it fills out. */
const springs: Record<Name, [number, number]> = {
  x: [170, 0.74], y: [170, 0.74], w: [150, 0.8], h: [215, 0.78], r: [170, 1], fx: [190, 0.72], fy: [190, 0.66], fw: [190, 0.62],
};

/** Text is a little smaller in a small chat and larger in a big one, without steps in between. */
export function typeScale(w: number, h: number) {
  const wide = w < usual.w ? lerp(0.94, 1, (w - least.w) / (usual.w - least.w)) : lerp(1, 1.2, (w - usual.w) / 520);
  const size = Math.min(wide, lerp(1, 1.2, (h - usual.h) / 340));
  // Phones are held closer and tapped with a thumb.
  return matchMedia('(pointer: coarse)').matches ? Math.max(1.14, size) : size;
}

/** `free` is false in the side panel, which the browser sizes. `moved` hears how fast it goes, in pixels a second. */
export function createBody(shell: HTMLElement, free: boolean, moved: (vx: number, vy: number) => void) {
  const now = Object.fromEntries(names.map(name => [name, 0])) as Record<Name, number>;
  const speed = { ...now }, goal = { ...now };
  let kind: Kind = 'ball', side: Side = 'right', page = 0;
  /** While it grows out of the ball or shrinks into it, the chat inside keeps this width, so that no line breaks anew on the way. */
  let laid: { w: number; h: number } | undefined;
  let last = { ...usual };
  let held = false, frame = 0, time = 0, ready = false;

  /** Where the face goes and how round the body is depends on the mood, which the styles know. */
  function aim() {
    const style = getComputedStyle(shell), read = (name: string) => parseFloat(style.getPropertyValue(name)) || 0;
    const size = kind === 'open' ? typeScale(goal.w, goal.h) : 1;
    goal.r = kind === 'open' ? read('--round') : kind === 'tool' ? 26 : ball / 2;
    goal.fw = kind === 'open' ? read('--face') * size : kind === 'ball' ? 49 : 44;
    goal.fy = kind === 'open' ? read('--face-y') * size : goal.h / 2;
    goal.fx = kind === 'tool' || kind === 'peek' ? 32 - goal.w / 2 : 0;
  }

  function paint() {
    const set = (name: string, value: string) => shell.style.setProperty(name, value);
    set('--fx', `${now.fx.toFixed(1)}px`); set('--fy', `${now.fy.toFixed(1)}px`); set('--fw', `${now.fw.toFixed(1)}px`);
    const inside = laid ?? now;
    set('--u', (Math.round(typeScale(inside.w, inside.h) * 250) / 250).toFixed(3));
    if (!free) return;
    set(side, `${now.x.toFixed(1)}px`); set(side === 'left' ? 'right' : 'left', 'auto'); set('bottom', `${now.y.toFixed(1)}px`);
    set('width', `${Math.max(40, now.w).toFixed(1)}px`); set('height', `${Math.max(40, now.h).toFixed(1)}px`);
    set('border-radius', `${Math.max(0, now.r).toFixed(1)}px`);
    set('--in-w', `${inside.w.toFixed(1)}px`); set('--in-h', `${now.h.toFixed(1)}px`);
    set('--part', (laid ? clamp((now.h - ball) / Math.max(1, laid.h - ball)) : kind === 'open' ? 1 : 0).toFixed(3));
    // Small, it stretches the way it flies. Large, it swings a little like something held at the top.
    const vx = side === 'right' ? -speed.x : speed.x, vy = -speed.y, small = kind === 'ball' || kind === 'peek';
    const along = small ? clamp(Math.abs(vx) / 7000, 0, 0.2) : 0, up = small ? clamp(Math.abs(vy) / 7000, 0, 0.2) : 0;
    set('scale', along + up < 0.002 ? 'none' : `${(1 + along - up * 0.6).toFixed(3)} ${(1 + up - along * 0.6).toFixed(3)}`);
    const swing = kind === 'open' ? clamp(vx / 900, -2, 2) : 0;
    set('rotate', Math.abs(swing) < 0.02 ? 'none' : `${swing.toFixed(2)}deg`);
    moved(vx, vy);
  }

  function rest() {
    for (const name of names) { now[name] = goal[name]; speed[name] = 0; }
    if (!held) laid = undefined;
    shell.classList.toggle('settled', !held);
    paint();
  }
  function step(at: number) {
    frame = 0;
    const dt = clamp((at - time) / 1000, 0.001, 1 / 30);
    time = at;
    let moving = false;
    for (let part = 0; part < 4; part++) for (const name of names) {
      // In the hand it follows closely, but still has some weight.
      const [stiffness, damping] = held && (name === 'x' || name === 'y') ? [900, 0.85] : springs[name];
      speed[name] += ((goal[name] - now[name]) * stiffness - speed[name] * 2 * Math.sqrt(stiffness) * damping) * dt / 4;
      now[name] += speed[name] * dt / 4;
      if (Math.abs(goal[name] - now[name]) > 0.3 || Math.abs(speed[name]) > 6) moving = true;
    }
    if (!moving) return rest();
    paint();
    frame = requestAnimationFrame(step);
  }
  function go(jump: boolean) {
    // A page in the background gets no frames, and must not be found half open later.
    if (jump || !ready || reduced.matches || document.visibilityState !== 'visible') { ready = true; cancelAnimationFrame(frame); frame = 0; return rest(); }
    shell.classList.remove('settled');
    if (!frame) { time = performance.now(); frame = requestAnimationFrame(step); }
  }

  return {
    get now() { return { kind, side, x: now.x, y: now.y, w: now.w, h: now.h }; },
    /** With `jump` it is there at once, as when the window changes its size or an edge is dragged. */
    to(next: Place, how: { jump?: boolean; page: number; throwing?: { vx: number; vy: number } }) {
      page = how.page;
      if (next.side !== side) {
        now.x = page - now.x - now.w; speed.x = -speed.x; side = next.side;
      }
      if (next.kind === 'open') last = { w: next.w, h: next.h };
      if ((next.kind === 'open') !== (kind === 'open') || laid) laid = { ...last };
      kind = next.kind;
      Object.assign(goal, { x: next.x, y: next.y, w: next.w, h: next.h });
      if (how.throwing) { speed.x = side === 'right' ? -how.throwing.vx : how.throwing.vx; speed.y = -how.throwing.vy; }
      aim();
      go(!!how.jump);
    },
    /** Another mood: another roundness and place for the face. */
    mood() { aim(); go(false); },
    hold(on: boolean) { held = on; },
    stop() { cancelAnimationFrame(frame); frame = 0; },
  };
}

/** How fast a pointer was going when it let go. */
export function createThrow() {
  let trail: { x: number; y: number; at: number }[] = [];
  return {
    add(x: number, y: number) { const at = performance.now(); trail = [...trail.filter(item => at - item.at < 90), { x, y, at }]; },
    speed() {
      const recent = trail.filter(item => performance.now() - item.at < 90), a = recent[0], b = recent.at(-1);
      if (!a || !b || a === b) return { vx: 0, vy: 0 };
      const seconds = Math.max(0.016, (b.at - a.at) / 1000), limit = 2600;
      return { vx: clamp((b.x - a.x) / seconds, -limit, limit), vy: clamp((b.y - a.y) / seconds, -limit, limit) };
    },
  };
}
