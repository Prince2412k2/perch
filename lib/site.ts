// Lasting changes the user makes to a site, re-applied on every visit. This file does the CSS and sanitized HTML; mods.ts runs the code.
export type Insert = { selector: string; position: 'before' | 'after' | 'prepend' | 'append' | 'replace'; html: string };
/** A function the page gets as `anybot.<name>(args)` and the agent as a tool. */
export type SiteFunction = { name: string; description: string; params: Record<string, string>; code: string; writes?: boolean };
export type Change = { id: string; name: string; css: string; inserts: Insert[]; path: string; on: boolean; at: number; js?: string; functions?: SiteFunction[];
  /** Compiled code is large, so it is stored apart, under `buildKey`. */
  build?: { libraries: { name: string; version: string }[]; bytes: number };
  /** Set on all changes of a site while the user looks at the original. */
  paused?: boolean };
export const live = (change: Change) => change.on && !change.paused;
export const paused = (changes: Change[]) => changes.some(change => change.paused);
/** Shows the original site, or the changed one again. */
export const togglePaused = (changes: Change[]) => { const off = !paused(changes); return changes.map(({ paused: _, ...change }) => off ? { ...change, paused: true } : change); };
export const slug = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'mod';

export type StoredBuild = { js: string; sources: { path: string; text: string }[] };
export const buildKey = (id: string) => `build:${id}`;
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
      const link = /^(href|src)$/i.test(name) && !/^(https?:|\/(?!\/)|#|data:image\/(png|jpeg|gif|webp);)/i.test(value.trim());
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
  let queued = false;

  function place() {
    queued = false;
    const now = active.filter(change => covers(change, location.pathname));
    const css = now.map(change => change.css).filter(Boolean).join('\n');
    if (style.textContent !== css) style.textContent = css;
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
