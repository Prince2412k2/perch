// Version history of the changes made to a site, as a tree: going back and changing something starts a branch.
// It covers what is applied to pages. What was sent to a site's servers cannot be taken back from here.
import { uid, type Store } from './kv';
import type { Change, StoredBuild } from './site';

export type Version = { id: string; parent?: string; at: number; label: string; changes: Change[] };
export type History = { head?: string; versions: Version[] };
/** One row of the graph, newest first. `lines` are the strokes crossing this row. */
export type Row = { id: string; parent?: string; at: number; label: string; current: boolean; lane: number; lines: { from: number; to: number; part: 'below' | 'through' | 'above' }[] };

const keep = 40;
const historyKey = (origin: string) => `history:${origin}`;
/** `at` moves with every save, so a compiled script is stored once however many versions share it. */
const buildKey = (change: Change) => `version-build:${change.id}:${change.at}`;
/** What makes two states the same: hiding everything for a look at the original is not a new version. */
const shape = (changes: Change[]) => JSON.stringify(changes.map(({ at: _, paused: __, ...change }) => change).sort((a, b) => a.id.localeCompare(b.id)));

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

export function commit(history: History, changes: Change[], at = Date.now()): History {
  const head = history.versions.find(version => version.id === history.head);
  if (head && shape(head.changes) === shape(changes)) return history;
  const version: Version = { id: uid(), parent: head?.id, at, label: describe(head?.changes ?? [], changes), changes };
  let versions = [...history.versions, version];
  // The oldest go first; whatever grew from one now grows from what was before it.
  while (versions.length > keep) {
    const gone = versions.find(item => item.id !== version.id)!;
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
  const rows: Row[] = [...history.versions].reverse().map(version => ({ id: version.id, ...(version.parent && { parent: version.parent }), at: version.at, label: version.label, current: version.id === history.head, lane: lanes.get(version.id)!, lines: [] }));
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

type Sites = { get(origin: string): Promise<Change[]>; set(origin: string, changes: Change[]): Promise<void>;
  builds?: { get(id: string): Promise<StoredBuild | undefined>; set(id: string, build: StoredBuild | undefined): Promise<void> } };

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
    set: (origin: string, changes: Change[]) => inTurn(async () => {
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
      await store.set(historyKey(origin), commit(history, changes));
    }),
    rows: async (origin: string) => graph(await load(origin)),
    /** Puts the site back as it was in that version. Returns the names of the changes that differ. */
    restore: (origin: string, id: string) => inTurn(async () => {
      const history = await load(origin), target = history.versions.find(version => version.id === id);
      if (!target) return [];
      const now = await sites.get(origin);
      for (const change of target.changes) if (change.build) await sites.builds?.set(change.id, await store.get<StoredBuild>(buildKey(change)));
      await sites.set(origin, target.changes);
      await store.set(historyKey(origin), { ...history, head: id });
      return [...new Set([...now, ...target.changes].map(change => change.name))];
    }),
  };
}
