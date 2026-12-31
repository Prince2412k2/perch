import { afterEach, expect, test, vi } from 'vitest';
import { createSession, outcomeTitle, stepTitle, type View } from './session';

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

test('a provider switched in the middle of a task never gets the new key sent to the old address', async () => {
  const sent: string[] = [];
  let now: any = { provider: 'api', via: 'one', secret: 'old-key-123', model: 'm', baseUrl: 'https://one.test/v1' };
  vi.stubGlobal('fetch', async (url: any, init?: RequestInit) => {
    sent.push(`${new URL(String(url?.url ?? url)).host} ${new Headers(init?.headers).get('authorization')}`);
    // Switched while the first answer is on its way; the answer asks for a tool, so a second request follows.
    if (sent.length > 1) return reply(init, 'Fine.');
    now = { provider: 'api', via: 'two', secret: 'new-key-456', model: 'm', baseUrl: 'https://two.test/v1' };
    return new Response(chunk({ role: 'assistant', tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'read', arguments: '{}' } }] }) + chunk({}, 'tool_calls') + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
  });
  const { services } = await import('./model');
  for (const id of ['one', 'two']) services[id] = { name: id, api: 'openai-completions', baseUrl: `https://${id}.test/v1` };
  const data = new Map<string, any>();
  const session = createSession({
    id: 's', emit: () => {}, siteChanged: () => {}, sites: { get: async () => [], set: async () => {} }, access: async () => now,
    store: { get: async (key: string) => data.get(key), set: async (key: string, value: unknown) => void data.set(key, value) },
    host: { page: async () => 'ab1 button "Go"' as any, where: async () => ({ title: 'T', url: 'https://a.test/' }), reload: async () => {}, navigate: async () => {}, loaded: async () => {} },
  });
  await session.command({ type: 'send', text: 'hi' });
  expect(sent).toEqual(['one.test Bearer old-key-123']);
  expect(session.view().status).toBe('paused');
  expect(texts(session.view()).at(-1)).toContain('switched to another provider');
  await session.command({ type: 'continue' });
  expect(sent.slice(1)).toEqual(['two.test Bearer new-key-456']);
  expect(texts(session.view()).at(-1)).toBe('text: Fine.');
});

test('a server that repeats the key does not get it into the chat', async () => {
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ error: { message: 'Bad key sk-abcdef123 given' } }), { status: 401, headers: { 'content-type': 'application/json' } }));
  const data = new Map<string, any>();
  const session = createSession({
    id: 'k', emit: () => {}, siteChanged: () => {}, sites: { get: async () => [], set: async () => {} },
    access: async () => ({ provider: 'openrouter', secret: 'sk-abcdef123', model: 'm', baseUrl: 'https://model.test/v1' }),
    store: { get: async (key: string) => data.get(key), set: async (key: string, value: unknown) => void data.set(key, value) },
    host: { page: async () => '' as any, where: async () => ({ title: 'T', url: 'https://a.test/' }), reload: async () => {}, navigate: async () => {}, loaded: async () => {} },
  });
  await session.command({ type: 'send', text: 'hi' });
  expect(texts(session.view()).at(-1)).toContain('error:');
  expect(JSON.stringify([session.view(), [...data]])).not.toContain('sk-abcdef123');
}, 20000);

test('steps are named the way a person would', () => {
  const seen = (ref: string) => ({ ab1: { kind: 'button', name: 'Search' }, ab2: { kind: 'link', name: '' } } as any)[ref];
  const say = (step: object) => stepTitle(step, seen);
  expect([{ navigate: 'reload' }, { navigate: 'back' }, { navigate: 'https://www.example.com/wiki/V8_(engine)?x=1#top' }, { click: 'ab1' }, { click: 'ab2' }, { click: 'zz9' }, { click: '10,20' }, { set: 'Title', to: 'x' }, { wait: '2 s' }, { scroll: 'ab1' }].map(say)).toEqual(
    ['reload the page', 'go back', 'open example.com/wiki/V8_(engine)', 'click “Search”', 'click a link', 'click something on the page', 'click a spot on the page', 'fill in “Title”', 'wait a moment', 'scroll to “Search”']);
  expect(outcomeTitle('1. opened https://www.example.com/a/b?token=1\n2. pressed Enter\n\npage')).toBe('opened example.com/a/b, pressed Enter');
});
