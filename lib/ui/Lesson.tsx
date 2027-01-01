// Perch at the board: its face leaves the chat, flies to what it talks about, says a sentence on a card beside it and draws
// on the page. It lies over the page in the chat's own sealed layer: the site cannot see it, no click is caught by it, and
// nothing of the site changes. The flight in an arc was inspired by Clicky (github.com/farzaa/clicky); the code is our own.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { clamp, IconButton, reduced } from './art';
import { createFace } from './face';
import { plain } from './plain';

export type MarkKind = 'circle' | 'box' | 'underline' | 'highlight' | 'arrow' | 'label' | 'number' | 'path';
type Rect = { x: number; y: number; w: number; h: number };
/** Where a mark belongs right now, in the window; nothing once it has left the page. */
export type Spot = () => Rect | undefined;
export type Mark = { kind: MarkKind; at: Spot; from?: Spot; text?: string; /** From the corner of what it belongs to, in pixels. */ points?: [number, number][] };
export type LessonStep = { say: string; marks: Mark[]; /** Brings it into view. */ show(): void };

const size = 56;
const wait = (ms: number) => new Promise(done => setTimeout(done, ms));

type Point = [number, number];
const n = (value: number) => value.toFixed(1);
/** Through the middle of each pair of points, so that no corner shows. */
function smooth(points: Point[]) {
  const [first, ...rest] = points;
  return `M${n(first![0])} ${n(first![1])}` + rest.map(([x, y], i) => { const after = rest[i + 1]; return after ? `Q${n(x)} ${n(y)} ${n((x + after[0]) / 2)} ${n((y + after[1]) / 2)}` : `L${n(x)} ${n(y)}`; }).join('');
}
/** The strokes of a mark: plain and even, with round ends. */
export function strokesOf(kind: MarkKind, box: Rect, from?: Point, points?: Point[]): string[] {
  const { x, y, w, h } = box;
  const frame = (pad: number, corner: number) => { const a = x - pad, b = y - pad, c = x + w + pad, d = y + h + pad, r = Math.min(corner, (c - a) / 2, (d - b) / 2);
    return `M${n(a + r)} ${n(b)}H${n(c - r)}A${n(r)} ${n(r)} 0 0 1 ${n(c)} ${n(b + r)}V${n(d - r)}A${n(r)} ${n(r)} 0 0 1 ${n(c - r)} ${n(d)}H${n(a + r)}A${n(r)} ${n(r)} 0 0 1 ${n(a)} ${n(d - r)}V${n(b + r)}A${n(r)} ${n(r)} 0 0 1 ${n(a + r)} ${n(b)}`; };
  // A circle around something wide is a pill: an oval would cut through its corners or reach far over its neighbours.
  if (kind === 'circle') return [frame(8, 999)];
  if (kind === 'box') return [frame(6, 10)];
  if (kind === 'underline') return [`M${n(x)} ${n(y + h + 4)}H${n(x + w)}`];
  if (kind === 'highlight') return [`${frame(4, 10)}Z`];
  if (kind === 'arrow') {
    const middle: Point = [x + w / 2, y + h / 2], start = from ?? [x - 90, y - 60], dx = middle[0] - start[0], dy = middle[1] - start[1], long = Math.hypot(dx, dy) || 1;
    // It stops just short of the edge of what it points at.
    const inside = Math.min(w / 2 / Math.max(0.001, Math.abs(dx)), h / 2 / Math.max(0.001, Math.abs(dy))), reach = Math.max(0.1, 1 - inside - 9 / long), end: Point = [start[0] + dx * reach, start[1] + dy * reach];
    const bend = Math.min(46, long * 0.2) * (dx >= 0 ? -1 : 1), turn: Point = [(start[0] + end[0]) / 2 - dy / long * bend, (start[1] + end[1]) / 2 + dx / long * bend];
    const angle = Math.atan2(end[1] - turn[1], end[0] - turn[0]), barb = (by: number): string => `${n(end[0] - Math.cos(angle + by) * 17)} ${n(end[1] - Math.sin(angle + by) * 17)}`;
    return [`M${n(start[0])} ${n(start[1])}Q${n(turn[0])} ${n(turn[1])} ${n(end[0])} ${n(end[1])}`, `M${barb(0.5)}L${n(end[0])} ${n(end[1])}L${barb(-0.48)}`];
  }
  if (kind === 'path' && points && points.length > 1) return [smooth(points.map(([px, py]) => [x + px, y + py] as Point))];
  return [];
}

