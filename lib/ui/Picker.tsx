// Point at things on the page, say what to change about them, or tune their basic look at once.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { pick, type Picked } from '../page';
import type { Mode } from './App';

type Tweaks = Record<string, string>;
type Chosen = { el: HTMLElement; info: Picked; comment: string };
export type PickerProps = {
  host: Element; /** Where the chat's bar is, so that the card can stand on it. */ corner: { side: 'left' | 'right'; x: number; y: number }; bar(mode: Mode): void; cancel(): void; attach(picked: { info: Picked; comment: string }[]): void;
  preview(css: string): void; save(name: string, css: string): void;
};
const hex = (color: string) => {
  const [r, g, b, a] = (color.match(/[\d.]+/g) ?? []).map(Number);
  return r === undefined || a === 0 ? '#ffffff' : `#${[r, g, b].map(part => Math.round(part ?? 0).toString(16).padStart(2, '0')).join('')}`;
};
export const tweakCss = (selector: string, tweaks: Tweaks) => Object.keys(tweaks).length
  ? `${selector} { ${Object.entries(tweaks).map(([name, value]) => `${name}: ${value} !important;`).join(' ')} }` : '';

export function Ring({ el, label, hover }: { el: HTMLElement; label?: string; hover?: boolean }) {
  const box = el.getBoundingClientRect();
  return <div class={`ring${hover ? ' hover' : ''}${box.top < 40 ? ' low' : ''}`} style={{ left: `${box.left - 3}px`, top: `${box.top - 3}px`, width: `${box.width + 6}px`, height: `${box.height + 6}px` }}>{label && <span style={{ left: `${Math.max(-box.left + 6, -2)}px` }}>{label}</span>}</div>;
}
const kinds: Record<string, string> = { a: 'Link', button: 'Button', img: 'Picture', picture: 'Picture', svg: 'Drawing', p: 'Text', span: 'Text', li: 'List item', ul: 'List', ol: 'List', input: 'Field', textarea: 'Field', select: 'Choice', table: 'Table', tr: 'Row', td: 'Cell', th: 'Cell', nav: 'Navigation', header: 'Header', footer: 'Footer', main: 'Main part', form: 'Form', video: 'Video', iframe: 'Frame', label: 'Label', canvas: 'Drawing', section: 'Section', article: 'Article', body: 'Whole page' };
/** What a click would take, in a word and with its first words. */
export function called(el: HTMLElement) {
  const kind = /^h[1-6]$/.test(el.localName) ? 'Heading' : kinds[el.localName] ?? 'Box';
  const text = (el.getAttribute('aria-label') || el.getAttribute('alt') || (el.childElementCount < 4 ? el.textContent : '') || '').replace(/\s+/g, ' ').trim();
  return text && kind !== 'Whole page' ? `${kind} · ${text.length > 28 ? `${text.slice(0, 27)}…` : text}` : kind;
}
/** What lies under a point of the window. Both the glow and the click go by this and nothing else. */
export function under(host: Element, x: number, y: number): HTMLElement | undefined {
  const el = document.elementsFromPoint(x, y).find(item => item !== host && item !== document.documentElement);
  return el instanceof HTMLElement ? el : el?.closest<HTMLElement>('svg')?.parentElement ?? undefined;
}

