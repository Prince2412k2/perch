// Measures what a person would call broken or careless on a page. It reports; it does not judge taste.
import { squash, clip } from './page';

type Rgba = [number, number, number, number];
type Tools = {
  own(): Element | undefined; shadow(el: Element): ShadowRoot | null; topAt(x: number, y: number): Element | null;
  controls(): HTMLElement[]; nameOf(el: HTMLElement): string; visible(el: HTMLElement): boolean; inView(el: HTMLElement): boolean; seesText(wanted: string): boolean; seesName(wanted: string): boolean;
};
export type Finding = { ours: boolean; text: string };
export type Audit = { look: 'dark' | 'light'; width: number; findings: Finding[] };

export const luminance = ([r, g, b]: readonly number[]) => {
  const [x, y, z] = [r!, g!, b!].map(value => { const part = value / 255; return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * x! + 0.7152 * y! + 0.0722 * z!;
};
export const ratio = (a: readonly number[], b: readonly number[]) => { const [x, y] = [luminance(a), luminance(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const over = (top: Rgba, under: Rgba): Rgba => [0, 1, 2].map(i => top[i]! * top[3] + under[i]! * (1 - top[3])).concat(1) as Rgba;

export function createAudit({ own, shadow, topAt, controls, nameOf, visible, inView, seesText, seesName }: Tools) {
  let pen: CanvasRenderingContext2D | null | undefined;
  const known = new Map<string, Rgba>();
  /** Any CSS color, also oklch() and the like, as numbers. */
  const color = (value: string): Rgba => {
    let found = known.get(value);
    if (found) return found;
    const plain = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(value);
    if (plain) found = [Number(plain[1]), Number(plain[2]), Number(plain[3]), plain[4] === undefined ? 1 : Number(plain[4])];
    else {
      pen ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
      if (!pen) return [0, 0, 0, 0];
      pen.clearRect(0, 0, 1, 1); pen.fillStyle = value; pen.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
      found = [r!, g!, b!, a! / 255];
    }
    known.set(value, found);
    return found;
  };
  const up = (el: Element): Element | null => el.parentElement ?? ((el.getRootNode() as ShadowRoot).host ?? null);
  const within = (el: Element, box: Element) => { for (let node: Element | null = el; node; node = up(node)) if (node === box) return true; return false; };
  const label = (el: Element) => el.localName + (el.id ? `#${el.id}` : '') + Array.from(el.classList).slice(0, 3).map(name => `.${name}`).join('');
  const isOurs = (el: Element) => { for (let node: Element | null = el; node; node = up(node)) if ((node as HTMLElement).dataset?.anybotUi !== undefined || (node as HTMLElement).dataset?.anybot !== undefined) return true; return false; };

  /** The background a point really shows, and what paints it. Undefined where a picture or gradient does. */
  function ground(el: Element | null): { color: Rgba; by: string; el: Element } | undefined {
    let mixed: Rgba | undefined;
    for (let node = el; node; node = up(node)) {
      if (/^(img|canvas|video|iframe|picture)$/.test(node.localName) && node === el) return;
      const area = node.getBoundingClientRect();
      for (const layer of ['::after', '::before', '']) {
        const style = getComputedStyle(node, layer || null);
        if (layer) {
          if (style.content === 'none' || style.display === 'none' || !/absolute|fixed/.test(style.position) || Number(style.zIndex) < 0) continue;
          if (parseFloat(style.width) < area.width * 0.7 || parseFloat(style.height) < area.height * 0.7) continue;
        }
        if (style.backgroundImage !== 'none') return;
        const own = color(style.backgroundColor), alpha = own[3] * (layer ? Number(style.opacity) : 1);
        if (!alpha) continue;
        const paint: Rgba = [own[0], own[1], own[2], alpha];
        mixed = mixed ? over(mixed, paint) : paint;
        if (alpha > 0.95) return { color: [mixed[0], mixed[1], mixed[2], 1], by: label(node) + layer, el: node };
      }
    }
    return { color: mixed ? over(mixed, [255, 255, 255, 1]) : [255, 255, 255, 1], by: 'the page', el: document.documentElement };
  }

  function audit(): Audit {
    const findings: Finding[] = [];
    const add = (el: Element | undefined, text: string) => { findings.push({ ours: !!el && isOurs(el), text }); };
    const host = own();
    const before = host?.getAttribute('data-veil');
    host?.setAttribute('data-veil', 'through');
    try {
      // 1. Patches: the light of the page, sampled in a grid.
      const points: { light: number; by: string; el: Element }[] = [];
      for (let row = 0; row < 20; row++) for (let column = 0; column < 32; column++) {
        const found = ground(topAt((column + 0.5) * innerWidth / 32, (row + 0.5) * innerHeight / 20));
        if (found) points.push({ light: luminance(found.color) ** 0.45, by: found.by, el: found.el });
      }
      const sorted = points.map(point => point.light).sort((a, b) => a - b), middle = sorted[sorted.length >> 1] ?? 1, look = middle < 0.5 ? 'dark' as const : 'light' as const;
      const groups = new Map<string, typeof points>();
      for (const point of points) if (Math.abs(point.light - middle) > 0.45) groups.set(point.by, [...groups.get(point.by) ?? [], point]);
      for (const [by, group] of groups) {
        const el = group[0]!.el, box = el.getBoundingClientRect();
        if (group.length < 4 || group.length > points.length * 0.35 || /^(button|input|img)/.test(by)) continue;
        add(el, `A ${look === 'dark' ? 'light' : 'dark'} patch on a ${look} page: ${by} at ${Math.round(box.left)},${Math.round(box.top)}, ${Math.round(box.width)}x${Math.round(box.height)}.`);
      }

      // 2. Text: contrast and cut-off lines, only where it can be seen.
      const texts: HTMLElement[] = [];
      const collect = (root: ParentNode) => {
        for (const el of root.querySelectorAll<HTMLElement>('*')) {
          if (texts.length > 900) return;
          if (el === host || /^(script|style|noscript|option|title)$/.test(el.localName)) continue;
          const inner = shadow(el);
          if (inner) collect(inner);
          if (Array.from(el.childNodes).some(node => node.nodeType === 3 && node.textContent!.trim()) && visible(el) && inView(el)) texts.push(el);
        }
      };
      collect(document);
      const faint = new Map<string, { el: HTMLElement; count: number; ratio: number; text: string }>(), cut: HTMLElement[] = [], sizes = new Set<string>();
      for (const el of texts) {
        const box = el.getBoundingClientRect(), top = topAt(Math.min(innerWidth - 1, box.left + Math.min(box.width / 2, 40)), box.top + box.height / 2);
        if (box.width < 3 || box.height < 3 || !top || !within(top, el) && !within(el, top)) continue;
        const style = getComputedStyle(el), size = parseFloat(style.fontSize);
        if (isOurs(el)) sizes.add(style.fontSize);
        if (el.scrollWidth > el.clientWidth + 2 && el.clientWidth && style.overflowX !== 'visible' && !/auto|scroll/.test(style.overflowX) && style.textOverflow === 'clip' && style.whiteSpace === 'nowrap') cut.push(el);
        if (el.closest('[disabled],[aria-disabled=true]')) continue;
        const back = ground(el);
        if (!back) continue;
        const ink = over(color(style.color), back.color), value = ratio(ink, back.color);
        const needed = size >= 24 || size >= 18.6 && Number(style.fontWeight) >= 700 ? 3 : 4.5;
        if (value >= needed - 0.05) continue;
        const key = `${ink.map(Math.round)}|${back.color.map(Math.round)}`, old = faint.get(key);
        faint.set(key, { el: old?.el ?? el, count: (old?.count ?? 0) + 1, ratio: value, text: old?.text ?? clip(squash(el.textContent), 40) });
      }
      for (const { el, count, ratio: value, text } of [...faint.values()].sort((a, b) => a.ratio - b.ratio).slice(0, 6))
        add(el, `${value < 2 ? 'Text that can hardly be seen' : 'Weak contrast'} (${value.toFixed(1)}:1, should be 4.5:1): "${text}" in ${label(el)}${count > 1 ? ` and ${count - 1} more` : ''}.`);
      if (cut.length) add(cut.find(isOurs) ?? cut[0], `Cut-off text without an ellipsis: ${cut.slice(0, 3).map(el => `"${clip(squash(el.textContent), 40)}" in ${label(el)}`).join('; ')}${cut.length > 3 ? ` and ${cut.length - 3} more` : ''}.`);
      if (sizes.size > 6) findings.push({ ours: true, text: `${sizes.size} different text sizes (${[...sizes].sort((a, b) => parseFloat(a) - parseFloat(b)).join(', ')}). Four are enough.` });

      // 3. Controls: covered, unnamed, too small.
      const covered = new Map<Element, string[]>(), unnamed: HTMLElement[] = [], tiny: HTMLElement[] = [];
      for (const el of controls().slice(0, 600)) {
        if (!inView(el)) continue;
        const box = el.getBoundingClientRect(), x = box.left + box.width / 2, y = box.top + box.height / 2;
        const ours = isOurs(el), hidden = box.width <= 1 || box.height <= 1;
        if (ours && !hidden) { if (!nameOf(el)) unnamed.push(el); if (Math.min(box.width, box.height) < 20 && !/^(a|input)$/.test(el.localName) && !el.matches('[role=separator]')) tiny.push(el); }
        if (hidden || x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
        let clipped = false;
        for (let node = up(el); node; node = up(node)) if (getComputedStyle(node).overflow !== 'visible') { const at = node.getBoundingClientRect(); if (x < at.left || x > at.right || y < at.top || y > at.bottom) { clipped = true; break; } }
        const top = topAt(x, y);
        if (clipped || !top || within(top, el) || within(el, top)) continue;
        let box2: Element | undefined;
        // A view that replaces the original covers all of it on purpose.
        if (!ours && top.closest('.ui.full')) continue;
        for (let node: Element | null = top; node && !within(el, node); node = up(node)) if (/fixed|absolute|sticky/.test(getComputedStyle(node).position) && node.getBoundingClientRect().width > 1) box2 = node;
        if (!box2) continue;
        covered.set(box2, [...covered.get(box2) ?? [], nameOf(el) || label(el)]);
      }
      for (const [el, names] of covered) if (names.length > 1) add(el, `${label(el)}${nameOf(el as HTMLElement) ? ` ("${clip(nameOf(el as HTMLElement), 30)}")` : ''} covers ${names.length} controls, for example "${clip(names[0]!, 40)}".`);
      if (unnamed.length) add(unnamed[0], `${unnamed.length} controls without a name: ${unnamed.slice(0, 4).map(label).join(', ')}.`);
      if (tiny.length) add(tiny[0], `${tiny.length} controls smaller than 20px: ${tiny.slice(0, 4).map(el => `"${clip(nameOf(el), 24)}"`).join(', ')}.`);

      // An empty view looks tidy in a picture, so it is said in words.
      const blank = Array.from(document.querySelectorAll('[data-anybot-ui]')).flatMap(host => Array.from(shadow(host)?.querySelectorAll<HTMLElement>('.k-empty') ?? [])).filter(el => visible(el) && inView(el));
      if (blank.length) add(blank[0], `An empty state is showing: "${clip(squash(blank[0]!.innerText), 60)}". If the site has data for it, the code that reads the site finds nothing.`);

      // Habits that make an interface look careless, in what was built here.
      const twice: HTMLElement[] = [], bars: HTMLElement[] = [], halos: HTMLElement[] = [], washed: HTMLElement[] = [], nested: HTMLElement[] = [], corners = new Set<number>();
      const parts = Array.from(document.querySelectorAll<HTMLElement>('[data-anybot-ui],[data-anybot]')).flatMap(box => [box, ...Array.from((shadow(box) ?? box).querySelectorAll<HTMLElement>('*'))]).slice(0, 1500);
      const boxed = new Map<Element, boolean>();
      for (const el of parts) {
        if (!visible(el) || !inView(el)) continue;
        const style = getComputedStyle(el), box = el.getBoundingClientRect(), sides = ['Top', 'Right', 'Bottom', 'Left'].map(side => color(style.getPropertyValue(`border-${side.toLowerCase()}-color`))[3] > 0.05 && style.getPropertyValue(`border-${side.toLowerCase()}-style`) !== 'none' ? parseFloat(style.getPropertyValue(`border-${side.toLowerCase()}-width`)) : 0);
        const radius = parseFloat(style.borderTopLeftRadius) || 0, shadows = style.boxShadow === 'none' ? [] : style.boxShadow.split(/,(?![^(]*\))/).filter(part => !/inset/.test(part)).map(part => ({ tint: color(/^[a-z]+\([^)]*\)|^#\w+/i.exec(part.trim())?.[0] ?? '#000'), size: (part.replace(/[a-z]+\([^)]*\)/i, '').match(/-?[\d.]+px/g) ?? []).map(parseFloat) })).filter(part => part.tint[3] > 0.02);
        const soft = shadows.some(({ size }) => (size[2] ?? 0) >= 8), large = box.width > 60 && box.height > 40;
        if (large && soft && sides.every(side => side > 0)) twice.push(el);
        if (radius >= 4 && box.height > 24 && Math.max(sides[1]!, sides[3]!) >= 3 && sides.filter(side => side >= 3).length === 1) bars.push(el);
        if (shadows.some(({ tint, size }) => !size[0] && !size[1] && (size[2] ?? 0) >= 6 && Math.max(tint[0], tint[1], tint[2]) - Math.min(tint[0], tint[1], tint[2]) > 60)) halos.push(el);
        if (/text/.test(style.getPropertyValue('background-clip') + style.getPropertyValue('-webkit-background-clip')) && style.backgroundImage !== 'none') washed.push(el);
        if (radius && radius < Math.min(box.width, box.height) / 2 - 1) corners.add(Math.round(radius));
        const card = large && radius >= 4 && !/^(button|input|select|textarea|a|img)$/.test(el.localName) && !/^(fixed|absolute)$/.test(style.position) && (soft || sides.every(side => side > 0));
        boxed.set(el, card);
        if (card) for (let node = up(el); node; node = up(node)) if (boxed.get(node)) { nested.push(el); break; }
      }
      const habit = (list: HTMLElement[], what: string) => { if (list.length) add(list[0], `${what}: ${[...new Set(list.map(label))].slice(0, 3).join(', ')}.`); };
      habit(twice, 'A border and a soft shadow on the same box; keep one'); habit(bars, 'A colored bar down one side of a rounded box'); habit(halos, 'A colored glow'); habit(washed, 'Text filled with a gradient'); habit(nested, 'A card inside a card');
      if (corners.size > 4) findings.push({ ours: true, text: `${corners.size} different corner sizes (${[...corners].sort((a, b) => a - b).join(', ')} px). Two or three are enough.` });

      // 4. The page as a whole.
      const page = document.scrollingElement;
      if (page && page.scrollWidth > innerWidth + 4) add(undefined, `The page scrolls sideways: ${page.scrollWidth}px of content in a ${innerWidth}px window.`);
      const broken = Array.from(document.images).filter(image => image.complete && !image.naturalWidth && image.src && visible(image) && inView(image));
      if (broken.length) add(broken[0], `${broken.length} pictures did not load.`);
      return { look, width: innerWidth, findings: findings.sort((a, b) => Number(b.ours) - Number(a.ours)) };
    } finally { if (before) host?.setAttribute('data-veil', before); else host?.removeAttribute('data-veil'); }
  }

  /** Whether a person can see a text now, or soon. */
  async function shows({ text, not }: { text: string; not?: boolean }) {
    const wanted = squash(text).toLowerCase(), end = Date.now() + 3000;
    for (;;) {
      if (seesText(wanted) !== !!not || !not && seesName(wanted)) return true;
      if (Date.now() > end) return false;
      await new Promise(done => setTimeout(done, 120));
    }
  }
  return { audit, shows };
}
