// How an answer is cut into the messages it is said in.
/** Each paragraph is a message of its own. Code, lists and what introduces them stay together. */
export function beats(text: string): string[] {
  const found: string[] = [];
  let open = false, fence = false;
  for (const line of text.split('\n')) {
    const inside = fence;
    if (line.startsWith('```')) fence = !fence;
    if (!line.trim() && !inside) { open = false; continue; }
    const last = found.at(-1);
    const joins = last !== undefined && (open || inside || /:\**\s*$/.test(last) || /^#{1,6} [^\n]*$/.test(last)
      || /^\s*([-*]|\d+[.)])\s/.test(line) && /(^|\n)\s*([-*]|\d+[.)])\s[^\n]*$/.test(last));
    if (joins) found[found.length - 1] += (open || inside ? '\n' : '\n\n') + line; else found.push(line);
    open = true;
  }
  return found;
}
/** Short enough to be said out loud. */
export const brief = (text: string) => text.length <= 80 && !/[\n`|]|^[-*#\d]+[.)]?\s|https?:/.test(text);