export function Picker({ host, corner, bar, cancel, attach, preview, save }: PickerProps) {
  const [over, hover] = useState<HTMLElement>();
  const [picked, choose] = useState<Chosen[]>([]);
  const [at, focus] = useState(-1);
  const [tweaks, tune] = useState<Tweaks>({});
  const [all, spread] = useState(false);
  const [, redraw] = useState(0);
  const active = picked[at];
  const now = useRef({ picked, at }), pointer = useRef<{ x: number; y: number } | undefined>(undefined);
  now.current = { picked, at };

  const framed = useRef<(x: number, y: number) => void>(() => {});
  const select = (list: Chosen[], index: number) => { choose(list); focus(index); tune({}); spread(false); preview(''); };
  const done = () => { preview(''); const { picked: list } = now.current; if (list.length) attach(list.map(({ info, comment }) => ({ info, comment: comment.trim() }))); else cancel(); };
  const leave = () => { preview(''); cancel(); };

  // Before paint: once the picker is visible, no click may reach the site.
  useLayoutEffect(() => {
    /** Also without the mouse moving: pages scroll, load and rearrange under a pointer that rests. */
    const aim = () => { const place = pointer.current; hover(place && under(host, place.x, place.y)); };
    const point = (event: MouseEvent) => { pointer.current = event.composedPath().includes(host) ? undefined : { x: event.clientX, y: event.clientY }; aim(); };
    const take = (x: number, y: number) => {
      const el = under(host, x, y), { picked: list, at: current } = now.current;
      if (!el) return;
      const known = list.findIndex(item => item.el === el);
      if (known >= 0 && known === current) select(list.filter((_, i) => i !== known), list.length - 2);
      else if (known >= 0) select(list, known);
      else select([...list, { el, info: pick(el), comment: '' }].slice(-8), Math.min(7, list.length));
    };
    framed.current = take;
    const block = (event: Event) => {
      if (event.composedPath().includes(host) || !event.isTrusted) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.type !== 'click') return;
      point(event as MouseEvent);
      take((event as MouseEvent).clientX, (event as MouseEvent).clientY);
    };
    const gone = () => { pointer.current = undefined; hover(undefined); };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); leave(); } };
    const shift = () => { aim(); redraw(count => count + 1); };
    const watch = setInterval(shift, 120);
    const events = ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'auxclick', 'dblclick'];
    events.forEach(name => window.addEventListener(name, block, true));
    window.addEventListener('mousemove', point, true);
    document.documentElement.addEventListener('mouseleave', gone);
    window.addEventListener('keydown', key, true);
    window.addEventListener('scroll', shift, true);
    window.addEventListener('resize', shift);
    return () => {
      clearInterval(watch);
      document.documentElement.removeEventListener('mouseleave', gone);
      events.forEach(name => window.removeEventListener(name, block, true));
      window.removeEventListener('mousemove', point, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('scroll', shift, true);
      window.removeEventListener('resize', shift);
    };
  }, []);

  useEffect(() => bar({
    hint: picked.length ? `${picked.length} selected` : 'Tap to pick', cancel: leave, done,
    buttons: [
      { icon: 'wider', label: 'Select what is around it', run() {
        const { picked: list, at: current } = now.current, around = list[current]?.el.parentElement;
        if (around && around !== document.body) select(list.map((item, i) => i === current ? { el: around, info: pick(around), comment: item.comment } : item).filter((item, i, whole) => whole.findIndex(other => other.el === item.el) === i), Math.min(current, list.length - 1));
      } },
      { icon: 'undo', label: 'Undo', run() { const { picked: list } = now.current; select(list.slice(0, -1), list.length - 2); } },
    ],
  }), [picked.length]);

  const target = (every: boolean) => every && active!.info.similar ? active!.info.similar.selector : active!.info.selector;
  const change = (name: string, value: string) => {
    const next = { ...tweaks, [name]: value };
    tune(next);
    preview(tweakCss(target(all), next));
  };
  const styles = active?.info.styles;
  const range = (label: string, name: string, max: number) => <label>{label}
    <input type="range" min={name === 'font-size' ? 8 : 0} max={max} value={parseFloat(tweaks[name] ?? styles?.[name] ?? '0') || 0}
      onInput={event => change(name, `${event.currentTarget.value}px`)}/></label>;
  // Always in the same place, off the page's middle: next to the element it would hide what one wants to select next.
  const box = active?.el.getBoundingClientRect(), tall = active?.info.similar ? 300 : 272, wide = 266;
  const bottom = Math.max(8, Math.min(corner.y, innerHeight - 60)) + 62 + tall > innerHeight ? Math.max(8, innerHeight - tall - 8) : Math.max(8, corner.y) + 62;
  const inset = Math.max(8, Math.min(corner.x, innerWidth - 338));
  const near = corner.side === 'right' ? innerWidth - inset - wide : inset, far = corner.side === 'right' ? 12 : innerWidth - wide - 12;
  const hides = (left: number) => !!box && box.width < innerWidth * 0.6 && box.left < left + wide && box.right > left && box.bottom > innerHeight - bottom - tall && box.top < innerHeight - bottom;

  return <>
    <div class="marks">
      {/* A frame keeps the mouse to itself, so a clear pane over each passes on what happens there. */}
      {[...document.querySelectorAll('iframe')].slice(0, 30).map((frame, i) => { const box = frame.getBoundingClientRect(); return box.width > 4 && box.height > 4 && <div key={i} class="pane" style={{ left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` }}
        onMouseMove={event => { const { clientX: x, clientY: y } = event; pointer.current = { x, y }; hover(under(host, x, y)); }} onClick={event => framed.current(event.clientX, event.clientY)}/>; })}
      {picked.map(item => <Ring el={item.el} label={item === active && item.el !== over ? called(item.el) : undefined}/>)}
      {over && <Ring el={over} label={called(over)} hover/>}
    </div>
    {active && box && <form class="tune" key={at} style={{ left: `${Math.max(8, hides(near) && !hides(far) ? far : near)}px`, bottom: `${bottom}px` }}
      onSubmit={event => { event.preventDefault(); done(); }}>
      <textarea rows={2} ref={node => { if (node && !node.dataset.seen) { node.dataset.seen = 'yes'; node.focus({ preventScroll: true }); } }} value={active.comment} placeholder="Say what to change, or ask about this" aria-label="Comment"
        onInput={event => { const comment = event.currentTarget.value; choose(picked.map((item, i) => i === at ? { ...item, comment } : item)); }}
        onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); done(); } }}/>
      <fieldset><legend>Or change it now</legend>
        {active.info.similar && <label>Apply to all {active.info.similar.count} like this<input type="checkbox" checked={all}
          onChange={event => { const every = event.currentTarget.checked; spread(every); preview(tweakCss(target(every), tweaks)); }}/></label>}
        <label>Text<input type="color" value={tweaks.color ?? hex(styles!.color!)} onInput={event => change('color', event.currentTarget.value)}/></label>
        <label>Background<input type="color" value={tweaks['background-color'] ?? hex(styles!['background-color']!)} onInput={event => change('background-color', event.currentTarget.value)}/></label>
        {range('Size', 'font-size', 72)}{range('Padding', 'padding', 64)}{range('Corners', 'border-radius', 48)}
        <div class="actions"><button type="button" onClick={() => change('display', 'none')}>Hide</button>
          <button type="button" class="yes" disabled={!Object.keys(tweaks).length} onClick={() => save(
            `${tweaks.display ? 'Hide' : 'Style'} ${active.info.text.slice(0, 30) || active.info.label}`, tweakCss(target(all), tweaks))}>Keep on this site</button></div>
      </fieldset>
    </form>}
  </>;
}
