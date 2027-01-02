// The menu: what was changed on this site and how to go back, what Perch knows, and what it can use.
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { nextTheme, type Theme } from '../theme';
import { functionsIn, type Site, type SiteCommand } from './App';
import { paused } from '../site';
import { stepsOf } from '../mods';
import { Icon, IconButton } from './art';
import { Tree } from './Tree';
import { folder, rise, type Tint } from './tint';

export type Tab = 'history' | 'skills' | 'tools';
/** Each is a folder, with its tab between `from` and `to`. The chat is one too: its tab is the face, and always the furthest back. */
const tabs: { id: Tab; name: string; tint: Tint; from: number; to: number }[] = [{ id: 'history', name: 'History', tint: 'done', from: 60, to: 156 }, { id: 'skills', name: 'Skills', tint: 'show', from: 148, to: 234 }, { id: 'tools', name: 'Tools', tint: 'work', from: 226, to: 308 }];
/** How far each folder looks out behind the one before it. */
const step = 7, top = (depth: number) => (tabs.length - depth) * step;

/** The guides and tools are written for the model; these are the same in words for people. One without words shows its own name. */
const guides: Record<string, [string, string]> = {
  'ui-direction': ['Find a design direction', 'A look and a layout that fit this site and you'],
  'ui-build': ['Build interface', 'Boards, readers and panels from ready-made parts'],
  'ui-graphs': ['Draw graphs and charts', 'Pictures that answer a question'],
  'ui-review': ['Check its own work', 'Tries a change out like a person before calling it done'],
};
const uses: Record<string, [string, string]> = {
  check_possible: ['Check what’s possible', 'Before bigger jobs'],
  read: ['Read', 'Text, tables and controls of the page'], act: ['Click and type', 'One step at a time'], run_script: ['Do many steps at once', 'Also across several pages and sites'],
  inspect: ['Look closely', 'How one part of the page is made'], customize: ['Change the site', 'Saved, and back on every visit'], save_tool: ['Make a tool', 'From steps it does again and again'],
  clone_site: ['Copy the site’s code', 'To learn how it works'], shell: ['Search files', 'The site’s code, your files and its notes'], write_file: ['Write files', 'The code of its changes, and notes'], edit_file: ['Edit files', 'Small fixes to them'],
  view_image: ['Look at pictures', 'Yours and the site’s'], run_code: ['Run code in the page', 'For what clicks can’t do'], network: ['Watch the site’s requests', 'Keys and passwords stay hidden'], console: ['Check for errors', 'What the page reports'],
  draw: ['Draw and explain', 'Right on the page, step by step'], save_file: ['Save a file', 'To your downloads'], tabs: ['Use tabs', 'Opens, reads and closes them'], screenshot: ['Look at the page', 'The chat itself is left out'], start_design: ['Study the page', 'Before a new design'], review: ['Try a change out', 'With a real mouse and keyboard'],
};

const shades: Record<Theme, string> = { auto: 'Light or dark, like the system', light: 'Always light', dark: 'Always dark' };

