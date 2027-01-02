// How a page scrolls: measured before and after a change, so that reworking one section never breaks the rest.
export type Ground = {
  path: string; width: number;
  /** The overflow and position of html and body, as the page has them. */
  root: string;
  /** More content than window, and whether it can be reached. */
  tall: boolean; scrolls: boolean; sideways: number; height: number;
  /** The site's own boxes that scroll by themselves. */
  boxes: { name: string; tall: boolean; reach: boolean }[];
  /** What stays in place while the page scrolls. */
  pinned: string[];
  /** Other parts of the site that are there, by name: what is gone cannot be compared. */
  seen: string[];
};
type Tools = { own(): Element | undefined };

/** What decides how a page scrolls. A change may set these on its own section, never on what is around it. */
const locked = ['overflow-x', 'overflow-y', 'height', 'max-height', 'scroll-snap-type'];
const label = (el: Element) => el.localName + (el.id ? `#${el.id}` : '') + Array.from(el.classList).filter(name => !/open|active|scroll|show|visible/i.test(name)).slice(0, 2).map(name => `.${name}`).join('');
const ours = (el: Element) => !!el.closest('[data-anybot-ui],[data-anybot],any-bot');

export function createGround({ own }: Tools) {
  function around() {
    const found = new Set<Element>([document.documentElement, ...(document.body ? [document.body] : [])]);
    for (const host of document.querySelectorAll('[data-anybot-section]')) for (let node = host.parentElement; node; node = node.parentElement) found.add(node);
    return found;
  }
  /** Rules that would change how the page, or what is around a section, scrolls. */
  function locks({ css }: { css: string }): string[] {
    const sheet = new CSSStyleSheet();
    try { sheet.replaceSync(css); } catch { return []; }
    const held = around(), found: string[] = [];
    const walk = (rules: CSSRuleList) => {
      for (const rule of rules) {
        if (rule instanceof CSSStyleRule) {
          const set = locked.filter(name => { const value = rule.style.getPropertyValue(name); return value && !/^(visible|auto)$/.test(value) || value === 'auto' && name.startsWith('overflow'); });
          if (/fixed|absolute|sticky/.test(rule.style.position)) set.push('position');
          if (set.length) {
            let hit: Element | undefined;
            try { hit = [...held].find(el => el.matches(rule.selectorText)); } catch { /* A nested or unknown selector. */ }
            if (hit) found.push(`${rule.selectorText} sets ${[...new Set(set.map(name => name.replace(/-[xy]$/, '')))].join(', ')} on ${label(hit)}`);
          }
        }
        if ('cssRules' in rule && (rule as CSSGroupingRule).cssRules?.length) walk((rule as CSSGroupingRule).cssRules);
      }
    };
    walk(sheet.cssRules);
    return found.slice(0, 6);
  }

  /** All at once, without a frame in between: whoever looks at the page sees nothing of it. */
  function ground(): Ground {
    const page = document.scrollingElement ?? document.documentElement, body = document.body;
    const html = getComputedStyle(document.documentElement), inner = body && getComputedStyle(body);
    // What the body says counts for the window as long as the document says nothing.
    const flow = html.overflowY !== 'visible' ? html.overflowY : inner?.overflowY ?? 'visible';
    const tall = page.scrollHeight > innerHeight + 4, scrolls = tall && !/hidden|clip/.test(flow) && !/fixed/.test(inner?.position ?? '');
    const boxes: Ground['boxes'] = [], stuck: HTMLElement[] = [], areas: HTMLElement[] = [], seen = new Set<string>(), names = new Map<string, number>();
    const named = (el: Element) => { const name = label(el), count = (names.get(name) ?? 0) + 1; names.set(name, count); return count > 1 ? `${name} (${count})` : name; };
    let count = 0;
    for (const el of document.querySelectorAll<HTMLElement>('body *')) {
      if (++count > 6000) break;
      if (el === own() || ours(el)) continue;
      const style = getComputedStyle(el);
      const sticks = /sticky|fixed/.test(style.position), box = /auto|scroll/.test(style.overflowY), cut = /hidden|clip/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 40;
      if (!sticks && !box && !cut) continue;
      const at = el.getBoundingClientRect();
      if (at.width * at.height < innerWidth * innerHeight * 0.01 || style.visibility === 'hidden') continue;
      const name = named(el);
      seen.add(name);
      if (box || cut) { boxes.push({ name, tall: el.scrollHeight > el.clientHeight + 4, reach: box }); if (box && el.scrollHeight > el.clientHeight + 300) areas.push(el); }
      if (sticks) { el.dataset.anybotName = name; stuck.push(el); }
    }
    const pinned = new Set<string>();
    const areasToTry: Element[] = [...(scrolls ? [page] : []), ...areas.slice(0, 2)];
    for (const area of areasToTry) {
      const from = area.scrollTop, go = (top: number) => area.scrollTo({ top, behavior: 'instant' });
      const inside = stuck.filter(el => area === page || area.contains(el));
      go(Math.min(400, area.scrollHeight)); const first = inside.map(el => el.getBoundingClientRect().top), start = area.scrollTop;
      go(start + 160); const moved = area.scrollTop - start;
      if (moved > 20) inside.forEach((el, i) => { if (Math.abs(el.getBoundingClientRect().top - first[i]!) < 3) pinned.add(el.dataset.anybotName!); });
      go(from);
    }
    for (const el of stuck) delete el.dataset.anybotName;
    return { path: location.pathname, width: innerWidth, root: [html.overflowX, html.overflowY, html.position, inner?.overflowX, inner?.overflowY, inner?.position].join(' '),
      tall, scrolls, sideways: Math.max(0, page.scrollWidth - innerWidth), height: page.scrollHeight, boxes: boxes.slice(0, 40), pinned: [...pinned], seen: [...seen] };
  }
  /** Where everything that scrolls stands now, parts that were built here included. */
  function reach(): number[] {
    const found = [Math.round((document.scrollingElement ?? document.documentElement).scrollTop)];
    const walk = (root: ParentNode) => { for (const el of Array.from(root.querySelectorAll('*')).slice(0, 6000)) { if (el.scrollTop) found.push(Math.round(el.scrollTop)); if (el.shadowRoot && el !== own()) walk(el.shadowRoot); } };
    walk(document);
    return found;
  }
  /** Whether the wheel has anything to move at this point: the page, or a box that lies there, also below what covers it. */
  function turns({ x, y }: { x: number; y: number }): boolean {
    const page = document.scrollingElement ?? document.documentElement;
    const room = (el: Element) => el.scrollHeight > el.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(el).overflowY);
    if (ground().scrolls && page.scrollHeight > innerHeight + 4) return true;
    const at = (root: Document | ShadowRoot): boolean => root.elementsFromPoint(x, y).some(el => {
      if (el === own()) return false;
      if (el.shadowRoot && el.shadowRoot !== root && at(el.shadowRoot)) return true;
      for (let node: Element | null = el; node && node !== page && node !== document.body; node = node.parentElement ?? (node.getRootNode() as ShadowRoot).host ?? null) if (room(node)) return true;
      return false;
    });
    return at(document);
  }
  return { ground, locks, reach, turns };
}

