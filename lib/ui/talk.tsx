// The conversation: Perch says one thing at a time, and what it did stays folded behind it.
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
  return <>{shown.map((part, i) => <article key={i} class="row them text"><Words text={part}/></article>)}</>;
}

function Step({ line }: { line: Line }) {
  return <details class={`step tool ${line.state}`}>
    <summary>{line.state === 'running' ? <i class="pulse"/> : <Icon name={line.state === 'failed' ? 'close' : 'check'}/>}<span>{line.title}</span>{line.state === 'failed' && <em class="sr">failed</em>}{line.ms !== undefined && <small class="took">{(line.ms / 1000).toFixed(1)} s</small>}</summary>
    {!!line.images?.length && <div class="shots">{line.images.map((data, i) => <Thumb key={i} data={data}/>)}</div>}
    {line.text && <pre>{line.text}</pre>}
  </details>;
}

/** Says what is going on, and for how long once it takes a while. */
export function Status({ text }: { text: string }) {
  const [seconds, tick] = useState(0);
  useEffect(() => { tick(0); const timer = setInterval(() => tick(value => value + 1), 1000); return () => clearInterval(timer); }, [text]);
  return <><i class="pulse"/><span class="activity" role="status" key={text}>{text}</span>{seconds >= 5 && <span class="clock" aria-hidden="true">{seconds} s</span>}</>;
}

/** Everything done between two messages, in one line. While it is going on, the line says what is happening. */
export function Steps({ lines, now }: { lines: Line[]; now?: string }) {
  const last = lines.at(-1)!;
  const failed = lines.filter(line => line.state === 'failed').length;
  const done = lines.length > 1 ? `${lines.length} steps · ${failed ? `${failed} failed` : last.title}` : last.title;
  return <details class="row steps">
    <summary>{now ? <><Status text={now}/>{lines.length > 1 && <small class="took">step {lines.length}</small>}</> : <><Icon name={last.state === 'failed' ? 'close' : 'check'}/><span>{done}</span>{last.state === 'failed' && <em class="sr">failed</em>}</>}</summary>
    <div class="all-steps">{lines.map(line => <Step key={line.id} line={line}/>)}</div>
  </details>;
}

export type Turn = { key: number; line: Line } | { key: number; steps: Line[] };
export function turns(lines: Line[]): Turn[] {
  const found: Turn[] = [];
  for (const line of lines) {
    const last = found.at(-1);
    if (line.kind !== 'tool') found.push({ key: line.id, line });
    else if (last && 'steps' in last) last.steps.push(line);
    else found.push({ key: line.id, steps: [line] });
  }
  return found;
}