export function Menu({ site, tab, tint, leaving, busy, width, height, send, open, theme, setTheme }: { theme?: Theme; setTheme?(next: Theme): void; site: Site; tab: Tab; /** The colour of the card, which is the folder at the back. */ tint: Tint; /** On its way back to the chat. */ leaving: boolean; busy: boolean; width: number; height: number; send(command: SiteCommand): void; open(tab: Tab): void }) {
  const [up, rising] = useState(false), all = useRef<HTMLDivElement>(null), settled = useRef(false);
  // Measured first, so that it starts from below; turned around halfway it goes on from where it is.
  useLayoutEffect(() => { void all.current!.offsetHeight; rising(!leaving); settled.current = false; if (leaving) return; const timer = setTimeout(() => { settled.current = true; }, 400); return () => clearTimeout(timer); }, [leaving]);
  const pile = useRef(tabs.map(item => item.id));
  if (pile.current[0] !== tab) pile.current = [tab, ...pile.current.filter(id => id !== tab)];
  const depth = (id: Tab) => pile.current.indexOf(id);
  const parts = useRef<HTMLDivElement>(null), bar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (tab !== 'history' && parts.current) parts.current.scrollTop = 0; }, [tab]);
  const short = rise + 60;
  const learned = site.learned ?? [], off = paused(site.changes), versions = site.versions ?? [], made = functionsIn(site);
  const Entry = ({ name, about, remove, title }: { name: string; about?: string; remove?: () => void; title?: string }) => <div class="item"><div><span>{name}</span>{about && <small class="brief" title={title ?? about}>{about}</small>}</div>
    {remove && <IconButton name="close" class="small" label={`Delete ${name}`} onClick={remove}/>}</div>;
  return <div class={`folds${up ? ' in' : ''}${settled.current ? ' still' : ''}`} ref={all} role="region" aria-label="Menu" inert={leaving} style={{ '--sheet': `${top(0) + rise}px` }}>
    {[{ id: 'chat', tint, from: 0, to: 68 }, ...tabs].map(item => { const far = item.id === 'chat' ? tabs.length : depth(item.id as Tab), tall = Math.round(far ? short : height - top(0)), wide = Math.round(width);
      return <svg key={item.id} class={`fold${far ? '' : ' front'}${item.id === 'chat' ? ' chat' : ''}`} data-c={item.tint} width={wide} height={tall} style={{ '--at': `${top(far)}px`, '--d': far }} aria-hidden="true"><path d={folder(wide, tall, item.from, item.to)}/></svg>; })}
    <div class="tabs" role="tablist" ref={bar} onKeyDown={event => {
      const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key], at = tabs.findIndex(item => item.id === tab) + (by ?? 0);
      if (!by || !tabs[at]) return;
      event.preventDefault(); open(tabs[at]!.id); (bar.current!.children[at] as HTMLElement).focus();
    }}>{tabs.map(item => <button type="button" role="tab" key={item.id} aria-selected={item.id === tab} tabIndex={item.id === tab ? 0 : -1} style={{ left: `${item.from + 8}px`, width: `${item.to - item.from - 16}px`, '--at': `${top(depth(item.id))}px`, '--d': depth(item.id) }} onClick={() => open(item.id)}>{item.name}</button>)}</div>
    <div class="parts" key={tab} ref={parts} role="tabpanel" aria-label={tabs.find(item => item.id === tab)!.name}>
      {tab === 'history' && (versions.length > 1 ? <Tree rows={versions} busy={busy} go={id => send({ type: 'restore', id })}/>
        : <p class="empty">Nothing is changed on this site yet. Each task that changes it shows up here, and you can go back to any of them.</p>)}
      {tab === 'skills' && <>
        {!!site.skills?.length && <section><h3>It knows how to</h3>{site.skills.map(skill => <Entry key={skill.id} name={guides[skill.id]?.[0] ?? skill.name} about={guides[skill.id]?.[1]}/>)}</section>}
        <section><h3>Learned on this site</h3>{!learned.length && <p class="empty">Nothing yet. It remembers how each task went here, and does the next one faster.</p>}
          {learned.map(run => <Entry key={run.at} name={run.goal} about={`${run.shape.split(' > ').length} steps remembered`} title={run.shape} remove={() => send({ type: 'forget-learned', id: String(run.at) })}/>)}
          {learned.length > 1 && <button type="button" class="wide" onClick={() => send({ type: 'forget-learned', id: '' })}>Forget all of them</button>}</section>
        {!!site.parts?.length && <section><h3>How this site looks</h3>{site.parts.map(part => <Entry key={part.kind} name={part.kind} about={part.edited ? 'Changed by you' : 'As the site draws it, for what gets added'} remove={() => send({ type: 'forget-part', id: part.kind })}/>)}</section>}
        {!!site.files?.count && <section><h3>Copy of the site’s code</h3><Entry name={`${site.files.count} ${site.files.count === 1 ? 'file' : 'files'}, ${(site.files.bytes / 1048576).toFixed(1)} MB`} remove={() => send({ type: 'clear-files', id: '' })}/></section>}</>}
      {tab === 'tools' && <>
        <section><h3>Made for this site</h3>{!site.tools.length && !made.length && <p class="empty">None yet. Steps it does here for the third time become a tool.</p>}
          {site.tools.map(tool => <Entry key={tool.name} name={tool.name.replaceAll('_', ' ')} about={tool.description} remove={() => send({ type: 'forget-tool', id: tool.name })}/>)}
          {made.map(item => <Entry key={item.name} name={item.name.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()} about={item.pipeline ? `${item.description} Steps: ${stepsOf(item.code).join(', then ')}` : item.description}/>)}</section>
        {!!site.abilities?.length && <section><h3>Always there</h3>{site.abilities.map(tool => <Entry key={tool.name} name={uses[tool.name]?.[0] ?? tool.label} about={uses[tool.name]?.[1]}/>)}</section>}</>}
    </div>
    {(theme || tab === 'history' && !!site.changes.length) && <div class="foot">{tab === 'history' && !!site.changes.length && <details class="now"><summary><span>{off ? 'Changes are hidden' : `${site.changes.filter(change => change.on).length} of ${site.changes.length} ${site.changes.length === 1 ? 'change' : 'changes'} on`}</span><Icon name="next"/></summary>
      <div>{site.changes.map(change => <div class="item" key={change.id}>
        <label><input type="checkbox" role="switch" disabled={off || busy} checked={change.on} onChange={() => send({ type: 'toggle-change', id: change.id })}/><span>{change.name}{(change.js || change.build || !!change.functions?.length) && <small>Runs code{change.build?.libraries.length ? ` with ${change.build.libraries.map(item => item.name).join(', ')}` : ''}{change.functions?.length ? `, adds ${change.functions.map(item => item.name).join(', ')}` : ''}</small>}</span></label>
        <IconButton name="close" class="small" label={`Delete ${change.name}`} disabled={busy} onClick={() => send({ type: 'remove-change', id: change.id })}/></div>)}</div></details>}
      <div class="kit">{tab === 'history' && !!site.changes.length && <IconButton name={off ? 'hidden' : 'eye'} label={off ? 'Show my changes' : 'Show original site'} aria-pressed={!off} onClick={() => send({ type: 'toggle-all', id: '' })}/>}
        {theme && <IconButton name={theme} label={shades[theme]} onClick={() => setTheme!(nextTheme(theme))}/>}</div></div>}
  </div>;
}
