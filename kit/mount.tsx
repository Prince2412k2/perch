import type { ReactNode } from 'react';
import { Layer } from './layout';
import { createRoot } from 'react-dom/client';
import base from './kit.css?inline';
import { themeCss, type Theme } from './theme';
import type { Mod } from './site';

export type MountOptions = {
  theme: Theme | { light: Theme; dark: Theme };
  /** Your own styles: import css from './app.css?inline'. They see the same variables and never leak into the site. */
  css?: string;
  /** Lies over one of the site's areas (or the whole 'page') and follows it. The original stays underneath and keeps working. */
  over?: string;
  /** Or goes into the page's flow. */
  into?: string; position?: 'before' | 'after' | 'prepend' | 'append' | 'replace';
};
const sheet = (css: string) => { const made = new CSSStyleSheet(); made.replaceSync(css); return made; };

/** Shows components on the site, sealed off from its styles, scripts' key shortcuts included. With neither `over` nor `into` they float freely: use Window or Dialog. */
export async function mount(mod: Mod, ui: ReactNode, { theme, css = '', over, into, position = 'append' }: MountOptions) {
  await mod.ready;
  const host = document.createElement('div');
  host.dataset.anybotUi = mod.name;
  if (over) host.dataset.over = over;
  const root = host.attachShadow({ mode: 'open' });
  const colors = sheet('');
  const paint = () => colors.replaceSync(themeCss('light' in theme ? dark.matches ? theme.dark : theme.light : theme));
  const dark = matchMedia('(prefers-color-scheme: dark)');
  paint();
  mod.listen(dark, 'change', paint);
  root.adoptedStyleSheets = [sheet(base), colors, sheet(css)];
  const box = document.createElement('div');
  box.className = over ? 'ui full' : 'ui';
  // Windows, dialogs and menus live beside the rest, so that no pane clips them.
  const layer = document.createElement('div');
  layer.className = 'ui layer';
  root.append(box, layer);
  const flow = !!into && !over;
  host.style.cssText = `all:initial!important;display:block!important;${flow ? '' : `position:fixed!important;z-index:${over ? 900 : 950}!important;inset:0!important;${over === 'page' ? '' : over ? '' : 'width:0!important;height:0!important;'}`}`;
  if (over && over !== 'page') {
    let last = '';
    const follow = () => {
      const at = document.querySelector(over)?.getBoundingClientRect();
      const next = at && at.width > 40 && at.height > 40 ? [at.left, at.top, at.width, Math.min(at.height, innerHeight - at.top)].map(Math.round).join() : '';
      if (next === last) return;
      last = next;
      const [x, y, width, height] = next.split(',');
      host.style.setProperty('display', next ? 'block' : 'none', 'important');
      if (next) for (const [name, value] of Object.entries({ left: x, top: y, width, height })) host.style.setProperty(name, `${value}px`, 'important');
    };
    host.style.setProperty('inset', 'auto', 'important');
    follow();
    mod.every(150, follow);
    mod.listen(window, 'resize', follow);
  }
  // Typing here must not trigger the site's own shortcuts.
  for (const type of ['keydown', 'keyup', 'keypress', 'input', 'paste', 'copy', 'cut']) host.addEventListener(type, event => event.stopPropagation());
  mod.place(position, into ?? 'body', host);
  const app = createRoot(box);
  app.render(<Layer.Provider value={layer}>{ui}</Layer.Provider>);
  mod.cleanup(() => app.unmount());
  return host;
}
