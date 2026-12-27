import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { parseDiagnostic } from '../lib/diagnostics.ts';

const token = randomBytes(24).toString('hex');
const path = '.anybot-dev/diagnostics.jsonl';
mkdirSync('.anybot-dev', { recursive: true });

const server = createServer(async (req, res) => {
  const origin = req.headers.origin;
  if (origin && !/^(?:chrome|moz|safari-web)-extension:\/\/[\w.-]+$/.test(origin)) {
    res.writeHead(403).end();
    return;
  }
  if (origin) res.setHeader('Access-Control-Allow-Origin', origin);
  if (req.url === '/diagnostics' && req.method === 'OPTIONS' && origin) {
    res.writeHead(204, {
      'Access-Control-Allow-Methods': 'POST',
      'Access-Control-Allow-Headers': 'authorization, content-type',
    }).end();
    return;
  }
  if (req.url !== '/diagnostics' || req.method !== 'POST' || req.headers.authorization !== `Bearer ${token}`) {
    res.writeHead(403).end();
    return;
  }
  try {
    let body = '';
    for await (const chunk of req.setEncoding('utf8')) {
      body += chunk;
      if (body.length > 4096) { res.writeHead(413).end(); return; }
    }
    const entry = parseDiagnostic(JSON.parse(body));
    if (!entry) { res.writeHead(400).end(); return; }
    if ((statSync(path, { throwIfNoEntry: false })?.size ?? 0) > 512 * 1024) {
      renameSync(path, `${path}.previous`);
    }
    appendFileSync(path, `${JSON.stringify(entry)}\n`, { mode: 0o600 });
    res.writeHead(204).end();
  } catch {
    res.writeHead(400).end();
  }
});

server.on('error', error => {
  console.error(`Could not start the local diagnostics receiver: ${error.code ?? 'unknown error'}`);
  process.exitCode = 1;
});
server.listen(43127, '127.0.0.1', () => {
  console.log(`Perch developer logs: ${path}`);
  const child = spawn(process.execPath, ['node_modules/wxt/bin/wxt.mjs', ...process.argv.slice(2)], {
    stdio: 'inherit', env: { ...process.env, ANYBOT_DEV_LOG_TOKEN: token },
  });
  child.on('error', () => { process.exitCode = 1; server.close(); });
  child.on('exit', code => { process.exitCode = code ?? 0; server.close(); });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => { child.kill(signal); server.close(); });
  }
});
