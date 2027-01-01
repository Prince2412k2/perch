// The versions of a site on one thin line, oldest first. A dot is a version, a branch is a line of its own, and Perch's face is
// where the site is now: click a dot or slide the face, and the site goes there. What is made from there on starts a branch.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Row } from '../history';
import { clamp } from './art';

const top = 13, lane = 13, side = 14;
export type Dot = { id: string; x: number; y: number; label: string; at: number; current: boolean };
/** Where everything goes, for the room there is. Wider than that, it scrolls. */
export function layout(rows: Row[], room: number) {
  const line = [...rows].reverse(), gap = clamp((room - side * 2) / Math.max(1, line.length - 1), 17, 46);
  const dots: Dot[] = line.map((row, i) => ({ id: row.id, x: side + i * gap, y: top + row.lane * lane, label: row.label, at: row.at, current: row.current }));
  const place = new Map(dots.map(dot => [dot.id, dot]));
  const strokes = line.flatMap(row => {
    const from = row.parent ? place.get(row.parent) : undefined, to = place.get(row.id)!;
    if (!from) return [];
    const bend = Math.min(gap, 20);
    return [from.y === to.y ? `M${from.x} ${from.y}H${to.x}` : `M${from.x} ${from.y}C${from.x + bend * 0.6} ${from.y} ${from.x + bend * 0.4} ${to.y} ${from.x + bend} ${to.y}H${to.x}`];
  });
  return { dots, strokes, width: Math.max(...dots.map(dot => dot.x)) + side, height: Math.max(...dots.map(dot => dot.y)) + top };
}
const when = (at: number) => new Date(at).toLocaleString([], new Date(at).toDateString() === new Date().toDateString() ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short' });

export function Timeline({ rows, room, busy, go }: { rows: Row[]; room: number; busy: boolean; go(id: string): void }) {
  const { dots, strokes, width, height } = layout(rows, room);
  const here = dots.find(dot => dot.current) ?? dots.at(-1)!;
  const [sliding, slide] = useState<Dot>(), [over, point] = useState<Dot>();
  const box = useRef<HTMLDivElement>(null), wait = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** Set at once, before the site has followed. */
  const [asked, ask] = useState<string>();
  useEffect(() => { ask(undefined); }, [here.id]);
  const face = sliding ?? dots.find(dot => dot.id === asked) ?? here, told = sliding ?? over;
  const last = useRef(here.id);
  last.current = asked ?? here.id;
  const goTo = (dot?: Dot) => { clearTimeout(wait.current); if (!dot || busy || dot.id === last.current) return; ask(dot.id); go(dot.id); };
  useLayoutEffect(() => { const el = box.current; if (el && !sliding) el.scrollLeft = face.x - el.clientWidth / 2; }, [face.id, rows.length, room]);
  useEffect(() => () => clearTimeout(wait.current), []);
  const nearest = (event: PointerEvent) => {
    const area = box.current!.getBoundingClientRect(), x = event.clientX - area.left + box.current!.scrollLeft, y = event.clientY - area.top;
    return dots.reduce((best, dot) => Math.hypot(dot.x - x, (dot.y - y) * 1.4) < Math.hypot(best.x - x, (best.y - y) * 1.4) ? dot : best);
  };
  function down(event: PointerEvent) {
    if (event.button || busy) return;
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    let now = nearest(event);
    slide(now);
    const move = (e: PointerEvent) => {
      if (!e.buttons) return up();
      const next = nearest(e);
      if (next.id === now.id) return;
      now = next; slide(now);
      // The site follows as soon as the hand rests for a moment.
      clearTimeout(wait.current); wait.current = setTimeout(() => goTo(now), 180);
    };
    const up = () => { for (const [name, work] of [['pointermove', move], ['pointerup', up], ['pointercancel', up]] as const) target.removeEventListener(name, work as any); slide(undefined); goTo(now); };
    target.addEventListener('pointermove', move); target.addEventListener('pointerup', up); target.addEventListener('pointercancel', up);
  }
  const at = dots.indexOf(face);
  return <div class={`timeline${busy ? ' resting' : ''}`}><div class="track" ref={box} style={{ height: `${height}px` }} role="slider" tabIndex={0} aria-label="Versions of this site" aria-valuemin={1} aria-valuemax={dots.length} aria-valuenow={at + 1} aria-valuetext={`${face.label}, ${when(face.at)}`} aria-disabled={busy}
    onPointerDown={event => down(event as any)} onPointerMove={event => { if (!sliding) { const dot = nearest(event as any); point(dot); } }} onPointerLeave={() => point(undefined)}
    onKeyDown={event => { const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key]; if (by) { event.preventDefault(); const next = dots[at + by]; point(next); goTo(next); } }} onBlur={() => point(undefined)}>
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {strokes.map((path, i) => <path key={i} d={path}/>)}
      {dots.map(dot => <circle key={dot.id} cx={dot.x} cy={dot.y} r={told?.id === dot.id ? 5 : 3.2}/>)}
      <g class="me" style={{ transform: `translate(${face.x}px, ${face.y}px)` }}><circle class="head" r="10"/><circle class="eye" cx="-3.4" cy="-.6" r="2.1"/><circle class="eye" cx="3.6" cy="-.6" r="2.3"/></g>
    </svg></div>
    {told && (sliding || told.id !== face.id) && <div class="tip" style={{ '--at': `${clamp(told.x - (box.current?.scrollLeft ?? 0), 50, Math.max(50, room - 50))}px` }}><span>{told.label}</span> {when(told.at)}</div>}
  </div>;
}