/** Beside what it talks about, where there is room: the face next to it, the bubble next to the face. */
export function placeBeside(target: Rect, bubble: { w: number; h: number }, room: { w: number; h: number }, gap: number) {
  const wide = size + 8 + bubble.w, tall = Math.max(size, bubble.h), cx = target.x + target.w / 2, cy = target.y + target.h / 2, edge = 12;
  const options = [
    { x: target.x + target.w + gap, y: cy - size / 2, flip: false }, { x: target.x - gap - wide, y: cy - size / 2, flip: true },
    { x: cx - size / 2, y: target.y + target.h + gap, flip: false }, { x: cx - size / 2, y: target.y - gap - tall, flip: false },
    { x: cx + size / 2 - wide, y: target.y + target.h + gap, flip: true }, { x: cx + size / 2 - wide, y: target.y - gap - tall, flip: true },
    { x: room.w - edge - wide, y: room.h - edge - tall, flip: true }, { x: edge, y: room.h - edge - tall, flip: false },
  ].map((option, i) => {
    const x = clamp(option.x, edge, Math.max(edge, room.w - edge - wide)), y = clamp(option.y, edge, Math.max(edge, room.h - edge - tall));
    const over = Math.max(0, Math.min(x + wide, target.x + target.w + 12) - Math.max(x, target.x - 12)) * Math.max(0, Math.min(y + tall, target.y + target.h + 12) - Math.max(y, target.y - 12));
    return { x, y, flip: option.flip, cost: over * 10 + Math.hypot(x - option.x, y - option.y) * 4 + i };
  });
  const { x, y, flip } = options.reduce((best, option) => option.cost < best.cost ? option : best);
  return { face: { x: flip ? x + wide - size / 2 : x + size / 2, y: y + size / 2 }, bubble: { x: flip ? x : x + size + 8, y }, flip };
}

const join = (boxes: Rect[]): Rect | undefined => {
  if (!boxes.length) return;
  const x = Math.min(...boxes.map(box => box.x)), y = Math.min(...boxes.map(box => box.y));
  return { x, y, w: Math.max(...boxes.map(box => box.x + box.w)) - x, h: Math.max(...boxes.map(box => box.y + box.h)) - y };
};
const cut = (box: Rect): Rect => { const x = clamp(box.x, 0, innerWidth), y = clamp(box.y, 0, innerHeight); return { x, y, w: Math.max(4, Math.min(innerWidth, box.x + box.w) - x), h: Math.max(4, Math.min(innerHeight, box.y + box.h) - y) }; };

