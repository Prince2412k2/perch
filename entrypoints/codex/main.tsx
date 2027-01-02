import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { brand } from '../../lib/brand';
import { Mark } from '../../lib/mark';
import { defaults } from '../../lib/model';
import type { SignIn } from '../../lib/signin';
import { paintPage } from '../../lib/theme';
import '../popup/style.css';
import './style.css';

paintPage();
const given = new URLSearchParams(location.search).get('model'), model = given || defaults.codex;
/** The background does the work and the waiting. This page can be left, closed and opened again. */
const ask = (what: string, more: object = {}) => browser.runtime.sendMessage({ type: 'codex', do: what, ...more }) as Promise<SignIn | undefined>;
const close = () => void browser.tabs.getCurrent().then(tab => tab?.id ? browser.tabs.remove(tab.id) : window.close()).catch(() => window.close());

function Connect() {
  const [now, tell] = useState<SignIn>();
  const [busy, wait] = useState(false), [hint, say] = useState('');
  useEffect(() => { void ask('here', given ? { model: given } : {}).then(view => tell(view ?? { state: 'none' }), () => tell({ state: 'none' })); }, []);
  const state = now?.state;
  useEffect(() => {
    if (state === 'done') { void ask('seen').catch(() => {}); return; }
    if (state !== 'waiting') return;
    // Asking also keeps the background awake while someone looks.
    const timer = setInterval(() => void ask('state').then(view => { if (view) tell(view); }, () => {}), 1500);
    return () => clearInterval(timer);
  }, [state]);
  async function authorize() {
    wait(true); say('');
    try { tell(await ask('start', { model }) ?? { state: 'failed', problem: `${brand} did not answer. Try again.` }); }
    catch { tell({ state: 'failed', problem: `${brand} did not answer. Try again.` }); }
    wait(false);
  }
  if (!now) return null;
  const done = state === 'done', code = state === 'waiting' ? now.code! : '';
  return <main class="device">
    <header><Mark/><strong>{brand}</strong><span class={done ? 'on' : ''}>{done ? 'Connected' : 'Codex'}</span></header>
    <div class="content">
      <h1>{done ? 'You’re connected' : 'Connect your ChatGPT plan'}</h1>
      {done && <p>The chat is ready on every site.</p>}
      {!done && !code && <>
        <p>Allow {brand} to contact OpenAI to sign in and use your ChatGPT plan.</p>
        <button class="primary" disabled={busy} onClick={() => void authorize()}>{busy ? 'Getting a code…' : 'Continue with ChatGPT'}</button>
      </>}
      {code && <>
        <p>Enter this one-time code at OpenAI.</p>
        <div class="code"><output>{code}</output><button onClick={() => navigator.clipboard.writeText(code)
          .then(() => say('Copied.'), () => say('Select the code to copy it.'))}>Copy</button></div>
        <button class="primary" onClick={() => void ask('open').catch(() => say('Could not open OpenAI. Try again.'))}>Open OpenAI ↗</button>
        <p>{brand} keeps waiting, even if you close this page. If OpenAI asks, turn on device-code sign-in in ChatGPT’s security settings.</p>
      </>}
      <p role="status">{hint || (code ? 'Waiting for OpenAI…' : state === 'failed' ? now.problem : '')}</p>
      <button class="reset" onClick={() => { if (code) void ask('cancel').then(close, close); else close(); }}>{done ? 'Close' : 'Cancel'}</button>
    </div>
  </main>;
}
render(<Connect/>, document.getElementById('app')!);
