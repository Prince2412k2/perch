// The background of the chat: one flat colour from a small palette, brushed on paper. Each stroke leaves streaks, runs dry at
// its end and lets the paper through. Another mood is painted over the last one, spreading slowly from the face.
// Drawn here and not loaded: a strict site would block a picture.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Mood } from './face';
import { reduced } from './art';

export type Tone = 'calm' | 'think' | 'ask' | 'focus' | 'happy' | 'oops' | 'bored';
/** Moods that are only a passing look share the calm colour. */
export const toneOf = (mood: Mood): Tone => mood === 'side' ? 'think' : /^(think|ask|focus|happy|oops|bored)$/.test(mood) ? mood as Tone : 'calm';

/** Tote bag, basil, pottery, apples, fresh bread and tomato, and the same after dark. */
export const colours: Record<Tone, [light: string, dark: string]> = {
  calm: ['#d6d2a5', '#3b3a29'], think: ['#a2a93e', '#3d421c'], ask: ['#d28752', '#5c3a24'], focus: ['#699543', '#2c4220'],
  happy: ['#e2bc89', '#574229'], bored: ['#e2bc89', '#574229'], oops: ['#bc1414', '#611616'],
};
const paper = ['#fbfaf5', '#191713'];

/** The same numbers every time, so that a stroke does not jump when the chat changes its size. */
function chance(seed: number) {
  return () => { seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const rgb = (hex: string) => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16));
const lit = (hex: string, by: number) => `rgb(${rgb(hex).map(part => Math.round(Math.max(0, Math.min(255, part * (1 + by))))).join(',')})`;

let grain: [HTMLCanvasElement, HTMLCanvasElement] | undefined;
/** The tooth of the paper, in two strengths: for light and for dark. */
function tooth(dark: boolean) {
  grain ??= [15, 8].map(strength => {
    const tile = document.createElement('canvas'), size = tile.width = tile.height = 220, to = tile.getContext('2d')!, dots = to.createImageData(size, size), next = chance(strength);
    for (let i = 0; i < size * size; i++) {
      const value = next(), on = Math.abs(value - 0.5) * 2;
      dots.data.set(value > 0.5 ? [255, 250, 235, on ** 3 * strength * 2] : [40, 30, 15, on ** 3 * strength * 1.5], i * 4);
    }
    to.putImageData(dots, 0, 0);
    return tile;
  }) as [HTMLCanvasElement, HTMLCanvasElement];
  return grain[dark ? 1 : 0];
}

function brush(canvas: HTMLCanvasElement, width: number, height: number, tone: Tone, dark: boolean) {
  const ratio = Math.min(2, devicePixelRatio || 1), to = canvas.getContext('2d')!, next = chance(tone.length * 97 + tone.charCodeAt(0));
  canvas.width = Math.ceil(width * ratio); canvas.height = Math.ceil(height * ratio);
  to.scale(ratio, ratio);
  const sheet = paper[dark ? 1 : 0]!, colour = colours[tone][dark ? 1 : 0], small = height < 100;
  to.fillStyle = sheet; to.fillRect(0, 0, width, height);
  // The ground coat: flat, right up to the smooth edge of the card it lies on.
  to.save();
  to.fillStyle = colour; to.fillRect(0, 0, width, height);
  // Broad strokes across it, a little aslant, each only just lighter or darker than the one below. Their hairs leave fine
  // streaks, and toward the end, where the brush runs dry, a few let the paper through.
  const band = small ? 30 : 58 + width / 22, slant = small ? 0.05 : 0.11;
  for (let i = -1; i * band * 0.8 < height + width * slant + band; i++) {
    const middle = i * band * 0.8 + (next() - 0.5) * band * 0.3, shade = (next() - 0.5) * 0.075, back = next() > 0.5, bow = (next() - 0.5) * 16;
    const start = back ? width + 20 : -20, far = (back ? -1 : 1) * (width * (0.72 + next() * 0.5) + 20), lift = middle - width * slant;
    for (let hair = 0; hair < band; hair += 1.5) {
      const off = hair - band / 2, edge = 1 - Math.min(1, (band / 2 - Math.abs(off)) / 7), end = start + far * (1 - next() * (0.05 + edge * 0.12));
      const y = (x: number) => lift + off + x * slant + bow * Math.sin(Math.PI * x / width) * 0.5;
      to.globalAlpha = (0.34 + next() * 0.4) * (1 - edge * 0.65);
      to.strokeStyle = lit(colour, shade + (next() - 0.5) * 0.06); to.lineWidth = 1.2 + next() * 1.3;
      to.beginPath(); to.moveTo(start, y(start)); to.quadraticCurveTo((start + end) / 2, y((start + end) / 2) + bow * 0.1, end, y(end)); to.stroke();
      if (small || next() > 0.1 + edge * 0.05) continue;
      // Dry.
      const from = start + far * (0.8 + next() * 0.15), long = (6 + next() ** 2 * 46) * Math.sign(far);
      to.globalAlpha = 0.35 + next() * 0.5; to.strokeStyle = sheet; to.lineWidth = 0.4 + next() * 0.7;
      to.beginPath(); to.moveTo(from, y(from)); to.lineTo(from + long, y(from + long)); to.stroke();
    }
  }
  // Specks where the paint did not take.
  to.fillStyle = sheet;
  for (let i = 0, many = small ? 2 : width * height / 3600; i < many; i++) {
    to.globalAlpha = 0.4 + next() * 0.5;
    to.beginPath(); to.ellipse(next() * width, next() * height, 0.35 + next() * 0.95, 0.3 + next() * 0.5, next() * 3, 0, 7); to.fill();
  }
  to.restore();
  to.globalAlpha = 1;
  to.fillStyle = to.createPattern(tooth(dark), 'repeat')!;
  to.fillRect(0, 0, width, height);
}

