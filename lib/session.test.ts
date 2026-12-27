import { afterEach, expect, test, vi } from 'vitest';
import { createSession, type View } from './session';

const encoder = new TextEncoder();
const chunk = (delta: object, finish: string | null = null) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: 'm', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
function reply(init: RequestInit | undefined, text?: string) {
  return new Response(new ReadableStream({
    start(controller) {
      if (text) { controller.enqueue(encoder.encode(chunk({ role: 'assistant', content: text }) + chunk({}, 'stop') + 'data: [DONE]\n\n')); return controller.close(); }
      // Only keep-alives, forever: the connection looks healthy, the model says nothing.
      const beat = setInterval(() => controller.enqueue(encoder.encode(': PROCESSING\n\n')), 20);
      init?.signal?.addEventListener('abort', () => { clearInterval(beat); controller.error(init.signal!.reason); });
    },
  }), { headers: { 'content-type': 'text/event-stream' } });
}
function start(answers: Array<string | undefined>) {
  let count = 0;
  vi.stubGlobal('fetch', async (_url: unknown, init?: RequestInit) => reply(init, answers[Math.min(count++, answers.length - 1)]));
  const data = new Map<string, any>();
  const session = createSession({
    id: 't', patience: 150, emit: () => {}, siteChanged: () => {}, sites: { get: async () => [], set: async () => {} },
    store: { get: async (key: string) => data.get(key), set: async (key: string, value: unknown) => void data.set(key, value) },
    access: async () => ({ provider: 'openrouter', secret: 'k', model: 'm', baseUrl: 'https://model.test/v1' }),
    host: { page: async () => '' as any, where: async () => ({ title: 'T', url: 'https://a.test/' }), reload: async () => {}, navigate: async () => {}, loaded: async () => {} },
  });
  return { session, requests: () => count };
}
const texts = (view: View) => view.lines.map(line => `${line.kind}: ${line.text}`);
afterEach(() => vi.unstubAllGlobals());

test('a stalled model reply is retried by itself', async () => {
  const { session } = start([undefined, 'Here you go.']);
  await session.command({ type: 'send', text: 'hi' });
  expect(texts(session.view())).toEqual(['user: hi', 'note: The model stopped responding. Trying again.', 'text: Here you go.']);
  expect(session.view().status).toBe('idle');
});

test('a model that never answers ends in an error the user can continue from', async () => {
  const { session, requests } = start([undefined]);
  await session.command({ type: 'send', text: 'hi' });
  expect(requests()).toBe(3);
  expect(texts(session.view()).at(-1)).toContain('error: The model stopped responding.');
  expect(session.view().status).toBe('paused');
}, 10000);
