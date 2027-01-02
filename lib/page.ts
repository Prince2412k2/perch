// The page engine. Runs next to the page (extension content script, or the embed bundle)
// and turns the live DOM into short text the model can read and act on.

import type { LessonStep, Mark } from './ui/Lesson';
import { createAudit } from './audit';
import { createGround } from './ground';
import { createLook } from './look';
import { markdownOf } from '../kit/reader';

export type Step = {
  click?: string; set?: string; to?: string | boolean; press?: string;
  scroll?: string; wait?: string | number; navigate?: string; hover?: string; drag?: string;
  upload?: string; dialog?: string; /** For a click. */ how?: 'double' | 'right' | 'shift' | 'control';
};
export type Target = {
  ref: string; name: string; kind: string; form: string; editable: boolean; secret: boolean;
  x: number; y: number; hittable: boolean; newTab?: string; /** The change of ours that it is part of. */ own?: string; /** What lies over it, if it cannot be reached. */ cover?: string;
};
/** A file in base64. */
export type Upload = { name: string; type: string; data: string };
export type Result<T> = T & { error?: string };
export type Picked = {
  selector: string; label: string; text: string; html: string; styles: Record<string, string>;
  /** The repeated elements this one belongs to, e.g. every headline in a list. */
  similar?: { selector: string; count: number };
};

const interactive = [
  'a[href]', 'button', 'input:not([type=hidden])', 'select', 'textarea', 'summary', '[contenteditable=""]',
  '[contenteditable=true]', '[onclick]', ...['button', 'link', 'checkbox', 'radio', 'tab', 'menuitem',
    'menuitemcheckbox', 'menuitemradio', 'option', 'switch', 'combobox', 'textbox', 'searchbox', 'slider',
    'spinbutton', 'treeitem'].map(role => `[role=${role}]`),
].join(',');
const field = 'input:not([type=hidden]):not([type=button]):not([type=submit]):not([type=reset]):not([type=image]),' +
  'select,textarea,[contenteditable=""],[contenteditable=true],[role=textbox],[role=searchbox],[role=combobox],' +
  '[role=checkbox],[role=radio],[role=switch],[role=spinbutton]';
const secretField = 'input[type=password],[autocomplete^="cc-"],[autocomplete*="password"],[autocomplete="one-time-code"]';
const shownStyles = ['display', 'position', 'width', 'height', 'color', 'background-color', 'font-family', 'font-size',
  'font-weight', 'line-height', 'text-align', 'margin', 'padding', 'border', 'border-radius', 'box-shadow'];

export const squash = (text: unknown) => String(text ?? '').replace(/\s+/g, ' ').trim();
export const clip = (text: string, max: number) => text.length > max ? `${text.slice(0, max - 1)}…` : text;
const sleep = (ms: number) => new Promise<void>(done => setTimeout(done, ms));
export const isRef = (text: string) => /^[a-z]{2}\d+$/.test(text);

/** Lines of `after` that are not already accounted for in `before`. */
export function addedLines(before: string[], after: string[]) {
  const left = new Map<string, number>();
  for (const line of before) left.set(line, (left.get(line) ?? 0) + 1);
  return after.filter(line => {
    const count = left.get(line) ?? 0;
    if (count) left.set(line, count - 1);
    return !count;
  });
}

function shadow(el: Element): ShadowRoot | null {
  if (el.shadowRoot) return el.shadowRoot;
  try {
    const api = (globalThis as any).chrome?.dom?.openOrClosedShadowRoot;
    return (api ? api(el) : (el as any).openOrClosedShadowRoot) ?? null;
  } catch { return null; }
}

export function selectorFor(el: Element) {
  const doc = el.ownerDocument;
  const unique = (selector: string) => {
    try { return doc.querySelectorAll(selector).length === 1; } catch { return false; }
  };
  // Generated ids and classes change between deployments, so only readable names are trusted.
  const stable = (value: string | null) => !!value && value.length < 60 && !/\d{3,}|[:{}]|^[\w-]*[A-Z]\w*\d|__|--\w{5}/.test(value);
  const own = (node: Element) => {
    if (stable(node.id)) return `#${CSS.escape(node.id)}`;
    for (const name of ['data-testid', 'data-test', 'data-id', 'aria-label', 'name']) {
      const value = node.getAttribute(name);
      if (stable(value)) return `${node.localName}[${name}="${CSS.escape(value!)}"]`;
    }
  };
  const parts: string[] = [];
  for (let node: Element | null = el; node && node !== doc.documentElement; node = node.parentElement) {
    const named = own(node);
    if (named) {
      parts.unshift(named);
      if (unique(parts.join(' > '))) return parts.join(' > ');
      parts.shift();
    }
    if (node === doc.body) { parts.unshift('body'); break; }
    const same = Array.from(node.parentElement?.children ?? []).filter(item => item.localName === node!.localName);
    parts.unshift(same.length > 1 ? `${node.localName}:nth-of-type(${same.indexOf(node) + 1})` : node.localName);
  }
  return parts.join(' > ');
}

/** A selector for all elements that play the same role as this one. Needs a readable class to go by. */
export function similarTo(el: Element): Picked['similar'] {
  let selector = '';
  for (let node: Element | null = el, depth = 0; node && node !== el.ownerDocument.body && depth < 4; node = node.parentElement, depth++) {
    const names = Array.from(node.classList).filter(name => name.length > 2 && name.length < 40 && !/\d{2,}|__|^css-|^sc-|[A-Z].*\d|\d.*[A-Z]/.test(name)).slice(0, 2);
    selector = node.localName + names.map(name => `.${CSS.escape(name)}`).join('') + (selector && ` > ${selector}`);
    if (!names.length) continue;
    const count = el.ownerDocument.querySelectorAll(selector).length;
    return count > 1 ? { selector, count } : undefined;
  }
}

export function pick(el: HTMLElement): Picked {
  const style = getComputedStyle(el);
  const shell = el.cloneNode(false) as HTMLElement;
  const similar = similarTo(el);
  return {
    selector: selectorFor(el), ...(similar && { similar }),
    label: el.localName + (el.getAttribute('role') ? `[${el.getAttribute('role')}]` : ''),
    text: clip(squash(el.innerText), 160),
    html: clip(shell.outerHTML, 240),
    styles: Object.fromEntries(shownStyles.map(name => [name, clip(style.getPropertyValue(name), 90)])),
  };
}

/** `framed`: for a frame of another site, whose references must never look like those of the page around it. */
/** What the agent wants drawn, with the things named as in its other actions. */
export type Drawing = { say: string; marks: { kind: string; at: string; from?: string; text?: string; points?: string }[] }[];