export function Lesson({ steps, home, end }: { steps: LessonStep[]; /** Where the face comes from and goes back to. */ home: { x: number; y: number }; end(): void }) {
  const [at, go] = useState(0), [landed, land] = useState(-1), [, redraw] = useState(0), [leaving, leave] = useState(false);
  const step = steps[at]!, words = plain(step.say), alone = steps.length === 1;
  const face = useMemo(() => createFace(() => {}), []);
  const buddy = useRef<HTMLDivElement>(null), bubble = useRef<HTMLDivElement>(null), now = useRef({ ...home }), flight = useRef(0);
  const [typed, type] = useState(0), over = useRef(false);

  // Followed frame by frame: pages scroll, and things in them move.
  const boxes = step.marks.map(mark => ({ mark, box: mark.at(), from: mark.from?.() }));
  const around = join(boxes.flatMap(({ mark, box }) => box ? [mark.kind === 'path' && mark.points ? { x: box.x + Math.min(...mark.points.map(point => point[0])), y: box.y + Math.min(...mark.points.map(point => point[1])), w: Math.max(...mark.points.map(point => point[0])) - Math.min(...mark.points.map(point => point[0])), h: Math.max(...mark.points.map(point => point[1])) - Math.min(...mark.points.map(point => point[1])) } : box] : []));
  const key = useRef(''), fresh = JSON.stringify([boxes.map(item => [item.box, item.from]), innerWidth, innerHeight]);
  key.current = fresh;
  useEffect(() => {
    let frame = 0;
    const look = () => { frame = requestAnimationFrame(look); const next = JSON.stringify([step.marks.map(mark => [mark.at(), mark.from?.()]), innerWidth, innerHeight]); if (next !== key.current) redraw(count => count + 1); };
    frame = requestAnimationFrame(look);
    return () => cancelAnimationFrame(frame);
  }, [at]);

  const [measure, sized] = useState({ w: 270, h: 110 });
  useLayoutEffect(() => { const box = bubble.current; if (box && (Math.abs(box.offsetWidth - measure.w) > 1 || Math.abs(box.offsetHeight - measure.h) > 1)) sized({ w: box.offsetWidth, h: box.offsetHeight }); });
  const points = step.marks.some(mark => mark.kind === 'arrow' && !mark.from), target = around && cut(around);
  const spot = placeBeside(target ?? { x: innerWidth / 2, y: innerHeight / 2, w: 1, h: 1 }, measure, { w: innerWidth, h: innerHeight }, points ? 86 : 30);
  const aim = useRef(spot); aim.current = spot;

  const put = (x: number, y: number, grow = 1, lean = 0) => { now.current = { x, y }; if (buddy.current) buddy.current.style.transform = `translate(${x - size / 2}px, ${y - size / 2}px) scale(${grow.toFixed(3)}) rotate(${lean.toFixed(1)}deg)`; };
  /** In an arc, slower at both ends and larger on the way, as if it came nearer. `to` may move meanwhile. */
  function fly(to: () => { x: number; y: number }, arrived: () => void) {
    cancelAnimationFrame(flight.current);
    const from = { ...now.current }, far = Math.hypot(to().x - from.x, to().y - from.y), lasts = clamp(far / 760, 0.6, 1.4) * 1000, lift = Math.min(far * 0.24, 110);
    if (reduced.matches || far < 4 || document.visibilityState !== 'visible') { const { x, y } = to(); put(x, y); return arrived(); }
    face.set('fly');
    let begun = 0, last = { ...from };
    const move = (time: number) => {
      begun ||= time;
      const part = Math.min(1, (time - begun) / lasts), t = part * part * (3 - 2 * part), end = to(), bend = { x: (from.x + end.x) / 2, y: Math.min(from.y, end.y) * 0.5 + (from.y + end.y) / 4 - lift };
      const x = (1 - t) ** 2 * from.x + 2 * (1 - t) * t * bend.x + t * t * end.x, y = (1 - t) ** 2 * from.y + 2 * (1 - t) * t * bend.y + t * t * end.y;
      const vx = x - last.x, vy = y - last.y, pace = Math.hypot(vx, vy) || 1;
      face.look(vx / pace, vy / pace, 0.3);
      put(x, y, 1 + Math.sin(part * Math.PI) * 0.28, clamp(vx * 1.1, -16, 16) * Math.sin(part * Math.PI));
      last = { x, y };
      if (part < 1) flight.current = requestAnimationFrame(move); else { face.nudge(-50, 1.6); arrived(); }
    };
    flight.current = requestAnimationFrame(move);
  }
  useLayoutEffect(() => { put(home.x, home.y); buddy.current!.querySelector('.head')!.append(face.node); return () => { cancelAnimationFrame(flight.current); face.stop(); }; }, []);

  useEffect(() => {
    let gone = false;
    type(0);
    step.show();
    void (async () => {
      // What was out of view is scrolled to first, so that the flight goes to where it will be.
      await wait(reduced.matches ? 30 : 260);
      if (!gone) fly(() => aim.current.face, () => { if (!gone) { land(at); face.set('talk'); } });
    })();
    return () => { gone = true; };
  }, [at]);
  const here = landed === at && !leaving;
  useLayoutEffect(() => { if (here) put(spot.face.x, spot.face.y); });
  // The words come one by one, while the eyes go between the reader and the thing.
  useEffect(() => {
    if (!here) return;
    if (reduced.matches) { type(words.length); face.set('idle'); return; }
    const pace = Math.min(26, 2600 / Math.max(1, words.length)), timer = setInterval(() => type(count => Math.min(words.length, count + 1)), pace);
    return () => clearInterval(timer);
  }, [here, at]);
  const told = typed >= words.length;
  useEffect(() => { if (here && told) { face.set('idle'); } }, [here, told]);
  useEffect(() => {
    if (!here) return;
    const look = () => { const box = target; if (box) face.lookAt(box.x + box.w / 2, box.y + box.h / 2, 1.2); };
    look(); const timer = setInterval(look, 900);
    return () => clearInterval(timer);
  }, [here, fresh]);

  const done = useRef(false);
  function finish() {
    if (done.current) return;
    done.current = true;
    leave(true);
    setTimeout(() => fly(() => home, end), reduced.matches ? 0 : 160);
  }
  // A single remark goes by itself once it has been read; a lesson waits.
  useEffect(() => {
    if (!alone || !here || !told) return;
    const timer = setInterval(() => { if (!over.current) finish(); }, 4500 + words.length * 45);
    return () => clearInterval(timer);
  }, [here, told]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); finish(); } };
    addEventListener('keydown', key, true);
    return () => removeEventListener('keydown', key, true);
  }, []);

  let delay = 0.12;
  const tags: preact.JSX.Element[] = [];
  const drawn = here && boxes.map(({ mark, box, from }, i) => {
    if (!box) return;
    const edge = { x: spot.face.x, y: spot.face.y }, middle = { x: box.x + box.w / 2, y: box.y + box.h / 2 }, far = Math.hypot(middle.x - edge.x, middle.y - edge.y) || 1;
    const start: Point = from ? [from.x + from.w / 2, from.y + from.h / 2] : [edge.x + (middle.x - edge.x) / far * (size / 2 + 9), edge.y + (middle.y - edge.y) / far * (size / 2 + 9)];
    const paths = strokesOf(mark.kind, box, start, mark.points), begins = delay;
    delay += paths.length ? 0.55 : 0.2;
    if (mark.kind === 'number' || mark.text) {
      const number = mark.kind === 'number', x = number ? box.x - 8 : mark.kind === 'arrow' && from ? start[0] : box.x + box.w / 2, above = box.y > 54;
      const y = number ? box.y - 6 : mark.kind === 'arrow' && from ? start[1] + 20 : above ? box.y - 22 : box.y + box.h + 22;
      tags.push(<span key={`${at}-${i}`} class={number ? 'tag number' : 'tag'} style={{ left: `${number ? clamp(x, 14, innerWidth - 14) : clamp(x, 70, Math.max(70, innerWidth - 70))}px`, top: `${y}px`, '--wait': `${begins + (number ? 0 : 0.45)}s` }}>{mark.text || i + 1}</span>);
    }
    return <g key={`${at}-${i}`} class={`mark-${mark.kind}`}>{paths.map((path, k) => <path key={k} class="stroke" pathLength={1} d={path} style={{ '--wait': `${begins + k * 0.4}s` }}/>)}</g>;
  });
  const last = at === steps.length - 1;
  return <div class="lesson">
    <svg class="board" aria-hidden="true">{drawn}</svg>
    {tags}
    <div class="buddy" ref={buddy} aria-hidden="true"><div class="head" data-c="show"/></div>
    {!leaving && <div class={`tells${here ? '' : ' waits'}${spot.flip ? ' flip' : ''}`} data-c="show" ref={bubble} role="dialog" aria-label={steps.length > 1 ? `Step ${at + 1} of ${steps.length}` : 'Perch explains'} style={{ left: `${spot.bubble.x}px`, top: `${spot.bubble.y}px` }}
      onPointerEnter={() => { over.current = true; }} onPointerLeave={() => { over.current = false; }}>
      <p aria-hidden="true">{words.slice(0, typed)}<span>{words.slice(typed)}</span></p><p class="sr" role="status">{here ? words : ''}</p>
      <footer>{!alone && <small>{at + 1} of {steps.length}</small>}{!alone && <IconButton name="close" label="End the lesson" onClick={finish}/>}
        {!alone && <IconButton name="back" label="Back" disabled={!at} onClick={() => { land(-1); go(at - 1); }}/>}
        <IconButton name={last ? 'check' : 'next'} class="on" label={last ? 'Done' : 'Next'} onClick={() => { if (last) return finish(); land(-1); go(at + 1); }}/></footer>
    </div>}
  </div>;
}
