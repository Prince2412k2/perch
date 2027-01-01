// Which chat a tab shows. Each site has a chat of its own; a tab takes its chat along only when the site itself leads somewhere else.
/** The site an address belongs to, as people name it. */
export const siteOf = (address?: string) => { try { const url = new URL(address ?? ''); return /^https?:$/.test(url.protocol) ? url.host.replace(/^www\./, '') : ''; } catch { return ''; } };

/** How a tab came to a page, in the browser's own words. */
export type Move = { to: string; /** The chat it showed so far. */ was?: string; /** Whether that chat has anything in it. */ talk: boolean; type?: string; qualifiers?: string[] };
/** Typed, chosen from bookmarks or opened by the browser: the user went there. Everything else is where the page led. */
const chosen = /^(typed|auto_bookmark|generated|keyword|keyword_generated|start_page|auto_toplevel)$/;
export function chatAfter({ to, was, talk, type = '', qualifiers = [] }: Move): string {
  if (!was || !to || was === to) return to || was || '';
  if (!talk || chosen.test(type) || qualifiers.includes('from_address_bar')) return to;
  return was;
}
