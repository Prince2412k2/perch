import { afterEach, expect, it, vi } from 'vitest';
import { firstModel, modelChoices, modelFor, services, streamWith } from './model';
import './providers';

afterEach(() => vi.unstubAllGlobals());
const access = (via: string, model: string) => ({ provider: 'api' as const, via, model, secret: 'zen-key-123' });
it.each([['claude-sonnet-5-6', 'anthropic/v1/messages'], ['gpt-5.6-sol', 'openai/v1/responses'], ['gemini-3.8-flash', 'google/v1beta/models/gemini-3.8-flash:streamGenerateContent'], ['glm-5.3', 'openai/v1/chat/completions']])('OpenCode Zen: %s is asked at its own address, with the key and the chat’s own number', async (id, path) => {
  const sent: { url: URL; headers: Headers }[] = [];
  vi.stubGlobal('fetch', async (url: any, init?: RequestInit) => { sent.push({ url: new URL(String(url?.url ?? url)), headers: new Headers(init?.headers ?? url?.headers) }); return new Response('{"error":{"message":"no"}}', { status: 400 }); });
  const one = access('opencode', id);
  await (await streamWith(async () => one)(await modelFor(one), { messages: [{ role: 'user', content: 'hi', timestamp: 1 }] } as any, { sessionId: 'chat-1' } as any)).result();
  expect(sent.length).toBe(1); expect(sent[0]!.url.origin + sent[0]!.url.pathname).toBe(`https://opencode.ai/inference/${path}`);
  expect([...sent[0]!.headers.values()].join(' ')).toContain('zen-key-123'); expect(sent[0]!.url.href).not.toContain('zen-key'); expect(sent[0]!.headers.get('x-opencode-session')).toBe('chat-1');
});
it('offers only what Perch can use there', async () => {
  const ids = (await modelChoices(access('opencode', ''))).map(model => model.id);
  expect(ids.length).toBeGreaterThan(40); expect(ids.filter(id => /free|big-pickle|decision|image|tts|embed/.test(id))).toEqual([]);
  expect(firstModel('opencode')).toMatch(/^claude-sonnet-/);
});
it('every listed model of every service keeps its own address', async () => {
  for (const [via, service] of Object.entries(services)) for (const model of Object.values(service.models ?? {})) expect((await modelFor(access(via, model.id))).baseUrl).toBe(model.baseUrl);
  expect((await modelFor({ ...access('custom', 'x'), baseUrl: 'https://own.test/v1' })).baseUrl).toBe('https://own.test/v1');
});
