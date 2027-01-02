// Light or dark: as the system has it, unless the user has chosen. One choice for all sites and for the extension's own pages.
export type Theme = 'auto' | 'light' | 'dark';
export const themeKey = 'theme';
export const themeOf = (value: unknown): Theme => value === 'light' || value === 'dark' ? value : 'auto';
/** One button goes round all three. */
export const nextTheme = (theme: Theme): Theme => theme === 'auto' ? 'light' : theme === 'light' ? 'dark' : 'auto';

/** Calls back with the choice and with whether it is dark now, at once and whenever either changes. */
export function followTheme(tell: (theme: Theme, night: boolean) => void, watch?: (change: (theme: Theme) => void) => void, start: Theme = 'auto') {
  const system = matchMedia('(prefers-color-scheme: dark)');
  let theme = start;
  const say = () => tell(theme, theme === 'dark' || theme === 'auto' && system.matches);
  system.addEventListener('change', say);
  watch?.(next => { if (next !== theme) { theme = next; say(); } });
  say();
  return { set(next: Theme) { theme = next; say(); }, stop: () => system.removeEventListener('change', say) };
}

/** The choice as the extension keeps it. */
export const savedTheme = {
  watch(change: (theme: Theme) => void) {
    void browser.storage.local.get(themeKey).then(found => change(themeOf(found[themeKey])), () => {});
    browser.storage.onChanged.addListener((updated, area) => { if (area === 'local' && updated[themeKey]) change(themeOf(updated[themeKey].newValue)); });
  },
  save: (theme: Theme) => void browser.storage.local.set({ [themeKey]: theme }).catch(() => {}),
};

/** For a page of the extension itself. The last choice is also kept where it can be read at once, so that nothing flashes. */
export function paintPage() {
  const last = (() => { try { return themeOf(localStorage.getItem(themeKey)); } catch { return 'auto' as const; } })();
  return followTheme((theme, night) => {
    document.documentElement.toggleAttribute('data-night', night);
    try { localStorage.setItem(themeKey, theme); } catch { /* Only the flash comes back. */ }
  }, savedTheme.watch, last);
}
