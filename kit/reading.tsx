import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { GraphLink, GraphNode } from './graph';
import { markdownOf } from './reader';

export type PageLink = { url: string; title: string; /** How often the page links there. */ count: number };
export type Page = { url: string; title: string; markdown: string; links: PageLink[] };
export type ReadOptions = { /** Selector of the content, when the page has no plain main part. */ root?: string; /** Selectors of what to leave out: menus, edit links, boxes. */ drop?: string[]; /** Keep pictures. */ images?: boolean };

const linkPattern = /(!?)\[((?:[^[\]]|\[[^[\]]*\])*)\]\(([^()\s]*(?:\([^()\s]*\)[^()\s]*)*)\)/g;
const plain = (url: string, base = location.href) => { const at = new URL(url, base); at.hash = ''; return at.href; };
const words = (text: string) => text.replace(linkPattern, '$2').replace(/[*`]|!\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim();
const kept = new Map<string, Promise<Page>>();

/** Any page of this site as clean Markdown with its links: the open one, or one fetched by address without leaving. Each is fetched once. */
export async function readPage(url: string = location.href, { root, drop = [], images }: ReadOptions = {}): Promise<Page> {
  const address = plain(url), here = address === plain(location.href);
  const read = async (): Promise<Page> => {
    if (new URL(address).origin !== location.origin) throw new Error('Only pages of this site can be read.');
    const reply = await fetch(address, { credentials: 'same-origin' });
    if (!reply.ok) throw new Error(`The page answered ${reply.status}.`);
    if (!/html/.test(reply.headers.get('content-type') ?? 'html')) throw new Error('This is a file, not a page.');
    return convert(new DOMParser().parseFromString(await reply.text(), 'text/html'), reply.url || address);
  };
  const convert = (doc: Document, at: string): Page => {
    // Relative links of a fetched page start from its own address.
    if (!doc.querySelector('base')) doc.head.prepend(Object.assign(doc.createElement('base'), { href: at }));
    for (const selector of ['nav', 'footer', '[role=navigation]', '[data-anybot-ui]', ...drop]) try { doc.querySelectorAll(selector).forEach(el => el.remove()); } catch { /* Not a selector. */ }
    const shown = (el: Element) => !el.hasAttribute('hidden') && el.getAttribute('aria-hidden') !== 'true' && !/display:\s*none/.test(el.getAttribute('style') ?? '');
    const heading = doc.querySelector('main h1, article h1, h1')?.textContent?.replace(/\s+/g, ' ').trim();
    const title = heading || doc.title;
    const markdown = markdownOf(doc, shown, { root: root ? doc.querySelector(root) : undefined, images }).replace(/\]\((\/[^)\s]*)/g, (_, path) => `](${new URL(path, at).href}`);
    const links = new Map<string, PageLink>();
    for (const [, picture, label, target] of markdown.matchAll(linkPattern)) {
      const name = words(label!);
      if (picture || !name || !/^https?:/.test(target!)) continue;
      const to = plain(target!), old = links.get(to);
      if (to !== plain(at)) links.set(to, old ? { ...old, count: old.count + 1 } : { url: to, title: name, count: 1 });
    }
    return { url: plain(at), title, markdown, links: [...links.values()] };
  };
  if (here) return convert(document.cloneNode(true) as Document, address);
  const key = JSON.stringify([address, root, drop, images]);
  if (!kept.has(key)) kept.set(key, read().catch(error => { kept.delete(key); throw error; }));
  return kept.get(key)!;
}

/** Renders Markdown. `onLink` gets the address of a pressed link instead of the browser. */
export function Markdown({ text, onLink }: { text: string; onLink?(url: string): void }) {
  const inline = (source: string): ReactNode[] => {
    const parts: ReactNode[] = [];
    let last = 0;
    for (const found of source.matchAll(new RegExp(`${linkPattern.source}|\\*\\*(.+?)\\*\\*|\`([^\`]+)\`|!\\[([^\\]]*)\\]`, 'g'))) {
      const [all, picture, label, url, bold, code, alt] = found, key = found.index;
      parts.push(source.slice(last, key));
      last = key + all.length;
      if (bold !== undefined) parts.push(<strong key={key}>{inline(bold)}</strong>);
      else if (code !== undefined) parts.push(<code key={key}>{code}</code>);
      else if (alt !== undefined) parts.push(<em key={key}>{alt}</em>);
      else if (picture) parts.push(<img key={key} src={url} alt={label} loading="lazy"/>);
      else parts.push(/^(https?:|mailto:|\/)/.test(url!) ? <a key={key} href={url} onClick={event => { if (!onLink || event.metaKey || event.ctrlKey || event.shiftKey || !/^(https?:|\/)/.test(url!)) return; event.preventDefault(); onLink(new URL(url!, location.href).href); }}>{inline(label!)}</a> : <Fragment key={key}>{inline(label!)}</Fragment>);
    }
    return [...parts, source.slice(last)];
  };
  const lines = (source: string) => source.split('\n').flatMap((line, i) => [...(i ? [<br key={`b${i}`}/>] : []), <Fragment key={i}>{inline(line)}</Fragment>]);
  const row = (line: string) => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(cell => cell.replace(/\\\|/g, '|').trim());
  const blocks = (source: string): ReactNode[] => {
    const rows = source.split('\n'), made: ReactNode[] = [];
    for (let i = 0; i < rows.length;) {
      const line = rows[i]!, key = i;
      const take = (test: (line: string) => boolean) => { const from = i; do i++; while (i < rows.length && test(rows[i]!)); return rows.slice(from, i); };
      const heading = /^(#{1,6})\s+(.*)/.exec(line), item = /^(\s*)([-*]|\d+\.)\s+/.exec(line);
      if (!line.trim()) i++;
      else if (heading) { const Tag = `h${heading[1]!.length}` as 'h1'; made.push(<Tag key={key}>{inline(heading[2]!)}</Tag>); i++; }
      else if (/^```/.test(line)) { const code = take(next => !/^```/.test(next)); i++; made.push(<pre key={key}>{code.slice(1).join('\n')}</pre>); }
      else if (/^(-{3,}|\*{3,})$/.test(line.trim())) { made.push(<hr key={key}/>); i++; }
      else if (/^>/.test(line)) made.push(<blockquote key={key}>{blocks(take(next => /^>/.test(next)).map(next => next.replace(/^>\s?/, '')).join('\n'))}</blockquote>);
      else if (/^\|/.test(line)) {
        const table = take(next => /^\|/.test(next)), ruled = /^[|\s:-]+$/.test(table[1] ?? '');
        made.push(<div className="k-table" key={key}><table>{ruled && <thead><tr>{row(table[0]!).map((cell, n) => <th key={n}>{inline(cell)}</th>)}</tr></thead>}
          <tbody>{table.slice(ruled ? 2 : 0).map((cells, n) => <tr key={n}>{row(cells).map((cell, at) => <td key={at}>{inline(cell)}</td>)}</tr>)}</tbody></table></div>);
      } else if (item) {
        const depth = item[1]!.length, starts = (next: string) => { const found = /^(\s*)([-*]|\d+\.)\s+/.exec(next); return !!found && found[1]!.length <= depth; };
        const all = take(next => /^\s*([-*]|\d+\.)\s+/.test(next) || /^\s{2,}\S/.test(next)), entries: string[][] = [];
        for (const next of all) if (starts(next)) entries.push([next.replace(/^\s*([-*]|\d+\.)\s+/, '')]); else entries.at(-1)?.push(next.slice(depth + 2));
        const List = /\d/.test(item[2]!) ? 'ol' : 'ul';
        made.push(<List key={key}>{entries.map((entry, n) => <li key={n}>{inline(entry[0]!)}{entry.length > 1 && blocks(entry.slice(1).join('\n'))}</li>)}</List>);
      } else made.push(<p key={key}>{lines(take(next => !!next.trim() && !/^(#{1,6}\s|```|>|\||\s*([-*]|\d+\.)\s)/.test(next)).join('\n'))}</p>);
    }
    return made;
  };
  return <div className="k-md">{blocks(text)}</div>;
}

export type Trail = { page?: Page; loading: boolean; error: string; /** Follows a link. Other sites open as usual. */ open(url: string): void; back?(): void; nodes: GraphNode[]; links: GraphLink[]; /** For Graph's `selected`. */ at: string };
/** Following links from page to page. Every page that was opened adds its links to `nodes` and `links`, ready for Graph. */
export function useTrail({ start = location.href, perPage = 60, ...options }: { start?: string; /** The most links a page adds to the graph; the text keeps all. */ perPage?: number } & ReadOptions = {}): Trail {
  const [path, setPath] = useState<string[]>(() => [plain(start)]), [pages, setPages] = useState<Page[]>([]), [error, setError] = useState('');
  const how = useRef(options);
  const at = path.at(-1)!, page = pages.find(item => item.url === at);
  useEffect(() => {
    let gone = false;
    setError('');
    if (!pages.some(item => item.url === at)) readPage(at, how.current).then(
      // An address may lead to another one.
      made => { if (!gone) setPages(old => old.some(item => item.url === at) ? old : [...old, { ...made, url: at }]); }, failed => { if (!gone) setError((failed as Error).message); });
    return () => { gone = true; };
  }, [at]);
  const open = useCallback((url: string) => { const next = plain(url); if (new URL(next).origin !== location.origin) location.assign(url); else setPath(old => old.at(-1) === next ? old : [...old, next]); }, []);
  const nodes = new Map<string, GraphNode>(), links: GraphLink[] = [];
  for (const item of pages) nodes.set(item.url, { id: item.url, label: item.title, weight: 5, kind: 'open' });
  for (const item of pages) {
    const own = item.links.filter(link => new URL(link.url).origin === location.origin), first = own.filter(link => nodes.get(link.url)?.kind === 'open');
    for (const link of new Set([...first, ...own.slice(0, perPage)])) {
      if (!nodes.has(link.url)) nodes.set(link.url, { id: link.url, label: link.title });
      links.push({ source: item.url, target: link.url, weight: link.count });
    }
  }
  return { page, loading: !page && !error, error, open, ...(path.length > 1 && { back: () => setPath(old => old.slice(0, -1)) }), nodes: [...nodes.values()], links, at };
}
