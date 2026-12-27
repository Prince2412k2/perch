import { readFile } from 'node:fs/promises';
import { strictEqual } from 'node:assert';
import init, { run } from '../runtime/pkg/anybot_shell.js';

const bytes = await readFile(new URL('../runtime/pkg/anybot_shell_bg.wasm', import.meta.url));
await init({ module_or_path: bytes });

// Warm throughput, including string transfer, excluding startup and file I/O.
for (const rows of [100, 1000, 3000]) {
  const input = Array.from({ length: rows }, (_, i) => `item ${i % 71} status ${i % 3}`).join('\n');
  const js = () => [...new Set(input.split('\n').filter(line => line.includes('status 1')))].sort().join('\n');
  const wasm = () => run('grep "status 1" | sort -u', input);
  strictEqual(wasm(), js());
  for (const fn of [js, wasm]) {
    for (let i = 0; i < 20; i++) fn();
    const start = performance.now();
    for (let i = 0; i < 200; i++) fn();
    console.log(`${rows} rows ${fn.name}: ${((performance.now() - start) / 200).toFixed(3)} ms/call`);
  }
}
