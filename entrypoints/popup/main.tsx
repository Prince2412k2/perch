import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { brand } from '../../lib/brand';
import { Mark } from '../../lib/mark';
import { codexModels, defaults, modelName, openRouterModels, type Provider } from '../../lib/model';
import { getSettings, saveSettings } from '../../lib/settings';
import { logDiagnostic } from '../../lib/diagnostics';
import './style.css';

const page = new URLSearchParams(location.search).has('page');
const finish = () => { if (!page) return window.close(); void browser.tabs.getCurrent().then(tab => { if (tab?.id) void browser.tabs.remove(tab.id); }); };

function Popup() {
  const oauth = !import.meta.env.SAFARI && !!browser.identity?.launchWebAuthFlow;
  const [manual, setManual] = useState(!oauth);
  const [connected, setConnected] = useState(false);
  const [provider, select] = useState<Provider>('openrouter');
  const [saved, setSaved] = useState<Provider>();
  const [key, setKey] = useState('');
  const [model, setModel] = useState(defaults.openrouter);
  const [busy, wait] = useState(true);
  const [status, report] = useState('');
  const [models, list] = useState<string[]>([]);
  useEffect(() => {
    if (provider === 'codex') list(codexModels);
    else openRouterModels().then(found => list(found.map(model => model.id)), () => list([]));
  }, [provider]);
  const [visible, reveal] = useState(false);
  useEffect(() => {
    void Promise.all([getSettings(), browser.storage.session?.get('authError').catch(() => undefined)]).then(([saved, data]) => {
      if (saved) {
        setModel(modelName(saved.provider, saved.model)); setConnected(true); select(saved.provider); setSaved(saved.provider);
      }
      if (data?.authError && !saved) report('Sign-in didn’t complete. Try again or use an API key.');
    }).catch(() => report('Extension storage is unavailable.')).finally(() => wait(false));
  }, []);

  async function connect() {
    const name = modelName(provider, model);
    if (busy || !name) return;
    const manualConnect = provider === 'openrouter' && manual && !connected;
    if (manualConnect) void logDiagnostic('auth.started', { provider });
    wait(true); report('');
    try {
      if (provider === 'codex' && !connected) {
        const params = new URLSearchParams({ model: name });
        await browser.tabs.create({ url: browser.runtime.getURL('/codex.html') + `?${params}` });
        window.close();
        return;
      }
      if (provider === 'codex') {
        const current = await getSettings();
        if (current?.provider !== 'codex') { setConnected(false); return report('Codex session expired. Connect again.'); }
        if (current.model !== name) await saveSettings({ ...current, model: name });
      } else if (!connected && !manual) {
        const ok = await browser.runtime.sendMessage({ type: 'oauth', model: name });
        if (!ok) return report('Sign-in didn’t complete. Try again or use an API key.');
      } else {
        const saved = await getSettings();
        const secret = connected && saved?.provider === 'openrouter' ? saved.secret : key.trim();
        if (!secret) return report('Enter your OpenRouter key.');
        if (saved?.provider !== 'openrouter' || saved.secret !== secret || saved.model !== name) {
          await saveSettings({ provider: 'openrouter', secret, model: name });
        }
      }
      if (manualConnect) await logDiagnostic('auth.finished', { provider, outcome: 'ok' });
      setConnected(true); setSaved(provider); setModel(name); setKey('');
      finish();
    } catch {
      if (manualConnect) void logDiagnostic('auth.finished', { provider, outcome: 'failed' });
      report(provider === 'codex' && !connected
        ? `Could not open the Codex sign-in tab. Reload ${brand} and try again.`
        : `Could not save the provider connection. Reload ${brand} and try again.`);
    }
    finally { wait(false); }
  }

  if (new URLSearchParams(location.search).has('code')) return <main>
    <header><Mark/><strong>{brand}</strong></header>
    <form onSubmit={event => { event.preventDefault(); void (browser.permissions as any).request({ permissions: ['userScripts'] }); }}>
      <h1>Turn on custom code</h1><p>Lets {brand} run code on pages after you approve it.</p><button class="primary">Turn on</button></form>
  </main>;
  return <main>
    <header><Mark/><strong>{brand}</strong><span class={connected ? 'on' : ''}>{connected ? 'Connected' : 'Setup'}</span></header>
    <form onSubmit={e => { e.preventDefault(); void connect(); }}>
      <h1>{connected ? 'Chat settings' : 'Connect a provider'}</h1>
      <p>{connected ? 'This connection works across sites.' : 'Connect once for this browser profile.'}</p>
      <fieldset disabled={busy}>
        <label>Provider<select value={provider} onChange={e => {
          const selected = e.currentTarget.value as Provider;
          select(selected); setConnected(selected === saved); setKey(''); report('');
          setModel(selected === 'codex' ? defaults.codex : defaults.openrouter);
        }}><option value="openrouter">OpenRouter</option><option value="codex">Codex · ChatGPT plan (experimental)</option></select></label>
        {!connected && provider === 'openrouter' && oauth && <div class="switch">
          <button type="button" aria-pressed={!manual} onClick={() => setManual(false)}>Browser sign-in</button>
          <button type="button" aria-pressed={manual} onClick={() => setManual(true)}>API key</button>
        </div>}
        {!connected && provider === 'openrouter' && manual && <label>OpenRouter key
          <div class="key"><input {...(visible ? {type:'text' as const} : {type:'password' as const})} value={key} placeholder="sk-or-…" autoComplete="off"
            onInput={e => setKey(e.currentTarget.value)} />
            <button type="button" onClick={() => reveal(!visible)}>{visible ? 'Hide' : 'Show'}</button></div>
        </label>}
        <label>Model<input value={model} placeholder={provider === 'codex' ? defaults.codex : 'provider/model'} spellcheck={false} autoComplete="off" list="models"
          onInput={e => setModel(e.currentTarget.value)} /><datalist id="models">{models.map(id => <option value={id}/>)}</datalist></label>
        <button class="primary" disabled={!model.trim() || (provider === 'openrouter' && !connected && manual && !key.trim())}>
          {busy ? 'Connecting…' : connected ? 'Save' : provider === 'codex' ? 'Connect with ChatGPT' : manual ? 'Connect with key' : 'Continue with OpenRouter'} <b>↗</b>
        </button>
        {connected && <button class="reset" type="button" onClick={async () => {
          await saveSettings(null);
          await browser.storage.session?.remove(['settings', 'authError', 'pending']).catch(() => {});
          setConnected(false); setSaved(undefined); report(''); reveal(false);
        }}>Disconnect</button>}
      </fieldset>
      {status && <p role="status">{status}</p>}
    </form>
    <footer>{!!(globalThis as any).chrome?.sidePanel && !page && <><a href="#" onClick={async event => {
      event.preventDefault();
      const { id } = await browser.windows.getCurrent();
      await (globalThis as any).chrome.sidePanel.open({ windowId: id });
      window.close();
    }}>Open in side panel</a> · </>}<a href={browser.runtime.getURL('/diagnostics.html')} target="_blank" rel="noopener">Developer logs ↗</a></footer>
  </main>;
}
render(<Popup/>, document.getElementById('app')!);