/** What is worse about the scrolling than it was. Nothing to say when only the amount of content differs. */
export function worse(before: Ground, after: Ground): string[] {
  if (before.path !== after.path || Math.abs(before.width - after.width) > 20) return [];
  const said: string[] = [];
  if (before.root !== after.root) said.push(`html or body changed its overflow or position (${before.root} → ${after.root})`);
  if (after.tall && !after.scrolls && !(before.tall && !before.scrolls)) said.push('the page is longer than the window but does not scroll any more');
  if (!before.tall && after.scrolls) said.push(`the page itself scrolls now (${after.height}px tall), which it did not do`);
  if (after.sideways > 4 && before.sideways <= 4) said.push(`the page scrolls sideways by ${after.sideways}px`);
  for (const box of after.boxes) {
    const old = before.boxes.find(item => item.name === box.name);
    if (old?.reach && !box.reach && box.tall) said.push(`${box.name} does not scroll any more`);
    if (!old?.reach && box.reach && box.tall && before.seen.includes(box.name)) said.push(`${box.name} became a box that scrolls by itself`);
  }
  for (const name of before.pinned) if (after.seen.includes(name) && !after.pinned.includes(name) && (after.scrolls || after.boxes.some(box => box.reach && box.tall))) said.push(`${name} does not stay in place any more while scrolling`);
  return said;
}

/** Code that takes hold of the page's own scrolling. */
export const grabs = (code: string) => {
  const found = /\bdocument\s*\.\s*(body|documentElement|scrollingElement)\b[^;\n]{0,12}\.style\b[^;\n]{0,24}\b(overflow\w*|height|maxHeight|position|cssText)\b/.exec(code) ?? /\bquerySelector\(\s*['"](body|html)['"]\s*\)[^;\n]{0,6}\.style\b[^;\n]{0,24}\b(overflow\w*|height|position)\b/.exec(code);
  return found ? found[0].replace(/\s+/g, ' ').slice(0, 120) : undefined;
};
