// What the agent remembers about a site: finished tasks, and tools made from repeated ones.
import type { Store } from './kv';

export type SiteTool = {
  name: string; description: string; params: Record<string, string>; code: string; uses: number; failures: number; updated: number;
};
export type Memory = { runs: { goal: string; shape: string; at: number }[]; tools: SiteTool[] };

const common = new Set('a an the to of in on for from and or my me i you is are it this that please can could all with do then now'.split(' '));
const words = (text: string) => new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.filter(word => !common.has(word)) ?? []);

/** True when two requests look like the same job with different details. */
export function similar(a: string, b: string) {
  const left = words(a), right = words(b);
  const shared = [...left].filter(word => right.has(word)).length;
  return shared > 0 && shared / (left.size + right.size - shared) >= 0.5;
}

export function memoryFor(store: Store) {
  const key = (origin: string) => `memory:${origin}`;
  const load = async (origin: string): Promise<Memory> => await store.get<Memory>(key(origin)) ?? { runs: [], tools: [] };
  return {
    load,
    async remember(origin: string, goal: string, shape: string) {
      const memory = await load(origin);
      const repeated = memory.runs.find(run => run.shape === shape || similar(run.goal, goal));
      memory.runs = [{ goal: goal.slice(0, 300), shape, at: Date.now() }, ...memory.runs.filter(run => run !== repeated)].slice(0, 30);
      await store.set(key(origin), memory);
      return repeated;
    },
    async save(origin: string, tool: Pick<SiteTool, 'name' | 'description' | 'params' | 'code'>) {
      const memory = await load(origin);
      memory.tools = [{ ...tool, uses: 0, failures: 0, updated: Date.now() }, ...memory.tools.filter(item => item.name !== tool.name)].slice(0, 25);
      await store.set(key(origin), memory);
    },
    async used(origin: string, name: string, ok: boolean) {
      const memory = await load(origin);
      const tool = memory.tools.find(item => item.name === name);
      if (!tool) return;
      if (ok) { tool.uses++; tool.failures = 0; } else tool.failures++;
      await store.set(key(origin), memory);
    },
    async forget(origin: string, name: string) {
      const memory = await load(origin);
      memory.tools = memory.tools.filter(item => item.name !== name);
      await store.set(key(origin), memory);
    },
  };
}
