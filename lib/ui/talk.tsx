// The conversation: Perch says one thing at a time. What it does shows as it goes, one plain line for each step, and folds away
// behind a single line once it is done.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Line } from '../session';
import { Icon } from './art';
import { beats } from './beats';
import { plain } from './plain';
import { Thumb } from './pictures';

/** The words as they are; only full addresses become links. */
const Words = ({ text }: { text: string }) => <p>{plain(text).split(/(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/g).map((part, i) => i % 2 ? <a href={part} target="_blank" rel="noopener noreferrer">{part}</a> : part)}</p>;

/** `live` while it is still being written. What was there before the chat was opened appears at once. */
export function Talk({ text, live, fresh, said }: { text: string; live?: boolean; fresh: boolean; said(): void }) {
  const all = beats(text);
  // The last paragraph is held back until it is whole, unless that takes long.
  const ready = live && (all.at(-1)?.length ?? 0) < 220 ? all.length - 1 : all.length;
  const [count, show] = useState(fresh ? Math.min(1, ready) : ready);
  const first = useRef(fresh && count > 0);
  useEffect(() => { if (first.current) { first.current = false; said(); } }, []);
  useEffect(() => {
    if (count >= ready) return;
    // About as long as reading the one before takes a quick reader.
    const pause = fresh && count ? Math.min(850, 260 + all[count - 1]!.length * 6) : 0;
    const timer = setTimeout(() => { show(count + 1); if (fresh) said(); }, pause);
    return () => clearTimeout(timer);
  }, [count, ready]);
  const shown = all.slice(0, Math.max(count, 0));
  return <>{shown.map((part, i) => <article key={i} class="row them text"><div class="bubble"><Words text={part}/></div></article>)}</>;
}

/** Nine dots. What is lit tells what kind of step it is; while it runs, they ripple. */
const shapes: [RegExp, string][] = [
  [/^(Reading|Looking for|Going over|Checking my)/, '111000110'], [/^(Looking|Checking|Studying|Watching|Drawing|Showing)/, '010101010'], [/^(Opening|Going|Reloading)/, '001011001'],
  [/^(Writing|Adjusting|Putting|Making|Removing)/, '100110111'], [/^(Clicking|Filling|Pressing|Choosing|Double|Right|Dragging|Pointing)/, '010111010'], [/^Trying/, '101000101'],
];
export function Dots({ title = '', running, failed }: { title?: string; running?: boolean; failed?: boolean }) {
  const lit = running ? '111111111' : failed ? '101010101' : shapes.find(([kind]) => kind.test(title))?.[1] ?? '100010001';
  return <svg class={`dots${running ? ' runs' : ''}${failed ? ' off' : ''}`} viewBox="0 0 18 18" aria-hidden="true">
    {[...lit].map((on, i) => on === '1' && <circle key={i} cx={3 + i % 3 * 6} cy={3 + Math.floor(i / 3) * 6} r="1.55" style={{ '--i': i % 3 + Math.floor(i / 3) }}/>)}</svg>;
}

/** How long it took, once that is worth knowing. */
export const took = (ms: number) => ms < 950 ? '' : ms < 59_500 ? `${Math.round(ms / 1000)}s` : `${Math.floor(Math.round(ms / 1000) / 60)}m ${Math.round(ms / 1000) % 60}s`;

export type Icons = Record<string, string> | undefined;
/** The sign of a site: its own icon, or its first letter in a colour of its own. */
function Mark({ host, icons }: { host: string; icons: Icons }) {
  const icon = icons?.[host];
  return <span class={`mark m${[...host].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 4}`} aria-hidden="true">{icon ? <Thumb data={icon}/> : host.charAt(0).toUpperCase()}</span>;
}
/** The step in words, with the site or the picture it is about shown where the words name it. */
function Title({ line, icons }: { line: Line; icons: Icons }) {
  const title = line.title ?? '', at = line.site ? title.toLowerCase().indexOf(line.site) : -1;
  if (at >= 0) return <span class="what">{title.slice(0, at)}<Mark host={line.site!} icons={icons}/>{title.slice(at)}</span>;
  if (!line.images?.length) return <span class="what">{title}</span>;
  const [first, ...more] = title.split(' ');
  return <span class="what">{first} <span class="marks-in" aria-hidden="true">{line.images.slice(0, 3).map((data, i) => <span class="mark" key={i}><Thumb data={data}/></span>)}</span>{more.join(' ')}</span>;
}

const words = ['Noodling', 'Pottering', 'Mulling', 'Tinkering', 'Rummaging', 'Doodling', 'Pondering'];
/** What runs right now: a word that means "I'm on it", and the time once it takes a while. */
function Busy({ seed }: { seed: number }) {
  const [seconds, tick] = useState(0);
  useEffect(() => { const timer = setInterval(() => tick(value => value + 1), 1000); return () => clearInterval(timer); }, []);
  return <small class="took busy" aria-hidden="true">{words[(seed + Math.floor(seconds / 9)) % words.length]}…{seconds >= 8 && <b>{took(seconds * 1000)}</b>}</small>;
}

function Step({ line, icons }: { line: Line; icons: Icons }) {
  const running = line.state === 'running', failed = line.state === 'failed', more = !!line.text || !!line.images?.length;
  const head = <><Dots title={line.title} running={running} failed={failed}/><Title line={line} icons={icons}/>{failed && <em class="sr">did not work</em>}{more && !running && <Icon name="next"/>}
    {running ? <Busy seed={line.id}/> : line.ms !== undefined && took(line.ms) && <small class="took">{took(line.ms)}</small>}</>;
  if (!more || running) return <div class={`step tool ${line.state}`}><div class="head">{head}</div></div>;
  return <details class={`step tool ${line.state}`}>
    <summary class="head">{head}</summary>
    {!!line.images?.length && <div class="shots">{line.images.map((data, i) => <Thumb key={i} data={data}/>)}</div>}
    {line.text && <pre>{line.text}</pre>}
  </details>;
}
const Why = ({ children }: { children: ComponentChildren }) => <p class="why">{children}</p>;
const Part = ({ line, icons }: { line: Line; icons: Icons }) => line.kind === 'why' ? <Why>{plain(line.text)}</Why> : <Step line={line} icons={icons}/>;

/** The one line while it thinks: what about, if it says so. */
export function Thinking({ text, seed }: { text: string; seed: number }) {
  return <div class="step running"><div class="head"><Dots running/><span class="what activity" role="status">{text}</span><Busy seed={seed}/></div></div>;
}

/** Everything done between two messages. While it goes on, its last steps are in view and the earlier ones behind a line. */
export function Steps({ lines, now, icons }: { lines: Line[]; /** Set while it is going on: what it thinks about, or nothing. */ now?: string; icons?: Icons }) {
  const [all, show] = useState(false);
  const steps = lines.filter(line => line.kind === 'tool'), last = steps.at(-1);
  if (now !== undefined) {
    const from = all ? 0 : Math.max(0, lines.indexOf(steps.at(-3) ?? lines[0]!)), early = lines.slice(0, from).filter(line => line.kind === 'tool').length;
    // The reason for what is in view stays in view.
    const why = from > 0 && lines[from]!.kind !== 'why' ? lines.slice(0, from).findLast(line => line.kind === 'why') : undefined;
    return <div class="row steps live">
      {early > 0 && <button type="button" class="early" onClick={() => show(true)}>{early} earlier {early === 1 ? 'step' : 'steps'}</button>}
      {why && <Part key={why.id} line={why} icons={icons}/>}
      {lines.slice(from).map(line => <Part key={line.id} line={line} icons={icons}/>)}
      {last?.state !== 'running' && <Thinking text={now || 'Thinking'} seed={lines.at(-1)!.id}/>}
      {last?.state === 'running' && <span class="sr activity" role="status">{last.title}</span>}
    </div>;
  }
  if (!last) return <div class="row steps"><div class="all-steps">{lines.map(line => <Part key={line.id} line={line} icons={icons}/>)}</div></div>;
  const spent = took(steps.reduce((sum, line) => sum + (line.ms ?? 0), 0));
  if (lines.length === 1) return <div class="row steps one"><Step line={last} icons={icons}/></div>;
  return <details class="row steps">
    <summary class="head"><Dots title={last.title} failed={last.state === 'failed'}/><span class="what">{steps.length === 1 ? last.title : `Took ${steps.length} steps`}</span><Icon name="next"/>{last.state === 'failed' && <em class="sr">the last one did not work</em>}{spent && <small class="took">{spent}</small>}</summary>
    <div class="all-steps">{lines.map(line => <Part key={line.id} line={line} icons={icons}/>)}</div>
  </details>;
}

export type Turn = { key: number; line: Line } | { key: number; steps: Line[] };
export function turns(lines: Line[]): Turn[] {
  const found: Turn[] = [];
  for (const line of lines) {
    const last = found.at(-1);
    if (line.kind !== 'tool' && line.kind !== 'why') found.push({ key: line.id, line });
    else if (last && 'steps' in last) last.steps.push(line);
    else found.push({ key: line.id, steps: [line] });
  }
  return found;
}
