import { brand } from './brand';
const limit = 400;
declare const __ANYBOT_DEV_LOG_TOKEN__: string;
const events = [
  'task.started', 'task.finished', 'task.resumed', 'provider.request', 'provider.answered', 'provider.refresh',
  'tool.finished', 'approval.decided', 'workflow.learned',
  'auth.started', 'auth.device_ready', 'auth.finished',
] as const;
type EventName = typeof events[number];
type Outcome = 'ok' | 'failed' | 'stopped' | 'timeout' | 'approved' | 'declined' | 'paused' |
  'action' | 'answer' | 'invalid' | 'blocked' | 'unverified';
const outcomes = new Set<Outcome>([
  'ok', 'failed', 'stopped', 'timeout', 'approved', 'declined', 'paused',
  'action', 'answer', 'invalid', 'blocked', 'unverified',
]);
const tools = new Set([
  'read', 'act', 'check_possible', 'run_script', 'inspect', 'customize', 'save_tool', 'tabs', 'clone_site', 'shell', 'write_file', 'edit_file', 'view_image', 'run_code', 'network', 'console', 'save_file', 'page_tool', 'screenshot', 'review', 'site_tool',
]);
type Fields = {
  task?: string; provider?: 'codex' | 'openrouter'; tool?: string; outcome?: Outcome;
  ms?: number; http?: number; step?: number; steps?: number;
};
export type Diagnostic = Fields & { at: string; event: EventName };
type State = { enabled: boolean; entries: Diagnostic[] };

// Never persist raw strings from the page, providers, browser errors or credentials.
export function diagnostic(event: EventName, fields: Fields = {}): Diagnostic {
  const entry: Diagnostic = { at: new Date().toISOString(), event };
  if (fields.task && /^[\da-f]{8}$/.test(fields.task)) entry.task = fields.task;
  if (fields.provider === 'codex' || fields.provider === 'openrouter') entry.provider = fields.provider;
  if (fields.tool && tools.has(fields.tool)) entry.tool = fields.tool;
  if (fields.outcome && outcomes.has(fields.outcome)) entry.outcome = fields.outcome;
  for (const name of ['ms', 'http', 'step', 'steps'] as const) {
    const value = fields[name];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) entry[name] = Math.round(value);
  }
  return entry;
}

export function parseDiagnostic(input: unknown): Diagnostic | undefined {
  if (!input || typeof input !== 'object' || !('event' in input) || !events.includes(input.event as EventName)) return;
  return diagnostic(input.event as EventName, input as Fields);
}

let connection: Promise<IDBDatabase> | undefined;
function open() {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('anybot-diagnostics', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('log');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch(error => { connection = undefined; throw error; });
  return connection;
}

async function state(update?: (current: State) => State | undefined) {
  const db = await open();
  return new Promise<State>((resolve, reject) => {
    const tx = db.transaction('log', update ? 'readwrite' : 'readonly');
    const store = tx.objectStore('log');
    const request = store.get('state');
    let result: State;
    request.onsuccess = () => {
      const current: State = request.result ?? { enabled: import.meta.env.DEV, entries: [] };
      const next = update?.(current);
      if (next) store.put(next, 'state');
      result = next ?? current;
    };
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(tx.error);
  });
}

export const getDiagnostics = () => state();
export const enableDiagnostics = (enabled: boolean) => state(previous => ({ ...previous, enabled }));
export const clearDiagnostics = () => state(previous => ({ ...previous, entries: [] }));

export async function logDiagnostic(event: EventName, fields?: Fields) {
  const entry = diagnostic(event, fields);
  let written = false;
  try {
    await state(previous => {
      if (!previous.enabled) return;
      written = true;
      return { enabled: true, entries: [...previous.entries.slice(-(limit - 1)), entry] };
    });
    if (written) {
      console.debug(`[${brand}]`, entry);
      if (import.meta.env.DEV && __ANYBOT_DEV_LOG_TOKEN__) {
        void fetch('http://127.0.0.1:43127/diagnostics', {
          method: 'POST', credentials: 'omit', redirect: 'error',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${__ANYBOT_DEV_LOG_TOKEN__}` },
          body: JSON.stringify(entry),
        }).catch(() => {});
      }
    }
  } catch {
    // Diagnostics must never interrupt the agent.
  }
}
