// The background of the chat: a soft gradient for each group of moods, with fine grain over it. Another mood spreads slowly
// from the face. The colours are in ui.css.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Mood } from './face';
import { reduced } from './art';

export type Tone = 'calm' | 'think' | 'ask' | 'focus' | 'happy' | 'sad' | 'oops' | 'side' | 'bored' | 'sleep';
/** Moods that are only a passing look share the calm colours. */
export const toneOf = (mood: Mood): Tone => /^(think|ask|focus|happy|sad|oops|side|bored|sleep)$/.test(mood) ? mood as Tone : 'calm';

/** One tile of noise, made once. Drawn and not loaded: a strict site would block a picture. */
let tile: HTMLCanvasElement | undefined;
function noise() {
  if (tile) return tile;
  tile = document.createElement('canvas');
  tile.width = tile.height = 192;
  const to = tile.getContext('2d')!, dots = to.createImageData(192, 192);
  for (let i = 0; i < dots.data.length; i += 4) {
    const light = Math.random();
    dots.data[i] = dots.data[i + 1] = dots.data[i + 2] = light > 0.5 ? 255 : 0;
    dots.data[i + 3] = Math.abs(light - 0.5) * 58;
  }
  to.putImageData(dots, 0, 0);
  return tile;
}

export function Sky({ mood, width, height }: { mood: Mood; width: number; height: number }) {
  const tone = toneOf(mood);
  const [layers, set] = useState<{ tone: Tone; id: number }[]>([{ tone, id: 0 }]);
  const grain = useRef<HTMLCanvasElement>(null), next = useRef(1);
  useEffect(() => {
    // A look that passes in a moment does not colour everything. A question to the user does, at once.
    const timer = setTimeout(() => set(old => old.at(-1)!.tone === tone ? old : [...old.slice(-2), { tone, id: next.current++ }]), tone === 'ask' ? 0 : 420);
    return () => clearTimeout(timer);
  }, [tone]);
  useEffect(() => {
    const canvas = grain.current;
    if (!canvas) return;
    const ratio = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.ceil(width * ratio); canvas.height = Math.ceil(height * ratio);
    canvas.style.width = `${width}px`; canvas.style.height = `${height}px`;
    const to = canvas.getContext('2d')!;
    to.fillStyle = to.createPattern(noise(), 'repeat')!;
    to.fillRect(0, 0, canvas.width, canvas.height);
  }, [width, height]);
  const settled = (id: number) => set(old => old.filter(layer => layer.id >= id));
  const reach = Math.ceil(Math.hypot(width, height) * 2.7);
  return <div class="sky" aria-hidden="true" style={{ '--reach': `${reach}px` }}>
    {layers.map((layer, i) => <div key={layer.id} class={`tone ${layer.tone}${i && !reduced.matches ? ' spreads' : ''}`} onAnimationEnd={() => settled(layer.id)}/>)}
    <canvas ref={grain}/>
  </div>;
}
