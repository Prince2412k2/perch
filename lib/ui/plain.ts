// Answers are shown as plain text. A model still slips marks in now and then, so those are taken out, never rendered.
/** Code between fences is left exactly as it is. */
export function plain(text: string): string {
  let fenced = false;
  return text.split('\n').flatMap(line => {
    if (/^\s*```/.test(line)) { fenced = !fenced; return []; }
    if (fenced) return [line];
    // The row under a table's header holds nothing to read.
    if (/^\s*\|?[\s:|-]*-{3,}[\s:|-]*$/.test(line) && line.includes('|')) return [];
    return [line
      .replace(/^\s{0,3}#{1,6}\s+/, '')
      .replace(/^\s*\*\s+/, '- ')
      .replace(/\*\*([^*\n]+)\*\*/g, '$1')
      .replace(/(?<![*\w])\*([^*\s](?:[^*\n]*[^*\s])?)\*(?![*\w])/g, '$1')
      .replace(/`([^`\n]+)`/g, '$1')
      .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, name: string, url: string) => name === url ? url : `${name} ${url}`)];
  }).join('\n');
}
