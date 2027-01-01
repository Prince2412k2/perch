// What the user pastes or drops into the chat: pictures and any other file.
import { useEffect, useRef } from 'preact/hooks';
import { uid } from '../kv';
import { encode } from '../picture';
import type { Given, Picture } from '../session';

export const mostBytes = 5 << 20;
const picture = /^image\/(png|jpe?g|gif|webp|bmp|avif)$/;

/** The files in a paste or drop. Copied text that merely comes with a picture of itself, as from a spreadsheet, stays text. */
export function filesIn(data: DataTransfer | null): File[] {
  const files = [...data?.files ?? []];
  const rows = (data?.getData('text/plain') ?? '').split('\n').map(row => row.trim()).filter(Boolean);
  // A file copied in a file manager brings its own name, or its address, along as text.
  return rows.every(row => /^(https?|file|data|blob):\S+$/.test(row) || files.some(file => row.endsWith(file.name))) ? files : [];
}

/** A file as the chat can take it, or in words why not. The file itself always goes along as it is; of a picture the model
    sees a smaller copy, and of a file with text in it the text. */
export async function readFile(file: File): Promise<{ image: Picture; file: Given } | { file: Given } | { problem: string }> {
  const name = (file.name || 'file').slice(0, 120);
  if (file.size > mostBytes) return { problem: `${name} is over 5 MB.` };
  const bytes = new Uint8Array(await file.arrayBuffer().catch(() => new ArrayBuffer(0)));
  if (!bytes.length) return { problem: `${name} is empty or a folder.` };
  const given: Given = { id: uid(), name, type: file.type, size: file.size, data: encode(bytes) };
  // A picture the browser cannot open is still a file.
  const image = picture.test(file.type) ? await shrink(file).catch(() => undefined) : undefined;
  if (image) return { image, file: given };
  const wide = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : undefined;
  // Whether it is text is decided by what is in it, not by its name.
  if (!wide && (bytes.subarray(0, 8000).includes(0) || /^%PDF|^PK\x03\x04|^\{\\rtf/.test(String.fromCharCode(...bytes.subarray(0, 8))))) return { file: given };
  let text: string;
  try { text = new TextDecoder(wide ?? 'utf-8', { fatal: true }).decode(bytes); } catch { text = new TextDecoder('windows-1252').decode(bytes); }
  return { file: { ...given, text } };
}

/** Makes an image small enough to send, and a thumbnail to show. */
export async function shrink(file: Blob): Promise<Picture> {
  const image = await createImageBitmap(file);
  const jpeg = (longest: number, quality: number) => {
    const scale = Math.min(1, longest / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const pen = canvas.getContext('2d')!;
    pen.fillStyle = '#fff';
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.imageSmoothingQuality = 'high';
    pen.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', quality).split(',')[1]!;
  };
  try { return { id: uid(), mimeType: 'image/jpeg', data: jpeg(2000, 0.88), thumb: jpeg(320, 0.7) }; } finally { image.close(); }
}

/** Drawn on a canvas, because a site's policy can forbid images from data. */
export function Thumb({ data }: { data: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let gone = false;
    void createImageBitmap(new Blob([Uint8Array.from(atob(data), char => char.charCodeAt(0))], { type: 'image/jpeg' })).then(image => {
      if (!gone && canvas.current) {
        canvas.current.width = image.width;
        canvas.current.height = image.height;
        canvas.current.getContext('2d')!.drawImage(image, 0, 0);
      }
      image.close();
    }, () => {});
    return () => { gone = true; };
  }, [data]);
  return <canvas ref={canvas} role="img" aria-label="Attached image"/>;
}
