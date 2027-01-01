// The same agent for a site owner to put on their own site with one script tag. It runs in the visitor's page.
import type { Host } from '../lib/driver';
import { versioned } from '../lib/history';
import { kv, uid } from '../lib/kv';
import { defaults, modelChoices, type Access } from '../lib/model';
import { createPage } from '../lib/page';
import { createSession, type Command } from '../lib/session';
import { applyChanges, siteKey, togglePaused, type Change } from '../lib/site';
import type { UiCommand } from '../lib/ui/App';
import { mount } from '../lib/ui/mount';

export type Options = {
  /** Shown in the chat. */
  name?: string;
  /** What the agent should know about this site. Public: visitors can read it. */
  instructions?: string;
  model?: string;
  /** An OpenAI-compatible base URL that adds the owner's key. Without it, visitors connect their own OpenRouter account. */
  endpoint?: string;
};

const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function signIn() {
  const verifier = encode(crypto.getRandomValues(new Uint8Array(32)));
  sessionStorage.setItem('anybot-verifier', verifier);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const back = new URL(location.href);
  back.searchParams.set('anybot', 'connected');
  location.assign(`https://openrouter.ai/auth?${new URLSearchParams({ callback_url: back.href, code_challenge: encode(new Uint8Array(digest)), code_challenge_method: 'S256' })}`);
}
async function finishSignIn() {
  const url = new URL(location.href);
  const code = url.searchParams.get('code'), verifier = sessionStorage.getItem('anybot-verifier');
  if (url.searchParams.get('anybot') !== 'connected' || !code || !verifier) return;
  sessionStorage.removeItem('anybot-verifier');
  url.searchParams.delete('code');
  url.searchParams.delete('anybot');
  history.replaceState(history.state, '', url);
  const response = await fetch('https://openrouter.ai/api/v1/auth/keys', { method: 'POST', credentials: 'omit',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' }) });
  const key = response.ok ? (await response.json()).key : undefined;
  if (typeof key === 'string') await kv.set('key', key);
}

/** One conversation per tab. A duplicated tab copies sessionStorage, so the lock decides who keeps it. */
async function tabId() {
  const claim = (id: string) => new Promise<boolean>(resolve => {
    if (!navigator.locks) return resolve(true);
    void navigator.locks.request(`anybot-${id}`, { ifAvailable: true }, lock => {
      resolve(!!lock);
      return lock ? new Promise(() => {}) : undefined;
    });
  });
  let id = sessionStorage.getItem('anybot-tab');
  // The previous page of this same tab may still be letting go of the lock.
  for (let tries = 0; id && tries < 5; tries++) { if (await claim(id)) return id; await new Promise(done => setTimeout(done, 100)); }
  id = uid();
  sessionStorage.setItem('anybot-tab', id);
  await claim(id);
  return id;
}

let started = false;
export async function init(options: Options = {}) {
  // The extension already gives this visitor an agent; two would fight over the page.
  if (started || document.querySelector('any-bot')) return;
  started = true;
  await finishSignIn().catch(() => {});
  const changes = applyChanges();
  const storeKey = siteKey(location.origin);
  const access = async (): Promise<Access | undefined> => {
    const model = (!options.endpoint && await kv.get<string>('model')) || options.model || defaults.openrouter;
    if (options.endpoint) return { provider: 'openrouter', secret: '', model, baseUrl: new URL(options.endpoint, location.href).href.replace(/\/$/, '') };
    const secret = await kv.get<string>('key');
    return secret ? { provider: 'openrouter', secret, model } : undefined;
  };
  const host: Host = {
    page: (command, arg) => ui.follow(command, page.run(command, arg)) as any,
    where: async () => ({ title: document.title, url: location.href }),
    async navigate(url) {
      if (new URL(url).origin !== location.origin) throw new Error('This agent only works within this site.');
      location.assign(url);
      // A new document ends this one here; the session then resumes on the next page.
      await new Promise(done => setTimeout(done, 3000));
    },
    async reload() { location.reload(); await new Promise(done => setTimeout(done, 3000)); },
    async travel(by) { if (by === 'back') history.back(); else history.forward(); await new Promise(done => setTimeout(done, 1500)); },
    loaded: () => new Promise(done => setTimeout(done, 150)),
  };
  const sites = versioned({
    get: async (_origin?: string) => await kv.get<Change[]>(storeKey) ?? [],
    async set(_origin: string, next: Change[]) { await kv.set(storeKey, next); ui.changes(next); },
  }, kv);
  const save = (next: Change[]) => sites.set(location.origin, next);
  const showSite = async () => { const learned = await session.memory.load(location.origin);
    ui.site({ origin: location.origin, changes: await sites.get(), tools: learned.tools, learned: learned.runs, versions: await sites.rows(location.origin) }); };
  async function send(message: UiCommand) {
    if (message.type === 'models') return void modelChoices({ provider: 'openrouter' }).then(ui.models, () => ui.models([]));
    if (message.type === 'model') { await kv.set('model', message.id.trim()); return session.account(await access()); }
    if (message.type === 'clear-files' || message.type === 'forget-part') return;
    if (message.type === 'forget-tool') await session.memory.forget(location.origin, message.id);
    else if (message.type === 'forget-learned') await session.memory.clear(location.origin, message.id ? Number(message.id) : undefined);
    else if (message.type === 'restore') await sites.restore(location.origin, message.id);
    else if (message.type === 'toggle-all') await save(togglePaused(await sites.get()));
    else if (message.type === 'remove-change') await save((await sites.get()).filter(item => item.id !== message.id));
    else if (message.type === 'toggle-change') await save((await sites.get()).map(item => item.id === message.id ? { ...item, on: !item.on } : item));
    else return session.command(message as Command);
    await showSite();
  }
  const ui = mount({
    changes, name: options.name, send: message => void send(message), connect: () => void signIn(),
    attach: items => void session.command({ type: 'ui', patch: { attachments: [...session.view().attachments, ...items].slice(-12), panel: { ...session.view().panel, open: true } } }),
    keep: change => void sites.get().then(async list => { await save([...list, change]); await showSite(); }),
  });
  const page = createPage(() => ui.host);
  const session = createSession({
    id: await tabId(), host, store: kv, sites, access, extra: options.instructions,
    emit: patch => ui.view(patch), siteChanged: () => void showSite(),
  });
  ui.view(session.view());
  session.account(await access());
  ui.changes(await sites.get());
  await session.restore();
  await showSite();
}

const tag = document.currentScript as HTMLScriptElement | null;
if (tag && !tag.hasAttribute('data-manual')) {
  const { name, instructions, model, endpoint } = tag.dataset;
  const start = () => void init({ name, instructions, model, endpoint });
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start, { once: true });
}
