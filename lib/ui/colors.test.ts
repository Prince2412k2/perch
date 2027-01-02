import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { ratio } from '../audit';

const css = readFileSync(new URL('./ui.css', import.meta.url), 'utf8'), [day, night] = [css.slice(0, css.indexOf('[data-night] [data-c=rest]')), css.slice(css.indexOf('[data-night] [data-c=rest]'))];
type Rgb = [number, number, number];
function rgb(l: number, c: number, h: number): Rgb {
  const a = c * Math.cos(h * Math.PI / 180), b = c * Math.sin(h * Math.PI / 180);
  const [x, y, z] = [(l + 0.3963377774 * a + 0.2158037573 * b) ** 3, (l - 0.1055613458 * a - 0.0638541728 * b) ** 3, (l - 0.0894841775 * a - 1.291485548 * b) ** 3];
  return [4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z, -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z, -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z]
    .map(v => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)))) as Rgb;
}
const colors = (text: string) => [...text.matchAll(/\[data-c=(\w+)\] \{ --c: oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)/g)].map(([, name, l, c, h]) => ({ name: name!, c: Number(c), is: rgb(Number(l), Number(c), Number(h)) }));
const over = (top: number, share: number, on: Rgb) => on.map(v => top * share + v * (1 - share)) as Rgb;

it('the card has a clear colour for every state, and everything on it can be read', () => {
  const light = colors(day!), dark = colors(night!.slice(0, 700));
  expect(light.map(item => item.name)).toEqual(['rest', 'work', 'done', 'show', 'need', 'wrong']); expect(dark.length).toBe(6);
  for (const { name, c, is } of light) { expect(c, name).toBeGreaterThan(0.065); expect(ratio([25, 25, 25], is), name).toBeGreaterThan(4.5); expect(ratio(over(0, 0xa3 / 255, is), is), `dim ${name}`).toBeGreaterThan(4.5); expect(ratio([169, 42, 28], is), `bad ${name}`).toBeGreaterThan(3); }
  for (const { name, c, is } of dark) { const lifted = over(255, 0x1a / 255, is); expect(c, name).toBeGreaterThan(0.06); expect(ratio([243, 243, 243], lifted), name).toBeGreaterThan(4.5); expect(ratio(over(255, 0xc2 / 255, lifted), lifted), `dim ${name}`).toBeGreaterThan(4.5); }
});
