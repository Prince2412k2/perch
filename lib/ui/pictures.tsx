// Images the user pastes or drops into the message box.
import { useEffect, useRef } from 'preact/hooks';
import { uid } from '../kv';
import type { Picture } from '../session';

/** The images in a paste or drop. Copied text that merely comes with a picture of itself, as from a spreadsheet, stays text. */
export function imagesIn(data: DataTransfer | null): File[] {
  const files = [...data?.files ?? []].filter(file => /^image\/(png|jpe?g|gif|webp|bmp|avif)$/.test(file.type));
  const rows = (data?.getData('text/plain') ?? '').split('\n').map(row => row.trim()).filter(Boolean);
  // A file copied in a file manager brings its own name, or its address, along as text.
  return rows.every(row => /^(https?|file|data|blob):\S+$/.test(row) || files.some(file => row.endsWith(file.name))) ? files : [];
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
