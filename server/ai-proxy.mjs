// Keeps the site owner's model key on the server. The embed sends its requests here
// (data-endpoint="/ai/v1") and the key is added on the way to the model. Node 20+, no packages.
//
//   AI_KEY=... AI_MODEL=... ALLOWED_ORIGINS=https://your.site node ai-proxy.mjs
//
// This is one model call per request, nothing is stored. Visitors never see the key, but anyone
// who can reach this address can spend on it: keep the limits low, set a spending limit on the
// key itself, and pass `allow` to require your own login.
import http from 'node:http';
import { pathToFileURL } from 'node:url';

const copied = ['stream', 'stream_options', 'tool_choice', 'temperature', 'reasoning_effort', 'parallel_tool_calls'];

/** Only what an ordinary chat request needs goes on. The model and the length limit are the owner's. */
export function clean(body, { model, maxTokens }) {
  if (!body || !Array.isArray(body.messages) || !body.messages.length) throw new Error('messages');
  const messages = body.messages.map(message => {
    const { role, content, tool_calls, tool_call_id, name } = message ?? {};
    if (!['system', 'developer', 'user', 'assistant', 'tool'].includes(role)) throw new Error('role');
    // Files and audio can cost extra, so only text and pictures pass.
    if (Array.isArray(content) && content.some(part => !['text', 'image_url'].includes(part?.type))) throw new Error('content');
    return { role, content, ...(tool_calls && { tool_calls }), ...(tool_call_id && { tool_call_id }), ...(name && { name }) };
  });
  const out = { model, messages };
  for (const field of copied) if (body[field] !== undefined) out[field] = body[field];
  if (typeof body.reasoning?.effort === 'string') out.reasoning = { effort: body.reasoning.effort };
  // Tools the model provider would run itself, such as web search, cost extra: only the page's own.
  const tools = Array.isArray(body.tools) ? body.tools.filter(tool => tool?.type === 'function') : [];
  if (tools.length) out.tools = tools;
  const field = body.max_completion_tokens !== undefined ? 'max_completion_tokens' : 'max_tokens';
  const asked = Number(body[field]);
  out[field] = asked > 0 ? Math.min(Math.floor(asked), maxTokens) : maxTokens;
  return out;
}

export function createProxy({ key, model, origins, upstream = 'https://openrouter.ai/api/v1', path = '/ai/v1', maxTokens = 4000,
  perMinute = 30, perDay = 2000, maxBytes = 8_000_000, trustProxy = false, allow, log = console.error } = {}) {
  if (!key || !model || !origins?.length) throw new Error('The proxy needs a key, a model and at least one allowed origin.');
  let minute = 0, day = 0, today = 0;
  const visitors = new Map();
  const limited = address => {
    const now = Date.now();
    if (now - minute >= 60_000) { minute = now; visitors.clear(); }
    if (now - day >= 86_400_000) { day = now; today = 0; }
    const count = (visitors.get(address) ?? 0) + 1;
    visitors.set(address, count);
    if (count > perMinute || today >= perDay) return true;
    today++;
    return false;
  };

  return async function proxy(req, res) {
    const origin = req.headers.origin;
    const reply = (status, message, extra) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra });
      res.end(JSON.stringify({ error: { message } }));
    };
    if (req.url.split('?')[0] !== `${path}/chat/completions`) return reply(404, 'Not found.');
    // Browsers say which site is asking. This stops other websites, not scripts that lie about it.
    if (!origins.includes(origin)) return reply(403, 'This site may not use the agent.');
    res.setHeader('access-control-allow-origin', origin);
    res.setHeader('vary', 'origin');
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'access-control-allow-methods': 'POST', 'access-control-allow-headers': req.headers['access-control-request-headers'] ?? 'content-type', 'access-control-max-age': '600' });
      return res.end();
    }
    if (req.method !== 'POST') return reply(405, 'Use POST.');
    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return reply(415, 'Send JSON.');
    try {
      if (allow && !await allow(req)) return reply(403, 'Sign in to use the agent.');
      const forwarded = trustProxy && String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1).trim();
      if (limited(forwarded || req.socket.remoteAddress)) return reply(429, 'Too many requests. Try again later.', { 'retry-after': '60' });
      let size = 0;
      const chunks = [];
      for await (const chunk of req) {
        if ((size += chunk.length) > maxBytes) return reply(413, 'The request is too large.', { connection: 'close' });
        chunks.push(chunk);
      }
      let payload;
      try { payload = clean(JSON.parse(Buffer.concat(chunks).toString('utf8')), { model, maxTokens }); }
      catch { return reply(400, 'The request is not a chat request.'); }
      const stop = new AbortController();
      res.on('close', () => stop.abort());
      const answer = await fetch(`${upstream.replace(/\/$/, '')}/chat/completions`, { method: 'POST', signal: stop.signal,
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify(payload) });
      if (!answer.ok) {
        // The provider's own words can mention the owner's account: they stay in the server log.
        log(`model request failed: ${answer.status} ${(await answer.text()).slice(0, 500)}`);
        return answer.status === 429 ? reply(429, 'The model is busy. Try again shortly.')
          : reply(502, 'The site could not reach its model.');
      }
      res.writeHead(200, { 'content-type': answer.headers.get('content-type') ?? 'application/json', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
      for await (const chunk of answer.body) res.write(chunk);
      res.end();
    } catch (error) {
      if (res.destroyed) return;
      log(`proxy error: ${error?.message ?? error}`);
      if (res.headersSent) res.end(); else reply(502, 'The site could not reach its model.');
    }
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env, number = name => env[name] ? Number(env[name]) : undefined;
  const proxy = createProxy({
    key: env.AI_KEY, model: env.AI_MODEL, origins: env.ALLOWED_ORIGINS?.split(',').map(item => item.trim().replace(/\/$/, '')).filter(Boolean),
    ...(env.AI_UPSTREAM && { upstream: env.AI_UPSTREAM }), ...(number('MAX_TOKENS') && { maxTokens: number('MAX_TOKENS') }),
    ...(number('PER_MINUTE') && { perMinute: number('PER_MINUTE') }), ...(number('PER_DAY') && { perDay: number('PER_DAY') }),
    trustProxy: env.TRUST_PROXY === '1',
  });
  const port = number('PORT') ?? 8787, host = env.HOST ?? '127.0.0.1';
  http.createServer(proxy).listen(port, host, () => console.log(`Model proxy on http://${host}:${port}/ai/v1`));
}
