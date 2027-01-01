import type { Entry } from './files';

export const kitFiles = ['index.tsx', 'icons.tsx', 'mount.tsx', 'theme.ts', 'site.ts', 'controls.tsx', 'layout.tsx', 'graph.tsx', 'reading.tsx'];
/** The signatures of everything the kit exports. With them its source need not be read. */
export function kitTypes(files: Entry[]) {
  const source = (name: string) => files.find(file => file.path === `/kit/${name}`)?.text ?? '';
  const index = source('index.tsx'), found: string[] = [];
  for (const name of kitFiles.slice(2)) {
    const rows = source(name).split('\n');
    rows.forEach((row, i) => {
      const [, kind, item] = /^export (?:async )?(type|function|const) (\w+)/.exec(row) ?? [];
      if (!item || !new RegExp(`\\b${item}\\b`).test(index)) return;
      if (kind === 'type') { const end = /;\s*$/.test(row) ? i : rows.findIndex((line, at) => at > i && /^\}/.test(line)); return void found.push(rows.slice(i, end + 1).join('\n').slice(7)); }
      const start = row.indexOf('(');
      if (start < 0) return;
      let depth = 0, end = start;
      for (; end < row.length; end++) { if (row[end] === '(') depth++; if (row[end] === ')' && !--depth) break; }
      if (kind === 'function' || /^\s*(:[^=]+)?=>/.test(row.slice(end + 1))) found.push(row.slice(7, end + 1).replace(/^(async )?function |^const /, '').replace(' = (', '('));
    });
  }
  return `${found.join('\n')}\nIconName: ${[...source('icons.tsx').matchAll(/(\w+): 'M/g)].map(match => match[1]).join(' ')}`;
}
