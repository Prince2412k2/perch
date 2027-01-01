import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { startDevice, pollDevice, verification } from '../../lib/device';
import { brand } from '../../lib/brand';
import { Mark } from '../../lib/mark';
import { defaults } from '../../lib/model';
import { saveSettings } from '../../lib/settings';
import { logDiagnostic } from '../../lib/diagnostics';
import '../popup/style.css';
import './style.css';

const params = new URLSearchParams(location.search);
const model = params.get('model') || defaults.codex;

function delay(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    function cancel() { clearTimeout(timer); reject(signal.reason); }
    const timer = setTimeout(() => { signal.removeEventListener('abort', cancel); resolve(); }, ms);
    signal.addEventListener('abort', cancel, { once: true });
  });
}

function Connect() {
  const [code, setCode] = useState('');
  const [status, setStatus] = useState('');
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(false);

  function authorize() {
    void logDiagnostic('auth.started', { provider: 'codex' });
    setRunning(true);
    setStatus('Requesting a device code…');
    setAllowed(true);
  }

  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(300000)]);
    const started = performance.now();
    void (async () => {
      try {
        const device = await startDevice(signal);
        void logDiagnostic('auth.device_ready', { provider: 'codex', outcome: 'ok' });
        setCode(device.code);
        setStatus('Waiting for approval from OpenAI…');
        while (!signal.aborted) {
          await delay(device.interval, signal);
          const settings = await pollDevice(device, model, signal);
          if (!settings) continue;
          await saveSettings(settings);
          await logDiagnostic('auth.finished', { provider: 'codex', outcome: 'ok', ms: performance.now() - started });
          setDone(true); setCode('');
          setStatus('Codex is connected. The chat is ready on every site.');
          return;
        }
      } catch (error) {
        void logDiagnostic('auth.finished', { provider: 'codex', outcome: controller.signal.aborted ? 'stopped'
          : signal.aborted ? 'timeout' : 'failed', ms: performance.now() - started });
        if (controller.signal.aborted) return;
        setCode('');
        setStatus(signal.aborted ? 'The device code expired. Reopen settings to try again.'
          : error instanceof TypeError ? 'Could not reach OpenAI. Check your connection and try again.'
          : (error as Error).message);
        setAllowed(false);
        setRunning(false);
      }
    })();
    return () => controller.abort();
  }, [allowed]);

  return <main class="device">
    <header><Mark/><strong>{brand}</strong><span class={done ? 'on' : ''}>{done ? 'Connected' : 'Codex'}</span></header>
    <div class="content">
      <h1>{done ? 'You’re connected' : 'Connect your ChatGPT plan'}</h1>
      {!running && !done && <>
        <p>Allow {brand} to contact OpenAI to sign in and use your ChatGPT plan.</p>
        <button class="primary" onClick={() => authorize()}>Continue with ChatGPT</button>
      </>}
      {code && <>
        <p>Open OpenAI’s verification page and enter this one-time code.</p>
        <div class="code"><output>{code}</output><button onClick={() => navigator.clipboard.writeText(code)
          .then(() => setStatus('Code copied. Waiting for approval…'), () => setStatus('Select the code to copy it.'))}>Copy</button></div>
        <a class="primary" href={verification} target="_blank" rel="noopener noreferrer">Open OpenAI verification ↗</a>
        <p>Keep this tab open while you approve access. If OpenAI asks, enable device-code authorization in ChatGPT security settings.</p>
      </>}
      <p role="status">{status}</p>
      <button class="reset" onClick={() => window.close()}>{done ? 'Close' : 'Cancel'}</button>
    </div>
  </main>;
}
render(<Connect/>, document.getElementById('app')!);
