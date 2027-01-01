// Lasting changes the user makes to a site, re-applied on every visit. This file does the CSS and sanitized HTML; mods.ts runs the code.
import type { Ground } from './ground';
export type Insert = { selector: string; position: 'before' | 'after' | 'prepend' | 'append' | 'replace'; html: string };
/** A function the page gets as `anybot.<name>(args)` and the agent as a tool. */
export type SiteFunction = { name: string; description: string; params: Record<string, string>; code: string; writes?: boolean;
  /** Named steps over the site's own requests, each working on what the last one gave. It only reads. */ pipeline?: boolean };
export type Change = { id: string; name: string; css: string; inserts: Insert[]; path: string; on: boolean; at: number; js?: string; functions?: SiteFunction[];
  /** Compiled code is large, so it is stored apart, under `buildKey`. */
  build?: { libraries: { name: string; version: string }[]; bytes: number };
  /** Files of the user that it shows, as in url("/files/leaf.jpg"): path → where its bytes are kept (`assetKey`). */
  assets?: Record<string, string>;
  /** Why the page itself may scroll differently with it, in the user's words. Without this no change may touch that. */
  scrolls?: string;
  /** How the page scrolled before it was there. */
  ground?: Ground;
  /** Set on all changes of a site while the user looks at the original. */
  paused?: boolean };
export const live = (change: Change) => change.on && !change.paused;
export const paused = (changes: Change[]) => changes.some(change => change.paused);
/** Shows the original site, or the changed one again. */
export const togglePaused = (changes: Change[]) => { const off = !paused(changes); return changes.map(({ paused: _, ...change }) => off ? { ...change, paused: true } : change); };
export const slug = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'mod';

export type StoredBuild = { js: string; sources: { path: string; text: string }[] };
export const buildKey = (id: string) => `build:${id}`;
/** The bytes of a file that a change shows, in base64. Kept apart from the change, once however many versions show it. */
export type Asset = { type: string; data: string };
export const assetKey = (id: string) => `asset:${id}`;
const fileName = /(?<![\p{L}\p{N}._:\/~-])\/files\/[\p{L}\p{N}._-]+/gu;
/** The files named in css, html or code. An address of the site that merely has such a folder in it is not one. */
export const filesNamed = (text: string) => [...new Set(text.match(fileName) ?? [])];
/** Puts the files themselves where they are named, so that they show without any server. */
export const withFiles = (text: string, assets: Record<string, string> | undefined, kept: Record<string, Asset | undefined>) => !assets ? text
  : text.replace(fileName, path => { const found = Object.hasOwn(assets, path) ? kept[assets[path]!] : undefined; return found ? `data:${found.type};base64,${found.data}` : path; });
/** The changes as a page can use them. A missing file leaves its name. */
export const filled = (changes: Change[], kept: Record<string, Asset | undefined>) => changes.map(change => !change.assets ? change
  : { ...change, css: withFiles(change.css, change.assets, kept), inserts: change.inserts.map(insert => ({ ...insert, html: withFiles(insert.html, change.assets, kept) })) });
export const assetsOf = (changes: Change[]) => [...new Set(changes.flatMap(change => Object.values(change.assets ?? {})))];

export const siteKey = (origin: string) => `site:${origin}`;

/** `path` is a prefix; "*" at the end is optional. */
export const covers = (change: Change, pathname: string) => live(change) && pathname.startsWith(change.path.replace(/\*+$/, '') || '/');

const allowedTags = new Set(('a abbr article aside b blockquote br button caption code dd details div dl dt em figcaption figure footer ' +
  'h1 h2 h3 h4 h5 h6 header hr i img kbd label li main mark nav ol p picture pre s section small source span strong sub summary sup ' +
  'table tbody td tfoot th thead time tr u ul svg g path circle rect line polyline polygon ellipse').split(' '));
const allowedAttribute = /^(class|id|style|title|alt|role|href|src|srcset|width|height|colspan|rowspan|open|dir|lang|datetime|viewbox|d|fill|stroke|stroke-(width|linecap|linejoin)|c[xy]|r[xy]?|[xy][12]?|points|transform|aria-[\w-]+|data-[\w-]+)$/i;

export function sanitize(html: string) {
  const body = new DOMParser().parseFromString(html, 'text/html').body;
  for (const el of Array.from(body.querySelectorAll('*'))) {
    if (!allowedTags.has(el.localName)) { el.remove(); continue; }
    for (const { name, value } of Array.from(el.attributes)) {
      const link = /^(href|src)$/i.test(name) && !/^(https?:|\/(?!\/)|#|data:image\/(png|jpe?g|gif|webp|avif|bmp);)/i.test(value.trim());
      if (!allowedAttribute.test(name) || link) el.removeAttribute(name);
    }
    if (el.localName === 'button') el.setAttribute('type', 'button');
  }
  return body;
}

export function applyChanges() {
  let active: Change[] = [];
  const style = document.createElement('style');
  style.dataset.anybot = 'style';
  let placed: { change: string; insert: Insert; nodes: Element[]; hidden?: HTMLElement }[] = [];
  let queued = false, shown = '';

  function place() {
    queued = false;
    const now = active.filter(change => covers(change, location.pathname));
    const sheets = now.map(change => change.css).filter(Boolean), css = sheets.length > 0;
    // Compared by what identifies it: with pictures in it the text is long, and this runs whenever the page changes.
    const mark = now.map(change => `${change.id} ${change.at} ${change.css.length} ${change.at ? '' : change.css}`).join('\n');
    if (shown !== mark || css !== !!style.firstChild) { shown = mark; style.textContent = sheets.join('\n'); }
    // Last in the document so it wins ties with the site's own rules.
    if (css && style.parentNode !== document.documentElement) document.documentElement.append(style);
    if (!css) style.remove();
    placed = placed.filter(item => {
      if (item.nodes.every(node => node.isConnected) && now.some(change => change.id === item.change && change.inserts.includes(item.insert))) return true;
      item.nodes.forEach(node => node.remove());
      item.hidden?.style.removeProperty('display');
      return false;
    });
    for (const change of now) for (const insert of change.inserts) {
      if (placed.some(item => item.insert === insert)) continue;
      let anchor: HTMLElement | null = null;
      try { anchor = document.querySelector<HTMLElement>(insert.selector); } catch { /* Bad selector. */ }
      if (!anchor) continue;
      const nodes = Array.from(sanitize(insert.html).children).map(node => document.importNode(node, true));
      nodes.forEach(node => { (node as HTMLElement).dataset.anybot = change.id; });
      if (insert.position === 'replace') { anchor.after(...nodes); anchor.style.setProperty('display', 'none', 'important'); }
      else anchor[insert.position](...nodes);
      placed.push({ change: change.id, insert, nodes, ...(insert.position === 'replace' && { hidden: anchor }) });
    }
  }
  const schedule = () => { if (!queued && active.length) { queued = true; requestAnimationFrame(place); } };
  // Single-page apps re-render: put the user's changes back.
  new MutationObserver(schedule).observe(document, { childList: true, subtree: true });
  return {
    update(changes: Change[]) { active = changes; if (document.documentElement) place(); },
    count: (selector: string) => { try { return document.querySelectorAll(selector).length; } catch { return -1; } },
  };
}
