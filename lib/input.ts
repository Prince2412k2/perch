// Real mouse and keyboard input through the browser's debugger (Chrome and Edge only).
// Some sites ignore scripted events; these are indistinguishable from the user's own.
import { within } from './kv';

const keys: Record<string, { key: string; code: string; vk: number; text?: string }> = {
  enter: { key: 'Enter', code: 'Enter', vk: 13, text: '\r' }, tab: { key: 'Tab', code: 'Tab', vk: 9 },
  escape: { key: 'Escape', code: 'Escape', vk: 27 }, backspace: { key: 'Backspace', code: 'Backspace', vk: 8 },
  delete: { key: 'Delete', code: 'Delete', vk: 46 }, space: { key: ' ', code: 'Space', vk: 32, text: ' ' },
  arrowdown: { key: 'ArrowDown', code: 'ArrowDown', vk: 40 }, arrowup: { key: 'ArrowUp', code: 'ArrowUp', vk: 38 },
  arrowleft: { key: 'ArrowLeft', code: 'ArrowLeft', vk: 37 }, arrowright: { key: 'ArrowRight', code: 'ArrowRight', vk: 39 },
  home: { key: 'Home', code: 'Home', vk: 36 }, end: { key: 'End', code: 'End', vk: 35 },
  pagedown: { key: 'PageDown', code: 'PageDown', vk: 34 }, pageup: { key: 'PageUp', code: 'PageUp', vk: 33 },
};
const modifiers: Record<string, number> = { alt: 1, option: 1, control: 2, ctrl: 2, meta: 4, cmd: 4, command: 4, shift: 8 };

