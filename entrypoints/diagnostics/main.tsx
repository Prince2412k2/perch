import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { clearDiagnostics, enableDiagnostics, getDiagnostics, type Diagnostic } from '../../lib/diagnostics';
import { brand } from '../../lib/brand';
import { Mark } from '../../lib/mark';
import './style.css';

function Logs() {
  const [entries, setEntries] = useState<Diagnostic[]>([]);
  const [enabled, setEnabled] = useState(false);
  const [status, setStatus] = useState('');
  const [filter, setFilter] = useState('');
  const visible = entries.filter(entry => JSON.stringify(entry).toLowerCase().includes(filter.trim().toLowerCase()));

  function update(state: Awaited<ReturnType<typeof getDiagnostics>>) {
    setEnabled(state.enabled);
    setEntries(state.entries);
  }

  useEffect(() => {
    const refresh = () => {
      if (!document.hidden) void getDiagnostics().then(update).catch(() => setStatus('Developer log storage is unavailable.'));
    };
    refresh();
    const timer = window.setInterval(refresh, 1200);
    document.addEventListener('visibilitychange', refresh);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, []);

  return <main>
    <header><Mark/><div><strong>{brand}</strong><h1>Developer logs</h1></div></header>
    <p>Events are saved locally in this browser. Logs include the last 400 events and omit page URLs, page text, prompts, tool arguments, and credentials.</p>
    <div class="toolbar">
      <label><input type="checkbox" checked={enabled} onChange={e => {
        void enableDiagnostics(e.currentTarget.checked).then(update)
          .catch(() => setStatus('Could not change logging settings.'));
      }}/> Record diagnostics</label>
      <input aria-label="Filter events" placeholder="Filter by event, task, or tool…" value={filter}
        onInput={e => setFilter(e.currentTarget.value)}/>
      <button disabled={!visible.length} onClick={() => {
        void navigator.clipboard.writeText(JSON.stringify(visible, null, 2))
          .then(() => setStatus('Event JSON copied.'), () => setStatus('Clipboard access failed.'));
      }}>Copy JSON</button>
      <button disabled={!visible.length} onClick={() => {
        const url = URL.createObjectURL(new Blob([JSON.stringify(visible, null, 2)], { type: 'application/json' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = `perch-diagnostics-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }}>Export JSON</button>
      <button disabled={!entries.length} onClick={() => {
        void clearDiagnostics().then(state => { update(state); setStatus('Logs cleared.'); })
          .catch(() => setStatus('Could not clear logs.'));
      }}>Clear logs</button>
    </div>
    <p role="status">{status}</p>
    {visible.length ? <div class="events"><table>
      <thead><tr><th>Time</th><th>Task</th><th>Event</th><th>Details</th></tr></thead>
      <tbody>{visible.slice().reverse().map(({ at, task, event, ...details }, index) =>
        <tr key={`${at}-${index}`}><td>{new Date(at).toLocaleTimeString()}</td><td>{task ?? '—'}</td><td>{event}</td>
          <td>{Object.entries(details).map(([name, value]) => `${name}=${value}`).join(' · ') || '—'}</td></tr>)}</tbody>
    </table></div> : <p class="empty">{entries.length ? 'No matching events.' :
      enabled ? `No events yet. Run a task in ${brand}.` : 'Turn on recording to start collecting events.'}</p>}
  </main>;
}

render(<Logs/>, document.getElementById('app')!);
