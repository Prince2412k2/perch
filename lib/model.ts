// Connects Pi's own provider clients to the user's account.
import type { Api, Context, Model, SimpleStreamOptions } from '@earendil-works/pi-ai';
import type { StreamFn } from '@earendil-works/pi-agent-core';
import { streamSimple as completions } from '@earendil-works/pi-ai/api/openai-completions';
import { streamSimple as codex } from '@earendil-works/pi-ai/api/openai-codex-responses';
import { OPENAI_CODEX_MODELS } from '@earendil-works/pi-ai/providers/openai-codex.models';
import type { Store } from './kv';
import type { ModelChoice } from './labels';

/** `api` is any other service reached with a key or an address; which one is in `via`. */
export type Provider = 'openrouter' | 'codex' | 'api';
export type Settings =
  | { provider: 'openrouter'; secret: string; model: string }
  | { provider: 'api'; via: string; secret: string; model: string; baseUrl?: string }
  | { provider: 'codex'; secret: string; model: string; refresh: string; expires: number; account?: string };
/** What the agent needs per request. `baseUrl` lets a site owner point the embed at their own endpoint. */
export type Access = { provider: Provider; secret: string; model: string; baseUrl?: string; via?: string };

export type Wire = 'openai-completions' | 'openai-responses' | 'anthropic-messages' | 'google-generative-ai' | 'mistral-conversations';
export type Service = { name: string; api: Wire; baseUrl: string; models?: Record<string, Model<Api>>; /** Which listed model to start with. */ prefer?: RegExp;
  /** Runs on the user's machine or an address they give. */ ownAddress?: boolean; keyless?: boolean };
/** Filled by `providers.ts`, which only the extension loads, so that the embed stays small. */
export const services: Record<string, Service> = {};
const speakers: Partial<Record<string, StreamFn>> = {};
export function register(list: Record<string, Service>, streams: Record<string, StreamFn>) { Object.assign(services, list); Object.assign(speakers, streams); }
export const firstModel = (via: string) => { const all = Object.keys(services[via]?.models ?? {}); return all.filter(id => services[via]!.prefer?.test(id)).at(-1) ?? all.at(-1) ?? ''; };
/** A key must not travel in the clear, except to this machine or the local network. */
export function checkAddress(address: string): string {
  const url = new URL(address.trim());
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && /^(localhost|127\.0\.0\.1|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|[\w-]+\.local)$/.test(url.hostname))) throw new Error('Use an https address, or http for a server on this computer or network.');
  return url.href.replace(/\/$/, '');
}

