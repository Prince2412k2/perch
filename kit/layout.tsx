import { createContext, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as Press, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from './controls';
import { Icon, type IconName } from './icons';
import { useStored, type Mod } from './site';

/** Where floating things are drawn. */
export const Layer = createContext<Element | null>(null);
const useLayer = () => { const layer = useContext(Layer); return (node: ReactNode) => layer ? createPortal(node, layer) : node; };

/** Follows the pointer from here until it is let go. */
function drag(event: Press, move: (dx: number, dy: number) => void) {
  if (event.button) return;
  const target = event.currentTarget as HTMLElement, from = { x: event.clientX, y: event.clientY };
  try { target.setPointerCapture(event.pointerId); } catch { /* A made-up pointer. */ }
  // Some sites swallow the release: without a pressed button nothing is held.
  const go = (next: PointerEvent) => next.buttons ? move(next.clientX - from.x, next.clientY - from.y) : stop();
  const stop = () => { target.removeEventListener('pointermove', go); target.removeEventListener('pointerup', stop); target.removeEventListener('pointercancel', stop); target.removeEventListener('lostpointercapture', stop); };
  target.addEventListener('pointermove', go); target.addEventListener('pointerup', stop); target.addEventListener('pointercancel', stop); target.addEventListener('lostpointercapture', stop);
}
const arrows = (event: KeyboardEvent, move: (dx: number, dy: number) => void) => {
  const by = ({ ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] } as Record<string, [number, number]>)[event.key];
  if (by) { event.preventDefault(); move(...by); }
};

/** A row of tools. Put what may take the free space into <Grow>. */
export const Bar = ({ children, style }: { children: ReactNode; style?: CSSProperties }) => <div className="k-bar" style={style}>{children}</div>;
export const Grow = ({ children }: { children?: ReactNode }) => <div className="k-grow">{children}</div>;

/** Panes side by side with grips between them. Exactly one has `main`; the others fold away when there is no room. */
export function Split({ mod, id, panes }: { mod: Mod; id: string; panes: { id: string; main?: boolean; size?: number; min?: number; hidden?: boolean; content: ReactNode }[] }) {
  const [sizes, resize] = useStored<Record<string, number>>(mod, `split:${id}`, {});
  const shown = panes.filter(pane => !pane.hidden), main = shown.findIndex(pane => pane.main);
  return <div className="k-split" data-fold="">{shown.map((pane, i) => {
    const width = sizes[pane.id] ?? pane.size ?? 240, side = i < main ? 1 : -1;
    const set = (dx: number) => resize(old => ({ ...old, [pane.id]: Math.round(Math.min(640, Math.max(pane.min ?? 160, width + dx * side))) }));
    const grip = !pane.main && <div key={`${pane.id}-grip`} className="k-grip" role="separator" aria-orientation="vertical" aria-label={`Resize ${pane.id}`} aria-valuenow={width} tabIndex={0} onPointerDown={event => drag(event, set)} onKeyDown={event => arrows(event, set)}/>;
    const box = <section key={pane.id} className="k-pane" data-main={pane.main ? '' : undefined} style={pane.main ? undefined : { width, flex: 'none' }}>{pane.content}</section>;
    return i < main ? [box, grip] : [grip, box];
  })}</div>;
}

type Place = { x: number; y: number; width: number; height: number };
/** A floating window to move and resize; it remembers where it was. */
export function Window({ mod, id, title, start, tools, onClose, children }: { mod: Mod; id: string; title: string; start?: Partial<Place>; tools?: ReactNode; onClose?(): void; children: ReactNode }) {
  const [kept, place] = useStored<Place>(mod, `window:${id}`, { width: 380, height: 420, x: innerWidth - (start?.width ?? 380) - 24, y: 88, ...start });
  const float = useLayer();
  const [, refresh] = useState(0);
  useEffect(() => { const again = () => refresh(n => n + 1); addEventListener('resize', again); return () => removeEventListener('resize', again); }, []);
  // Kept from a larger screen: always leave enough of it to grab.
  const width = Math.min(kept.width, innerWidth - 16), height = Math.min(kept.height, innerHeight - 16);
  const at = { width, height, x: Math.max(8, Math.min(innerWidth - width - 8, kept.x)), y: Math.max(8, Math.min(innerHeight - height - 8, kept.y)) };
  const move = (dx: number, dy: number) => place({ ...at, x: at.x + dx, y: at.y + dy });
  const size = (dx: number, dy: number) => place({ ...at, width: Math.max(220, at.width + dx), height: Math.max(140, at.height + dy) });
  return <>{float(<section className="k-window" role="dialog" aria-label={title} style={{ left: at.x, top: at.y, width, height }}>
    <header onPointerDown={event => { if (!(event.target as Element).closest('button,input,select')) drag(event, move); }} tabIndex={0} aria-label={`Move ${title}`} onKeyDown={event => { if (event.target === event.currentTarget) arrows(event, move); }}><h2>{title}</h2>{tools}{onClose && <IconButton icon="close" label={`Close ${title}`} size="small" onClick={onClose}/>}</header>
    <div className="k-body">{children}</div>
    <div className="k-size" role="separator" aria-label={`Resize ${title}`} tabIndex={0} onPointerDown={event => drag(event, size)} onKeyDown={event => arrows(event, size)}/>
  </section>)}</>;
}

