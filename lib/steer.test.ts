import { afterEach, expect, test, vi } from 'vitest';
import { createSession } from './session';
import { verdictFrom } from './steer';

const wait = (ms: number) => new Promise(done => setTimeout(done, ms));
const until = async (what: () => unknown) => { for (let i = 0; i < 400; i++) { if (what()) return; await wait(10); } throw new Error(`never: ${what}`); };
const chunk = (delta: object, finish: string | null = null) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: 'm', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
const stream = (...parts: string[]) => new Response(parts.join('') + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
type Say = string | { tool: string; args: object };
/** `plan` answers for the working agent, `means` for the question what a message means. */
function start(plan: (said: string, all: string) => Say, means: (message: string, asked: string) => string | Promise<string>, options: { mode?: 'all' | 'risky'; slow?: number; data?: Map<string, any> } = {}) {
  const done: string[] = [], versions: any[] = [], seen: string[] = [], data = options.data ?? new Map<string, any>();
  vi.stubGlobal('fetch', async (_url: unknown, init?: RequestInit) => {
    const { messages } = JSON.parse(String(init!.body)), flat = (message: any) => typeof message.content === 'string' ? message.content : (message.content ?? []).map((part: any) => part.text ?? '').join('\n');
    if (/Decide what it means for your work/.test(flat(messages[0]))) { const asked = flat(messages.at(-1)), message = /<new_message>\n([\s\S]*)\n<\/new_message>/.exec(asked)![1]!; return stream(chunk({ role: 'assistant', content: await means(message, asked) }), chunk({}, 'stop')); }
    const all = messages.slice(1).map(flat).join('\n====\n'), answer = plan(flat(messages.at(-1)), all);
    seen.push(all);
    if (typeof answer === 'string') return stream(chunk({ role: 'assistant', content: answer }), chunk({}, 'stop'));
    return stream(chunk({ role: 'assistant', tool_calls: [{ index: 0, id: `c${Math.random()}`, type: 'function', function: { name: answer.tool, arguments: JSON.stringify(answer.args) } }] }), chunk({}, 'tool_calls'));
  });
  let clicked = '';
  const session = createSession({
    id: 't', emit: () => {}, siteChanged: () => {}, sites: { get: async () => [], set: async (...all) => void versions.push(all[2]) },
    store: { get: async key => structuredClone(data.get(key)), set: async (key, value) => void data.set(key, structuredClone(value)) },
    access: async () => ({ provider: 'openrouter', secret: 'k', model: 'm', baseUrl: 'https://model.test/v1' }),
    host: { page: async (command: string, arg: any) => {
      if (command === 'target') { clicked = arg.target; return { ref: 'ab1', name: arg.target, kind: 'button', x: 1, y: 1 }; }
      if (command === 'click') { await wait(options.slow ?? 30); done.push(clicked); return {}; }
      return command === 'settle' ? true : '';
    }, where: async () => ({ title: 'T', url: 'https://a.test/' }), reload: async () => {}, navigate: async () => { await wait(150); }, loaded: async () => {} } as any,
  });
  const lines = () => session.view().lines.filter(line => line.kind === 'user' || line.kind === 'text' || line.kind === 'note').map(line => `${line.kind}: ${line.text}`);
  return { session, done, lines, seen, data, send: (text: string) => session.command({ type: 'send', text }) };
}
const clicks = (...names: string[]) => ({ tool: 'run_script', args: { purpose: 'Clicking', code: `for (const name of ${JSON.stringify(names)}) { try { await browser.click(name); } catch {} } return 'all clicked';` } });
const finished = (text: string) => /^Returned|The script|all clicked/.test(text.replace(/^<from_the_page[^>]*>\s*/, ''));
const count = (done: unknown[]) => done.length;
afterEach(() => vi.unstubAllGlobals());

test('the two lines of a verdict are read, and an empty answer stays a question', () => {
  expect(verdictFrom('DO: SWITCH\nSAY: Two are done. On to the map.')).toEqual({ meaning: 'switch', say: 'Two are done. On to the map.' });
  expect(verdictFrom('**DO:** later\n**SAY:**')).toEqual({ meaning: 'later', say: '' });
  expect(verdictFrom('DO: ANSWER\nSAY:')?.meaning).toBe('look');
  expect(verdictFrom('I think we should stop')).toBeUndefined();
});

test('more for the same job is folded in: the script runs to its end, then the agent hears it', async () => {
  const { session, done, lines, seen, send } = start(said => /also f/.test(said) ? 'All six.' : finished(said) ? 'Done.' : clicks('a', 'b', 'c', 'd', 'e'), () => 'DO: ADD\nSAY: Adding f.');
  const job = send('click a to e');
  await until(() => count(done) === 2);
  await send('also f');
  await job;
  expect(count(done)).toBe(5);
  expect(lines()).toEqual(['user: click a to e', 'user: also f', 'text: Adding f.', 'text: All six.']);
  expect(seen.at(-1)).toContain('It belongs to the job under way');
  expect(session.view().status).toBe('idle');
});

test('a correction ends the script before its next step, even one that swallows errors', async () => {
  const { done, lines, seen, send } = start(said => /rather/.test(said) ? 'Only x then.' : clicks('a', 'b', 'c', 'd', 'e', 'f', 'g'), async () => { await wait(60); return 'DO: CORRECT\nSAY: Only x from here.'; });
  const job = send('click them');
  await until(() => count(done) === 2);
  const at = count(done);
  await send('rather only x');
  await job;
  expect(count(done)).toBeLessThanOrEqual(at + 1);
  expect(seen.at(-1)).toContain('between two steps');
  expect(lines().at(-1)).toBe('text: Only x then.');
});

test('a job of its own waits in line, can be taken out, and runs after the first', async () => {
  const { session, done, lines, send, seen } = start(said => finished(said) ? 'First done.' : /second/.test(said) ? 'Second done.' : clicks('a', 'b', 'c', 'd'), () => 'DO: LATER\nSAY:');
  const job = send('first');
  await until(() => count(done) === 1);
  await Promise.all([send('second'), send('third')]);
  expect(session.view().queue!.map(item => item.text)).toEqual(['second', 'third']);
  expect(lines()).toEqual(['user: first']);
  await session.command({ type: 'queue', id: session.view().queue![1]!.id, do: 'remove' });
  await job;
  expect(lines()).toEqual(['user: first', 'text: First done.', 'user: second', 'text: Second done.']);
  expect(session.view().queue).toEqual([]);
  expect(seen.some(all => /third/.test(all))).toBe(false);
});

test('another job instead ends the old one between two steps', async () => {
  const { done, lines, seen, send } = start(said => /map/.test(said) ? 'Here is the map.' : clicks('a', 'b', 'c', 'd', 'e', 'f'), () => 'DO: SWITCH\nSAY: Two are clicked. Switching to the map.');
  const job = send('click them');
  await until(() => count(done) === 2);
  await send('forget that, show me the map');
  await job;
  expect(count(done)).toBeLessThanOrEqual(3);
  expect(lines()).toEqual(['user: click them', 'user: forget that, show me the map', 'text: Two are clicked. Switching to the map.', 'text: Here is the map.']);
  expect(seen.at(-1)).toContain('takes the place of the previous job');
});

test('a question is answered while the script goes on, and costs no turn', async () => {
  const { done, lines, seen, send } = start(said => finished(said) ? 'Done.' : clicks('a', 'b', 'c', 'd'), (_, asked) => { expect(asked).toContain('clicked button \\"a\\"'.replace(/\\/g, '')); return 'DO: ANSWER\nSAY: Two so far.'; });
  const job = send('click them');
  await until(() => count(done) === 2);
  await wait(10);
  await send('how many?');
  expect(lines().at(-1)).toBe('text: Two so far.');
  await job;
  expect(count(done)).toBe(4);
  expect(seen).toHaveLength(2);
});

test('a message at the very end still counts, and a stop ends it with its words', async () => {
  let late: Promise<void> | undefined;
  const one = start(said => { if (/first/.test(said)) { late = one.send('and bold'); return 'First done.'; } return 'Bold too.'; }, () => 'DO: ADD\nSAY: Adding bold.');
  await one.send('first'); await late;
  expect(one.lines()).toContain('text: Bold too.');
  expect(one.session.view().status).toBe('idle');
  const two = start(() => clicks('a', 'b', 'c', 'd', 'e'), () => 'DO: STOP\nSAY: Stopped after two.');
  const job = two.send('click them');
  await until(() => count(two.done) === 2);
  await two.send('stop please'); await job;
  expect(two.lines().at(-1)).toBe('text: Stopped after two.');
  expect(two.session.view().status).toBe('idle');
});

test('an approval that waits for the old plan counts for nothing after a switch, but outlives an addition', async () => {
  let meaning = 'ADD';
  const { session, done, send, lines } = start(said => /map/.test(said) ? 'Map.' : clicks('Buy now'), () => `DO: ${meaning}\nSAY: Okay.`, { mode: 'all' });
  await session.command({ type: 'ui', patch: { mode: 'all' } });
  const job = send('buy it');
  await until(() => session.view().approval);
  await send('the blue one');
  expect(session.view().approval).toBeTruthy();
  const { id } = session.view().approval!;
  meaning = 'SWITCH';
  const other = send('no, show me the map');
  // Pressed in the very moment the message is still being understood.
  void session.command({ type: 'decide', id, choice: 'once' });
  await other; await job;
  expect(count(done)).toBe(0);
  expect(session.view().approval).toBeUndefined();
  expect(lines().at(-1)).toBe('text: Map.');
});

test('if nobody can say what it means, the agent hears it, and the stop button leaves the line alone', async () => {
  const { session, done, lines, send } = start(said => /hmm/.test(said) ? 'Noted.' : finished(said) ? 'x' : clicks('a', 'b', 'c'), () => 'no idea');
  const job = send('click them');
  await until(() => count(done) === 1);
  await send('hmm'); await job;
  expect(lines().at(-1)).toBe('text: Noted.');
  const two = start(() => clicks('a', 'b', 'c', 'd', 'e'), () => 'DO: LATER\nSAY:');
  const first = two.send('one');
  await until(() => count(two.done) === 1);
  await two.send('two');
  await two.session.command({ type: 'stop' }); await first;
  expect(two.session.view().status).toBe('idle');
  expect(two.session.view().queue).toHaveLength(1);
  void session;
});

test('after a reload the line is still there, and what was not heard is heard', async () => {
  const data = new Map<string, any>();
  const one = start(() => clicks('a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'), message => message === 'later' ? 'DO: LATER\nSAY:' : 'DO: ADD\nSAY: Yes.', { data, slow: 60 });
  void one.send('one');
  await until(() => count(one.done) === 1);
  await one.send('later'); await one.send('and green');
  await wait(300);
  const kept = new Map([...data].map(([key, value]) => [key, structuredClone(value)]));
  await one.session.command({ type: 'stop' });
  const two = start(said => /green/.test(said) ? 'Green it is.' : 'Later done.', () => 'DO: ADD\nSAY:', { data: kept });
  await two.session.restore();
  await until(() => two.session.view().status === 'idle');
  expect(two.lines().slice(-3)).toEqual(['text: Green it is.', 'user: later', 'text: Later done.']);
});