export const defaults: Record<Exclude<Provider, 'api'>, string> = { openrouter: 'anthropic/claude-sonnet-5.6', codex: 'gpt-5.6-sol' };
export const providerName: Record<Exclude<Provider, 'api'>, string> = { openrouter: 'OpenRouter', codex: 'ChatGPT plan' };
export const labelFor = (access: { provider: Provider; via?: string }) => access.provider === 'api' ? services[access.via!]?.name ?? access.via! : providerName[access.provider];
/** OpenRouter writes openai/gpt-…, a ChatGPT account knows the same model without the prefix. */
export const modelName = (provider: Provider, name: string) => provider === 'codex' ? name.trim().replace(/^.*\//, '').toLowerCase() : name.trim();
export const codexModels = Object.keys(OPENAI_CODEX_MODELS);
/** What the connected account can use, for the picker in the chat. */
export async function modelChoices(access: { provider: Provider; via?: string; baseUrl?: string; secret?: string }): Promise<ModelChoice[]> {
  if (access.provider === 'codex') return Object.values(OPENAI_CODEX_MODELS).map(({ id, name }) => ({ id, name })).reverse();
  if (access.provider === 'openrouter') return (await openRouterModels()).map(({ id, name }) => ({ id, name }));
  const service = services[access.via!];
  if (!service) return [];
  if (service.models) return Object.values(service.models).map(({ id, name }) => ({ id, name })).reverse();
  // A server of one's own says what it has.
  const response = await fetch(`${access.baseUrl || service.baseUrl}/models`, { credentials: 'omit', signal: AbortSignal.timeout(8000), ...(access.secret && { headers: { Authorization: `Bearer ${access.secret}` } }) });
  if (!response.ok) throw new Error(`The server returned ${response.status}`);
  return ((await response.json()).data as { id: string }[]).map(({ id }) => ({ id, name: id }));
}

type Listed = { id: string; name: string; context_length?: number; architecture?: { input_modalities?: string[] }; supported_parameters?: string[] };
let listed: Promise<Listed[]> | undefined;
export function openRouterModels() {
  return listed ??= fetch('https://openrouter.ai/api/v1/models', { credentials: 'omit', signal: AbortSignal.timeout(8000) }).then(async response => {
    if (!response.ok) throw new Error(`OpenRouter returned ${response.status}`);
    return ((await response.json()).data as Listed[]).filter(model => model.supported_parameters?.includes('tools'));
  }).catch(error => { listed = undefined; throw error; });
}

export async function modelFor(access: Access): Promise<Model<Api>> {
  if (access.provider === 'codex') {
    const known = (OPENAI_CODEX_MODELS as unknown as Record<string, Model<Api>>);
    const id = modelName('codex', access.model);
    return known[id] ?? { ...known[defaults.codex]!, id, name: id };
  }
  if (access.provider === 'api') {
    const service = services[access.via!];
    if (!service) throw new Error('That provider is not available here. Connect again.');
    const known = service.models?.[access.model], baseUrl = access.baseUrl || known?.baseUrl || service.baseUrl;
    // Some services speak several protocols, each at an address of its own.
    return known ? { ...known, baseUrl } : {
      id: access.model, name: access.model, api: service.api, provider: access.via!, baseUrl, reasoning: false, input: ['text', 'image'],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 128000, maxTokens: 16000,
    } as Model<Api>;
  }
  const info = access.baseUrl ? undefined : (await openRouterModels().catch(() => [])).find(model => model.id === access.model);
  return {
    id: access.model, name: info?.name ?? access.model, api: 'openai-completions', provider: 'openrouter',
    baseUrl: access.baseUrl ?? 'https://openrouter.ai/api/v1',
    reasoning: info?.supported_parameters?.includes('reasoning') ?? false,
    // A model nothing is known about gets the benefit of the doubt.
    input: !info?.architecture?.input_modalities || info.architecture.input_modalities.includes('image') ? ['text', 'image'] : ['text'],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: info?.context_length ?? 128000, maxTokens: 16000,
  } as Model<Api>;
}

export const stalled = 'The model stopped responding.';
/** fetch that gives up when the answer stops making progress. Keep-alive comments are not progress. */
export async function patientFetch(input: RequestInfo | URL, init: RequestInit = {}, ms = 90000, onRetry?: (status: number) => void): Promise<Response> {
  const stop = new AbortController();
  const signal = init.signal ? AbortSignal.any([init.signal, stop.signal]) : stop.signal;
  const expire = () => stop.abort(new Error(stalled));
  let timer = setTimeout(expire, ms);
  let response: Response;
  try { response = await fetch(input, { ...init, signal }); }
  catch (error) { clearTimeout(timer); throw stop.signal.aborted ? new Error(stalled) : error; }
  if (response.status === 429 || response.status >= 500) onRetry?.(response.status);
  if (!response.body) { clearTimeout(timer); return response; }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) { clearTimeout(timer); return controller.close(); }
        if (!/^\s*(:[^\n]*\s*)*$/.test(decoder.decode(value, { stream: true }))) { clearTimeout(timer); timer = setTimeout(expire, ms); }
        controller.enqueue(value);
      } catch (error) { clearTimeout(timer); controller.error(stop.signal.aborted ? new Error(stalled) : error); }
    },
    cancel(reason) { clearTimeout(timer); return reader.cancel(reason); },
  });
  return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
}

/** Some servers repeat the key when they refuse it. It must not get into the chat that way. */
export async function withoutKey(secret: string, response: Response): Promise<Response> {
  if (response.ok || secret.length < 6) return response;
  const said = await response.text().catch(() => '');
  const headers = new Headers(response.headers);
  headers.delete('content-length'); headers.delete('content-encoding');
  return new Response(said.replaceAll(secret, '[key]'), { status: response.status, statusText: response.statusText, headers });
}

export function streamWith(access: () => Promise<Access>, onRequest?: () => void, onRetry?: (status: number) => void, patience?: number): StreamFn {
  return async (model, context, options) => {
    onRequest?.();
    // Asked per request: a ChatGPT token can expire in the middle of a long task.
    const { secret } = await access();
    const request: SimpleStreamOptions = {
      ...options, apiKey: secret || 'none', maxTokens: Math.min(model.maxTokens, 16000), maxRetries: 3,
      fetch: async (input: RequestInfo | URL, init?: RequestInit) => withoutKey(secret, await patientFetch(input, { ...init, credentials: !/openrouter\.ai|chatgpt\.com/.test(model.baseUrl) ? 'same-origin' : 'omit' }, patience, onRetry)),
      ...(model.provider === 'opencode' && options?.sessionId && { headers: { ...options.headers, 'x-opencode-session': options.sessionId } }),
      ...(model.api === 'openai-codex-responses' && { transport: 'sse' as const, headers: { ...options?.headers, originator: 'anybot' } }),
    } as SimpleStreamOptions;
    const speak = model.api === 'openai-codex-responses' ? codex : speakers[model.api] ?? completions;
    return (speak as any)(model, context as Context, request);
  };
}
export type { Store };