const night = matchMedia('(prefers-color-scheme: dark)');
/** Where the face is: new paint starts there. */
const source = 54;
/** One coat of paint. One that `spreads` grows out of the face, hair by hair, until it covers the last one. */
function Coat({ tone, width, height, spreads, done }: { tone: Tone; width: number; height: number; spreads: boolean; done(): void }) {
  const canvas = useRef<HTMLCanvasElement>(null), drawn = useRef(false), finish = useRef<() => void>(() => {});
  const [dark, set] = useState(night.matches);
  useEffect(() => { const change = () => set(night.matches); night.addEventListener?.('change', change); return () => night.removeEventListener?.('change', change); }, []);
  useEffect(() => {
    const on = canvas.current!;
    // While someone drags an edge the painting stretches; it is made anew once the hand rests.
    if (drawn.current) { const timer = setTimeout(() => { finish.current(); brush(on, width, height, tone, dark); }, 140); return () => clearTimeout(timer); }
    drawn.current = true;
    if (!spreads || document.visibilityState !== 'visible') { brush(on, width, height, tone, dark); done(); return; }
    const whole = document.createElement('canvas');
    brush(whole, width, height, tone, dark);
    on.width = whole.width; on.height = whole.height;
    const to = on.getContext('2d')!, ratio = whole.height / height, strip = Math.max(1, Math.round(1.6 * ratio)), rows = Math.ceil(whole.height / strip), next = chance(7), lasts = tone === 'ask' ? 900 : 1900;
    const ahead = Array.from({ length: rows }, () => [(next() ** 2) * 46, (next() ** 2) * 46]), middle = (height < 100 && width > 100 ? 32 : width / 2) * ratio, from = Math.min(source, height / 2) * ratio, far = (Math.hypot(width / 2, height) + 50) * ratio;
    let frame = 0, begun = 0;
    const end = finish.current = () => { cancelAnimationFrame(frame); clearTimeout(late); finish.current = () => {}; to.drawImage(whole, 0, 0); done(); };
    const late = setTimeout(end, lasts + 900);
    const grow = (at: number) => {
      begun ||= at;
      const part = Math.min(1, (at - begun) / lasts), size = far * (part < 0.5 ? 2 * part * part : 1 - (2 - 2 * part) ** 2 / 2);
      if (part >= 1) return end();
      for (let i = 0; i < rows; i++) {
        const y = i * strip, away = Math.abs(y - from), half = away < size ? Math.sqrt(size * size - away * away) : 0;
        if (!half) continue;
        const a = Math.max(0, Math.round(middle - half - ahead[i]![0]! * ratio * Math.min(1, half / 40))), b = Math.min(whole.width, Math.round(middle + half + ahead[i]![1]! * ratio * Math.min(1, half / 40)));
        to.drawImage(whole, a, y, b - a, strip, a, y, b - a, strip);
      }
      frame = requestAnimationFrame(grow);
    };
    frame = requestAnimationFrame(grow);
    return () => { cancelAnimationFrame(frame); clearTimeout(late); };
  }, [width, height, tone, dark]);
  return <canvas ref={canvas} class="coat"/>;
}

export function Paint({ mood, width, height }: { mood: Mood; width: number; height: number }) {
  const tone = toneOf(mood);
  const [coats, set] = useState<{ tone: Tone; id: number }[]>([{ tone, id: 0 }]), next = useRef(1);
  useEffect(() => {
    // A look that passes in a moment does not colour everything. A question to the user does, at once.
    const timer = setTimeout(() => set(old => old.at(-1)!.tone === tone ? old : [...old.slice(-2), { tone, id: next.current++ }]), tone === 'ask' ? 0 : 420);
    return () => clearTimeout(timer);
  }, [tone]);
  return <div class="paint" aria-hidden="true">{coats.map(coat => <Coat key={coat.id} tone={coat.tone} width={width} height={height} spreads={coat.id > 0 && !reduced.matches} done={() => set(old => old[0]!.id === coat.id ? old : old.filter(other => other.id >= coat.id))}/>)}</div>;
}
