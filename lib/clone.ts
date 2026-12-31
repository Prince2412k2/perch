// Copies what a page is made of into the workspace: rendered HTML, styles, scripts, original sources, images, fonts.
import { within } from './kv';
import type { Entry } from './files';

export type Sources = { url: string; html: string; css: string; assets: string[] };
type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

const maxFile = 8 << 20, maxTotal = 80 << 20, maxFiles = 600, maxSources = 3000;
const textual = /^text\/|json|javascript|ecmascript|xml|svg/i;
const textName = /\.(m?[jt]sx?|css|s[ac]ss|less|json|map|html?|svg|txt|md|vue|svelte|xml|webmanifest)$/i;
/** Machines on the user's own network are nobody's business unless the site itself is one. */
const local = /^(localhost|.*\.local|.*\.localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[)/i;

export function pathFor(address: string, origin: string, page = false) {
  const url = new URL(address);
  let path = url.pathname;
  try { path = decodeURIComponent(path); } catch { /* Keep it encoded. */ }
  path = path.replace(/[\u0000-\u001f\\]/g, '_').replace(/\.\.+/g, '_').replace(/\/{2,}/g, '/');
  if (path.endsWith('/')) path += 'index';
  const query = url.search ? `@${url.search.slice(1).replace(/[^\w.=-]+/g, '_').slice(0, 60)}` : '';
  if (query) { const dot = path.lastIndexOf('.'); path = dot > path.lastIndexOf('/') ? path.slice(0, dot) + query + path.slice(dot) : path + query; }
  if (page && !/\.html?$/i.test(path)) path += '.html';
  return `/site${url.origin === origin ? '' : `/_other/${url.host.replace(':', '_')}`}${path}`;
}

export function cssLinks(css: string, base: string) {
  const found: string[] = [];
  for (const match of css.matchAll(/url\(\s*(?:"([^"]+)"|'([^']+)'|([^'")\s]+))\s*\)|@import\s+["']([^"']+)["']/g)) {
    const link = match[1] ?? match[2] ?? match[3] ?? match[4]!;
    if (!/^(data|blob|about):|^#/.test(link)) try { found.push(new URL(link, base).href); } catch { /* Not an address. */ }
  }
  return found;
}
function htmlLinks(html: string, base: string) {
  const found: string[] = [];
  for (const [tag] of html.matchAll(/<(?:link|script|img)\b[^>]*>/gi)) {
    if (/^<link/i.test(tag) && !/rel=["']?[^"'>]*(stylesheet|icon|preload)/i.test(tag)) continue;
    const link = /\s(?:src|href)=(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i.exec(tag);
    if (link) try { found.push(new URL((link[1] ?? link[2] ?? link[3]!).replaceAll('&amp;', '&'), base).href); } catch { /* Not an address. */ }
  }
  return found;
}

/** Original files that a source map carries along. */
export function unpack(map: string): Entry[] {
  let parsed: { sources?: string[]; sourcesContent?: (string | null)[]; sections?: { map: object }[] };
  try { parsed = JSON.parse(map.replace(/^\)\]\}'[^\n]*\n/, '')); } catch { return []; }
  if (parsed?.sections) return parsed.sections.flatMap(section => unpack(JSON.stringify(section.map)));
  return (parsed?.sources ?? []).flatMap((source, i) => {
    const text = parsed.sourcesContent?.[i];
    if (!text || /node_modules|webpack\/(runtime|bootstrap)/.test(source)) return [];
    const path = source.replace(/^[\w-]+:\/\/\/?/, '').replace(/[?#].*$/, '').split('/').filter(part => part && !/^\.+$/.test(part)).join('/');
    return path ? [{ path: `/site/_sources/${path}`, text }] : [];
  });
}

export async function cloneSite(options: {
  page: Sources; pages?: string[]; fetch: Fetcher; signal: AbortSignal; progress?(text: string): void; patience?: number;
  /** Scripts and styles alone, a few at a time: for a copy made while nobody waits for it. */
  code?: boolean;
}): Promise<{ entries: Entry[]; skipped: string[]; sources: number }> {
  const { page, signal } = options;
  const { origin, hostname } = new URL(page.url);
  const main = pathFor(page.url, origin, true);
  const entries = new Map<string, Entry>(options.code ? [] : [[main, { path: main, text: page.html, type: 'text/html' }]]);
  const where: string[] = [options.code ? '(only the code of the site; clone_site also copies the page, pictures and fonts)' : `${main} <- ${page.url} (as rendered)`];
  if (page.css) entries.set('/site/_runtime.css', { path: '/site/_runtime.css', text: page.css });
  const skipped: string[] = [];
  const seen = new Set<string>();
  const queue: { url: string; rank: number; page?: boolean; map?: boolean; of?: string }[] = [];
  let total = page.html.length, sources = 0, done = 0;
  // A few slow servers must not hold up the rest.
  const deadline = Date.now() + (options.patience ?? 25000);
  const add = (address: string, extra: { page?: boolean; map?: boolean; of?: string } = {}) => {
    const url = address.replace(/#.*$/, '');
    if (!/^https?:/.test(url) || seen.has(url) || seen.size >= maxFiles) return;
    const host = new URL(url).hostname;
    if (local.test(host) && host !== hostname) return;
    seen.add(url);
    // Code first, then original sources, pictures and fonts last.
    const rank = extra.page || /\.(m?js|css)$/i.test(new URL(url).pathname) ? 0 : extra.map ? 1 : 2;
    const at = queue.findIndex(item => item.rank > rank);
    queue.splice(at < 0 ? queue.length : at, 0, { url, rank, ...extra });
  };
  for (const url of options.pages ?? []) if (new URL(url, page.url).origin === origin) add(new URL(url, page.url).href, { page: true });
  for (const url of page.assets) add(url);
  for (const url of cssLinks(page.css, page.url)) add(url);

  async function take(item: typeof queue[number]) {
    try {
      const same = new URL(item.url).origin === origin;
      const reply = await options.fetch(item.url, { credentials: same ? 'include' : 'omit', cache: item.page ? 'default' : 'force-cache', referrerPolicy: 'no-referrer',
        signal: AbortSignal.any([signal, AbortSignal.timeout(Math.max(1, Math.min(20000, deadline - Date.now())))]) });
      if (!reply.ok) throw new Error(String(reply.status));
      if (Number(reply.headers.get('content-length')) > maxFile * (item.map ? 4 : 1) || total > maxTotal) throw new Error('too big');
      const bytes = new Uint8Array(await reply.arrayBuffer());
      const type = reply.headers.get('content-type') ?? '';
      if (item.map) {
        const files = unpack(new TextDecoder().decode(bytes)).slice(0, maxSources - sources);
        for (const file of files) { entries.set(file.path, file); total += file.text!.length; }
        sources += files.length;
        const code = item.of && entries.get(item.of);
        if (code && files.length) code.mapped = true;
        return;
      }
      if (bytes.length > maxFile) throw new Error('too big');
      if (options.code && !/script|css/.test(type)) return;
      total += bytes.length;
      const path = pathFor(item.url, origin, item.page);
      if (!textual.test(type) && !textName.test(new URL(item.url).pathname)) entries.set(path, { path, bytes, type });
      else {
        const text = new TextDecoder().decode(bytes);
        entries.set(path, { path, text, type });
        if (item.page) for (const url of htmlLinks(text, item.url)) add(url);
        const css = /css/.test(type) || /\.css$/i.test(new URL(item.url).pathname);
        if (css && !options.code) for (const url of cssLinks(text, item.url)) add(url);
        const map = css || /script/.test(type) || /\.m?js$/i.test(new URL(item.url).pathname) ? /[#@]\s*sourceMappingURL=([^\s*'"]+)\s*(?:\*\/)?\s*$/.exec(text.slice(-20000))?.[1] : undefined;
        if (map?.startsWith('data:')) {
          const file = await (await fetch(map)).text().catch(() => '');
          for (const source of unpack(file)) { entries.set(source.path, source); sources++; entries.get(path)!.mapped = true; }
        } else if (map) add(new URL(map, item.url).href, { map: true, of: path });
      }
      where.push(`${path} <- ${item.url}`);
    } catch (error) {
      signal.throwIfAborted();
      // Most sites do not publish their maps.
      if (!item.map) skipped.push(`${item.url} (${(error as Error).message.slice(0, 60)})`);
    } finally { if (++done % 10 === 0) options.progress?.(`Copying the site… ${done} files`); }
  }
  // Files name further files, so workers wait while others may still add some.
  let working = 0;
  await Promise.all(Array.from({ length: options.code ? 6 : 24 }, async () => {
    while (queue.length || working) {
      signal.throwIfAborted();
      if (Date.now() > deadline) { for (const item of queue.splice(0)) if (!item.map) skipped.push(`${item.url} (no time left)`); }
      const next = queue.shift();
      if (!next) { await new Promise(resolve => setTimeout(resolve, 20)); continue; }
      working++;
      await within(21000, take(next), () => undefined).finally(() => { working--; });
    }
  }));
  entries.set('/site/_index.txt', { path: '/site/_index.txt', text: [`Copied ${new Date().toISOString()}`, ...where].join('\n') });
  return { entries: [...entries.values()], skipped, sources };
}
