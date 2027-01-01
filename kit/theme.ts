// Turns a few choices into a full set of colors that is always legible.
export type Theme = {
  /** Page color. Whether the theme is dark or light follows from it. */
  base: string; ink?: string; accent: string;
  /** Font stacks from `fonts`, or any CSS font-family. */
  font?: string; display?: string; mono?: string;
  /** Corner radius in px. 0 is sharp. */
  radius?: number;
  /** Row height and spacing. */
  density?: 'compact' | 'cozy' | 'roomy';
  /** Base text size in px. */
  size?: number;
  /** How things are set apart: hairlines, soft shadows, or color steps only. */
  edges?: 'line' | 'shadow' | 'tone';
};
type Rgb = [number, number, number];

/** Fonts people already have, so nothing is downloaded and no site policy gets in the way. */
export const fonts = {
  system: 'system-ui, sans-serif',
  grotesk: '"Helvetica Neue", "Neue Haas Grotesk Text Pro", "Nimbus Sans", Arial, sans-serif',
  geometric: 'Avenir, "Avenir Next", Montserrat, Corbel, "URW Gothic", source-sans-pro, sans-serif',
  humanist: 'Seravek, "Gill Sans Nova", Ubuntu, Calibri, "DejaVu Sans", source-sans-pro, sans-serif',
  industrial: 'Bahnschrift, "DIN Alternate", "Franklin Gothic Medium", "Nimbus Sans Narrow", sans-serif-condensed, sans-serif',
  rounded: 'ui-rounded, "Hiragino Maru Gothic ProN", Quicksand, Comfortaa, Manjari, "Arial Rounded MT Bold", sans-serif',
  oldstyle: '"Iowan Old Style", "Palatino Linotype", "URW Palladio L", P052, serif',
  transitional: 'Charter, "Bitstream Charter", "Sitka Text", Cambria, serif',
  didone: 'Didot, "Bodoni MT", "Noto Serif Display", "URW Palladio L", P052, Sylfaen, serif',
  slab: 'Rockwell, "Rockwell Nova", "Roboto Slab", "DejaVu Serif", "Sitka Small", serif',
  mono: 'ui-monospace, "Cascadia Code", "Source Code Pro", Menlo, Consolas, "DejaVu Sans Mono", monospace',
};

export function parse(color: string): Rgb {
  const hex = color.trim().replace('#', '');
  const full = hex.length === 3 ? [...hex].map(char => char + char).join('') : hex;
  if (!/^[\da-f]{6}$/i.test(full)) throw new Error(`Theme colors are hex, like #1d2b28. Got "${color}".`);
  return [0, 2, 4].map(at => parseInt(full.slice(at, at + 2), 16)) as Rgb;
}
const hex = (color: Rgb) => `#${color.map(value => Math.round(value).toString(16).padStart(2, '0')).join('')}`;
export const luminance = (color: Rgb) => {
  const [r, g, b] = color.map(value => { const x = value / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a: Rgb, b: Rgb) => { const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number]; return (high + 0.05) / (low + 0.05); };
const mix = (a: Rgb, b: Rgb, share: number) => a.map((value, i) => value + (b[i]! - value) * share) as Rgb;
/** Moves a color towards `goal` until it can be read on `on`. */
function legible(color: Rgb, on: Rgb, goal: Rgb, ratio: number) {
  for (let share = 0; share <= 1; share += 0.05) { const next = mix(color, goal, share); if (contrast(next, on) >= ratio) return next; }
  return goal;
}

export function tokens(theme: Theme): Record<string, string> {
  const asked = parse(theme.base), dark = contrast(asked, [255, 255, 255]) > contrast(asked, [0, 0, 0]);
  const far: Rgb = dark ? [255, 255, 255] : [0, 0, 0];
  // On a middle tone neither black nor white reads well, so it moves away from the ink.
  const base = legible(asked, far, dark ? [0, 0, 0] : [255, 255, 255], 7);
  const ink = legible(theme.ink ? parse(theme.ink) : mix(far, base, dark ? 0.1 : 0.12), base, far, 9);
  const accent = parse(theme.accent);
  const step = (share: number) => mix(base, ink, share);
  const raised = dark ? step(0.07) : mix(base, [255, 255, 255], 0.65);
  // The hardest background any text sits on decides.
  const ground = dark ? step(0.12) : step(0.07);
  const signal = (color: string) => hex(legible(parse(color), ground, far, 4.6));
  const density = { compact: [30, 6], cozy: [38, 8], roomy: [48, 11] }[theme.density ?? 'cozy'] as [number, number];
  const radius = theme.radius ?? 8, edges = theme.edges ?? 'line';
  return {
    '--bg': hex(base), '--surface': hex(step(0.035)), '--raised': hex(raised), '--hover': hex(step(dark ? 0.08 : 0.05)), '--active': hex(ground),
    '--line': edges === 'tone' ? 'transparent' : hex(step(0.13)), '--line-strong': hex(step(0.28)),
    '--ink': hex(ink), '--muted': hex(legible(mix(ink, base, 0.38), ground, ink, 4.6)), '--faint': hex(legible(mix(ink, base, 0.55), base, ink, 3.1)),
    '--accent': hex(accent), '--accent-text': hex(legible(accent, ground, far, 4.6)), '--accent-soft': hex(mix(base, accent, dark ? 0.24 : 0.14)),
    '--on-accent': contrast(accent, [255, 255, 255]) >= contrast(accent, [12, 12, 12]) ? '#ffffff' : '#0c0c0c',
    '--good': signal('#2f9e63'), '--warn': signal('#c98a1b'), '--bad': signal('#d5483f'),
    // What floats is lifted once: by a soft shadow on a light page, by a line on a dark one, where a shadow would not show.
    '--shadow': dark ? 'none' : `0 2px 6px rgb(0 0 0 / .08), 0 12px 32px rgb(0 0 0 / ${edges === 'shadow' ? 0.14 : 0.12})`, '--float-line': dark ? hex(step(0.28)) : 'transparent',
    '--r': `${radius}px`, '--r-sm': `${Math.round(radius * 0.6)}px`, '--row': `${density[0]}px`, '--gap': `${density[1]}px`, '--size': `${theme.size ?? 14}px`,
    '--font': theme.font ?? fonts.system, '--display': theme.display ?? theme.font ?? fonts.system, '--mono': theme.mono ?? fonts.mono, 'color-scheme': dark ? 'dark' : 'light',
  };
}
export const themeCss = (theme: Theme) => `.ui{${Object.entries(tokens(theme)).map(([name, value]) => `${name}:${value}`).join(';')}}`;
