// A page as Markdown: headings, lists, tables and links in reading order, without what is not shown.
const squash = (text: string) => text.replace(/\s+/g, ' ');
const skip = /^(script|style|noscript|template|svg|canvas|iframe|button|select|input|textarea|nav|any-bot)$/;
const block = /^(p|div|section|article|main|header|footer|aside|figure|figcaption|dl|dt|dd|form|fieldset|address|details|summary|ul|ol|table|blockquote|pre|h[1-6]|hr)$/;

export function markdownOf(doc: Document, shown: (el: Element) => boolean, { root, images }: { /** Only this part. */ root?: Element | null; /** With the addresses of pictures. */ images?: boolean } = {}): string {
  const inline = (node: Node): string => Array.from(node.childNodes, child => one(child)).join('');
  const link = (el: Element, text: string) => {
    let url = '';
    try { const at = new URL(el.getAttribute('href')!, doc.baseURI); if (/^(https?|mailto):$/.test(at.protocol)) url = at.origin === doc.location?.origin ? at.pathname + at.search : at.href; } catch { /* Not an address. */ }
    return url && url.length < 300 ? `[${text}](${url})` : text;
  };
  function one(node: Node): string {
    if (node.nodeType === 3) return squash(node.textContent ?? '');
    if (node.nodeType !== 1) return '';
    const el = node as Element, name = el.localName;
    if (skip.test(name)) return '';
    if (name === 'br') return '\n';
    if (name === 'hr') return '\n\n---\n\n';
    if (name === 'img') { const alt = squash(el.getAttribute('alt') ?? '').trim(); if (!shown(el)) return ''; if (!images) return alt ? `![${alt}]` : '';
      try { const src = new URL(el.getAttribute('src') ?? '', doc.baseURI); return /^https?:$/.test(src.protocol) && !(Number(el.getAttribute('width') ?? 99) < 24) ? `![${alt.replace(/[[\]]/g, '')}](${src.href.replace(/\(/g, '%28').replace(/\)/g, '%29')})` : ''; } catch { return ''; } }
    if (!shown(el) && doc.defaultView?.getComputedStyle(el).display !== 'contents') return '';
    if (name === 'pre') return `\n\n\`\`\`\n${(el.textContent ?? '').trimEnd()}\n\`\`\`\n\n`;
    if (name === 'table') {
      const cells = Array.from((el as HTMLTableElement).rows).filter(shown).map(row => Array.from(row.cells).filter(shown));
      // Tables that only lay out the page read better as text.
      const layout = el.getAttribute('role') === 'presentation' || cells.every(row => row.length < 2) || cells.some(row => row.some(cell => !!cell.querySelector('table,h1,h2,h3,h4') || cell.querySelectorAll('li').length > 6 || (cell.textContent ?? '').length > 900));
      if (layout) return `\n\n${cells.flat().map(cell => inline(cell)).join('\n\n')}\n\n`;
      const rows = cells.map(row => row.map(cell => inline(cell).replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim()));
      return `\n\n${rows.map((row, i) => `| ${row.join(' | ')} |${i ? '' : `\n|${row.map(() => ' - |').join('')}`}`).join('\n')}\n\n`;
    }
    if (name === 'ul' || name === 'ol') return `\n\n${Array.from(el.children).filter(item => !skip.test(item.localName) && shown(item)).map((item, i) => `${name === 'ol' ? `${i + 1}.` : '-'} ${tidy(inline(item)).replace(/\n+/g, '\n  ')}`).filter(line => line.length > 3).join('\n')}\n\n`;
    const text = inline(el), bare = text.trim();
    if (!bare) return block.test(name) ? '\n\n' : text;
    if (/^h[1-6]$/.test(name)) return `\n\n${'#'.repeat(Number(name[1]))} ${squash(bare)}\n\n`;
    if (name === 'a' && el.hasAttribute('href')) return bare.includes('\n') ? text : link(el, bare);
    if (/^(b|strong)$/.test(name) && !bare.includes('\n')) return text.replace(bare, () => `**${bare}**`);
    if (name === 'code') return `\`${bare}\``;
    if (name === 'blockquote') return `\n\n${tidy(text).split('\n').map(line => `> ${line}`).join('\n')}\n\n`;
    return block.test(name) ? `\n\n${text}\n\n` : text;
  }
  if (root) return tidy(inline(root));
  const mains = Array.from(doc.querySelectorAll('main,[role=main],article')).filter(shown);
  const main = mains.find(el => (el as HTMLElement).innerText.length > 400);
  return tidy(inline(main ?? doc.body ?? doc));
}
const tidy = (text: string) => text.replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+(?![ \t]*[-\d>|`])/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
