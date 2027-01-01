// The versions of a site as a tree, newest on top, the way Git shows its commits. Each task that changed something is one dot.
// Choosing one puts the site back to it and leads to the page it was made on; working on from there grows a branch.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Row } from '../history';

const tall = 52, dot = 20;
const when = (at: number) => { const then = new Date(at), today = then.toDateString() === new Date().toDateString(); return then.toLocaleString([], today ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short' }); };
/** The page as people would name it. */
export function pageName(page?: string) {
  if (!page) return '';
  try { const { pathname } = new URL(page, 'https://x'); return pathname === '/' ? 'Home page' : decodeURIComponent(pathname); } catch { return page; }
}
export const place = (lane: number, lanes: number) => 11 + lane * Math.min(15, 60 / Math.max(1, lanes - 1));
/** The strokes of one row, as paths with the lane that gives them their colour. */
export function strokes(row: Row, lanes: number): { path: string; lane: number }[] {
  return row.lines.map(({ from, to, part }) => {
    const x = place(from, lanes), end = place(to, lanes);
    return { lane: from, path: part === 'below' ? `M${x} ${dot}V${tall}` : part === 'through' ? `M${x} 0V${tall}` : x === end ? `M${x} 0V${dot}` : `M${x} 0V${dot - 9}Q${x} ${dot} ${x - 9} ${dot}H${end}` };
  });
}

export function Tree({ rows, busy, go }: { rows: Row[]; busy: boolean; go(id: string): void }) {
  const lanes = Math.max(...rows.map(row => row.lane)) + 1, wide = place(lanes - 1, lanes) + 11;
  const here = rows.find(row => row.current)?.id;
  /** Marked at once, before the site has followed. */
  const [asked, ask] = useState<string>();
  useEffect(() => { ask(undefined); }, [here]);
  const now = asked ?? here, box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { box.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' }); }, []);
  return <div class="tree" ref={box} role="list" aria-label="Versions of this site, newest first">{rows.map(row => {
    const page = pageName(row.page), detail = [page, when(row.at)].filter(Boolean).join(' · ');
    return <div role="listitem" key={row.id}><button type="button" class="version" disabled={busy} aria-current={row.id === now ? 'true' : undefined} title={row.what && row.what !== row.label ? `${row.label}\n${row.what}` : row.label} onClick={() => { ask(row.id); go(row.id); }}>
      <svg width={wide} height={tall} viewBox={`0 0 ${wide} ${tall}`} aria-hidden="true">
        {strokes(row, lanes).map((stroke, i) => <path key={i} class={`l${stroke.lane % 4}`} d={stroke.path}/>)}
        <circle class={`l${row.lane % 4}`} cx={place(row.lane, lanes)} cy={dot} r={row.id === now ? 6 : 4.5}/></svg>
      <span><strong>{row.label}</strong><small>{detail}</small></span></button></div>;
  })}</div>;
}
