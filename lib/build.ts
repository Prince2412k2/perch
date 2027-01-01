// Compiles React, TypeScript and npm libraries into one script, inside the extension.
// Library code is downloaded once, at an exact version, and kept in the workspace under /libs.
import { build as esbuild, initialize, type Loader, type OnResolveArgs, type Plugin } from 'esbuild-wasm';
import { tidy, type Entry } from './files';

export type Library = { name: string; version: string };
export type Built = { js: string; css: string; libraries: Library[] };
export type Builder = (input: {
  /** The change's folder, e.g. /mods/reader. */
  folder: string; entry: string; signal: AbortSignal;
  read(path: string): Promise<Entry | undefined>; write(entries: Entry[]): Promise<void>;
  /** Asks before anything is downloaded. Throws when the user declines. */
  allow(libraries: string[]): Promise<void>; progress(text: string): void;
}) => Promise<Built>;

const server = 'https://esm.sh';
const packageName = /^(?:@[a-z\d][\w.-]*\/)?[a-z\d][\w.-]*$/i;
const maxTotal = 30 << 20, maxFiles = 1500;

/** The file a mod is compiled from, when it needs compiling at all. */
export function entryOf(files: Entry[], folder: string) {
  const found = ['main.tsx', 'main.jsx', 'main.ts'].map(name => `${folder}/${name}`).find(path => files.some(file => file.path === path));
  if (found) return found;
  const plain = files.find(file => file.path === `${folder}/main.js`);
  return plain?.text && /^\s*(import\s*[\w{*"']|export\s)/m.test(plain.text) ? plain.path : undefined;
}
export function splitImport(specifier: string) {
  const parts = specifier.split('/');
  const name = parts.splice(0, specifier.startsWith('@') ? 2 : 1).join('/');
  return { name, inner: parts.length ? `/${parts.join('/')}` : '' };
}
/** Everything that shares a library must get the same copy of it: two Reacts on one page break each other. */
export function pin(address: string, versions: Record<string, string>) {
  const url = new URL(address);
  if (url.origin !== server) return address;
  url.pathname = url.pathname.replace(/^\/(\*?)((?:@[^/@]+\/)?[^/@]+)@([^/]+)/, (all, star, name, version) => versions[name] && versions[name] !== version ? `/${star}${name}@${versions[name]}` : all);
  return url.href;
}
const libraryPath = (url: string) => {
  const path = `/libs/${url.replace(/^https?:\/\//, '').replace(/[^\w@.\/=-]+/g, '_')}`;
  if (path.length < 200) return path;
  let hash = 0;
  for (const char of url) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return `${path.slice(0, 180)}~${hash.toString(36)}`;
};
const loaders: [RegExp, Loader][] = [[/css/, 'css'], [/json/, 'json'], [/font|image|octet-stream/, 'dataurl']];

export function builder(wasm: () => Promise<WebAssembly.Module>, get: (url: string, init: RequestInit) => Promise<Response>): Builder {
  let ready: Promise<void> | undefined;
  const start = () => ready ??= wasm().then(wasmModule => initialize({ wasmModule, worker: false })).catch(error => { ready = undefined; throw error; });
  return async ({ folder, entry, signal, read, write, allow, progress }) => {
    progress('Compiling…');
    await start();
    const manifestPath = `${folder}/package.json`;
    let manifest: { dependencies?: Record<string, string> };
    try { manifest = JSON.parse((await read(manifestPath))?.text || '{}'); } catch { throw new Error(`${manifestPath} is not valid JSON.`); }
    const wanted = manifest.dependencies ??= {};
    const versions: Record<string, string> = {};
    const fresh: Entry[] = [];
    const memory = new Map<string, Promise<Entry>>();
    let total = 0;

    async function download(url: string): Promise<Entry> {
      const path = libraryPath(url);
      const kept = await read(path);
      if (kept?.from) return kept;
      if (memory.size > maxFiles || total > maxTotal) throw new Error('These libraries are too large to put into a page.');
      let reply: Response | undefined;
      for (let tries = 0; ; tries++) {
        signal.throwIfAborted();
        try {
          reply = await get(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.any([signal, AbortSignal.timeout(25000)]) });
          if (reply.ok || reply.status < 500 || tries) break;
        } catch (error) { signal.throwIfAborted(); if (tries) throw new Error(`Could not download ${url}: ${(error as Error).message}`); }
      }
      if (!reply?.ok) throw new Error(`Could not download ${url}: ${reply?.status === 404 ? 'it does not exist. Check the name and version.' : `the server answered ${reply?.status}.`}`);
      const from = reply.url || url;
      if (new URL(from).origin !== server) throw new Error(`${url} led to another server.`);
      const type = reply.headers.get('content-type') ?? '';
      const bytes = new Uint8Array(await reply.arrayBuffer());
      total += bytes.length;
      const entry: Entry = /text|javascript|json|css|svg/.test(type) ? { path, text: new TextDecoder().decode(bytes), type, from } : { path, bytes, type, from };
      fresh.push(entry);
      if (fresh.length % 5 === 0) progress(`Downloading libraries… ${fresh.length} files`);
      return entry;
    }
    const load = (url: string) => { let found = memory.get(url); if (!found) memory.set(url, found = download(url)); return found; };

    // Libraries are found first, so that the user is asked once for all of them.
    const names = new Set<string>();
    const locals = (from: string, specifier: string) => tidy(`${from.slice(0, from.lastIndexOf('/'))}/${specifier}`);
    async function local(path: string) {
      if (path !== folder && !path.startsWith(`${folder}/`) && !path.startsWith('/kit/') && !path.startsWith('/design/')) throw new Error(`${path} is outside ${folder}.`);
      for (const end of ['', '.tsx', '.ts', '.jsx', '.js', '.css', '.json', '/index.tsx', '/index.ts', '/index.jsx', '/index.js']) if ((await read(path + end))?.text !== undefined) return path + end;
      throw new Error(`There is no file ${path}.`);
    }
    const plugin = (scan: boolean): Plugin => ({ name: 'anybot', setup(on) {
      on.onResolve({ filter: /.*/ }, async args => {
        // "./app.css?inline" is the text of the file instead of a style for the page.
        if (args.path.endsWith('?inline')) return { ...await find({ ...args, path: args.path.slice(0, -7) }), suffix: '?inline' };
        return find(args);
      });
      const find = async (args: Pick<OnResolveArgs, 'path' | 'kind' | 'namespace' | 'importer'>) => {
        if (args.path === '@anybot/kit') return { path: '/kit/index.tsx', namespace: 'mod' };
        if (args.kind === 'entry-point') return { path: args.path, namespace: 'mod' };
        // Nothing to load: the page already has these, or they are plain data.
        if (/^(data|blob):|^#/.test(args.path) || args.kind === 'url-token' && /^\/files\//.test(args.path)) return { path: args.path, external: true };
        if (args.namespace === 'mod' && /^\.{0,2}\//.test(args.path)) return { path: await local(args.path.startsWith('/') ? tidy(args.path) : locals(args.importer, args.path)), namespace: 'mod' };
        if (args.namespace === 'lib' && /^(\.{0,2}\/|https?:)/.test(args.path)) {
          const url = new URL(args.path, args.importer);
          if (url.origin !== server) return { path: args.path, external: true };
          return { path: pin(url.href, versions), namespace: 'lib' };
        }
        const { name, inner } = splitImport(args.path);
        if (/^https?:/.test(args.path) || !packageName.test(name)) throw new Error(`Cannot import "${args.path}". Use an npm package name or a file in ${folder}.`);
        if (scan) { names.add(name); return { path: args.path, external: true }; }
        return { path: `${server}/${name}${versions[name] ? `@${versions[name]}` : ''}${inner}?target=es2022`, namespace: 'lib' };
      };
      on.onLoad({ filter: /.*/, namespace: 'mod' }, async args => {
        const kind = /\.(\w+)$/.exec(args.path)?.[1] ?? 'js';
        return { contents: (await read(args.path))?.text ?? '', loader: (args.suffix === '?inline' ? 'text' : kind === 'js' ? 'jsx' : kind === 'svg' ? 'text' : /^(tsx|ts|jsx|css|json)$/.test(kind) ? kind : 'text') as Loader };
      });
      on.onLoad({ filter: /.*/, namespace: 'lib' }, async args => {
        const found = await load(args.path);
        const loader = args.suffix === '?inline' ? 'text' : loaders.find(([type]) => type.test(found.type ?? ''))?.[1] ?? 'js';
        return { contents: found.text ?? found.bytes!, loader };
      });
    } });
    const run = async (scan: boolean) => {
      try {
        return await esbuild({ entryPoints: [entry], bundle: true, write: false, outdir: '/out', format: 'iife', globalName: '__anybot', platform: 'browser', target: 'es2022', jsx: 'automatic',
          minify: !scan, legalComments: 'none', logLevel: 'silent', define: { 'process.env.NODE_ENV': '"production"', global: 'globalThis' }, plugins: [plugin(scan)] });
      } catch (error) {
        signal.throwIfAborted();
        const problems = (error as { errors?: { text: string; location?: { file: string; line: number; column: number; lineText: string } | null }[] }).errors;
        if (!problems?.length) throw error;
        throw new Error(problems.slice(0, 8).map(({ text, location }) => `${location ? `${location.file.replace(/^(mod|lib):/, '')}:${location.line}:${location.column}: ` : ''}${text.replace(/ \[plugin.*$/, '')}${location ? `\n    ${location.lineText.trim().slice(0, 160)}` : ''}`).join('\n'));
      }
    };
    await run(true);
    const chosen = [...names].sort();
    for (const name of chosen) {
      // These two only work together at one version.
      const version = wanted[name] ?? (name === 'react-dom' ? wanted.react : undefined) ?? 'latest';
      if (!/^[\w.^~*-]+$/.test(version)) throw new Error(`"${version}" is not a usable version of ${name}.`);
      versions[name] = version;
    }
    const exact = /^\d+\.\d+\.\d+[\w.+-]*$/;
    const missing: string[] = [];
    for (const name of chosen) if (!exact.test(versions[name]!) || !(await read(`/libs/_approved/${name}@${versions[name]}`))) missing.push(name);
    if (missing.length) {
      await allow(missing.map(name => versions[name] === 'latest' ? name : `${name}@${versions[name]}`));
      progress('Finding library versions…');
      for (const name of missing) {
        if (exact.test(versions[name]!)) continue;
        const asked = name === 'react-dom' && versions.react && !wanted['react-dom'] ? versions.react : versions[name]!;
        const text = (await load(`${server}/${name}@${asked}?target=es2022`)).text ?? '';
        const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const found = new RegExp(`${escaped}@(\\d+\\.\\d+\\.\\d+[\\w.+-]*)`).exec(text)?.[1];
        if (!found) throw new Error(`Could not find out which version of ${name} to use. Set it in ${manifestPath}.`);
        versions[name] = found;
      }
      // A later "latest" must not change what already works.
      fresh.length = 0;
      memory.clear();
    }
    progress('Compiling…');
    const result = await run(false);
    signal.throwIfAborted();
    for (const name of chosen) wanted[name] = versions[name]!;
    await write([...fresh, ...missing.map(name => ({ path: `/libs/_approved/${name}@${versions[name]}`, text: '' })),
      ...(chosen.length ? [{ path: manifestPath, text: JSON.stringify(manifest, null, 2) }] : [])]);
    const out = (end: string) => result.outputFiles?.find(file => file.path.endsWith(end))?.text ?? '';
    return { js: out('.js'), css: out('.css'), libraries: chosen.map(name => ({ name, version: versions[name]! })) };
  };
}
