// Draw over the page. The browser then takes the picture, page and marks together.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { pick, type Picked } from '../page';
import type { Mode } from './App';

const pens = ['#e8432a', '#1b1a19', '#2a78d6'];
type Stroke = { color: string; points: [number, number][] };

export function Drawer({ host, bar, cancel, finish }: { host: Element; bar(mode: Mode): void; cancel(): void; finish(marked: Picked[]): void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Stroke[]>([]), down = useRef(false);
  const [pen, setPen] = useState(pens[0]!), [count, setCount] = useState(0);

  function redraw() {
    const el = canvas.current;
    if (!el) return;
    const ratio = devicePixelRatio;
    el.width = innerWidth * ratio;
    el.height = innerHeight * ratio;
    const to = el.getContext('2d')!;
    to.scale(ratio, ratio);
    to.lineCap = to.lineJoin = 'round';
    // A light edge keeps the marks visible on any page.
    for (const [edge, width] of [['#fffdf8', 9], [undefined, 5]] as const) for (const { color, points } of strokes.current) {
      const [first, ...rest] = points;
      to.strokeStyle = edge ?? color;
      to.lineWidth = width;
      to.beginPath();
      to.moveTo(...first!);
      to.lineTo(first![0] + 0.1, first![1]);
      rest.forEach(([x, y], i) => { const [nextX, nextY] = rest[i + 1] ?? [x, y]; to.quadraticCurveTo(x, y, (x + nextX) / 2, (y + nextY) / 2); });
      to.stroke();
    }
  }
  /** What the marks are on, found at the middle of each. */
  function marked() {
    const found = new Set<HTMLElement>();
    for (const { points } of strokes.current) {
      const middle = (axis: 0 | 1) => (Math.min(...points.map(point => point[axis])) + Math.max(...points.map(point => point[axis]))) / 2;
      const el = document.elementsFromPoint(middle(0), middle(1)).find(item => item !== host && item !== document.documentElement && item !== document.body);
      const node = el instanceof HTMLElement ? el : el?.closest<HTMLElement>('svg')?.parentElement;
      if (node) found.add(node);
    }
    return [...found].slice(0, 3).map(pick);
  }
  useLayoutEffect(() => {
    redraw();
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); cancel(); } };
    addEventListener('resize', redraw); addEventListener('keydown', key, true);
    return () => { removeEventListener('resize', redraw); removeEventListener('keydown', key, true); };
  }, []);
  useEffect(() => bar({
    hint: count ? '' : 'Draw', cancel, done: () => strokes.current.length ? finish(marked()) : cancel(),
    buttons: [...pens.map((color, i) => ({ pen: color, label: `Pen ${i + 1}`, on: color === pen, run: () => setPen(color) })),
      { icon: 'undo' as const, label: 'Undo', run() { strokes.current.pop(); setCount(strokes.current.length); redraw(); } }],
  }), [pen, count]);

  return <div class="marks"><canvas class="cover" ref={canvas}
    onPointerDown={event => { if (event.button) return; event.currentTarget.setPointerCapture(event.pointerId); down.current = true; strokes.current.push({ color: pen, points: [[event.clientX, event.clientY]] }); setCount(strokes.current.length); redraw(); }}
    onPointerMove={event => { if (!event.buttons) down.current = false; if (!down.current) return; for (const { clientX, clientY } of event.getCoalescedEvents?.() ?? [event]) strokes.current.at(-1)!.points.push([clientX, clientY]); redraw(); }}
    onPointerUp={() => { down.current = false; }} onPointerCancel={() => { down.current = false; }} onLostPointerCapture={() => { down.current = false; }}/></div>;
}
