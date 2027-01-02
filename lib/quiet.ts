// Trying out its own buttons needs no question as long as they only keep things in this browser. Whether that is so is not
// left to the model or to a name: the change's own code is read first, and whatever it still tries to send while it is tried out is held.
import type { Change, StoredBuild } from './site';

/** What leaves the change's own box: the network, other places, the site's own controls, storage and globals. When in doubt it counts. */
const ways: [RegExp, string][] = [
  [/\b(fetch|XMLHttpRequest|sendBeacon|WebSocket|WebTransport|EventSource|RTCPeerConnection|Worker|SharedWorker|importScripts|BroadcastChannel|postMessage|serviceWorker)\b/, 'sends or loads'],
  [/(?<!\.\s*)\b(operate|fill|readPage|useTrail)\s*\(|import\s*\{[^}]*\b(operate|fill|readPage|useTrail)\b[^}]*\}|import\s*\*/, 'uses the site’s own controls or pages'],
  [/\.\s*(click|submit|requestSubmit|dispatchEvent)\b|\bnew\s+(Mouse|Pointer|Keyboard|Submit|Input)?Event\b/, 'presses something'],
  [/\[\s*(['"`])(?!data-|aria-)[^'"`\n]*\1\s*(\+[^\]]*)?\]\s*(\?\.)?\s*\(/, 'calls something by a built name'],
  [/\blocation\s*(=[^=]|\.\s*(assign|replace|reload|(href|hash|search|pathname)\s*=[^=]))|[=(,]\s*(window\s*\.\s*)?location\s*[;,)\n]|\bhistory\s*\.|\bnavigation\s*\.|\bopen\s*\(\s*['"`]?(https?:|\/)/, 'goes somewhere'],
  [/\b(window|globalThis|self|top|parent|unsafeWindow|document\s*\.\s*defaultView)\b\s*(\?\.)?\s*(\[|\.\s*(?!(innerWidth|innerHeight|scrollX|scrollY|devicePixelRatio|addEventListener|removeEventListener|matchMedia|setTimeout|clearTimeout|setInterval|clearInterval|requestAnimationFrame|cancelAnimationFrame|getComputedStyle|getSelection|location\s*\.\s*(pathname|search|hash|host|hostname|origin|href)\b(?!\s*=[^=]))\b))/, 'uses the site’s own code'],
  [/\b(eval|Function|Reflect|Proxy)\s*\(|\bnew\s+Function\b|\bconstructor\b|\bimport\s*\(|\brequire\s*\(/, 'runs other code'],
  [/\b(localStorage|sessionStorage|indexedDB|cookieStore|caches)\b|\.\s*cookie\b|createObjectURL|\bdownload\b|showSaveFilePicker|navigator\s*\.\s*(share|clipboard)/, 'keeps things outside its own memory'],
  [/\bmod\s*\.\s*(patch|popup)\b|\bmod\s*\[|\bpopup\s*\(/, 'reaches into the site'],
  [/innerHTML|outerHTML|insertAdjacentHTML|document\s*\.\s*write|createElement\s*\(\s*['"`](script|iframe|form|img|link|object|embed)|setAttribute\s*\(\s*['"`](src|href|action|srcdoc)|<\s*(iframe|script|object|embed)\b|<\s*(form|button|input)\b[^>]*\b(action|formAction|formMethod)\b|\bmethod\s*=\s*['"{]*\s*(post|dialog)|new\s+(Image|Audio)\b|\.\s*(src|href|action)\s*=[^=]|\bsrc\s*=\s*\{?\s*[`'"]?[^\n>]*(https?:|\$\{|\+)/, 'adds something that loads or sends'],
];
const known = /^(react|react-dom(\/client)?|react\/jsx-runtime|@anybot\/kit)$/;

/** Why a change may do more than keep things in this browser, or nothing when none of its code can. */
export function reaches(change: Pick<Change, 'js' | 'functions'>, build?: Pick<StoredBuild, 'sources'>, parts: string[] = []): string | undefined {
  const sources = (build?.sources ?? []).filter(file => /\.[jt]sx?$/.test(file.path) && !/\/pipelines\//.test(file.path)).map(file => file.text);
  const code = [change.js ?? '', ...sources, ...parts, ...(change.functions ?? []).filter(item => !item.pipeline).map(item => item.code)].join('\n').replace(/^\s*\/\/.*$/gm, '');
  for (const [, name] of code.matchAll(/\b(?:from|import)\s*['"]([^'"\n]+)['"]/g)) if (!known.test(name!) && !/^(\.{1,2}\/|\/design\/)/.test(name!)) return `uses the library ${name}`;
  for (const [pattern, why] of ways) if (pattern.test(code)) return why;
  // A pipeline only reads, by how it is run. Any other function of the site may do more.
  const reads = new Set((change.functions ?? []).filter(item => item.pipeline && !item.writes).map(item => item.name));
  for (const [, name] of code.matchAll(/\bsite\s*(?:\?\.|\.)\s*(\w+)/g)) if (!reads.has(name!)) return 'calls a function of the site';
  if (/\bmod\s*\.\s*site\b(?!\s*\??\.\s*\w)|\bsite\s*\[|\{[^{}\n]*\bsite\b[^{}\n]*\}\s*=|\banybot\s*[.[]/.test(code)) return 'calls a function of the site';
  if (/<form\b/.test(code) && !/preventDefault/.test(code)) return 'sends a form';
}

/** Runs in the page while such a button is tried: what would change something elsewhere does not get through, and is remembered. */
export const hold = (name: string) => `const key = Symbol.for('anybot.hold'), w = window; if (w[key]) return true;
  const hits = [], undo = [], note = what => { if (hits.length < 5) hits.push(what); };
  const wrap = (object, name, judge) => { const old = object?.[name]; if (typeof old !== 'function') return;
    const next = function (...args) { const no = judge(this, args); if (no) { note(no); return name === 'fetch' ? Promise.reject(new TypeError('Held back during the test')) : name === 'sendBeacon' ? false : name === 'open' ? null : undefined; } return old.apply(this, args); };
    object[name] = next; undo.push(() => { if (object[name] === next) object[name] = old; }); };
  const changes = method => !/^(get|head|options)$/i.test(String(method || 'GET')), verbs = new WeakMap();
  wrap(w, 'fetch', (_, [what, how]) => changes(how?.method ?? (what instanceof Request ? what.method : 'GET')) && 'a request that changes something');
  wrap(XMLHttpRequest.prototype, 'open', (self, [method]) => { verbs.set(self, method); });
  wrap(XMLHttpRequest.prototype, 'send', self => changes(verbs.get(self)) && 'a request that changes something');
  wrap(navigator, 'sendBeacon', () => 'a request that changes something');
  wrap(w, 'open', () => 'another page');
  const mine = node => { for (let at = node; at; at = at.parentNode ?? at.host) if (at.dataset && (at.dataset.anybotUi ?? at.dataset.anybotPart) === ${JSON.stringify(name)}) return true; };
  for (const way of ['submit', 'requestSubmit']) wrap(HTMLFormElement.prototype, way, () => 'a form');
  wrap(HTMLElement.prototype, 'click', self => self.isConnected && !mine(self) && 'a press on the site’s own control');
  const sent = event => { if (!event.defaultPrevented) { event.preventDefault(); note('a form'); } };
  w.addEventListener('submit', sent); undo.push(() => w.removeEventListener('submit', sent));
  w[key] = () => { delete w[key]; undo.forEach(work => work()); return hits; };
  return true;`;
export const release = `return window[Symbol.for('anybot.hold')]?.() ?? [];`;
