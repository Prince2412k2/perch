import type { ComponentChildren } from 'preact';

function inline(text: string): ComponentChildren[] {
  return text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*|(?<![*\w])\*[^*\s][^*\n]*\*(?![*\w])|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>()]+)/g).map(part => {
    if (/^`.+`$/.test(part)) return <code>{part.slice(1, -1)}</code>;
    if (/^\*\*.+\*\*$/.test(part)) return <strong>{part.slice(2, -2)}</strong>;
    if (/^\*[^*]+\*$/.test(part)) return <em>{part.slice(1, -1)}</em>;
    const link = /^\[(.+)\]\((.+)\)$/.exec(part);
    if (link || /^https?:/.test(part)) return <a href={link?.[2] ?? part} target="_blank" rel="noopener noreferrer">{link?.[1] ?? part}</a>;
    return part;
  });
}

/** The small part of Markdown that chat answers use. Everything is rendered as text, never as HTML. */
export function Markdown({ text }: { text: string }) {
  const blocks: ComponentChildren[] = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length;) {
    const line = lines[i]!;
    if (line.startsWith('```')) {
      const end = lines.findIndex((other, at) => at > i && other.startsWith('```'));
      blocks.push(<pre>{lines.slice(i + 1, end < 0 ? undefined : end).join('\n')}</pre>);
      i = end < 0 ? lines.length : end + 1;
    } else if (/^\s*\|.*\|\s*$/.test(line)) {
      const rows: string[][] = [];
      for (; i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i]!); i++) {
        const cells = lines[i]!.trim().slice(1, -1).split('|').map(cell => cell.trim());
        if (!cells.every(cell => /^:?-+:?$/.test(cell))) rows.push(cells);
      }
      blocks.push(<div class="table"><table>{rows.map((cells, row) => <tr>{cells.map(cell => row ? <td>{inline(cell)}</td> : <th>{inline(cell)}</th>)}</tr>)}</table></div>);
    } else if (/^\s*([-*]|\d+[.)])\s/.test(line)) {
      const ordered = /^\s*\d/.test(line);
      const items: string[] = [];
      for (; i < lines.length && /^\s*([-*]|\d+[.)])\s/.test(lines[i]!); i++) items.push(lines[i]!.replace(/^\s*([-*]|\d+[.)])\s+/, ''));
      const list = items.map(item => <li>{inline(item)}</li>);
      blocks.push(ordered ? <ol>{list}</ol> : <ul>{list}</ul>);
    } else if (/^#{1,6}\s/.test(line)) { blocks.push(<h4>{inline(line.replace(/^#+\s/, ''))}</h4>); i++; }
    else if (!line.trim()) i++;
    else {
      const part: string[] = [];
      for (; i < lines.length && lines[i]!.trim() && !/^(```|#{1,6}\s|\s*([-*]|\d+[.)])\s|\s*\|.*\|\s*$)/.test(lines[i]!); i++) part.push(lines[i]!);
      if (!part.length) part.push(lines[i++]!);
      blocks.push(<p>{inline(part.join('\n'))}</p>);
    }
  }
  return <>{blocks}</>;
}
