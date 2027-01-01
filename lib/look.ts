// The look a site has now: its colors, type, spacing and the parts a job needs, measured from the page. Sample text and
// anything personal stays on the page: only how things are drawn is taken along.
import { ratio } from './audit';

export const partKinds = ['button', 'input', 'select', 'tab', 'card', 'row', 'nav', 'table', 'menu', 'dialog'] as const;
export type PartKind = typeof partKinds[number];
export type Look = {
  page: string; dark: boolean;
  /** As the components take it: paste it into mount. */
  theme: { base: string; ink: string; accent: string; font: string; display?: string; radius: number; density: 'compact' | 'cozy' | 'roomy'; size: number; edges: 'line' | 'shadow' | 'tone' };
  raised?: string; muted?: string; line?: string; sizes: number[]; weights: number[]; space: number[]; variables: Record<string, string>;
};
export type Part = { kind: PartKind; kinds: number; css: string };
type Tools = { own(): Element | undefined };

const where: Partial<Record<PartKind, string>> = {
  button: 'button,[role=button],input[type=submit],a[class*=btn i],a[class*=button i]', input: 'input:not([type=checkbox],[type=radio],[type=hidden],[type=submit],[type=button],[type=range]),textarea',
  select: 'select,[role=combobox]', tab: '[role=tab]', row: 'li,tr,[role=row],[role=listitem],[role=option]', nav: 'nav a,[role=navigation] a', table: 'table', menu: '[role=menu],[role=listbox]', dialog: 'dialog,[role=dialog]', card: 'article,section,li,div,a',
};
const drawn = ['background-color', 'color', 'border-top-width', 'border-top-style', 'border-top-color', 'border-bottom-width', 'border-bottom-color', 'border-top-left-radius', 'box-shadow', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'gap', 'font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'text-transform', 'text-decoration-line', 'display', 'align-items'];

export function createLook({ own }: Tools) {
  let pen: CanvasRenderingContext2D | null | undefined;
  const rgba = (value: string): [number, number, number, number] => {
    const plain = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(value);
    if (plain) return [Number(plain[1]), Number(plain[2]), Number(plain[3]), plain[4] === undefined ? 1 : Number(plain[4])];
    pen ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
    if (!pen) return [0, 0, 0, 0];
    pen.clearRect(0, 0, 1, 1); pen.fillStyle = '#0000'; pen.fillStyle = value; pen.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
    return [r!, g!, b!, a! / 255];
  };
  const hex = (value: string | number[]) => `#${(typeof value === 'string' ? rgba(value) : value).slice(0, 3).map(part => Math.round(part).toString(16).padStart(2, '0')).join('')}`;
  const strong = (value: string) => { const [r, g, b, a] = rgba(value); return a < 0.5 ? 0 : Math.max(r, g, b) - Math.min(r, g, b); };
  /** Values by weight, the heaviest first. */
  const tally = <T>() => { const all = new Map<T, number>(); return { add: (key: T, weight = 1) => void all.set(key, (all.get(key) ?? 0) + weight), top: () => [...all].sort((a, b) => b[1] - a[1]), get size() { return all.size; } }; };
  const mine = (el: Element) => el === own() || !!el.closest('[data-anybot-ui],any-bot');
  const shown = (el: Element) => { const box = el.getBoundingClientRect(); return box.width > 2 && box.height > 2 && box.top < innerHeight * 3 && box.bottom > -innerHeight && (el.checkVisibility?.({ visibilityProperty: true }) ?? true); };
  const ground = (from: Element | null) => { for (let el = from; el; el = el.parentElement) { const color = rgba(getComputedStyle(el).backgroundColor); if (color[3] > 0.9) return hex(color); } return matchMedia('(prefers-color-scheme: dark)').matches && /dark/.test(getComputedStyle(document.documentElement).colorScheme) ? '#121212' : '#ffffff'; };

  function rules(): CSSStyleRule[] {
    const found: CSSStyleRule[] = [];
    const walk = (list: CSSRuleList) => { for (const rule of list) { if (found.length > 6000) return; if (rule instanceof CSSStyleRule) found.push(rule); else if ('cssRules' in rule && (!(rule instanceof CSSMediaRule) || matchMedia(rule.conditionText).matches)) walk((rule as CSSGroupingRule).cssRules); } };
    for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets]) try { walk(sheet.cssRules); } catch { /* From another site: it may be used, not read. */ }
    return found;
  }

  function measure(all: CSSStyleRule[]): Look {
    const inks = tally<string>(), fonts = tally<string>(), heads = tally<string>(), sizes = tally<number>(), weights = tally<number>(), grounds = tally<string>(), accents = tally<string>(), lines = tally<string>(), corners = tally<number>(), space = tally<number>(), heights: number[] = [];
    let bordered = 0, lifted = 0, count = 0;
    for (let x = 0; x < 12; x++) for (let y = 0; y < 8; y++) { const at = document.elementsFromPoint((x + 0.5) * innerWidth / 12, (y + 0.5) * innerHeight / 8).find(el => !mine(el)); if (at) grounds.add(ground(at)); }
    for (const el of document.querySelectorAll<HTMLElement>('body *')) {
      if (++count > 5000) break;
      if (mine(el) || /^(script|style|svg|path)$/.test(el.localName) || !shown(el)) continue;
      const style = getComputedStyle(el), chars = Array.from(el.childNodes).reduce((sum, node) => sum + (node.nodeType === 3 ? node.textContent!.trim().length : 0), 0);
      const press = el.matches(where.button!), link = el.localName === 'a', box = el.getBoundingClientRect();
      if (chars) {
        const long = Math.min(chars, 400), color = hex(style.color);
        if (!press && !link) inks.add(color, long);
        fonts.add(style.fontFamily, long); sizes.add(Math.round(parseFloat(style.fontSize)), long); weights.add(Number(style.fontWeight), long);
        if (/^h[1-3]$/.test(el.localName)) heads.add(style.fontFamily, long);
        if (link && strong(style.color) > 40) accents.add(color, 2);
      }
      if (press && strong(style.backgroundColor) > 40) accents.add(hex(style.backgroundColor), 12);
      if (el.matches('[aria-selected=true],[aria-current],[aria-checked=true]')) { if (strong(style.backgroundColor) > 40) accents.add(hex(style.backgroundColor), 6); if (strong(style.color) > 40) accents.add(hex(style.color), 4); }
      const edge = parseFloat(style.borderTopWidth) || parseFloat(style.borderBottomWidth), lift = style.boxShadow !== 'none';
      if (edge) lines.add(hex(parseFloat(style.borderTopWidth) ? style.borderTopColor : style.borderBottomColor));
      if (box.width > 100 && box.height > 50) { if (edge) bordered++; if (lift) lifted++; }
      if (press || edge || lift) corners.add(Math.round(Math.min(parseFloat(style.borderTopLeftRadius) || 0, 24)));
      for (const name of ['paddingTop', 'paddingLeft', 'rowGap', 'columnGap', 'marginBottom'] as const) { const value = Math.round(parseFloat(style[name])); if (value >= 2 && value <= 64) space.add(value); }
      if (press && box.height > 16 && box.height < 80) heights.push(box.height);
    }
    const under = ground(document.body), seen = grounds.top(), base = (seen.find(([color, share]) => color === under && share > 12) ?? seen[0])?.[0] ?? '#ffffff', on = rgba(getComputedStyle(document.body).color), solid = (value: string) => [1, 3, 5].map(at => parseInt(value.slice(at, at + 2), 16));
    const ink = inks.top().find(([color]) => ratio(solid(color), solid(base)) > 4)?.[0] ?? hex(on);
    const muted = inks.top().find(([color]) => color !== ink && ratio(solid(color), solid(base)) < ratio(solid(ink), solid(base)) * 0.75)?.[0];
    const usual = heights.sort((a, b) => a - b)[heights.length >> 1] ?? 36, font = fonts.top()[0]?.[0] ?? 'system-ui, sans-serif', display = heads.top()[0]?.[0];
    const root = getComputedStyle(document.documentElement), names = new Set<string>();
    for (const rule of all) if (/(^|,)\s*(:root|html|body|:host)\b/.test(rule.selectorText)) for (const name of rule.style) if (name.startsWith('--')) names.add(name);
    const useful = [...names].filter(name => !/shadow-rgb|^--tw-|z-index|duration|ease/.test(name)).map(name => [name, root.getPropertyValue(name).trim()] as const).filter(([, value]) => value && value.length < 60 && (CSS.supports('color', value) || /^-?[\d.]+(px|rem|em)$/.test(value)))
      .sort(([a], [b]) => Number(/bg|text|ink|color|accent|primary|brand|border|line|radius|space|surface/.test(b)) - Number(/bg|text|ink|color|accent|primary|brand|border|line|radius|space|surface/.test(a)));
    return { page: location.pathname, dark: ratio(solid(base), [255, 255, 255]) > ratio(solid(base), [0, 0, 0]),
      theme: { base, ink, accent: accents.top()[0]?.[0] ?? ink, font, ...(display && display !== font && { display }), radius: corners.top()[0]?.[0] ?? 0, density: usual < 32 ? 'compact' : usual < 44 ? 'cozy' : 'roomy', size: sizes.top()[0]?.[0] ?? 14, edges: lifted > bordered ? 'shadow' : bordered ? 'line' : 'tone' },
      ...(seen.some(([color]) => color !== base) && { raised: seen.find(([color]) => color !== base)![0] }), ...(muted && { muted }), ...(lines.size && { line: lines.top()[0]![0] }),
      sizes: sizes.top().slice(0, 6).map(([size]) => size).sort((a, b) => a - b), weights: weights.top().slice(0, 3).map(([weight]) => weight).sort((a, b) => a - b), space: space.top().slice(0, 7).map(([value]) => value).sort((a, b) => a - b), variables: Object.fromEntries(useful.slice(0, 36)) };
  }

  function part(kind: PartKind, all: CSSStyleRule[]): Part | undefined {
    const groups = new Map<string, HTMLElement[]>();
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(where[kind]!)).slice(0, 1500)) {
      if (mine(el) || !shown(el)) continue;
      const style = getComputedStyle(el), box = el.getBoundingClientRect();
      if (kind === 'card' && (box.width < 120 || box.height < 50 || box.width * box.height > innerWidth * innerHeight * 0.5 || style.boxShadow === 'none' && !(parseFloat(style.borderTopWidth) && parseFloat(style.borderBottomWidth)) || el.matches('button,input'))) continue;
      const key = drawn.slice(0, 14).map(name => style.getPropertyValue(name)).join('|') + style.fontSize;
      groups.set(key, [...groups.get(key) ?? [], el]);
    }
    const found = [...groups.values()].sort((a, b) => b.length - a.length).slice(0, 3);
    if (!found.length) return;
    const css = found.map((group, i) => {
      const el = group[0]!, style = getComputedStyle(el), name = `.site-${kind}${i ? `-${i + 1}` : ''}`, quiet: Record<string, string> = { 'box-shadow': 'none', gap: 'normal', 'letter-spacing': 'normal', 'text-transform': 'none', 'text-decoration-line': 'none', 'border-top-left-radius': '0px', 'align-items': 'normal', 'line-height': 'normal' };
      const set = drawn.flatMap(prop => { const value = style.getPropertyValue(prop); return !value || quiet[prop] === value || /^border-/.test(prop) && !/radius/.test(prop) || /^padding/.test(prop) || prop === 'background-color' && /, 0\)$/.test(value) ? [] : [`${prop === 'border-top-left-radius' ? 'border-radius' : prop}: ${value}`]; });
      const pad = ['top', 'right', 'bottom', 'left'].map(side => style.getPropertyValue(`padding-${side}`));
      if (pad.some(value => value !== '0px')) set.push(`padding: ${pad.join(' ')}`);
      const sides = ['top', 'right', 'bottom', 'left'].map(side => [side, style.getPropertyValue(`border-${side}-width`), style.getPropertyValue(`border-${side}-style`), style.getPropertyValue(`border-${side}-color`)] as const);
      const edged = sides.filter(([, width, how]) => width !== '0px' && how !== 'none');
      if (edged.length === 4 && new Set(edged.map(item => item.slice(1).join(' '))).size === 1) set.push(`border: ${edged[0]!.slice(1).join(' ')}`); else { set.push('border: 0'); edged.forEach(([side, ...rest]) => set.push(`border-${side}: ${rest.join(' ')}`)); }
      if (/^(button|input|select)$/.test(kind)) set.push(`height: ${Math.round(el.getBoundingClientRect().height)}px`, 'box-sizing: border-box');
      const states: string[] = [];
      for (const rule of all) {
        for (const one of rule.selectorText.split(/,(?![^(]*\))/)) {
          const state = /:(hover|focus-visible|focus-within|focus|active|disabled|checked)|\[aria-(selected|current|checked|expanded)[^\]]*\]/.exec(one);
          if (!state || states.length > 5) continue;
          let fits = false;
          try { fits = el.matches(one.replaceAll(state[0], '') || '*'); } catch { /* A selector that needs its state. */ }
          const own = Array.from(rule.style).filter(prop => /color|background|border|shadow|outline|opacity|decoration|transform/.test(prop) && !/image|position|repeat|size|origin|clip|attachment/.test(prop)).map(prop => `${prop}: ${rule.style.getPropertyValue(prop)}`).filter(item => !/: (initial|)$/.test(item));
          if (fits && own.length) states.push(`${name}${state[0]} { ${[...new Set(own)].slice(0, 8).join('; ')} }`);
        }
      }
      return `/* ${i + 1}. ${el.localName}${Array.from(el.classList).filter(item => item.length < 30).slice(0, 2).map(item => `.${item}`).join('')}, ${group.length} on the page */\n${name} { ${set.join('; ')} }${states.length ? `\n${[...new Set(states)].join('\n')}` : ''}`;
    }).join('\n');
    return { kind, kinds: found.length, css: `/* How this site draws a ${kind}. Measured on ${location.pathname}. */\n${css}\n` };
  }
  return { look({ parts = [] }: { parts?: string[] } = {}) {
    const all = rules();
    return { look: measure(all), parts: partKinds.filter(kind => parts.includes(kind)).flatMap(kind => part(kind, all) ?? []) };
  } };
}

/** As the model reads it: short, and ready to paste. */
export function described(look: Look): string {
  const { theme, raised, muted, line, sizes, weights, space, variables } = look;
  return [`theme (${look.dark ? 'dark' : 'light'}): ${JSON.stringify(theme)}`, `also: ${[raised && `second ground ${raised}`, muted && `muted ink ${muted}`, line && `lines ${line}`, `text sizes ${sizes.join(', ')}`, `weights ${weights.join(', ')}`, `spaces ${space.join(', ')}`].filter(Boolean).join('; ')}`,
    ...(Object.keys(variables).length ? [`the site's variables, which also reach your components: ${Object.entries(variables).map(([name, value]) => `${name}: ${value}`).join('; ')}`] : [])].join('\n');
}
