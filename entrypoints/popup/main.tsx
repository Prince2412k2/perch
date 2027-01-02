import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { brand } from '../../lib/brand';
import { Mark } from '../../lib/mark';
import { checkAddress, codexModels, defaults, firstModel, modelChoices, modelName, openRouterModels, services } from '../../lib/model';
import '../../lib/providers';
import { changeModel, getConnection, saveSettings } from '../../lib/settings';
import { logDiagnostic } from '../../lib/diagnostics';
import { paintPage } from '../../lib/theme';
import './style.css';

paintPage();

const page = new URLSearchParams(location.search).has('page');
const finish = () => { if (!page) return window.close(); void browser.tabs.getCurrent().then(tab => { if (tab?.id) void browser.tabs.remove(tab.id); }); };

function Popup() {
  const oauth = !import.meta.env.SAFARI && !!browser.identity?.launchWebAuthFlow;
  const [manual, setManual] = useState(!oauth);
  const [connected, setConnected] = useState(false);
  // 'openrouter', 'codex' or the name of another service.
  const [provider, select] = useState('openrouter');
  const [saved, setSaved] = useState<string>();
  const [address, setAddress] = useState('');
  const service = services[provider];
  const [key, setKey] = useState('');
  const [model, setModel] = useState(defaults.openrouter);
  const [busy, wait] = useState(true);
  const [status, report] = useState('');
  const [models, list] = useState<string[]>([]);
  useEffect(() => {
    if (provider === 'codex') list(codexModels);
    else if (provider === 'openrouter') openRouterModels().then(found => list(found.map(model => model.id)), () => list([]));
    else if (service?.models) list(Object.keys(service.models));
    else list([]);
  }, [provider]);
  /** A server of one's own is asked for its models once its address is there. */
  async function lookUp() {
    try { list((await modelChoices({ provider: 'api', via: provider, baseUrl: address ? checkAddress(address) : undefined, secret: key.trim() })).map(model => model.id)); report(''); }
    catch { report('Could not list the models there. You can still type the model name.'); }
  }
  const [visible, reveal] = useState(false);
  useEffect(() => {
    void Promise.all([getConnection(), browser.storage.session?.get('authError').catch(() => undefined)]).then(([saved, data]) => {
      if (saved) {
        const choice = saved.provider === 'api' ? saved.via : saved.provider;
        setModel(modelName(saved.provider, saved.model)); setConnected(true); select(choice); setSaved(choice);
        if (saved.provider === 'api') setAddress(saved.baseUrl ?? '');
      }
      if (data?.authError && !saved) report('Sign-in didn’t complete. Try again or use an API key.');
    }).catch(() => report('Extension storage is unavailable.')).finally(() => wait(false));
  }, []);

  async function connect() {
    const name = modelName(provider === 'codex' ? 'codex' : 'openrouter', model);
    if (busy || !name) return;
    if (service) {
      wait(true); report('');
      try {
        // The saved key stays where it is: this page can use it for another model, but never sees it.
        const old = await getConnection(), secret = key.trim(), kept = !secret && old?.provider === 'api' && old.via === provider;
        if (!secret && !kept && !service.keyless) return report('Enter your key.');
        let baseUrl: string | undefined;
        if (service.ownAddress) {
          if (!address.trim() && !service.baseUrl) return report('Enter the server’s address.');
          try { baseUrl = address.trim() ? checkAddress(address) : undefined; } catch (error) { return report((error as Error).message); }
          // A key kept for one address is never sent to another without being typed again.
          if (kept && old.keyed && old.baseUrl !== baseUrl) return report('Enter the key again for the new address.');
        }
        const next = { provider: 'api' as const, via: provider, model: name, ...(baseUrl && { baseUrl }) };
        if (!kept || !await changeModel(next, name)) {
          if (kept && old.keyed) return report('Enter the key again.');
          await saveSettings({ ...next, secret });
        }
        setConnected(true); setSaved(provider); setModel(name); setKey('');
        finish();
      } catch { report(`Could not save the provider connection. Reload ${brand} and try again.`); }
      finally { wait(false); }
      return;
    }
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
        if (!await changeModel({ provider: 'codex', model: name, expires: 0 }, name)) { setConnected(false); return report('Codex session expired. Connect again.'); }
      } else if (!connected && !manual) {
        const ok = await browser.runtime.sendMessage({ type: 'oauth', model: name });
        if (!ok) return report('Sign-in didn’t complete. Try again or use an API key.');
      } else {
        const kept = connected && await changeModel({ provider: 'openrouter', model: name }, name);
        if (!kept && !key.trim()) { setConnected(false); return report('Enter your OpenRouter key.'); }
        if (!kept) await saveSettings({ provider: 'openrouter', secret: key.trim(), model: name });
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
          const selected = e.currentTarget.value;
          select(selected); setConnected(selected === saved); setKey(''); setAddress(''); report('');
          setModel(selected === 'codex' ? defaults.codex : selected === 'openrouter' ? defaults.openrouter : firstModel(selected));
        }}><option value="openrouter">OpenRouter</option><option value="codex">Codex · ChatGPT plan (experimental)</option>
          <optgroup label="With your own key or server">{Object.entries(services).map(([id, item]) => <option value={id}>{item.name}</option>)}</optgroup></select></label>
        {service?.ownAddress && <label>Server address<input value={address} placeholder={service.baseUrl || 'https://example.com/v1'} spellcheck={false} autoComplete="off" onInput={e => setAddress(e.currentTarget.value)} onBlur={() => void lookUp()}/></label>}
        {service && <label>{service.keyless ? 'Key (if it needs one)' : `${service.name} key`}
          <div class="key"><input {...(visible ? {type:'text' as const} : {type:'password' as const})} value={key} placeholder={connected ? 'Saved. Type to replace' : ''} autoComplete="off" onInput={e => setKey(e.currentTarget.value)}/>
            <button type="button" onClick={() => reveal(!visible)}>{visible ? 'Hide' : 'Show'}</button></div></label>}
        {!connected && provider === 'openrouter' && oauth && <div class="switch">
          <button type="button" aria-pressed={!manual} onClick={() => setManual(false)}>Browser sign-in</button>
          <button type="button" aria-pressed={manual} onClick={() => setManual(true)}>API key</button>
        </div>}
        {!connected && provider === 'openrouter' && manual && <label>OpenRouter key
          <div class="key"><input {...(visible ? {type:'text' as const} : {type:'password' as const})} value={key} placeholder="sk-or-…" autoComplete="off"
            onInput={e => setKey(e.currentTarget.value)} />
            <button type="button" onClick={() => reveal(!visible)}>{visible ? 'Hide' : 'Show'}</button></div>
        </label>}
        <label>Model<input value={model} placeholder={provider === 'codex' ? defaults.codex : service ? 'model name' : 'provider/model'} spellcheck={false} autoComplete="off" list="models"
          onInput={e => setModel(e.currentTarget.value)} /><datalist id="models">{models.map(id => <option value={id}/>)}</datalist></label>
        <button class="primary" disabled={!model.trim() || (provider === 'openrouter' && !connected && manual && !key.trim())}>
          {busy ? 'Connecting…' : connected ? 'Save' : provider === 'codex' ? 'Connect with ChatGPT' : service ? 'Connect' : manual ? 'Connect with key' : 'Continue with OpenRouter'} <b>↗</b>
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
