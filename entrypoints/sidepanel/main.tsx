import { render } from 'preact';
import type { View } from '../../lib/session';
import type { ModelChoice } from '../../lib/labels';
import { App, type Site } from '../../lib/ui/App';
import { followTheme, savedTheme, type Theme } from '../../lib/theme';
import '../../lib/ui/ui.css';

let view: View | undefined, site: Site | undefined, models: ModelChoice[] | undefined;
let theme: Theme = 'auto', night = false;
const shade = followTheme((next, dark) => { theme = next; night = dark; draw(); }, savedTheme.watch);
let port: ReturnType<typeof browser.runtime.connect> | undefined;
const send = (message: object) => { connect(); port!.postMessage(message); };
function draw() {
  if (view) render(<div class="root" data-night={night ? '' : undefined}><App theme={theme} setTheme={next => { shade.set(next); savedTheme.save(next); }} view={view} site={site} models={models} surface="panel" send={send} canDraw start={tool => send({ type: 'start', tool })} connect={() => send({ type: 'connect' })}/></div>, document.getElementById('app')!);
}
function connect() {
  if (port) return;
  const opened = port = browser.runtime.connect({ name: 'anybot' });
  opened.onMessage.addListener(message => {
    if (message.view && (view || message.full)) view = { ...(message.full ? {} as View : view!), ...message.view, ...('approval' in message.view && !message.view.approval && { approval: undefined }) };
    if (message.site) site = message.site;
    if (message.models) models = message.models;
    draw();
  });
  opened.onDisconnect.addListener(() => { void browser.runtime.lastError; port = undefined; if (document.visibilityState === 'visible') setTimeout(connect, 500); });
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') connect(); });
connect();
