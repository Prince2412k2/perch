// Screenshots at the size of the page, so that a place in the picture is the same place on the page.
export type Shot = { data: string; mimeType: string };
export type Box = { x: number; y: number; width: number; height: number };
export type Label = Box & { text: string };

const decode = (shot: Shot) => createImageBitmap(new Blob([Uint8Array.from(atob(shot.data), char => char.charCodeAt(0))], { type: shot.mimeType }));
export function encode(bytes: Uint8Array) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}
async function finish(canvas: OffscreenCanvas, quality: number): Promise<Shot> {
  return { data: encode(new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg', quality })).arrayBuffer())), mimeType: 'image/jpeg' };
}

export async function resize(shot: Shot, width: number, quality = 0.82): Promise<Shot> {
  try {
    const image = await decode(shot);
    if (image.width <= width) { image.close(); return shot; }
    const canvas = new OffscreenCanvas(width, Math.round(image.height * width / image.width)), pen = canvas.getContext('2d')!;
    pen.imageSmoothingQuality = 'high';
    pen.drawImage(image, 0, 0, canvas.width, canvas.height);
    image.close();
    return await finish(canvas, quality);
  } catch { return shot; }
}

/** Page size, the chat painted out, and names on the controls when asked for. Fails rather than showing the chat. */
export async function present(shot: Shot, width: number, chat?: Box, labels: Label[] = []): Promise<Shot & { height: number }> {
  const image = await decode(shot);
  const canvas = new OffscreenCanvas(width, Math.round(image.height * width / image.width)), pen = canvas.getContext('2d')!;
  pen.imageSmoothingQuality = 'high';
  pen.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  if (chat) {
    // A little more than the chat, for its shadow and a last bit of movement.
    pen.fillStyle = '#8a8a8a';
    pen.fillRect(chat.x - 12, chat.y - 12, chat.width + 24, chat.height + 24);
  }
  pen.font = 'bold 11px sans-serif'; pen.textBaseline = 'top'; pen.lineWidth = 1.5;
  for (const { x, y, width: wide, height, text } of labels) {
    const space = pen.measureText(text).width + 6, left = Math.max(0, Math.min(x, width - space)), top = Math.max(0, y - 7);
    pen.strokeStyle = '#d6006c'; pen.strokeRect(x, y, wide, height);
    pen.fillStyle = '#d6006c'; pen.fillRect(left, top, space, 14);
    pen.fillStyle = '#fff'; pen.fillText(text, left + 3, top + 2);
  }
  return { ...await finish(canvas, 0.82), height: canvas.height };
}
