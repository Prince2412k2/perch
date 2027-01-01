# @anybot/kit

React components for building interface on someone else's site. Import them in main.tsx; React comes with them. They live in a shadow root: the site's CSS cannot reach them, theirs cannot reach the site, and typing in them does not trigger the site's shortcuts. The types below say everything a call needs; the source is in this folder for the rare case that something behaves oddly.

```tsx
import { useState } from 'react';
import { mount, useSite, useStored, useHotkey, operate, text, Bar, Grow, Split, List, Input, Avatar, IconButton, Command } from '@anybot/kit';
import css from './app.css?inline';

const theme = { light: { base: '#ffffff', accent: '#2456d6' }, dark: { base: '#17181b', accent: '#7ea2ff' } };

function App({ mod }) {
  const items = useSite(() => [...document.querySelectorAll('.row')].map(el => ({ el, id: el.id, title: text(el.querySelector('.title')) })));
  const [open, setOpen] = useState('');
  return <List label="Messages" items={items} id={item => item.id} selected={open} row={item => ({ title: item.title })} onOpen={item => { setOpen(item.id); operate(item.el); }}/>;
}
export default mod => mount(mod, <App mod={mod}/>, { theme, css, section: '.main-column' });
```

## mount(mod, ui, options)
- `theme`: `{ base, ink?, accent, font?, display?, mono?, radius?, density?, size?, edges? }` or `{ light, dark }`, which follows the system. Colors are hex. Every other color is derived and kept legible. Most work needs only base and accent: the other defaults are one sans family, 14 px, rows of 38 px and corners of 8. `fonts` has stacks people already have: system, grotesk, geometric, humanist, industrial, rounded, oldstyle, transitional, didone, slab, mono.
- `section: '<selector>'`: takes the place of that one part, in the page's own flow: same spot, same width and size rules, and nothing around it changes. The original stays in the page, hidden, so you can read it and press its buttons. It comes and goes with the part as the site changes pages. This is the way to replace or reshape something. A strip or card grows with your content; what scrolled by itself keeps its size and scrolls yours (`grow: true | false` decides it by hand).
- `over: 'page'`: covers the whole window. Only for a page that is replaced as a whole.
- `into: '<selector>'` with `position`: into the page's flow instead.
- neither: nothing visible by itself; use Window or Dialog.
- `css`: your own rules, from `./app.css?inline`. A plain `import './app.css'` styles the site's page, not your components.

Variables in your css: --bg --surface --raised --hover --active --line --line-strong --ink --muted --faint --accent --accent-text --accent-soft --on-accent --good --warn --bad --shadow --r --r-sm --row --gap --size --font --display --mono. Use them instead of new colors.

## Site
- `useSite(read, { root })`: runs `read` again when the site's DOM changes. Return plain items; keep `el` to operate them. With `mod.site.<fn>()` or fetch use an effect instead.
- `operate(el)` presses a control of the site. `fill(field, value)` types into one. `text(el)` is its clean text.
- `readPage(url?, { root, drop, images })`: any page of this site as `{ title, markdown, links }`, the open one or one fetched by address without leaving. It already leaves out scripts, menus and hidden parts; `root` is the content's selector, `drop` what is still in the way. Use it instead of writing a reader, a Markdown converter or link extraction.
- `useTrail({ root, drop, perPage })`: following links from page to page: `{ page, loading, error, open(url), back, nodes, links, at }`. Every opened page adds its links to the graph.
- `useStored(mod, key, start)` is state that survives. `useHotkey('mod+k' | '/' | 'Escape', fn)`.

## Components
- `Button { kind: solid|outline|quiet, size, icon }` · `IconButton { icon, label }` · `Input { icon, bare, after }` · `Select { options }` · `Switch { on, onChange }` · `Tabs { items: [{id,label,count}], value, onChange, look: pill|line, label }`
- `List { items, id, row, onOpen, selected, label, empty }`: arrow keys, j/k, Enter. `row(item)` returns `{ lead, title, note, meta, actions, strong, layout: stack|wide }`.
- `Avatar { name, src, size }` · `Tag { tone }` · `Kbd` · `Empty { title }` · `Skeleton { rows }` · `Icon { name }` (names in icons.tsx)
- `Bar` + `Grow`: a toolbar. `Split { mod, id, panes: [{ id, main, size, min, hidden, content }] }`: resizable panes that fold on narrow windows.
- `Window { mod, id, title, start, tools, onClose }`: floating, movable, resizable, remembers its place. `Dialog { label, width, onClose }` · `Command { actions, onClose }` · `Menu { label, actions }`; an action is `{ id, label, hint, icon, run }`.
- `Markdown { text, onLink(url) }`: rendered Markdown with working links.
- `Graph { nodes: [{id,label,weight,kind}], links: [{source,target,weight}], onOpen, selected, label, colors, empty }`: pan, zoom, drag, focus on hover, labels that do not collide. Fills its parent. New nodes grow out of what they are linked to; hundreds are fine. A reader with a growing graph is only: `const trail = useTrail({ root: '#content' })`, `<Markdown text={trail.page?.markdown ?? ''} onLink={trail.open}/>` and `<Graph nodes={trail.nodes} links={trail.links} selected={trail.at} onOpen={trail.open} label="Links"/>`.

Compose these into your own components in the change's folder (List.tsx, Reader.tsx, data.ts). When nothing fits, write a new component with the same variables rather than bending one.
