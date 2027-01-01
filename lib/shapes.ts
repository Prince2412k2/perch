// What a site's own requests look like: where they go, what goes in and what comes back. Only the shape is kept, never a value.
export type Call = { method: string; path: string; query: Record<string, string>; body?: unknown; reply: unknown; /** Asks for something and changes nothing. */ reads: boolean; seen: number; at: number };

const secret = /pass(word|wd)?|secret|token|otp|cvc|cvv|csrf|xsrf|^auth|authorization|session|api[-_]?key|signature|cookie/i;
const moving = /^\d+$|^[\da-f]{8,}$|^[\da-f-]{30,}$|^(?=.*\d)[\w-]{14,}$|@|%40|^.{32,}$/i;

/** The kind of a value. Lists show one item that has every field seen in the first few. */
export function shapeOf(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return 'nothing';
  if (typeof value === 'string') return /^\d{4}-\d\d-\d\d/.test(value) ? 'date' : /^https?:\/\//.test(value) ? 'address' : 'text';
  if (typeof value !== 'object') return typeof value === 'boolean' ? 'yes or no' : 'number';
  if (depth > 5) return '…';
  if (Array.isArray(value)) return value.length ? [value.slice(0, 5).map(item => shapeOf(item, depth + 1)).reduce(merged)] : [];
  const entries = Object.entries(value);
  // Names that are values themselves, as in a list by id.
  if (entries.length > 2 && entries.every(([name]) => moving.test(name)) || entries.length > 60) return { '<id>': entries.slice(0, 5).map(([, item]) => shapeOf(item, depth + 1)).reduce(merged) };
  return Object.fromEntries(entries.map(([name, item]) => [moving.test(name) ? '<id>' : name.slice(0, 60), secret.test(name) ? 'hidden' : shapeOf(item, depth + 1)]));
}
/** Two looks at the same thing, as one. */
export function merged(a: unknown, b: unknown): unknown {
  if (JSON.stringify(a) === JSON.stringify(b) || b === 'nothing') return a;
  if (a === 'nothing') return b;
  if (Array.isArray(a) && Array.isArray(b)) return !a.length ? b : !b.length ? a : [merged(a[0], b[0])];
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const all: Record<string, unknown> = { ...a as object };
    for (const [name, item] of Object.entries(b)) all[name] = name in all ? merged(all[name], item) : item;
    return all;
  }
  return typeof a === 'string' && typeof b === 'string' ? [...new Set([...a.split(' or '), ...b.split(' or ')])].join(' or ') : a;
}
const parsed = (text: string) => { try { return JSON.parse(text); } catch { return undefined; } };
/** Words that the reply holds as values: in an address they are values too, like a user's name. */
function words(value: unknown, into = new Map<string, string>(), depth = 0) {
  if (into.size < 400 && depth < 6 && value && typeof value === 'object') for (const [name, item] of Object.entries(value)) { if (typeof item === 'string' && item.length > 2 && item.length < 60) into.set(item.toLowerCase(), Array.isArray(value) ? 'value' : name); else words(item, into, depth + 1); }
  return into;
}
export function callOf(request: { method: string; url: string; body: string }, reply: string, at = Date.now()): Call | undefined {
  const data = parsed(reply);
  if (data === undefined || typeof data !== 'object') return;
  const url = new URL(request.url), held = words(data), sent = parsed(request.body);
  const path = url.pathname.split('/').map(part => { const plain = (() => { try { return decodeURIComponent(part); } catch { return part; } })(); return !part ? part : moving.test(part) ? '{id}' : held.has(plain.toLowerCase()) && /login|user|name|slug|handle|email|value/i.test(held.get(plain.toLowerCase())!) ? `{${held.get(plain.toLowerCase())}}` : part; }).join('/');
  const asks = typeof sent?.query === 'string' ? !/^\s*(mutation|subscription)\b/m.test(sent.query) : false;
  const body = sent === undefined ? undefined : typeof sent?.query === 'string' ? { query: asks ? 'a GraphQL query' : 'a GraphQL mutation', operation: typeof sent.operationName === 'string' ? sent.operationName.slice(0, 60) : '', variables: shapeOf(sent.variables ?? {}) } : shapeOf(sent);
  return { method: request.method, path, query: Object.fromEntries([...url.searchParams].map(([name, value]) => [name.slice(0, 40), secret.test(name) ? 'hidden' : /^-?\d+$/.test(value) ? 'number' : 'text'])), ...(body !== undefined && { body }), reply: shapeOf(data), reads: /^(GET|HEAD)$/.test(request.method) || asks, seen: 1, at };
}
const nameOf = (call: Call) => `${call.method} ${call.path} ${(call.body as { operation?: string } | undefined)?.operation ?? ''}`;
/** Adds what was just seen to what is known. */
export function learnCalls(known: Call[], fresh: Call[]): Call[] {
  const all = new Map(known.map(call => [nameOf(call), call]));
  for (const call of fresh) { const old = all.get(nameOf(call)); all.set(nameOf(call), old ? { ...call, query: { ...old.query, ...call.query }, reply: merged(old.reply, call.reply), seen: old.seen + 1 } : call); }
  return [...all.values()].sort((a, b) => b.at - a.at).slice(0, 80);
}
const brief = (shape: unknown): string => Array.isArray(shape) ? `[${shape.map(brief).join('')}]` : shape && typeof shape === 'object' ? `{${Object.entries(shape).map(([name, item]) => `${name}${typeof item === 'string' ? `: ${item}` : ` ${brief(item)}`}`).join(', ')}}` : String(shape);
export const listCalls = (calls: Call[], find = '') => calls.filter(call => !find || nameOf(call).includes(find)).map(call => `${nameOf(call).trim()}${Object.keys(call.query).length ? ` ? ${Object.entries(call.query).map(([name, kind]) => `${name}=${kind}`).join('&')}` : ''}${call.reads ? '' : ' (changes something)'}${call.body !== undefined ? `\n   sends ${brief(call.body).slice(0, 500)}` : ''}\n   gives ${brief(call.reply).slice(0, 900)}`).join('\n');