export type Dialog = { type: 'confirm' | 'prompt' | 'beforeunload'; message: string };
export type Seen = { id: number; request: string; method: string; url: string; type: string; status: number; mime: string; body: string };
/** Hides values of fields that look like credentials. */
export const redact = (text: string) => text.replace(/([\w-]*(?:pass(?:word|wd)?|secret|token|otp|card|cvc|cvv|csrf|xsrf|auth(?!or)|session|api[-_]?key)[\w-]*["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^&,}\s"']+)/gi, '$1[hidden]');

export function realInput(tab: () => number | undefined) {
  const api = (globalThis as any).chrome?.debugger;
  if (!api) return;
  let attached: number | undefined;
  let refused = false;
  const open = new Map<string, string>();
  /** What the page asked its servers for, newest last. */
  let seen: Seen[] = [];
  let serial = 1;
  // Connections that are kept open on purpose never finish; learn them once and stop waiting for them.
  const endless = new Set<string>();
  /** A question of the page's own (alert, confirm, prompt, leaving). While one is open the page stands still. */
  let dialog: Dialog | undefined;
  let answered: string | undefined;
  let news: string[] = [];
  const opened = new Set<() => void>(), closed = new Set<() => void>();
  let heard: string[] | undefined;
  const hear = (kind: string, text: string) => { if (heard && text) heard = [...heard, `${kind}: ${redact(text).slice(0, 600)}`].slice(-60); };
  api.onEvent.addListener((source: { tabId?: number }, method: string, event: any) => {
    if (source.tabId !== attached) return;
    if (method === 'Page.javascriptDialogOpening') {
      // There is nothing to decide about a plain message.
      if (event.type === 'alert') { news.push(`The page said: ${JSON.stringify(String(event.message).slice(0, 400))}`); void send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {}); return; }
      dialog = { type: event.type, message: String(event.message).slice(0, 600) };
      answered = undefined;
      for (const tell of opened) tell();
    }
    if (method === 'Page.javascriptDialogClosed') { if (dialog) answered = event.result ? 'accepted' : 'dismissed'; dialog = undefined; for (const tell of closed) tell(); }
    if (method === 'Runtime.consoleAPICalled' && /^(error|warning|log|info|assert)$/.test(event.type)) hear(event.type, (event.args ?? []).map((arg: any) => arg.value ?? arg.description ?? arg.type).join(' '));
    if (method === 'Runtime.exceptionThrown') hear('exception', event.exceptionDetails?.exception?.description ?? event.exceptionDetails?.text ?? '');
    if (method === 'Log.entryAdded' && /^(error|warning)$/.test(event.entry?.level)) hear(event.entry.level, `${event.entry.text} ${event.entry.url ?? ''}`);
    if (method === 'Network.requestWillBeSent' && /^(XHR|Fetch|Document)$/.test(event.type)) {
      const address = event.request.url.split(/[?#]/)[0];
      if (!endless.has(address)) open.set(event.requestId, address);
      seen = [...seen, { id: serial++, request: event.requestId, method: event.request.method, url: event.request.url, type: event.type, status: 0, mime: '', body: event.request.postData ?? '' }].slice(-200);
    }
    if (method === 'Network.responseReceived') {
      const found = seen.findLast(item => item.request === event.requestId);
      if (found) { found.status = event.response.status; found.mime = event.response.mimeType; }
    }
    if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') open.delete(event.requestId);
  });
  api.onDetach.addListener((source: { tabId?: number }, reason: string) => {
    if (source.tabId !== attached) return;
    attached = undefined; dialog = undefined;
    // The user dismissed the browser's debugging notice: respect that for the rest of the task.
    if (reason === 'canceled_by_user') refused = true;
  });
  // While a page shows a dialog, the browser does not answer. The input itself has been delivered by then.
  const send = (method: string, params: object) => within<unknown>(method === 'Page.printToPDF' ? 30000 : 5000, api.sendCommand({ tabId: attached }, method, params), () => undefined);
  /** Input is not answered while the dialog that it opened is waiting. */
  async function touch(method: string, params: object) {
    if (dialog) return;
    let tell = () => {};
    const stop = new Promise<void>(done => { tell = done; opened.add(done); });
    try { await Promise.race([send(method, params), stop]); } finally { opened.delete(tell); }
  }
  async function release() {
    const id = attached;
    attached = undefined; dialog = undefined;
    if (id !== undefined) await api.detach({ tabId: id }).catch(() => {});
  }
  return {
    async ready() {
      const id = tab();
      if (refused || id === undefined) return false;
      if (attached === id) return true;
      await release();
      try {
        await within<void>(5000, api.attach({ tabId: id }, '1.3'), () => { throw new Error('The debugger did not attach'); });
        attached = id;
        open.clear();
        seen = [];
        await Promise.all([send('Network.enable', {}), send('Page.enable', {})]);
        // The notice moves the page; let it land before anything is aimed.
        await new Promise(done => setTimeout(done, 200));
        return true;
      } catch { return false; }
    },
    async idle() {
      const deadline = Date.now() + 4000;
      while (attached !== undefined && !dialog && open.size && Date.now() < deadline) await new Promise(done => setTimeout(done, 80));
      const done = !open.size;
      if (attached !== undefined && !dialog) for (const address of open.values()) endless.add(address);
      open.clear();
      return done;
    },
    async click(x: number, y: number, how?: string) {
      open.clear();
      const mac = /mac/i.test(navigator.platform || navigator.userAgent);
      const right = how === 'right', at = { x, y, button: right ? 'right' : 'left', clickCount: 1, pointerType: 'mouse', modifiers: how === 'shift' ? 8 : how === 'control' ? (mac ? 4 : 2) : 0 };
      await touch('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      await touch('Input.dispatchMouseEvent', { ...at, type: 'mousePressed', buttons: right ? 2 : 1 });
      await touch('Input.dispatchMouseEvent', { ...at, type: 'mouseReleased' });
      if (how !== 'double') return;
      await touch('Input.dispatchMouseEvent', { ...at, type: 'mousePressed', buttons: 1, clickCount: 2 });
      await touch('Input.dispatchMouseEvent', { ...at, type: 'mouseReleased', clickCount: 2 });
    },
    wheel: async (x: number, y: number, by: number) => { await touch('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: by }); },
    move: async (x: number, y: number) => { await touch('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); },
    async drag(from: { x: number; y: number }, to: { x: number; y: number }) {
      open.clear();
      const at = { button: 'left', clickCount: 1, pointerType: 'mouse' };
      await touch('Input.dispatchMouseEvent', { type: 'mouseMoved', ...from });
      await touch('Input.dispatchMouseEvent', { ...at, ...from, type: 'mousePressed', buttons: 1 });
      for (let i = 1; i <= 10; i++) await touch('Input.dispatchMouseEvent', { ...at, type: 'mouseMoved', buttons: 1, x: from.x + (to.x - from.x) * i / 10, y: from.y + (to.y - from.y) * i / 10 });
      await touch('Input.dispatchMouseEvent', { ...at, ...to, type: 'mouseReleased' });
    },
    /** Pretends the window is this wide; without a width it is itself again. */
    async width(width?: number) { await send(width ? 'Emulation.setDeviceMetricsOverride' : 'Emulation.clearDeviceMetricsOverride', width ? { width, height: 0, deviceScaleFactor: 0, mobile: false } : {}); },
    type: async (text: string) => { await touch('Input.insertText', { text }); },
    async key(combo: string) {
      open.clear();
      const parts = combo.length > 1 ? combo.split('+').map(part => part.trim()) : [combo];
      const name = parts.pop()!;
      const mask = parts.reduce((sum, part) => sum | (modifiers[part.toLowerCase()] ?? 0), 0);
      const known = keys[name.toLowerCase().replace(/[\s_-]/g, '')];
      if (!known && [...name].length !== 1) throw new Error(`Unknown key "${name}".`);
      const { key, code, vk, text } = known ?? { key: name, code: /[a-z]/i.test(name) ? `Key${name.toUpperCase()}` : '', vk: name.toUpperCase().charCodeAt(0), text: name };
      const base = { key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: mask };
      const typed = mask & ~8 ? undefined : text;
      await touch('Input.dispatchKeyEvent', { ...base, type: typed ? 'keyDown' : 'rawKeyDown', ...(typed && { text: typed }) });
      await touch('Input.dispatchKeyEvent', { ...base, type: 'keyUp' });
    },
    /** Also works while the user looks at another tab. */
    async picture() {
      const reply = await send('Page.captureScreenshot', { format: 'jpeg', quality: 70 }) as { data: string } | undefined;
      return reply?.data;
    },
    dialog: () => dialog,
    /** Something the page said or did by itself since the last time. */
    news() { const all = news; news = []; return all; },
    async answer(accept: boolean, text?: string) { await send('Page.handleJavaScriptDialog', { accept, ...(text !== undefined && { promptText: text }) }); dialog = undefined; },
    /** Waits for the user to answer the page's own dialog. */
    async answeredByUser(ms: number, signal: AbortSignal) {
      if (!dialog) return answered;
      let tell = () => {};
      await within<void>(ms, new Promise<void>(done => { tell = done; closed.add(done); signal.addEventListener('abort', () => done(), { once: true }); }), () => {}).finally(() => closed.delete(tell));
      return dialog ? undefined : answered;
    },
    /** Switched on only for this moment: a site can notice it. The browser then repeats what it kept. */
    async console() {
      heard = [];
      try {
        await Promise.all([send('Runtime.enable', {}), send('Log.enable', {})]);
        await new Promise(done => setTimeout(done, 250));
        return heard;
      } finally { heard = undefined; await Promise.all([send('Runtime.disable', {}), send('Log.disable', {})]).catch(() => {}); }
    },
    async pdf() {
      const reply = await send('Page.printToPDF', { printBackground: true, preferCSSPageSize: true }) as { data: string } | undefined;
      if (!reply?.data) throw new Error('The browser could not print this page.');
      return reply.data;
    },
    requests: () => seen,
    async body(id: number) {
      const found = seen.find(item => item.id === id);
      if (!found) throw new Error(`There is no request ${id}. List them again.`);
      const reply = await send('Network.getResponseBody', { requestId: found.request }).catch(() => undefined) as { body: string; base64Encoded: boolean } | undefined;
      if (!reply || reply.base64Encoded) throw new Error('The browser no longer has this reply as text. Repeat what caused it, then ask again.');
      return { seen: found, text: reply.body };
    },
    async finish() { refused = false; await release(); },
  };
}
