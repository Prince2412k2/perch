// Turns bundled site code into files one can read, with a Rust parser. It only takes text apart; nothing of it is run.
import type { Entry, Workspace } from './files';

export type Piece = { path: string; text: string; note: string };
type Exports = { memory: WebAssembly.Memory; room(size: number): number; take_apart(at: number, size: number): number };

/** Each script gets an instance of its own: its memory is freed afterwards, and code that breaks the parser breaks only that. */
export function unpacker(load: () => Promise<WebAssembly.Module>) {
  let module: Promise<WebAssembly.Module> | undefined;
  return async (code: string): Promise<Piece[]> => {
    module ??= load().catch(error => { module = undefined; throw error; });
    const { memory, room, take_apart } = (await WebAssembly.instantiate(await module)).exports as unknown as Exports;
    const bytes = new TextEncoder().encode(code), at = room(bytes.length);
    new Uint8Array(memory.buffer).set(bytes, at);
    const start = take_apart(at, bytes.length) >>> 0, view = new DataView(memory.buffer), end = start + 4 + view.getUint32(start, true);
    const decoder = new TextDecoder(), found: Piece[] = [];
    let place = start + 4;
    const field = () => { const size = view.getUint32(place, true), text = decoder.decode(new Uint8Array(memory.buffer, place + 4, size)); place += 4 + size; return text; };
    while (place < end) found.push({ path: field(), text: field(), note: field() });
    return found;
  };
}
export type Unpack = ReturnType<typeof unpacker>;

const most = 12 << 20;
/** Whether a file is code that was squeezed into few lines. */
export const squeezed = (text: string) => text.length > 8000 && text.length / (text.split('\n').length) > 200;

/** Takes the bundles in a site's copy apart, once for each copy. Says in a line what there is now, or nothing. */
export async function unpackCopy(files: Workspace, origin: string, unpack: Unpack, options: { signal?: AbortSignal; patience?: number } = {}): Promise<string> {
  const stats = await files.stats(origin);
  if (!stats.count || stats.unpacked) return '';
  const scripts = (await files.below(origin, '/site')).filter(file => file.text !== undefined && !file.mapped && /\.m?js$|javascript/.test(`${file.path} ${file.type ?? ''}`)
    && !/^\/site\/(_sources|_modules|_replies)\//.test(file.path) && squeezed(file.text)).sort((a, b) => b.text!.length - a.text!.length);
  const deadline = Date.now() + (options.patience ?? 6000), made: Entry[] = [], index: string[] = [], left: string[] = [];
  let total = 0;
  for (const script of scripts) {
    options.signal?.throwIfAborted();
    if (total + script.text!.length > most || Date.now() > deadline) { left.push(script.path); continue; }
    total += script.text!.length;
    const pieces = await unpack(script.text!).catch(() => []);
    if (!pieces.length) { left.push(script.path); continue; }
    const folder = `/site/_modules${script.path.slice('/site'.length).replace(/\.m?js$/, '')}`, used = new Set<string>();
    index.push(`# ${script.path}`);
    for (const piece of pieces) {
      let path = `${folder}/${piece.path}`;
      for (let i = 2; used.has(path); i++) path = `${folder}/${piece.path.replace(/\.js$/, `-${i}.js`)}`;
      used.add(path);
      made.push({ path, text: piece.text });
      index.push(`${path} (${piece.text.split('\n').length} lines)${piece.note ? ` ${piece.note}` : ''}`);
    }
    // The browser gets a moment between two of them.
    await new Promise(done => setTimeout(done, 0));
  }
  options.signal?.throwIfAborted();
  if (made.length) await files.write(origin, [...made, { path: '/site/_modules/_index.txt', text: [...index, ...left.map(path => `(not taken apart: ${path})`)].join('\n') }]);
  await files.mark(origin, { unpacked: true });
  return made.length ? `The bundled code was taken apart into ${made.length} readable files under /site/_modules. /site/_modules/_index.txt lists each with what it exports, names and calls: grep there first.` : '';
}
