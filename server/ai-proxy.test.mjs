import http from 'node:http';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { clean, createProxy } from './ai-proxy.mjs';

const seen = [];
let status = 200, model, proxy, base;
const listen = server => new Promise(done => server.listen(0, '127.0.0.1', () => done(`http://127.0.0.1:${server.address().port}`)));
const origin = 'https://shop.example';
const ask = (body = { messages: [{ role: 'user', content: 'hi' }], stream: true }, headers = {}, path = '/ai/v1/chat/completions') =>
  fetch(base + path, { method: 'POST', headers: { origin, 'content-type': 'application/json', authorization: 'Bearer none', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });

beforeAll(async () => {
  model = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    seen.push({ url: req.url, headers: req.headers, body: JSON.parse(body) });
    res.writeHead(status, { 'content-type': status === 200 ? 'text/event-stream' : 'application/json' });
    res.end(status === 200 ? 'data: {"ok":1}\n\ndata: [DONE]\n\n' : '{"error":{"message":"account owner@example.com is out of credit"}}');
  });
  const upstream = await listen(model);
  proxy = http.createServer(createProxy({ key: 'owner-key', model: 'owner/model', origins: [origin], upstream, maxTokens: 100, perMinute: 8, maxBytes: 2000, log: () => {} }));
  base = await listen(proxy);
});
afterAll(() => { model.close(); proxy.close(); });

test('adds the key, forces the model and streams the answer back', async () => {
  const response = await ask({ model: 'expensive/model', models: ['x'], plugins: [{ id: 'web' }], n: 5, stream: true, max_tokens: 999999,
    messages: [{ role: 'user', content: 'hi' }], tools: [{ type: 'function', function: { name: 'act' } }, { type: 'openrouter:web_search' }] }, { cookie: 'session=visitor' });
  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toBe('text/event-stream');
  expect(await response.text()).toContain('[DONE]');
  const sent = seen.at(-1);
  expect(sent.url).toBe('/chat/completions');
  expect(sent.headers.authorization).toBe('Bearer owner-key');
  expect(sent.headers.cookie).toBeUndefined();
  expect(sent.body).toEqual({ model: 'owner/model', messages: [{ role: 'user', content: 'hi' }], stream: true, tools: [{ type: 'function', function: { name: 'act' } }], max_tokens: 100 });
});

test('refuses other sites, other paths, wrong shapes and large bodies', async () => {
  const before = seen.length;
  expect((await ask(undefined, { origin: 'https://elsewhere.example' })).status).toBe(403);
  expect((await ask(undefined, {}, '/ai/v1/models')).status).toBe(404);
  expect((await ask('not json')).status).toBe(400);
  expect((await ask({ messages: [{ role: 'user', content: [{ type: 'file', file: {} }] }] })).status).toBe(400);
  expect((await ask({ messages: [{ role: 'user', content: 'a'.repeat(5000) }] })).status).toBe(413);
  expect(seen.length).toBe(before);
});

test('keeps the provider’s words about the account to itself, then limits a busy visitor', async () => {
  status = 402;
  const failed = await ask();
  expect(failed.status).toBe(502);
  expect(await failed.text()).not.toContain('owner@example.com');
  status = 200;
  const codes = [];
  for (let i = 0; i < 8; i++) codes.push((await ask()).status);
  expect(codes.at(-1)).toBe(429);
});

test('passes on the length field the client used', () => {
  expect(clean({ messages: [{ role: 'user', content: 'a' }], max_completion_tokens: 50 }, { model: 'm', maxTokens: 100 }).max_completion_tokens).toBe(50);
});

test('will not start without a key, a model and an origin', () => {
  expect(() => createProxy({ key: 'k', model: 'm', origins: [] })).toThrow();
});