export function createPage(own: () => Element | undefined, framed = false, board?: (steps: LessonStep[]) => void) {
  const letter = (from = 0, count = 26) => String.fromCharCode(97 + from + Math.floor(Math.random() * count));
  // A prefix per document: a reference from the previous page can never hit this one.
  const prefix = (framed ? letter(20, 6) : letter(0, 20)) + letter();
  const ids = new WeakMap<Element, number>();
  const elements = new Map<number, WeakRef<HTMLElement>>();
  let next = 1;
  let seenControls = new Map<string, string>();
  let seenText: string[] = [];
  let lastMutation = Date.now();
  /** When the page last changed, one entry per tenth of a second at most. */
  let beats: number[] = [];
  /** The longest wait for quiet: short on a page that was already changing on its own before the action. */
  let longest = Infinity;
  /** Loading indicators that say nothing about the last action: there before it, or still there after a full wait. */
  let standing = new Set<Element>();
  const stubborn = new WeakSet<Element>();
  /** How the page was just before the current action. */
  let before: { url: string; text: string } | undefined;
  const mark = () => {
    // Acting without having read first: what is here now is still the old state.
    if (!seenText.length && !seenControls.size) remember(controls());
    before = { url: location.href, text: textLines().join('\n') };
    const now = Date.now();
    longest = now - lastMutation < 200 && beats.filter(at => now - at < 1000).length >= 4 ? 600 : Infinity;
    standing = new Set(loaders());
  };

  /** What was part of the site before it got into something of ours: pressing it there is still pressing the site. */
  const theirs = new WeakSet<Node>();
  new MutationObserver(records => {
    for (const record of records) if (record.removedNodes.length && !(record.target as Element).closest?.('[data-anybot-ui],[data-anybot-part]')) for (const node of record.removedNodes) if (!(node as Element).matches?.('[data-anybot-ui],[data-anybot-part]')) theirs.add(node);
    if (!records.some(record => record.target !== own())) return;
    lastMutation = Date.now();
    if (lastMutation - (beats.at(-1) ?? 0) >= 100) beats = [...beats.slice(-11), lastMutation];
  }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });

  function* walk(root: ParentNode): Generator<HTMLElement> {
    for (const el of root.querySelectorAll<HTMLElement>('*')) {
      if (el === own()) continue;
      yield el;
      const inner = shadow(el);
      if (inner) yield* walk(inner);
      if (el.localName === 'iframe') {
        try {
          const doc = (el as HTMLIFrameElement).contentDocument;
          if (doc) yield* walk(doc);
        } catch { /* Cross-origin frame. */ }
      }
    }
  }

  function visible(el: HTMLElement) {
    if (!el.isConnected || !el.getClientRects().length || el.closest('[inert],[aria-hidden=true]')) return false;
    return el.checkVisibility?.({ visibilityProperty: true }) ?? getComputedStyle(el).visibility === 'visible';
  }

  function controls() {
    const found: HTMLElement[] = [];
    let budget = 40000;
    for (const el of walk(document)) {
      if (!budget-- || found.length >= 4000) break;
      let hit = el.matches(interactive);
      if (!hit && !/^(html|body|label)$/.test(el.localName) && !el.closest(interactive)) {
        const view = el.ownerDocument.defaultView;
        hit = view?.getComputedStyle(el).cursor === 'pointer' &&
          (!el.parentElement || view.getComputedStyle(el.parentElement).cursor !== 'pointer');
      }
      if (hit && visible(el)) found.push(el);
    }
    return found;
  }

  function nameOf(el: HTMLElement): string {
    const by = el.getAttribute('aria-labelledby')?.split(/\s+/)
      .map(id => (el.getRootNode() as Document | ShadowRoot).getElementById?.(id)?.textContent ?? '').join(' ');
    const direct = squash(by) || squash(el.getAttribute('aria-label'));
    if (direct) return direct;
    if (el instanceof HTMLInputElement && /^(submit|button|reset)$/.test(el.type)) return squash(el.value) || el.type;
    if (/^(input|select|textarea)$/.test(el.localName)) {
      const label = Array.from((el as HTMLInputElement).labels ?? []).map(item => {
        const copy = item.cloneNode(true) as HTMLElement;
        copy.querySelectorAll('input,select,textarea,button').forEach(node => node.remove());
        return copy.textContent;
      }).join(' ');
      return squash(label) || squash((el as HTMLInputElement).placeholder) || squash(el.title) || squash(el.getAttribute('name'));
    }
    return squash(el.innerText) || squash(el.title) || squash(el.querySelector('img[alt]')?.getAttribute('alt')) ||
      squash(el.querySelector('title')?.textContent) || squash(el.getAttribute('data-tooltip')) ||
      squash(el.getAttribute('placeholder'));
  }

  function kindOf(el: HTMLElement) {
    const role = el.getAttribute('role');
    if (role) return role;
    if (el.localName === 'a') return 'link';
    if (/^(button|summary)$/.test(el.localName)) return 'button';
    if (el instanceof HTMLInputElement) return /^(submit|button|reset|image)$/.test(el.type) ? 'button' : el.type;
    if (/^(select|textarea)$/.test(el.localName)) return el.localName;
    return el.isContentEditable ? 'editable' : 'clickable';
  }

  function refOf(el: HTMLElement) {
    let id = ids.get(el);
    if (!id) { ids.set(el, id = next++); elements.set(id, new WeakRef(el)); }
    return prefix + id;
  }

  /** The name of the change that made this control. Nothing for a control of the site, wherever it was put, or a link that leads away. */
  function ownerOf(el: Element): string | undefined {
    const link = el.closest('a[href]');
    if (link && !/^#/.test(link.getAttribute('href')!)) return;
    for (let node: Node | null = el; node; node = node.parentNode ?? (node as ShadowRoot).host ?? null) {
      if (theirs.has(node)) return;
      const name = node instanceof HTMLElement || node instanceof SVGElement ? node.dataset.anybotUi ?? node.dataset.anybotPart : undefined;
      if (name) return name;
    }
  }
  function lineOf(el: HTMLElement) {
    const name = clip(nameOf(el), 90);
    let line = `${refOf(el)} ${kindOf(el)} "${name}"`;
    if (el instanceof HTMLSelectElement) {
      const options = Array.from(el.options, option => squash(option.text));
      line += ` = "${squash(el.selectedOptions[0]?.text)}" (options: ${clip(options.slice(0, 12).join(' | '), 200)}${options.length > 12 ? ` | +${options.length - 12}` : ''})`;
    } else if (el instanceof HTMLInputElement && /^(checkbox|radio)$/.test(el.type)) {
      if (el.checked) line += ' checked';
    } else if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      if (el.value && !/^(button|submit|reset)$/.test(el.type)) line += el.matches(secretField) ? ' = (hidden)' : ` = "${clip(squash(el.value), 60)}"`;
    } else if (el.localName === 'a' && !name) line += ` → ${clip(el.getAttribute('href') ?? '', 60)}`;
    if (el.getAttribute('aria-checked') === 'true') line += ' checked';
    if (el.getAttribute('aria-expanded') === 'true') line += ' expanded';
    if (el.getAttribute('aria-selected') === 'true' || el.hasAttribute('aria-current')) line += ' selected';
    if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') line += ' disabled';
    if (el.getAttribute('aria-invalid') === 'true') line += ' invalid';
    if (el === el.ownerDocument.activeElement) line += ' focused';
    return line;
  }

  const inView = (el: HTMLElement) => {
    const box = el.getBoundingClientRect();
    return box.bottom > 0 && box.right > 0 && box.top < innerHeight && box.left < innerWidth;
  };

  function listing(list: HTMLElement[], max: number) {
    if (list.length <= max) return { lines: list.map(lineOf), left: 0 };
    const chosen = new Set<HTMLElement>();
    const ranks: Array<(el: HTMLElement) => boolean> = [
      el => !!el.closest('dialog,[role=dialog],[role=menu],[role=listbox],[aria-modal=true]'),
      el => el.localName !== 'a' && inView(el), inView, el => el.localName !== 'a', () => true,
    ];
    for (const fits of ranks) for (const el of list) {
      if (chosen.size >= max) break;
      if (fits(el)) chosen.add(el);
    }
    return { lines: list.filter(el => chosen.has(el)).map(lineOf), left: list.length - chosen.size };
  }

  const textLines = () => {
    // innerText stops at shadow roots, where our own components live.
    const ours = Array.from(document.querySelectorAll('[data-anybot-ui]')).flatMap(host => Array.from(shadow(host)?.children ?? [], el => (el as HTMLElement).innerText ?? ''));
    return [document.body?.innerText ?? '', ...ours].join('\n').split('\n').map(squash).filter(Boolean);
  };
  /** Whether a person could find this text here, scrolling allowed. A page lying under one of our views does not count, though it is still in the document. */
  /** A control that says it without showing it, as an icon button does. */
  const seesName = (wanted: string) => controls().some(el => nameOf(el).toLowerCase().includes(wanted));
  const seesText = (wanted: string) => {
    const has = (text: string | undefined) => squash(text).toLowerCase().includes(wanted);
    const hosts = Array.from(document.querySelectorAll<HTMLElement>('[data-anybot-ui]')).filter(host => host.getClientRects().length);
    if (hosts.some(host => has(Array.from(shadow(host)?.children ?? [], el => (el as HTMLElement).innerText ?? '').join('\n')))) return true;
    if (!has(document.body?.innerText)) return false;
    const covers = hosts.map(host => host.dataset.over).filter(Boolean) as string[];
    if (!covers.length) return true;
    const under = (el: Element) => covers.some(cover => { try { return cover === 'page' || !!document.querySelector(cover)?.contains(el); } catch { return false; } });
    const onTop = (el: HTMLElement) => {
      if (!inView(el)) return false;
      const box = el.getBoundingClientRect(), chat = own(), old = chat?.getAttribute('data-veil');
      chat?.setAttribute('data-veil', 'through');
      const top = topAt(box.left + box.width / 2, box.top + box.height / 2);
      if (old) chat?.setAttribute('data-veil', old); else chat?.removeAttribute('data-veil');
      return !!top && el.contains(top);
    };
    const look = (el: HTMLElement): boolean => {
      const inner = Array.from(el.children).filter((kid): kid is HTMLElement => kid instanceof HTMLElement && !/^(script|style|noscript|template)$/.test(kid.localName) && has(kid.innerText));
      return inner.length ? inner.some(look) : visible(el) && (!under(el) || onTop(el));
    };
    return look(document.body);
  };
  const heading = () => `page: ${clip(squash(document.title), 90)} | ${location.href}`;

  function remember(list: HTMLElement[], lines = new Map(list.map(el => [refOf(el), lineOf(el)]))) {
    seenControls = lines;
    seenText = textLines();
  }

  function read({ what = 'controls', find, offset = 0 }: { what?: string; find?: string; offset?: number }) {
    const query = squash(find).toLowerCase();
    if (what === 'markdown') {
      const all = markdownOf(document, el => el !== own() && visible(el as HTMLElement));
      const part = all.slice(offset, offset + 12000), end = offset + part.length;
      return `${heading()}\n${part || '(no text)'}${end < all.length ? `\n(+${all.length - end} more characters: offset ${end})` : ''}`;
    }
    if (what === 'text') {
      const lines = textLines();
      if (query) {
        const hits = lines.flatMap((line, i) => line.toLowerCase().includes(query)
          ? [lines.slice(Math.max(0, i - 1), i + 3).map(part => clip(part, 400)).join('\n')] : []);
        return `${heading()}\n${hits.length ? `${hits.length} matches\n${clip(hits.slice(0, 15).join('\n…\n'), 6000)}` : `No text matches "${find}".`}`;
      }
      const all = lines.join('\n');
      const part = all.slice(offset, offset + 6000);
      const end = offset + part.length;
      return `${heading()}\n${part || '(no text)'}${end < all.length ? `\n(+${all.length - end} more characters: offset ${end}, or use find)` : ''}`;
    }
    if (what === 'outline') {
      const all = controls();
      const { lines, left } = listing(all, 40);
      remember(all);
      const titles = Array.from(document.querySelectorAll<HTMLElement>('h1,h2,h3')).filter(visible).slice(0, 12).map(el => `# ${clip(squash(el.innerText), 90)}`);
      const words = (document.querySelector<HTMLElement>('main,[role=main],article') ?? document.body)?.innerText ?? '';
      return [heading(), ...titles, ...lines, ...(left ? [`(+${left} more controls: use read with find)`] : []), 'text, its start:', clip(squash(words), 1500)].join('\n');
    }
    const all = controls();
    const list = query ? all.filter(el => {
      const row = el.closest<HTMLElement>('tr,li,[role=row],[role=listitem],article');
      return `${kindOf(el)} ${nameOf(el)} ${row ? row.innerText.slice(0, 500) : ''}`.toLowerCase().includes(query);
    }) : all;
    const { lines, left } = listing(list, query ? 60 : 120);
    remember(all);
    const headings = query ? [] : Array.from(document.querySelectorAll<HTMLElement>('h1,h2,h3')).filter(visible)
      .slice(0, 20).map(el => `# ${clip(squash(el.innerText), 90)}`);
    return [heading(), ...headings, ...(lines.length ? lines : [query ? `No control matches "${find}".` : '(no controls)']),
      ...(left ? [`(+${left} more controls: use find)`] : [])].join('\n');
  }

  /** Structured controls for scripts. */
  function query({ find }: { find?: string }) {
    const wanted = squash(find).toLowerCase();
    return controls().flatMap(el => {
      const row = squash(el.closest<HTMLElement>('tr,li,[role=row],[role=listitem],article')?.innerText).slice(0, 400);
      const name = nameOf(el), kind = kindOf(el);
      if (wanted && !`${kind} ${name} ${row}`.toLowerCase().includes(wanted)) return [];
      return [{ ref: refOf(el), kind, name: clip(name, 200), row,
        checked: (el as HTMLInputElement).checked === true || el.getAttribute('aria-checked') === 'true',
        value: el.matches(secretField) || el.localName === 'button' ? '' : clip(squash((el as HTMLInputElement).value), 200),
        href: (el as HTMLAnchorElement).href || '' }];
    }).slice(0, 500);
  }

  /** What is different since the last read or the last call to this function. */
  function changes() {
    const all = controls();
    // Describing a control forces layout, so each is described once for both comparing and remembering.
    const described = new Map(all.map(el => [refOf(el), lineOf(el)]));
    const fresh = all.filter(el => seenControls.get(refOf(el)) !== described.get(refOf(el)));
    const now = textLines();
    const text = addedLines(seenText, now);
    const gone = addedLines(now, seenText);
    const { lines, left } = listing(fresh, 50);
    const named = new Set(all.map(nameOf));
    const added = clip(text.filter(line => !named.has(line)).map(line => clip(line, 300)).join('\n'), 2500);
    remember(all, described);
    const lost = gone.length ? [`no longer shown (${gone.length} lines):\n${clip(gone.slice(0, 12).map(line => clip(line, 80)).join('\n'), 700)}${gone.length > 12 ? '\n…' : ''}`] : [];
    return [heading(), ...(added ? [`new text:\n${added}`] : []), ...(lines.length ? [`new or changed controls:\n${lines.join('\n')}`] : []),
      ...(left ? [`(+${left} more: read with find)`] : []), ...lost, ...(added || lines.length || lost.length ? [] : ['(nothing changed on the page)'])].join('\n');
  }

  /** Lies under a view that one of the user's changes puts over the page. */
  function underOurs(el: Element) {
    return Array.from(document.querySelectorAll<HTMLElement>('[data-anybot-ui][data-over]')).some(host => {
      const over = host.dataset.over!;
      if (!host.getClientRects().length || el.getRootNode() === shadow(host)) return false;
      try { return over === 'page' ? !(el.getRootNode() as ShadowRoot).host?.hasAttribute('data-anybot-ui') : !!document.querySelector(over)?.contains(el); } catch { return false; }
    });
  }
  function tiny(el: Element) {
    for (let node: Element | null = el, i = 0; node && i < 4; node = node.parentElement, i++) { const box = node.getBoundingClientRect(); if (box.width <= 1 && box.height <= 1) return true; }
    return false;
  }

  function locate(target: string, fields: boolean): Result<{ el?: HTMLElement }> {
    if (isRef(target)) {
      const el = target.startsWith(prefix) ? elements.get(Number(target.slice(2)))?.deref() : undefined;
      return el?.isConnected ? { el } : { error: `${target} is no longer on this page. Read it again.` };
    }
    const wanted = squash(target).toLowerCase();
    const list = controls().filter(el => !fields || el.matches(field));
    const names = new Map(list.map(el => [el, nameOf(el).toLowerCase()]));
    const matches = [(name: string) => name === wanted, (name: string) => name.startsWith(wanted), (name: string) => name.includes(wanted)]
      .map(test => list.filter(el => test(names.get(el)!))).find(found => found.length) ?? [];
    // Nested wrappers often carry the same name; the innermost one is the real control.
    let inner = matches.filter(el => !matches.some(other => other !== el && el.contains(other)));
    // Of several, the one a person sees counts: not the original under a view of ours, nor a copy for screen readers.
    for (const hidden of inner.length > 1 ? [underOurs, tiny] : []) { const seen = inner.filter(el => !hidden(el)); if (seen.length) inner = seen; }
    // A page often links to one place several times. Those are not a choice the model has to come back for.
    const places = new Set(inner.map(el => el.localName === 'a' ? (el as HTMLAnchorElement).href.replace(/#.*$/, '') : ''));
    if (inner.length > 1 && places.size === 1 && !places.has('') && !inner.some(el => (el as HTMLAnchorElement).getAttribute('href')?.startsWith('#'))) inner = [inner.find(inView) ?? inner[0]!];
    if (inner.length === 1) return { el: inner[0] };
    if (inner.length) return { error: `${inner.length} controls match "${target}". Use a reference:\n${inner.slice(0, 8).map(lineOf).join('\n')}` };
    // Saying what is there saves the model a separate look.
    const { lines } = fields ? listing(list, 12) : { lines: [] };
    return { error: `No ${fields ? 'field' : 'control'} is named "${target}".${lines.length ? ` Fields here:\n${lines.join('\n')}` : ''}` };
  }

  async function find(target: string, fields = false, patience = 3000) {
    const deadline = Date.now() + patience;
    for (;;) {
      const found = locate(target, fields);
      if (found.el || isRef(target) || found.error?.includes('Use a reference') || Date.now() >= deadline) return found;
      await sleep(120);
    }
  }

  function formText(el: HTMLElement) {
    const form = el.closest('form');
    return form ? squash(Array.from(form.querySelectorAll<HTMLElement>('button,input[type=submit]')).map(nameOf).join(' ')).slice(0, 200) : '';
  }

  function topAt(x: number, y: number) {
    let el = document.elementFromPoint(x, y);
    while (el) {
      const deeper = shadow(el)?.elementFromPoint(x, y);
      if (!deeper || deeper === el) break;
      el = deeper;
    }
    return el;
  }

  /** Lets input pass our own chat. */
  let lift: ReturnType<typeof setTimeout> | undefined;
  function veil({ how }: { how: '' | 'through' }) {
    const host = own();
    clearTimeout(lift);
    // Whoever asked may be gone before saying that it is over, and the chat must stay usable.
    if (how) lift = setTimeout(() => host?.removeAttribute('data-veil'), 4000);
    if (how) host?.setAttribute('data-veil', how); else host?.removeAttribute('data-veil');
  }

  /** The window, and where our own chat lies on it once it has come to rest. It is painted out of pictures: hiding it for each one would make it blink. */
  async function frame() {
    const place = () => { const host = own(), box = host && shadow(host)?.querySelector('.shell')?.getBoundingClientRect(); return box && { x: box.x, y: box.y, width: box.width, height: box.height }; };
    let chat = place();
    for (const deadline = Date.now() + 1500; Date.now() < deadline;) {
      await sleep(60);
      const now = place(), still = JSON.stringify(now) === JSON.stringify(chat);
      chat = now;
      if (still) break;
    }
    return { width: innerWidth, height: innerHeight, chat };
  }

  /** The picture is taken: what shows that work goes on here may show again. */
  const pictured = () => {};

  /** Where to point: a "x,y" of the visible page, a CSS selector, a reference or a visible name. */
  async function aim({ target: name, patience }: { target: string; patience?: number }): Promise<Result<Partial<Target>>> {
    const point = /^\s*(-?\d+)\s*,\s*(-?\d+)\s*$/.exec(name);
    let el: HTMLElement | undefined, x = 0, y = 0;
    if (point) {
      [x, y] = [Number(point[1]), Number(point[2])];
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return { error: `${name} is outside the visible page (${innerWidth}x${innerHeight}).` };
      own()?.setAttribute('data-veil', 'through');
      el = topAt(x, y) as HTMLElement | undefined ?? undefined;
      own()?.removeAttribute('data-veil');
      el = el?.closest<HTMLElement>(interactive) ?? el;
    } else {
      if (!isRef(name)) for (const root of [document, ...Array.from(document.querySelectorAll('[data-anybot-ui]'), host => shadow(host))]) try { el ??= root?.querySelector<HTMLElement>(name) ?? undefined; } catch { /* Not a selector. */ }
      const found = el ? { el } : await find(name, false, patience);
      if (!found.el) return found as { error: string };
      el = found.el;
      const box = el.getBoundingClientRect();
      if (box.top < 0 || box.bottom > innerHeight) { el.scrollIntoView({ block: 'nearest', behavior: 'instant' }); await sleep(30); }
      const now = el.getBoundingClientRect();
      [x, y] = [now.left + now.width / 2, now.top + now.height / 2];
    }
    if (!el) return { error: `Nothing is at ${name}.` };
    mark();
    return { ref: refOf(el), name: clip(nameOf(el), 120), kind: kindOf(el), form: formText(el), own: ownerOf(el), x, y, hittable: document.visibilityState === 'visible' };
  }

  /** Scripted pointer movement, for browsers without real input. */
  async function pointer({ from, to }: { from: { x: number; y: number }; to?: { x: number; y: number } }) {
    const start = topAt(from.x, from.y);
    const send = (el: Element | null, type: string, at: { x: number; y: number }, buttons: number) => {
      const init = { bubbles: true, cancelable: true, composed: true, view: window, clientX: at.x, clientY: at.y, buttons };
      el?.dispatchEvent(new PointerEvent(`pointer${type}`, { ...init, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
      el?.dispatchEvent(new MouseEvent(`mouse${type}`, init));
    };
    send(start, 'over', from, 0); send(start, 'move', from, 0);
    if (!to) return;
    send(start, 'down', from, 1);
    for (let i = 1; i <= 8; i++) { send(start, 'move', { x: from.x + (to.x - from.x) * i / 8, y: from.y + (to.y - from.y) * i / 8 }, 1); await sleep(16); }
    send(start, 'up', to, 0);
  }

  async function target({ target: name, fields, patience }: { target: string; fields?: boolean; patience?: number }): Promise<Result<Partial<Target>>> {
    if (/^\s*-?\d+\s*,\s*-?\d+\s*$/.test(name)) return aim({ target: name });
    const { el, error } = await find(name, fields, patience);
    if (!el) return { error };
    if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') return { error: `"${nameOf(el)}" is disabled.` };
    el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    await sleep(30);
    mark();
    const box = el.getBoundingClientRect();
    const x = box.left + box.width / 2, y = box.top + box.height / 2;
    const top = el.ownerDocument === document ? topAt(x, y) : null;
    const reached = !!top && (el.contains(top) || top.contains(el) && top.getRootNode() !== el.getRootNode());
    const link = el.closest<HTMLAnchorElement>('a[href]');
    const blank = !!link && /^https?:/.test(link.href) && !!link.target && !/^_(self|top|parent)$/i.test(link.target);
    return {
      ref: refOf(el), name: clip(nameOf(el), 120), kind: kindOf(el), form: formText(el), own: ownerOf(el),
      editable: el.matches(field), secret: el.matches(secretField), x, y,
      hittable: document.visibilityState === 'visible' && reached,
      ...(!reached && top && top !== own() && { cover: clip(nameOf(top as HTMLElement), 60) || top.localName }),
      ...(blank && { newTab: link.href }),
    };
  }

  function click({ ref, how }: { ref: string; how?: Step['how'] }): Result<{}> {
    const { el, error } = locate(ref, false);
    if (!el) return { error };
    const box = el.getBoundingClientRect();
    const init = { bubbles: true, cancelable: true, composed: true, view: window, button: how === 'right' ? 2 : 0, detail: 1, shiftKey: how === 'shift', ctrlKey: how === 'control',
      clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 };
    const pointer = { ...init, pointerId: 1, pointerType: 'mouse', isPrimary: true };
    el.dispatchEvent(new PointerEvent('pointerover', pointer));
    el.dispatchEvent(new MouseEvent('mouseover', init));
    el.dispatchEvent(new PointerEvent('pointerdown', { ...pointer, buttons: 1 }));
    el.dispatchEvent(new MouseEvent('mousedown', { ...init, buttons: 1 }));
    el.focus?.({ preventScroll: true });
    el.dispatchEvent(new PointerEvent('pointerup', pointer));
    el.dispatchEvent(new MouseEvent('mouseup', init));
    if (how === 'right') { el.dispatchEvent(new MouseEvent('contextmenu', { ...init, buttons: 2 })); return {}; }
    // The native method also runs the default action (follow link, toggle, submit).
    if (how === 'shift' || how === 'control') el.dispatchEvent(new MouseEvent('click', init)); else el.click();
    if (how === 'double') { el.click(); el.dispatchEvent(new MouseEvent('dblclick', { ...init, detail: 2 })); }
    return {};
  }

  function write(el: HTMLElement, value: string) {
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      // Frameworks patch the instance setter; the prototype one makes them notice the change.
      const proto = el instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
      el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, data: value, inputType: 'insertText' }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      el.focus();
      const selection = el.ownerDocument.getSelection();
      selection?.selectAllChildren(el);
      if (!el.ownerDocument.execCommand(value ? 'insertText' : 'delete', false, value)) {
        el.textContent = value;
        el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, data: value, inputType: 'insertText' }));
      }
    }
  }

  /** Sets a field. `typed` only focuses free text, so that the caller can send real key input. */
  async function set({ ref, value, typed }: { ref: string; value: string | boolean; typed?: boolean }): Promise<Result<{ type?: boolean }>> {
    const { el, error } = locate(ref, false);
    if (!el) return { error };
    if (el.matches(secretField)) return { error: 'Passwords, card details and login codes are for the user to enter.' };
    if ((el as HTMLInputElement).readOnly) return { error: 'This field is read-only.' };
    if (el instanceof HTMLSelectElement) {
      const wanted = squash(value).toLowerCase();
      const options = Array.from(el.options);
      const option = options.find(item => squash(item.text).toLowerCase() === wanted || item.value.toLowerCase() === wanted) ??
        options.find(item => squash(item.text).toLowerCase().includes(wanted));
      if (!option) return { error: `No option "${value}". Options: ${clip(options.map(item => squash(item.text)).join(' | '), 600)}` };
      el.value = option.value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return {};
    }
    const type = el instanceof HTMLInputElement ? el.type : '';
    if (type === 'file') return { error: 'This is a file field. Use an upload step.' };
    if (/^(checkbox|radio)$/.test(type) || /^(checkbox|radio|switch)$/.test(el.getAttribute('role') ?? '')) {
      const on = el instanceof HTMLInputElement ? el.checked : el.getAttribute('aria-checked') === 'true';
      if (on === /^(false|off|no|0|unchecked)$/i.test(String(value))) click({ ref: refOf(el) });
      return {};
    }
    if (!el.matches('input,textarea') && !el.isContentEditable) return { error: `"${nameOf(el)}" is not a text field. Click it and choose from what opens.` };
    const text = String(value);
    if (typed && text && !/^(date|time|datetime-local|month|week|color|range|number)$/.test(type)) {
      el.focus({ preventScroll: true });
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) el.select();
      else el.ownerDocument.getSelection()?.selectAllChildren(el);
      return { type: true };
    }
    write(el, text);
    return el instanceof HTMLInputElement && text && !el.value ? { error: `The ${type} field rejected "${text}".` } : {};
  }

  function valueOf({ ref }: { ref: string }) {
    const { el } = locate(ref, false);
    return el ? squash((el as HTMLInputElement).value ?? el.innerText) : '';
  }

  /** Describes what a key press would act on, for the approval check. */
  function focus() {
    mark();
    let el = document.activeElement as HTMLElement | null;
    while (el && shadow(el)?.activeElement) el = shadow(el)!.activeElement as HTMLElement;
    if (el?.localName === 'iframe') return { name: '', kind: 'frame', form: '', own: undefined, editable: false, multiline: false };
    if (!el || el === document.body || el === own()) return { name: '', kind: 'page', form: '', own: undefined, editable: false, multiline: false };
    return { name: clip(nameOf(el), 80), kind: kindOf(el), form: formText(el), own: ownerOf(el), editable: el.matches(field),
      multiline: el instanceof HTMLTextAreaElement || el.isContentEditable };
  }

  function press({ key, code, modifiers }: { key: string; code: string; modifiers: string[] }) {
    const el = (document.activeElement ?? document.body) as HTMLElement;
    const init = { key, code, bubbles: true, cancelable: true, composed: true, altKey: modifiers.includes('Alt'),
      ctrlKey: modifiers.includes('Control'), metaKey: modifiers.includes('Meta'), shiftKey: modifiers.includes('Shift') };
    const go = el.dispatchEvent(new KeyboardEvent('keydown', init));
    if (go && !modifiers.length && key === 'Enter') {
      if (el instanceof HTMLInputElement && el.form) el.form.requestSubmit();
      else if (el.matches('a[href],button,summary,[role=button],[role=link],[role=option],[role=menuitem]')) el.click();
      else if (el instanceof HTMLTextAreaElement) write(el, `${el.value}\n`);
    }
    el.dispatchEvent(new KeyboardEvent('keyup', init));
  }

  /** A bar with a known value is a meter or a rating as often as a loader, so only open-ended ones count. */
  const loaders = () => Array.from(document.querySelectorAll<HTMLElement>('[aria-busy=true],[role=progressbar]:not([aria-valuenow]),progress:not([value])')).filter(el => visible(el) && inView(el));
  const busy = () => loaders().some(el => !standing.has(el) && !stubborn.has(el));

  /** Waits until the page has reacted. Returns false when it still seems to be loading. */
  async function settle({ quiet = 200, max = 2500 }: { quiet?: number; max?: number } = {}): Promise<boolean> {
    const deadline = Date.now() + Math.min(max, longest);
    const loading = Date.now() + 8000;
    while (document.readyState === 'loading' && Date.now() < loading) await sleep(50);
    await sleep(60);
    while (Date.now() < deadline && Date.now() - lastMutation < quiet) await sleep(50);
    // Apps change the address first and swap the content when the data arrives. Until then the old view is still showing.
    const stale = () => !!before && before.url !== location.href && before.text === textLines().join('\n');
    // A caller that asks for a short wait gets one here too.
    const patience = Date.now() + (max < 2500 ? max : 5000);
    let waited = false;
    while (Date.now() < patience && (stale() || busy())) { waited = true; await sleep(120); }
    const done = !stale() && !busy();
    if (!done && max >= 2500) for (const el of loaders()) stubborn.add(el);
    while (waited && Date.now() < patience + 1000 && Date.now() - lastMutation < quiet) await sleep(50);
    before = undefined;
    return done;
  }

  async function wait({ for: wanted, gone }: { for: string | number; gone?: boolean }): Promise<Result<{}>> {
    if (typeof wanted === 'number') { await sleep(Math.min(10000, wanted > 30 ? wanted : wanted * 1000)); return {}; }
    const seconds = /^\s*(\d+(?:\.\d+)?)\s*s(ec(onds?)?)?\s*$/i.exec(wanted);
    if (seconds) { await sleep(Math.min(10, Number(seconds[1])) * 1000); return {}; }
    const deadline = Date.now() + 10000;
    const text = squash(wanted).toLowerCase();
    while (Date.now() < deadline) {
      if (seesText(text) !== !!gone || !gone && seesName(text)) return {};
      await sleep(150);
    }
    return { error: `"${wanted}" ${gone ? 'was still there after' : 'did not appear within'} 10 seconds.` };
  }

  async function scroll({ to, inside }: { to: string; inside?: string }): Promise<Result<{}>> {
    if (isRef(to)) {
      const { el, error } = locate(to, false);
      if (!el) return { error };
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      return {};
    }
    // Apps often scroll an inner pane, not the document.
    const sideways = to === 'left' || to === 'right';
    let area: Element | null = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
    if (inside) { const found = await aim({ target: inside }); if (found.error) return { error: found.error }; area = locate(found.ref!, false).el ?? null; }
    while (area && !(sideways ? area.scrollWidth > area.clientWidth + 20 && /auto|scroll/.test(getComputedStyle(area).overflowX) : area.scrollHeight > area.clientHeight + 20 && /auto|scroll/.test(getComputedStyle(area).overflowY))) area = area.parentElement;
    const box = area ?? document.scrollingElement ?? document.documentElement;
    if (sideways) { box.scrollBy({ behavior: 'instant', left: (to === 'left' ? -1 : 1) * box.clientWidth * 0.85 }); return {}; }
    const step = (box === document.scrollingElement ? innerHeight : box.clientHeight) * 0.85;
    box.scrollTo({ behavior: 'instant', top: to === 'top' ? 0 : to === 'bottom' ? box.scrollHeight : box.scrollTop + (to === 'up' ? -step : step) });
    return {};
  }

  /** The file field behind a button: sites hide the real one. */
  async function chooser({ target: name, patience }: { target: string; patience?: number }): Promise<Result<{ ref?: string; name?: string; multiple?: boolean }>> {
    const all = Array.from(walk(document)).filter((el): el is HTMLInputElement => el instanceof HTMLInputElement && el.type === 'file' && !el.disabled);
    const near = isRef(name) || !all.some(el => nameOf(el).toLowerCase() === squash(name).toLowerCase()) ? (await find(name, false, patience)).el : undefined;
    let input = all.find(el => el === near || nameOf(el).toLowerCase() === squash(name).toLowerCase());
    for (let node: HTMLElement | null | undefined = near; node && !input; node = node.parentElement) input = all.find(el => node!.contains(el));
    if (!input && all.length === 1) input = all[0];
    if (!input) return { error: all.length ? `Several file fields are here and "${name}" fits none.` : 'There is no file field on the page yet. Open the part of the page that takes files first.' };
    return { ref: refOf(input), name: clip(nameOf(input) || (near ? nameOf(near) : ''), 90), multiple: input.multiple };
  }
  function attach({ ref, files }: { ref: string; files: Upload[] }): Result<{}> {
    const { el, error } = locate(ref, false);
    if (!(el instanceof HTMLInputElement)) return { error: error ?? 'That is not a file field.' };
    const data = new DataTransfer();
    for (const file of files) data.items.add(new File([Uint8Array.from(atob(file.data), char => char.charCodeAt(0))], file.name, { type: file.type }));
    mark();
    el.files = data.files;
    el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return {};
  }
  /** Hands a file to the browser, which puts it with the user's downloads. */
  function save({ name, type, data }: Upload) {
    const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(data), char => char.charCodeAt(0))], { type }));
    Object.assign(document.createElement('a'), { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  /** The controls in view and where they are, to be marked in a picture. */
  function labels() {
    return controls().filter(inView).slice(0, 90).map(el => { const { x, y, width, height } = el.getBoundingClientRect(); return { x, y, width, height, text: refOf(el), line: lineOf(el) }; });
  }
  /** The browser's own Back skips pages that nobody clicked on; the page's does not. */
  function travel({ by }: { by: 'back' | 'forward' }) { const before = history.length > 1; if (before) setTimeout(() => by === 'back' ? history.back() : history.forward()); return before; }
  /** Whether a frame is worth reading. */
  const glance = () => ({ width: innerWidth, height: innerHeight, prefix });
  /** Two documents of different sites find each other by a word that only this extension knows. */
  function call({ word }: { word: string }) { window.parent.postMessage(word, '*'); }
  const awaited = new Set<string>();
  function listen({ word }: { word: string }) { awaited.add(word); setTimeout(() => awaited.delete(word), 3000); }
  // From the start, because the first to listen hears first: the site itself gets to hear nothing.
  addEventListener('message', event => {
    if (typeof event.data !== 'string' || !awaited.delete(event.data)) return;
    event.stopImmediatePropagation();
    for (const el of walk(document)) if (el instanceof HTMLIFrameElement && el.contentWindow === event.source) called.set(event.data, el);
  }, true);
  const called = new Map<string, HTMLIFrameElement>();
  /** Where a point of a frame is in this document, when a pointer would reach it there. */
  async function locateFrame({ word, x, y }: { word: string; x: number; y: number }): Promise<{ x: number; y: number } | null> {
    for (const deadline = Date.now() + 500; !called.has(word) && Date.now() < deadline;) await sleep(20);
    const el = called.get(word);
    called.delete(word);
    if (!el || getComputedStyle(el).transform !== 'none') return null;
    const at = () => { const box = el.getBoundingClientRect(), style = getComputedStyle(el); return { x: box.left + el.clientLeft + parseFloat(style.paddingLeft) + x, y: box.top + el.clientTop + parseFloat(style.paddingTop) + y }; };
    let spot = at();
    if (spot.y < 0 || spot.y >= innerHeight || spot.x < 0 || spot.x >= innerWidth) { window.scrollBy({ top: spot.y - innerHeight / 2, left: spot.x < 0 || spot.x >= innerWidth ? spot.x - innerWidth / 2 : 0, behavior: 'instant' }); await sleep(30); spot = at(); }
    return topAt(spot.x, spot.y) === el ? spot : null;
  }

  function matches({ selectors }: { selectors: string[] }) {
    return selectors.map(selector => { try { return document.querySelectorAll(selector).length; } catch { return -1; } });
  }

  function inspect({ target: name }: { target: string }) {
    let el = isRef(name) ? locate(name, false).el : undefined;
    if (!el) { try { el = document.querySelector<HTMLElement>(name) ?? undefined; } catch { /* Not a selector. */ } }
    el ??= locate(name, false).el;
    if (!el) return `Nothing matches ${name}. Pass a CSS selector, a reference or a visible name.`;
    const info = pick(el);
    const parents: string[] = [];
    for (let node = el.parentElement; node && parents.length < 6; node = node.parentElement) {
      parents.push(node.localName + (node.id ? `#${node.id}` : '') + Array.from(node.classList).slice(0, 3).map(name => `.${name}`).join(''));
    }
    const copy = el.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('script,style,noscript,svg > *').forEach(node => node.remove());
    copy.querySelectorAll('input').forEach(node => node.removeAttribute('value'));
    const layers = ['::before', '::after'].flatMap(name => {
      const style = getComputedStyle(el!, name);
      return style.content === 'none' || style.display === 'none' ? [] : [`${name} (a layer of its own; style it as ${info.selector}${name}): ${['position', 'width', 'height', 'background-color', 'border-radius', 'box-shadow', 'z-index', 'opacity'].map(key => `${key}: ${clip(style.getPropertyValue(key), 80)}`).join('; ')}`];
    });
    return [`selector: ${info.selector}`, `inside: ${parents.join(' < ')}`, ...layers,
      `styles: ${Object.entries(info.styles).map(([key, value]) => `${key}: ${value}`).join('; ')}`,
      `html:\n${clip(copy.outerHTML.replace(/\s+/g, ' '), 4000)}`].join('\n');
  }

  /** The page's big boxes, for rearranging it. */
  function layout() {
    const rows: string[] = [];
    const label = (el: Element) => el.localName + (el.id ? `#${el.id}` : '') + Array.from(el.classList).slice(0, 3).map(name => `.${name}`).join('');
    const large = innerWidth * innerHeight * 0.004;
    const go = (el: HTMLElement, depth: number) => {
      if (rows.length >= 180) return;
      const box = el.getBoundingClientRect();
      const kids = Array.from(el.children).filter((kid): kid is HTMLElement => {
        if (!(kid instanceof HTMLElement) || kid === own() || /^(script|style|link|template|noscript)$/.test(kid.localName)) return false;
        const at = kid.getBoundingClientRect();
        return at.width * at.height >= large || getComputedStyle(kid).display === 'contents';
      });
      const style = getComputedStyle(el);
      const facts = [/flex|grid/.test(style.display) ? `${style.display}${style.display.includes('flex') ? ` ${style.flexDirection}` : ` ${clip(style.gridTemplateColumns, 60)}`}` : '',
        style.position !== 'static' && style.position !== 'relative' ? style.position : '', /auto|scroll/.test(style.overflowY) ? 'scrolls' : ''].filter(Boolean).join(', ');
      rows.push(`${'  '.repeat(depth)}${label(el)} ${Math.round(box.left + scrollX)},${Math.round(box.top + scrollY)} ${Math.round(box.width)}x${Math.round(box.height)}${facts ? ` [${facts}]` : ''}${kids.length ? '' : ` ${JSON.stringify(clip(squash(el.innerText), 50))}`}`);
      if (depth >= 9) return;
      const shown = new Map<string, number>();
      for (const kid of kids) {
        const kind = kid.localName + (kid.classList[0] ?? '');
        const count = (shown.get(kind) ?? 0) + 1;
        shown.set(kind, count);
        if (count <= 2) go(kid, depth + 1);
      }
      for (const [kind, count] of shown) if (count > 2) rows.push(`${'  '.repeat(depth + 1)}… ${count - 2} more ${kind.length > 40 ? 'like these' : `${kind} like these`}`);
    };
    if (document.body) go(document.body, 0);
    return `${document.title} | ${location.href} | window ${innerWidth}x${innerHeight}\nelement x,y widthxheight [layout] "text"\n${rows.join('\n')}`;
  }

  /** Everything needed to copy the page. What the user typed is not part of it. */
  /** With `code` only what the page is built from: no content, no pictures. */
  function sources({ code }: { code?: boolean } = {}) {
    if (code) {
      const assets = [...Array.from(document.scripts, script => script.src), ...Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel~=stylesheet],link[rel~=modulepreload],link[rel~=preload][as=script]'), link => link.href),
        ...(performance.getEntriesByType('resource') as PerformanceResourceTiming[]).filter(entry => entry.initiatorType === 'script' || /\.(m?js|css)$/i.test(entry.name.split(/[?#]/)[0]!)).map(entry => entry.name)];
      return { url: location.href, html: '', css: '', assets: [...new Set(assets.filter(url => /^https?:/.test(url)))] };
    }
    const copy = document.documentElement.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('any-bot,[data-anybot]').forEach(node => node.remove());
    copy.querySelectorAll('input[value]').forEach(node => { if (node.matches(`${secretField},[type=hidden]`)) node.setAttribute('value', ''); });
    const assets = new Set<string>();
    const add = (url?: string | null) => { if (url) try { assets.add(new URL(url, document.baseURI).href); } catch { /* Not an address. */ } };
    document.querySelectorAll<HTMLLinkElement>('link[rel~=stylesheet],link[rel~=icon],link[rel~=preload]:not([as=fetch]),link[rel~=modulepreload],link[rel~=manifest]').forEach(link => add(link.href));
    document.querySelectorAll<HTMLScriptElement>('script[src]').forEach(script => add(script.src));
    document.querySelectorAll<HTMLImageElement>('img').forEach(image => add(image.currentSrc || image.src));
    for (const entry of performance.getEntriesByType('resource') as PerformanceResourceTiming[]) if (/^(script|css|link|img)$/.test(entry.initiatorType)) add(entry.name);
    // Styles that scripts built never appear in the HTML.
    const built = [...Array.from(document.styleSheets).filter(sheet => !sheet.href && !(sheet.ownerNode as HTMLElement)?.textContent?.trim()), ...(document.adoptedStyleSheets ?? [])];
    const css = built.flatMap(sheet => { try { return Array.from(sheet.cssRules, rule => rule.cssText); } catch { return []; } }).join('\n');
    return { url: location.href, html: `<!doctype html>\n${copy.outerHTML}`, css, assets: [...assets] };
  }

  /** What is meant by a name, for pointing at: a control, a selector, or the smallest thing that holds these words. */
  function thing(name: string): HTMLElement | undefined {
    if (isRef(name)) return locate(name, false).el;
    const control = locate(name, false);
    if (control.el) return control.el;
    try { const all = [...document.querySelectorAll<HTMLElement>(name)].filter(visible); if (all.length) return all.find(inView) ?? all[0]; } catch { /* Not a selector. */ }
    const wanted = squash(name).toLowerCase();
    if (wanted.length < 2) return;
    let best: HTMLElement | undefined, least = Infinity;
    for (const el of walk(document)) {
      if (/^(script|style|noscript|head|title)$/.test(el.localName)) continue;
      const words = squash(el.textContent ?? '').toLowerCase();
      if (words.length < least && words.includes(wanted) && visible(el)) { best = el; least = words.length; }
    }
    return best;
  }
  /** Puts a drawing over the page. It is looked up again for each step, since a later one may only appear on the way there. */
  function draw({ steps }: { steps: Drawing }): { missing: string[] } {
    const missing: string[] = [];
    /** `words`: only as wide as what is written in it, for lines under and over text. */
    const spotOf = (name: string, words = false): { spot(): { x: number; y: number; w: number; h: number } | undefined; el(): HTMLElement | undefined } => {
      const point = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(name);
      // A place in the window belongs to that place of the page from then on.
      if (point) { const x = Number(point[1]) + scrollX, y = Number(point[2]) + scrollY; return { spot: () => ({ x: x - scrollX - 14, y: y - scrollY - 14, w: 28, h: 28 }), el: () => undefined }; }
      let found = thing(name), looked = Date.now();
      const el = () => { if (!found?.isConnected && Date.now() - looked > 400) { looked = Date.now(); found = thing(name); } return found?.isConnected ? found : undefined; };
      return { el, spot() {
        const there = el();
        let box = there?.getBoundingClientRect();
        if (words && there?.textContent?.trim()) { const range = there.ownerDocument.createRange(); range.selectNodeContents(there); const inner = range.getBoundingClientRect(); if (inner.width > 2 && inner.width <= box!.width + 1) box = inner; }
        if (!box || !box.width && !box.height) return;
        let { x, y } = box;
        for (let frame = found!.ownerDocument.defaultView?.frameElement; frame; frame = frame.ownerDocument.defaultView?.frameElement) { const outer = frame.getBoundingClientRect(); x += outer.x + frame.clientLeft; y += outer.y + frame.clientTop; }
        return { x, y, w: box.width, h: box.height };
      } };
    };
    const made: LessonStep[] = steps.map((step, i) => {
      const marks = step.marks.map(mark => ({ mark, at: spotOf(mark.at, /^(underline|highlight)$/.test(mark.kind)), from: mark.from ? spotOf(mark.from) : undefined }));
      for (const { mark, at, from } of marks) for (const [name, place] of [[mark.at, at], [mark.from, from]] as const) if (name && !place!.spot()) missing.push(`${i + 1}: ${name}`);
      return { say: step.say, show() {
        const el = marks[0]?.at.el(), box = el?.getBoundingClientRect();
        if (el && box && (box.top < 90 || box.bottom > innerHeight - 90)) el.scrollIntoView({ block: box.height > innerHeight * 0.7 ? 'start' : 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      }, marks: marks.map(({ mark, at, from }) => ({ kind: mark.kind as Mark['kind'], at: at.spot, ...(from && { from: from.spot }), text: mark.text,
        points: mark.points?.match(/-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?/g)?.slice(0, 80).map(pair => pair.split(',').map(Number) as [number, number]) })) };
    });
    // A first step that points at nothing would only confuse. Later things may still come.
    if (!missing.some(item => item.startsWith('1: '))) board?.(made);
    return { missing };
  }

  const { audit, shows } = createAudit({ own, shadow, topAt, controls, nameOf, visible, inView, seesText, seesName });
  const { ground, locks, reach, turns } = createGround({ own });
  const { look } = createLook({ own });
  const commands = { audit, shows, look, ground, locks, reach, turns, veil, frame, pictured, chooser, attach, save, travel, labels, glance, call, listen, locateFrame, aim, pointer, read, query, changes, target, click, set, valueOf, focus, press, settle, wait, scroll, inspect, matches, layout, sources, draw };
  return {
    commands,
    run: async (name: string, arg: any) => {
      const command = (commands as Record<string, (arg: any) => unknown>)[name];
      if (!command) throw new Error(`Unknown page command ${name}`);
      return command(arg ?? {});
    },
  };
}
export type PageCommands = ReturnType<typeof createPage>['commands'];
