import { createPage } from '../../lib/page';
import { applyChanges, assetKey, assetsOf, filled, siteKey, type Asset, type Change } from '../../lib/site';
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
    let running = false, ready = false;
    const send = (message: object) => { connect(); port?.postMessage(message); };
    const ui = mount({
      changes, send, connect: () => send({ type: 'connect' }),
      attach: items => send({ type: 'attach', items }), keep: change => send({ type: 'save-style', change }),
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
      if (port || ctx.isInvalid) return;
      const opened = port = browser.runtime.connect({ name: 'anybot' });
      opened.onMessage.addListener(message => {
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
        // An idle worker went to sleep: stay as we are until the user comes back to us.
        if (running && document.visibilityState === 'visible') setTimeout(connect, 500);
      });
    }
    const leave = () => { const old = port; port = undefined; old?.disconnect(); };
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
    ctx.onInvalidated(() => { port = undefined; ui.remove(); });

    browser.runtime.onMessage.addListener((message, _sender, respond) => {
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
