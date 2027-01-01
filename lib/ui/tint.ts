// The colour of the card. Perch has one flat pastel for each state, and each means one thing wherever it shows.
import type { Mood } from './face';

/** rest: nothing to do. work: on a task, and the tools for it. done: finished, and the history of what was done. show: pointing
 *  at the page, and what it knows. need: waiting for the user. wrong: something failed. The colours are in ui.css. */
export type Tint = 'rest' | 'work' | 'done' | 'show' | 'need' | 'wrong';
export const tintOf = ({ mood, busy, needs, points }: { mood: Mood; busy: boolean; needs: boolean; points: boolean }): Tint =>
  points ? 'show' : needs ? 'need' : busy ? 'work' : mood === 'oops' || mood === 'sad' ? 'wrong' : mood === 'happy' ? 'done' : 'rest';

/** An outline through points, each with its own round corner. */
export function outline(points: [x: number, y: number, r: number][]): string {
  const n = (value: number) => value.toFixed(2).replace(/\.?0+$/, '');
  return `${points.map(([x, y, r], i) => {
    const before = points.at(i - 1)!, after = points[(i + 1) % points.length]!;
    const toward = ([px, py]: number[]) => { const far = Math.hypot(px! - x, py! - y) || 1, part = Math.min(r, far / 2) / far; return [x + (px! - x) * part, y + (py! - y) * part] as const; };
    const from = toward(before), to = toward(after), bend = ([u, v]: readonly [number, number]) => `${n(u + (x - u) * 0.55)} ${n(v + (y - v) * 0.55)}`;
    return `${i ? 'L' : 'M'}${n(from[0])} ${n(from[1])}C${bend(from)} ${bend(to)} ${n(to[0])} ${n(to[1])}`;
  }).join('')}Z`;
}
/** How much a tab rises above its folder. */
export const rise = 32;
/** A folder `w` wide and `h` tall, tab included, with the tab between `a` and `b`. */
export const folder = (w: number, h: number, a: number, b: number) => outline([
  ...(a ? [[0, rise, 24], [a - 2, rise, 10], [a + 18, 0, 12]] : [[0, 0, 20]]) as [number, number, number][], [b - 18, 0, 12], [b + 2, rise, 10], [w, rise, 24], [w, h, 24], [0, h, 24]]);
