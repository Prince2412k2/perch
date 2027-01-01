// Version history of the changes made to a site, as a tree: going back and changing something starts a branch.
// Everything one task saves is one version, however many steps it took.
// It covers what is applied to pages. What was sent to a site's servers cannot be taken back from here.
import { uid, type Store } from './kv';
import { assetsOf, type Asset, type Change, type StoredBuild } from './site';

export type Version = { id: string; parent?: string; at: number; label: string; changes: Change[];
  /** What changed in it, where the label is what the user asked for. */
  what?: string;
  /** The task that made it, and the page it was made on. */
  task?: string; page?: string };
/** Who saves, for what and where. */
export type About = { task?: string; label?: string; page?: string; at?: number };
export type History = { head?: string; versions: Version[] };
/** One row of the graph, newest first. `lines` are the strokes crossing this row. */
export type Row = { id: string; parent?: string; at: number; label: string; what?: string; page?: string; current: boolean; lane: number; lines: { from: number; to: number; part: 'below' | 'through' | 'above' }[] };

const keep = 60;
const historyKey = (origin: string) => `history:${origin}`;
/** `at` moves with every save, so a compiled script is stored once however many versions share it. */
const buildKey = (change: Change) => `version-build:${change.id}:${change.at}`;
/** What makes two states the same: hiding everything for a look at the original is not a new version. */
const shape = (changes: Change[]) => JSON.stringify(changes.map(({ at: _, paused: __, ground: ___, ...change }) => change).sort((a, b) => a.id.localeCompare(b.id)));

export function describe(before: Change[], after: Change[]): string {
  const old = new Map(before.map(change => [change.id, change])), now = new Map(after.map(change => [change.id, change]));
  const said = [
    ...after.filter(change => !old.has(change.id)).map(change => `Added ${change.name}`),
    ...before.filter(change => !now.has(change.id)).map(change => `Removed ${change.name}`),
    ...after.flatMap(change => {
      const was = old.get(change.id);
      if (!was || shape([was]) === shape([change])) return [];
      return was.on !== change.on ? [`Turned ${change.on ? 'on' : 'off'} ${change.name}`] : [`Edited ${change.name}`];
    }),
  ];
  return said.join(', ') || 'Changed the site';
}

export function commit(history: History, changes: Change[], { task, label, page, at = Date.now() }: About = {}): History {
  const head = history.versions.find(version => version.id === history.head);
  if (head && shape(head.changes) === shape(changes)) return history;
  if (head && task && head.task === task) {
    // The same task goes on: it stays one version. Once nothing is left of what it did, there is none.
    const before = history.versions.find(version => version.id === head.parent);
    if (before && shape(before.changes) === shape(changes)) return { head: before.id, versions: history.versions.filter(version => version !== head) };
    const next: Version = { ...head, at, changes, what: describe(before?.changes ?? [], changes), ...(page && { page }) };
    return { head: head.id, versions: history.versions.map(version => version === head ? next : version) };
  }
  const what = describe(head?.changes ?? [], changes);
  const version: Version = { id: uid(), parent: head?.id, at, label: label || what, changes, ...(label && { what }), ...(task && { task }), ...(page && { page }) };
  let versions = [...history.versions, version];
  // The oldest go first, but never the site as it was; whatever grew from one now grows from what was before it.
  while (versions.length > keep) {
    const gone = versions.find((item, i) => i > 0 && item.id !== version.id)!;
    versions = versions.filter(item => item !== gone).map(item => item.parent === gone.id ? { ...item, parent: gone.parent } : item);
  }
  return { head: version.id, versions };
}

