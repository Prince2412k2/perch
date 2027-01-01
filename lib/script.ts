// Runs model-written JavaScript in QuickJS (WebAssembly). The script has no DOM, network or
// extension access: everything it does goes through `call`, so approvals still apply.
import { newQuickJSWASMModuleFromVariant, type QuickJSWASMModule } from 'quickjs-emscripten-core';
import variant from '@jitl/quickjs-singlefile-browser-release-sync';

let engine: Promise<QuickJSWASMModule> | undefined;
const load = () => engine ??= newQuickJSWASMModuleFromVariant(variant as any).catch(error => { engine = undefined; throw error; });

const prelude = `
const __run = async (name, arg) => { const r = JSON.parse(await __call(name, JSON.stringify(arg ?? null))); if (r.error) throw new Error(r.error); return r.value; };
const browser = Object.freeze({
  click: (target, options) => __run('step', { ...options, click: target }),
  set: (target, value, options) => __run('step', { ...options, set: target, to: value }),
  press: (key, options) => __run('step', { ...options, press: key }),
  scroll: (to, inside) => __run('step', { scroll: to, to: inside }),
  upload: (target, file) => __run('step', { upload: target, to: file }),
  dialog: (answer, text) => __run('step', { dialog: answer, to: text }),
  markdown: () => __run('markdown'),
  wait: what => __run('step', { wait: what }),
  navigate: url => __run('step', { navigate: url }),
  query: find => __run('query', { find }),
  text: find => __run('text', { find }),
  url: async () => (await __run('where')).url,
});
const shell = (command, text) => __run('shell', { command, text: text === undefined ? undefined : String(text) });
const files = Object.freeze({ read: path => __run('file-read', { path }), write: (path, text) => __run('file-write', { path, text: String(text) }) });
const page = Object.freeze({ call: (name, args) => __run('page-call', { name, args }) });
const console = Object.freeze({ log: (...items) => { __log(items.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' ')); } });
`;

export async function checkScript(code: string): Promise<string | undefined> {
  const vm = (await load()).newContext();
  try {
    const result = vm.evalCode(`(async (args) => {\n${code}\n})`, 'script.js');
    if (result.error) { const error = vm.dump(result.error); result.error.dispose(); return `${error?.name}: ${error?.message}`; }
    result.value.dispose();
  } finally { vm.dispose(); }
}

export async function runScript(options: {
  code: string; args?: unknown; signal: AbortSignal;
  call(name: string, arg: any): Promise<unknown>; onLog?(line: string): void; maxCalls?: number;
}): Promise<{ value?: unknown; error?: string; logs: string[] }> {
  const { signal, call, maxCalls = 400 } = options;
  const module = await load();
  const runtime = module.newRuntime();
  runtime.setMemoryLimit(64 * 1024 * 1024);
  runtime.setMaxStackSize(512 * 1024);
  let slice = 0, calls = 0, live = true;
  runtime.setInterruptHandler(() => signal.aborted || Date.now() > slice);
  const vm = runtime.newContext();
  const logs: string[] = [];
  const pending = new Set<Promise<void>>();
  const pump = () => {
    slice = Date.now() + 3000;
    const jobs = runtime.executePendingJobs();
    if (jobs.error) { logs.push(String(vm.dump(jobs.error)?.message)); jobs.error.dispose(); }
  };
  try {
    vm.newFunction('__log', text => {
      if (logs.length < 100) { const line = vm.getString(text).slice(0, 1000); logs.push(line); options.onLog?.(line); }
    }).consume(fn => vm.setProp(vm.global, '__log', fn));
    vm.newFunction('__call', (name, arg) => {
      const deferred = vm.newPromise();
      const title = vm.getString(name), input = JSON.parse(vm.getString(arg));
      const work = (async () => {
        let reply: string;
        // The promise must reach the script before it settles.
        await null;
        try {
          signal.throwIfAborted();
          if (++calls > maxCalls) throw new Error(`The script made more than ${maxCalls} browser calls.`);
          reply = JSON.stringify({ value: await call(title, input) });
        } catch (error) { reply = JSON.stringify({ error: (error as Error)?.message || 'Stopped' }); }
        if (!live) return;
        vm.newString(reply).consume(text => deferred.resolve(text));
        deferred.dispose();
      })();
      pending.add(work);
      void work.finally(() => pending.delete(work));
      return deferred.handle;
    }).consume(fn => vm.setProp(vm.global, '__call', fn));
    slice = Date.now() + 3000;
    vm.unwrapResult(vm.evalCode(prelude)).dispose();
    const source = `globalThis.__done = undefined; (async (args) => {\n${options.code}\n})(${JSON.stringify(options.args ?? {})})` +
      `.then(value => { globalThis.__done = JSON.stringify({ value }); }, error => { globalThis.__done = JSON.stringify({ error: String(error?.message ?? error) }); }); 0`;
    const started = vm.evalCode(source, 'script.js');
    if (started.error) {
      const error = vm.dump(started.error);
      started.error.dispose();
      return { error: `${error?.name ?? 'Error'}: ${error?.message ?? error}`, logs };
    }
    started.value.dispose();
    for (;;) {
      pump();
      const done = vm.getProp(vm.global, '__done').consume(handle => vm.dump(handle)) as string | undefined;
      if (typeof done === 'string') return { ...JSON.parse(done), logs };
      signal.throwIfAborted();
      if (!pending.size) return { error: 'The script stopped without finishing (it ran too long without a browser call, or awaits something that never happens).', logs };
      await Promise.race(pending);
    }
  } finally {
    live = false;
    // Handles still referenced by unfinished calls make disposal assert; the engine is then discarded.
    try { vm.dispose(); runtime.dispose(); } catch { engine = undefined; }
  }
}
