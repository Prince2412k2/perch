import { createPage } from '../../lib/page';
import { applyChanges, assetKey, assetsOf, filled, siteKey, type Asset, type Change } from '../../lib/site';
import { savedTheme } from '../../lib/theme';
import { mount } from '../../lib/ui/mount';

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  runAt: 'document_start',
  async main(ctx) {
    // An updated extension leaves its old copy behind on open pages.
    document.querySelectorAll('any-bot').forEach(old => old.remove());
    if (browser.extension?.inIncognitoContext) return;
    const key = siteKey(location.origin);
    const changes = applyChanges();
    let port: ReturnType<typeof browser.runtime.connect> | undefined;
    let running = false, ready = false, replaced = false;
    /** What could not be handed over yet, and how often nobody answered in a row. */
    let unsent: object[] = [], missed = 0, answer: ReturnType<typeof setTimeout> | undefined, again: ReturnType<typeof setTimeout> | undefined;
    const safari = browser.runtime.getURL('/' as any).startsWith('safari-');
    function send(message: object) {
      connect();
      try { if (!port) throw new Error('closed'); port.postMessage(message); }
      catch { unsent = [...unsent, message].slice(-20); drop(); retry(); return; }
      if (/^(ui|send)$/.test((message as { type?: string }).type ?? '')) expect();
    }
    const ui = mount({
      changes, send, connect: () => send({ type: 'connect' }),
      attach: items => send({ type: 'attach', items }), keep: change => send({ type: 'save-style', change }),
      retry: () => { missed = 0; drop(); connect(); }, theme: savedTheme,
      async snap() {
        const data = await browser.runtime.sendMessage({ anybot: 'snap' }) as string | undefined;
        if (!data) throw new Error('No picture');
        return new Blob([Uint8Array.from(atob(data), char => char.charCodeAt(0))], { type: 'image/jpeg' });
      },
    });
    const page = createPage(() => ui.host, false, steps => ui.teach(steps));
    let turn = 0;
    /** With the pictures they name put in. Those lie beside the changes, and are fetched only where there are any. */
    async function show(list: Change[]) {
      const now = ++turn, wanted = assetsOf(list);
      if (!wanted.length) return ui.changes(list);
      const found = await browser.storage.local.get(wanted.map(assetKey));
      if (now === turn) ui.changes(filled(list, Object.fromEntries(wanted.map(id => [id, found[assetKey(id)] as Asset | undefined]))));
    }

    function connect() {
      if (port || replaced) return;
      clearTimeout(again);
      let opened: ReturnType<typeof browser.runtime.connect>;
      try {
        // Without an id this copy has lost its extension. In Chrome that is for good, and the next copy takes over. Safari has been
        // seen to lose the chat right after an answer, so there it stays where it is and goes on trying.
        if (!browser.runtime?.id) { if (!safari) { replaced = true; return ui.remove(); } throw new Error('lost'); }
        opened = port = browser.runtime.connect({ name: 'anybot' });
      } catch { missed++; return retry(); }
      expect();
      opened.onMessage.addListener(message => {
        if (port !== opened) return;
        clearTimeout(answer); answer = undefined; missed = 0; ui.reach(true);
        // Never draw from a partial update alone.
        if (message.full) ready = true;
        if (message.view && ready) { running = (message.view.status ?? (running ? 'running' : '')) === 'running'; ui.view(message.view, message.full); }
        if (message.site) ui.site(message.site);
        if (message.models) ui.models(message.models);
      });
      opened.onDisconnect.addListener(() => {
        void browser.runtime.lastError;
        if (port !== opened) return;
        port = undefined;
        // It went away with a question still open.
        if (answer !== undefined) { clearTimeout(answer); answer = undefined; missed++; return retry(); }
        // An idle worker went to sleep: stay as we are until the user comes back to us.
        if (running) retry();
      });
      for (const message of unsent.splice(0)) send(message);
    }
    /** Something has to come back. The browser can leave a connection open behind which nobody is left. */
    function expect() { answer ??= setTimeout(() => { answer = undefined; missed++; drop(); retry(); }, 5000 + 2000 * Math.min(missed, 5)); }
    /** Slower each time, and only while someone is looking. */
    function retry() {
      if (missed) ui.reach(false);
      clearTimeout(again);
      if (!replaced && document.visibilityState === 'visible') again = setTimeout(connect, Math.min(8000, 500 * 2 ** Math.max(0, missed - 1)));
    }
    function drop() { const old = port; port = undefined; clearTimeout(answer); answer = undefined; try { old?.disconnect(); } catch { /* Gone already. */ } }
    const leave = () => { clearTimeout(again); drop(); };
    const wake = () => { if (document.visibilityState === 'visible') connect(); };
    ctx.addEventListener(document, 'visibilitychange', () => {
      if (document.visibilityState === 'visible') connect();
      else leave();
    });
    // The browser may keep this page for the Back button, but never its connection.
    ctx.addEventListener(window, 'pagehide', leave);
    ctx.addEventListener(window, 'pageshow', wake);
    ctx.addEventListener(window, 'focus', wake);
    ui.host.addEventListener('pointerdown', wake);
    // Only a newer copy of this script says so; then the page is its own. Nothing here asks ctx whether it is still valid: that
    // would end this copy as soon as the browser hides the extension's id for a moment.
    ctx.onInvalidated(() => { replaced = true; leave(); ui.remove(); });

    browser.runtime.onMessage.addListener((message, _sender, respond) => {
      if (replaced) return;
      if (message?.anybot === 'start') ui.start(message.tool === 'draw' ? 'draw' : 'pick');
      if (message?.anybot !== 'page') return;
      ui.follow(message.command, page.run(message.command, message.arg)).then(value => respond({ value: value ?? null }), error => respond({ error: String(error?.message ?? error) }));
      return true;
    });
    browser.storage.onChanged.addListener((updated, area) => {
      if (area === 'local' && updated[key]) void show((updated[key].newValue ?? []) as Change[]);
    });
    if (document.visibilityState === 'visible') connect();
    await show(((await browser.storage.local.get(key))[key] ?? []) as Change[]);
  },
});