export function graph(history: History): Row[] {
  const lanes = new Map<string, number>(), continued = new Set<string>();
  let used = 0;
  for (const version of history.versions) {
    const parent = version.parent && lanes.has(version.parent) ? version.parent : undefined;
    const lane = parent && !continued.has(parent) ? lanes.get(parent)! : used++;
    if (parent) continued.add(parent);
    lanes.set(version.id, lane);
  }
  const rows: Row[] = [...history.versions].reverse().map(version => ({ id: version.id, ...(version.parent && { parent: version.parent }), at: version.at, label: version.label, ...(version.what && { what: version.what }), ...(version.page && { page: version.page }), current: version.id === history.head, lane: lanes.get(version.id)!, lines: [] }));
  const index = new Map(rows.map((row, i) => [row.id, i]));
  for (const version of history.versions) {
    const from = index.get(version.id)!, to = version.parent ? index.get(version.parent) : undefined;
    if (to === undefined) continue;
    const lane = lanes.get(version.id)!, end = lanes.get(version.parent!)!;
    rows[from]!.lines.push({ from: lane, to: lane, part: 'below' });
    for (let i = from + 1; i < to; i++) rows[i]!.lines.push({ from: lane, to: lane, part: 'through' });
    rows[to]!.lines.push({ from: lane, to: end, part: 'above' });
  }
  return rows;
}

/** The page a version is about: where it was made, or what it is limited to. */
export function pageOf(history: History, id: string): string | undefined {
  const version = history.versions.find(item => item.id === id);
  if (!version || version.page) return version?.page;
  const before = new Map(history.versions.find(item => item.id === version.parent)?.changes.map(change => [change.id, shape([change])]));
  const path = version.changes.find(change => before.get(change.id) !== shape([change]))?.path.replace(/\*+$/, '');
  return path && path !== '/' ? path : undefined;
}
const asked = (history: History) => new Set(history.versions.flatMap(version => version.changes.flatMap(change => change.build ? [buildKey(change)] : [])));

type Sites = { get(origin: string): Promise<Change[]>; set(origin: string, changes: Change[]): Promise<void>;
  builds?: { get(id: string): Promise<StoredBuild | undefined>; set(id: string, build: StoredBuild | undefined): Promise<void> };
  assets?: { get(id: string): Promise<Asset | undefined>; set(id: string, asset: Asset | undefined): Promise<void> } };

/** Wraps the store of site changes so that every save is remembered and can be gone back to. */
export function versioned<T extends Sites>(sites: T, store: Store) {
  const load = async (origin: string): Promise<History> => await store.get<History>(historyKey(origin)) ?? { versions: [] };
  const keepBuilds = async (changes: Change[]) => {
    for (const change of changes) {
      if (!change.build || await store.get(buildKey(change))) continue;
      const build = await sites.builds?.get(change.id);
      if (build) await store.set(buildKey(change), build);
    }
  };
  // One after the other: two saves at once must not lose a version.
  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = <R>(work: () => Promise<R>): Promise<R> => { const next = queue.then(work, work); queue = next.catch(() => {}); return next; };
  return {
    ...sites,
    set: (origin: string, changes: Change[], about?: About) => inTurn(async () => {
      let history = await load(origin);
      // The first time, what was there already is the starting point.
      if (!history.versions.length) {
        const before = await sites.get(origin);
        await keepBuilds(before);
        history = commit(history, before);
        history.versions[0]!.label = before.length ? 'Before the history began' : 'Original site';
      }
      await sites.set(origin, changes);
      await keepBuilds(changes);
      const next = commit(history, changes, about);
      await store.set(historyKey(origin), next);
      // What no version needs any more takes no room.
      const builds = asked(next), assets = new Set(assetsOf(next.versions.flatMap(version => version.changes)));
      for (const key of asked(history)) if (!builds.has(key)) await store.set(key, undefined);
      for (const id of assetsOf(history.versions.flatMap(version => version.changes))) if (!assets.has(id)) await sites.assets?.set(id, undefined);
    }),
    rows: async (origin: string) => graph(await load(origin)),
    /** Puts the site back as it was in that version. Returns the names of the changes that differ, and the page it is about. */
    restore: (origin: string, id: string) => inTurn(async () => {
      const history = await load(origin), target = history.versions.find(version => version.id === id);
      if (!target) return { names: [] };
      const page = pageOf(history, id);
      if (history.head === id) return { names: [], page };
      const now = await sites.get(origin);
      for (const change of target.changes) if (change.build) await sites.builds?.set(change.id, await store.get<StoredBuild>(buildKey(change)));
      await sites.set(origin, target.changes);
      await store.set(historyKey(origin), { ...history, head: id });
      return { names: [...new Set([...now, ...target.changes].map(change => change.name))], page };
    }),
  };
}
