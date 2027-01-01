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
  /** Takes the place of this one part of the site, in the page's own flow: same spot, same size rules, the rest of the page untouched. The original stays in the page, hidden, so its controls can still be pressed. */
  section?: string;
  /** Whether it may become taller than what was there. Left out, a strip or card grows, and what scrolled by itself keeps its size. */
  grow?: boolean;
  /** Covers the whole window. Only when the user wants the entire page to be another one. */
  over?: 'page' | (string & {});
  /** Or goes into the page's flow. */
  into?: string; position?: 'before' | 'after' | 'prepend' | 'append' | 'replace';
};
const sheet = (css: string) => { const made = new CSSStyleSheet(); made.replaceSync(css); return made; };

/** Shows components on the site, sealed off from its styles, scripts' key shortcuts included. With none of `section`, `over` and `into` they float freely: use Window or Dialog. */
export async function mount(mod: Mod, ui: ReactNode, { theme, css = '', section, grow, over, into, position = 'append' }: MountOptions) {
  await mod.ready;
  const cover = over === 'page', part = section ?? (over && !cover ? over : undefined), flow = !!part || !!into;
  const host = part ? mod.section(part, { grow }) : document.createElement('div');
  host.dataset.anybotUi = mod.name;
  if (cover) host.dataset.over = 'page';
  const colors = sheet(''), styles = [sheet(base), colors, sheet(css)];
  const paint = () => colors.replaceSync(themeCss('light' in theme ? dark.matches ? theme.dark : theme.light : theme));
  const dark = matchMedia('(prefers-color-scheme: dark)');
  paint();
  mod.listen(dark, 'change', paint);
  const open = (at: HTMLElement) => { const root = at.attachShadow({ mode: 'open' }); root.adoptedStyleSheets = styles; return root; };
  const floating = (level: number) => `all:initial!important;display:block!important;position:fixed!important;z-index:${level}!important;inset:0!important;${cover ? '' : 'width:0!important;height:0!important;'}`;
  const root = open(host), box = document.createElement('div'), layer = document.createElement('div');
  box.className = cover ? 'ui full' : part ? 'ui part' : 'ui';
  layer.className = 'ui layer';
  root.append(box);
  if (!flow) host.style.cssText = floating(cover ? 900 : 950);
  else if (!part) host.style.cssText = 'all:initial!important;display:block!important';
  // Windows, dialogs and menus live beside the rest, so that no pane clips them. What is part of the page's flow has them
  // in a place of their own: whatever the site does to the boxes around it, they lie on top.
  const above = flow ? document.createElement('div') : host;
  if (flow) { above.dataset.anybotUi = mod.name; above.style.cssText = floating(950); open(above).append(layer); mod.place('append', 'body', above); } else root.append(layer);
  // Typing here must not trigger the site's own shortcuts.
  for (const type of ['keydown', 'keyup', 'keypress', 'input', 'paste', 'copy', 'cut']) for (const at of new Set([host, above])) at.addEventListener(type, event => event.stopPropagation());
  if (!part) mod.place(position, into ?? 'body', host);
  const app = createRoot(box);
  // The page keeps its length until there is something to show, so that nobody loses their place.
  if (part && !host.hasAttribute('data-bound')) { box.style.minHeight = `${host.dataset.tall ?? 0}px`; setTimeout(() => box.style.removeProperty('min-height'), 400); }
  app.render(<Layer.Provider value={layer}>{ui}</Layer.Provider>);
  mod.cleanup(() => app.unmount());
  return host;
}
