import { useEffect, useRef, type ReactNode } from 'react';
import { Empty } from './controls';

export type GraphNode = { id: string; label: string; /** 1 is ordinary; larger is more important. */ weight?: number; /** Nodes of one kind share a color. */ kind?: string };
export type GraphLink = { source: string; target: string; weight?: number };
type Dot = GraphNode & { x: number; y: number; vx: number; vy: number; r: number; held?: boolean };

/** A network to pan, zoom and rearrange. Labels appear where there is room, the important ones first; pointing at a node shows what it is linked to. */
export function Graph({ nodes, links, onOpen, selected, label, colors = {}, empty }: { nodes: GraphNode[]; links: GraphLink[]; onOpen?(id: string): void; selected?: string; label: string; empty?: ReactNode; /** Per kind: a CSS color or variable like var(--good). */ colors?: Record<string, string> }) {
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const kept = useRef(new Map<string, Dot>()), view = useRef({ x: 0, y: 0, zoom: 1, touched: false });
  const props = useRef({ onOpen, selected, colors });
  props.current = { onOpen, selected, colors };
  const redraw = useRef(() => {});
  const shape = JSON.stringify([nodes.map(node => [node.id, node.weight, node.kind, node.label]), links.map(link => [link.source, link.target, link.weight])]);
  useEffect(() => redraw.current(), [selected]);
  useEffect(() => {
    const el = canvas.current!, wrap = box.current!, pen = el.getContext('2d')!, style = getComputedStyle(wrap);
    // What is new grows out of what it is linked to.
    const known = kept.current, grown = known.size > 0 && nodes.some(node => !known.has(node.id));
    const parent = new Map<string, Dot>();
    if (known.size) for (const { source, target } of links) { const a = known.get(source), b = known.get(target); if (a && !b) parent.set(target, a); if (b && !a) parent.set(source, b); }
    if (grown) view.current.touched = false;
    const dots = nodes.map((node, i): Dot => {
      const old = known.get(node.id) ?? (parent.has(node.id) ? { x: parent.get(node.id)!.x + Math.cos(i * 2.4) * 22, y: parent.get(node.id)!.y + Math.sin(i * 2.4) * 22 } : undefined), angle = i * 2.4, far = 14 * Math.sqrt(i + 1);
      return { x: Math.cos(angle) * far, y: Math.sin(angle) * far, vx: 0, vy: 0, ...old, ...node, r: 3 + 2.6 * Math.sqrt(node.weight ?? 1), held: false };
    });
    const by = new Map(dots.map(dot => [dot.id, dot]));
    kept.current = by;
    const edges = links.flatMap(link => { const a = by.get(link.source), b = by.get(link.target); return a && b && a !== b ? [{ a, b, weight: link.weight ?? 1 }] : []; });
    const near = new Map<Dot, Set<Dot>>(dots.map(dot => [dot, new Set([dot])]));
    for (const { a, b } of edges) { near.get(a)!.add(b); near.get(b)!.add(a); }
    // Around a hub with many links there has to be room for all of them.
    const reach = new Map(dots.map(dot => [dot, 58 + 11 * Math.sqrt(Math.max(0, near.get(dot)!.size - 8))]));
    let heat = 1, frame = 0, hot: Dot | undefined, size = { width: 0, height: 0 };

    const step = () => {
      for (let i = 0; i < dots.length; i++) for (let j = i + 1; j < dots.length; j++) {
        const a = dots[i]!, b = dots[j]!, dx = b.x - a.x || 0.1, dy = b.y - a.y || 0.1, d2 = Math.max(60, dx * dx + dy * dy);
        if (d2 > 90000) continue;
        const push = heat * 420 / d2, d = Math.sqrt(d2);
        a.vx -= dx / d * push * 3; a.vy -= dy / d * push * 3; b.vx += dx / d * push * 3; b.vy += dy / d * push * 3;
      }
      for (const { a, b } of edges) {
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
        const pull = heat * (d - Math.max(reach.get(a)!, reach.get(b)!) * (near.get(a)!.size > 2 && near.get(b)!.size > 2 ? 1.7 : 1) - a.r - b.r) * 0.09 / Math.sqrt(Math.min(near.get(a)!.size, near.get(b)!.size));
        a.vx += dx / d * pull; a.vy += dy / d * pull; b.vx -= dx / d * pull; b.vy -= dy / d * pull;
      }
      for (const dot of dots) {
        dot.vx = (dot.vx - dot.x * 0.012 * heat) * 0.72; dot.vy = (dot.vy - dot.y * 0.012 * heat) * 0.72;
        if (!dot.held) { dot.x += dot.vx; dot.y += dot.vy; }
      }
      heat *= 0.985;
    };
    const fit = () => {
      if (!dots.length || view.current.touched || !size.width) return;
      const xs = dots.map(dot => dot.x), ys = dots.map(dot => dot.y);
      const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const zoom = Math.min(1.8, Math.max(0.2, Math.min((size.width - 90) / (right - left + 1), (size.height - 60) / (bottom - top + 1))));
      Object.assign(view.current, { zoom, x: -(left + right) / 2, y: -(top + bottom) / 2 });
    };
    const screen = (dot: Dot) => ({ x: (dot.x + view.current.x) * view.current.zoom + size.width / 2, y: (dot.y + view.current.y) * view.current.zoom + size.height / 2 });
    const color = (value: string) => value.startsWith('var(') ? style.getPropertyValue(value.slice(4, -1)).trim() : value;
    const draw = () => {
      const ratio = devicePixelRatio || 1;
      pen.setTransform(ratio, 0, 0, ratio, 0, 0);
      pen.clearRect(0, 0, size.width, size.height);
      const focus = hot ?? by.get(props.current.selected ?? ''), lit = focus && near.get(focus)!;
      const [ink, line, accent, ground] = ['--ink', '--line-strong', '--accent-text', '--raised'].map(name => style.getPropertyValue(name).trim()) as [string, string, string, string];
      for (const { a, b, weight } of edges) {
        const on = focus && (a === focus || b === focus), from = screen(a), to = screen(b);
        pen.globalAlpha = focus ? on ? 1 : 0.15 : 0.7; pen.strokeStyle = on ? accent : line; pen.lineWidth = Math.min(3, 0.8 + weight * 0.25);
        pen.beginPath(); pen.moveTo(from.x, from.y); pen.lineTo(to.x, to.y); pen.stroke();
      }
      const scale = Math.max(0.75, Math.min(1.6, view.current.zoom));
      for (const dot of dots) {
        const at = screen(dot);
        pen.globalAlpha = lit && !lit.has(dot) ? 0.2 : 1;
        pen.fillStyle = dot === focus ? accent : color(props.current.colors[dot.kind ?? ''] ?? 'var(--muted)');
        pen.beginPath(); pen.arc(at.x, at.y, dot.r * scale, 0, 7); pen.fill();
      }
      const taken: [number, number, number, number][] = [], spots = dots.map(dot => ({ dot, ...screen(dot), r: dot.r * scale }));
      const order = [...dots].sort((a, b) => Number(b === focus) - Number(a === focus) || Number(!!lit?.has(b)) - Number(!!lit?.has(a)) || (b.weight ?? 1) - (a.weight ?? 1));
      pen.textBaseline = 'middle'; pen.lineJoin = 'round';
      for (const dot of order) {
        if (lit && !lit.has(dot)) continue;
        const at = screen(dot), name = dot.label.length > 26 ? `${dot.label.slice(0, 25)}…` : dot.label;
        pen.font = `${dot === focus ? 600 : 400} 12px ${style.fontFamily}`;
        const width = pen.measureText(name).width, gap = dot.r * scale + 5;
        // Beside, below or above the node: wherever it hides neither another label nor another node.
        const r = dot.r * scale, places: [number, number][] = [[at.x + gap, at.y], [at.x - gap - width, at.y], [at.x - width / 2, at.y + r + 10], [at.x - width / 2, at.y - r - 10]];
        const inside = places.map(([x, y]) => ({ x, y, spot: [x - 2, y - 8, x + width + 2, y + 8] as [number, number, number, number] })).filter(({ spot }) => spot[0] >= 0 && spot[2] <= size.width && spot[1] >= 0 && spot[3] <= size.height);
        const free = inside.find(({ spot }) => !taken.some(other => spot[0] < other[2] && spot[2] > other[0] && spot[1] < other[3] && spot[3] > other[1])
          && !spots.some(other => other.dot !== dot && (!lit || lit.has(other.dot)) && other.x + other.r > spot[0] && other.x - other.r < spot[2] && other.y + other.r > spot[1] && other.y - other.r < spot[3]));
        const chosen = free ?? (dot === focus ? inside[0] : undefined);
        if (!chosen) continue;
        const { x, y, spot } = chosen;
        taken.push(spot);
        pen.globalAlpha = 1; pen.strokeStyle = ground; pen.lineWidth = 3; pen.strokeText(name, x, y); pen.fillStyle = ink; pen.fillText(name, x, y);
      }
      pen.globalAlpha = 1;
    };
    const loop = () => { frame = 0; if (heat > 0.02) { step(); fit(); frame = requestAnimationFrame(loop); } draw(); };
    const wake = (warmth = 0) => { heat = Math.max(heat, warmth); frame ||= requestAnimationFrame(loop); };
    redraw.current = () => wake();
    // Mostly settled before it is first seen: a layout that flies about is noise.
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, until = performance.now() + 250;
    for (let i = 0; i < (calm ? 400 : grown ? 0 : 220) && performance.now() < until; i++) step();
    if (grown) wake();
    const watch = new ResizeObserver(() => { size = { width: wrap.clientWidth, height: wrap.clientHeight }; const ratio = devicePixelRatio || 1; el.width = size.width * ratio; el.height = size.height * ratio; fit(); draw(); });
    watch.observe(wrap);

    const local = (event: MouseEvent) => { const at = wrap.getBoundingClientRect(); return { x: event.clientX - at.left, y: event.clientY - at.top }; };
    const under = (at: { x: number; y: number }) => dots.map(dot => ({ dot, d: Math.hypot(screen(dot).x - at.x, screen(dot).y - at.y) })).filter(item => item.d < item.dot.r * 1.6 + 7).sort((a, b) => a.d - b.d)[0]?.dot;
    let press: { x: number; y: number; dot?: Dot; from: { x: number; y: number }; moved: boolean } | undefined;
    const down = (event: PointerEvent) => { const at = local(event); press = { ...at, from: { x: view.current.x, y: view.current.y }, dot: under(at), moved: false }; try { el.setPointerCapture(event.pointerId); } catch { /* A made-up pointer. */ } };
    const move = (event: PointerEvent) => {
      const at = local(event);
      // Some sites swallow the release.
      if (press && !event.buttons) { if (press.dot) press.dot.held = false; press = undefined; }
      if (!press) { const found = under(at); if (found !== hot) { hot = found; wrap.toggleAttribute('data-hot', !!hot); wake(); } return; }
      const dx = at.x - press.x, dy = at.y - press.y;
      if (!press.moved && Math.hypot(dx, dy) < 4) return;
      press.moved = view.current.touched = true;
      if (press.dot) { press.dot.held = true; press.dot.x = (at.x - size.width / 2) / view.current.zoom - view.current.x; press.dot.y = (at.y - size.height / 2) / view.current.zoom - view.current.y; wake(0.3); }
      else { view.current.x = press.from.x + dx / view.current.zoom; view.current.y = press.from.y + dy / view.current.zoom; wake(); }
    };
    const up = () => { if (press?.dot) { press.dot.held = false; if (!press.moved) props.current.onOpen?.(press.dot.id); } press = undefined; };
    const leave = () => { hot = undefined; wrap.removeAttribute('data-hot'); wake(); };
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const at = local(event), old = view.current.zoom, zoom = Math.min(5, Math.max(0.15, old * Math.exp(-event.deltaY * 0.0016)));
      view.current.x += (at.x - size.width / 2) * (1 / zoom - 1 / old); view.current.y += (at.y - size.height / 2) * (1 / zoom - 1 / old);
      view.current.zoom = zoom; view.current.touched = true; wake();
    };
    const reset = () => { view.current.touched = false; fit(); wake(); };
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('pointerleave', leave); el.addEventListener('wheel', wheel, { passive: false }); el.addEventListener('dblclick', reset);
    return () => { cancelAnimationFrame(frame); watch.disconnect(); el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); el.removeEventListener('pointerleave', leave); el.removeEventListener('wheel', wheel); el.removeEventListener('dblclick', reset); };
  }, [shape]);
  return <div className="k-graph" ref={box}><canvas ref={canvas} aria-hidden="true"/>{!nodes.length && <div className="k-over">{empty ?? <Empty title="Nothing to connect yet"/>}</div>}
    <ul className="sr" aria-label={label}>{nodes.map(node => <li key={node.id}><button type="button" onClick={() => onOpen?.(node.id)}>{node.label}</button></li>)}</ul></div>;
}