export function Dialog({ label, width = 520, onClose, children }: { label: string; width?: number; onClose(): void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null), float = useLayer();
  useEffect(() => { const before = document.activeElement as HTMLElement | null; (box.current?.querySelector<HTMLElement>('input,button,select,textarea') ?? box.current)?.focus({ preventScroll: true }); return () => before?.focus?.({ preventScroll: true }); }, []);
  return <>{float(<div className="k-shade" onPointerDown={event => { if (event.target === event.currentTarget) onClose(); }} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}>
    <div className="k-dialog" role="dialog" aria-modal="true" aria-label={label} ref={box} tabIndex={-1} style={{ '--w': `${width}px` } as CSSProperties}>{children}</div></div>)}</>;
}

export type Action = { id: string; label: string; hint?: string; icon?: IconName; run(): void };
/** Type to find anything: open it with useHotkey('mod+k', …). */
export function Command({ actions, onClose, placeholder = 'Search or jump to…' }: { actions: Action[]; onClose(): void; placeholder?: string }) {
  const [query, type] = useState('');
  const [at, move] = useState(0);
  const found = useMemo(() => { const words = query.toLowerCase().split(/\s+/).filter(Boolean); return actions.filter(item => words.every(word => `${item.label} ${item.hint ?? ''}`.toLowerCase().includes(word))).slice(0, 40); }, [actions, query]);
  const run = (item?: Action) => { if (item) { onClose(); item.run(); } };
  return <Dialog label={placeholder} onClose={onClose}>
    <label className="k-field"><Icon name="search"/><input value={query} placeholder={placeholder} aria-label={placeholder} onChange={event => { type(event.target.value); move(0); }}
      onKeyDown={event => { if (event.key === 'Enter') run(found[at]); if (/^Arrow(Up|Down)$/.test(event.key)) { event.preventDefault(); move(Math.max(0, Math.min(found.length - 1, at + (event.key === 'ArrowDown' ? 1 : -1)))); } }}/></label>
    <div className="k-list" role="listbox" aria-label="Results">{found.map((item, i) => <button type="button" className="k-option" role="option" aria-selected={i === at} key={item.id} onClick={() => run(item)}>{item.icon && <Icon name={item.icon}/>}{item.label}{item.hint && <small>{item.hint}</small>}</button>)}{!found.length && <p className="k-option">No match</p>}</div>
  </Dialog>;
}

export function Menu({ label, icon = 'more', actions }: { label: string; icon?: IconName; actions: Action[] }) {
  const [at, open] = useState<{ right: number; top: number }>();
  const box = useRef<HTMLSpanElement>(null), list = useRef<HTMLDivElement>(null), float = useLayer();
  useEffect(() => {
    if (!at) return;
    const away = (event: Event) => { const path = event.composedPath(); if (!path.includes(box.current!) && !path.includes(list.current!)) open(undefined); };
    addEventListener('pointerdown', away, true); addEventListener('blur', away);
    return () => { removeEventListener('pointerdown', away, true); removeEventListener('blur', away); };
  }, [at]);
  return <span ref={box} onKeyDown={event => { if (event.key === 'Escape') open(undefined); }}>
    <IconButton icon={icon} label={label} aria-haspopup="menu" aria-expanded={!!at} onClick={event => { const place = event.currentTarget.getBoundingClientRect(); open(at ? undefined : { right: Math.max(8, innerWidth - place.right), top: place.bottom + 4 }); }}/>
    {at && float(<div className="k-menu" ref={list} role="menu" aria-label={label} style={at}>{actions.map(item => <button type="button" className="k-option" role="menuitem" key={item.id} onClick={() => { open(undefined); item.run(); }}>{item.icon && <Icon name={item.icon}/>}{item.label}</button>)}</div>)}</span>;
}
