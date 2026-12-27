// Connects Pi's own provider clients to the user's account.
import type { Api, Context, Model, SimpleStreamOptions } from '@earendil-works/pi-ai';
import type { StreamFn } from '@earendil-works/pi-agent-core';
import { streamSimple as completions } from '@earendil-works/pi-ai/api/openai-completions';
import { streamSimple as codex } from '@earendil-works/pi-ai/api/openai-codex-responses';
import { OPENAI_CODEX_MODELS } from '@earendil-works/pi-ai/providers/openai-codex.models';
import type { Store } from './kv';
import type { ModelChoice } from './labels';

export type Provider = 'openrouter' | 'codex';
export type Settings =
  | { provider: 'openrouter'; secret: string; model: string }
  | { provider: 'codex'; secret: string; model: string; refresh: string; expires: number; account?: string };
/** What the agent needs per request. `baseUrl` lets a site owner point the embed at their own endpoint. */
export type Access = { provider: Provider; secret: string; model: string; baseUrl?: string };

export const defaults: Record<Provider, string> = { openrouter: 'anthropic/claude-sonnet-5.6', codex: 'gpt-5.6-sol' };
export const providerName: Record<Provider, string> = { openrouter: 'OpenRouter', codex: 'ChatGPT plan' };
/** OpenRouter writes openai/gpt-…, a ChatGPT account knows the same model without the prefix. */
export const modelName = (provider: Provider, name: string) => provider === 'codex' ? name.trim().replace(/^.*\//, '').toLowerCase() : name.trim();
export const codexModels = Object.keys(OPENAI_CODEX_MODELS);
/** What the connected account can use, for the picker in the chat. */
export const modelChoices = async (provider: Provider): Promise<ModelChoice[]> => provider === 'codex'
  ? Object.values(OPENAI_CODEX_MODELS).map(({ id, name }) => ({ id, name })).reverse() : (await openRouterModels()).map(({ id, name }) => ({ id, name }));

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

export function streamWith(access: () => Promise<Access>, onRequest?: () => void, onRetry?: (status: number) => void, patience?: number): StreamFn {
  return async (model, context, options) => {
    onRequest?.();
    // Asked per request: a ChatGPT token can expire in the middle of a long task.
    const { secret } = await access();
    const request: SimpleStreamOptions = {
      ...options, apiKey: secret || 'none', maxTokens: Math.min(model.maxTokens, 16000), maxRetries: 3,
      fetch: (input: RequestInfo | URL, init?: RequestInit) => patientFetch(input, { ...init, credentials: !/openrouter\.ai|chatgpt\.com/.test(model.baseUrl) ? 'same-origin' : 'omit' }, patience, onRetry),
      ...(model.api === 'openai-codex-responses' && { transport: 'sse' as const, headers: { ...options?.headers, originator: 'anybot' } }),
    } as SimpleStreamOptions;
    return (model.api === 'openai-codex-responses' ? codex : completions)(model as any, context as Context as any, request);
  };
}
export type { Store };
