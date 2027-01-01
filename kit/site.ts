// Between the site and your components: read its data, press its buttons, keep your state.
import { useCallback, useEffect, useRef, useState } from 'react';

/** What a change gets from Perch; see the notes on main.js. */
export type Mod = {
  name: string; ready: Promise<void>;
  el(tag: string, props?: Record<string, unknown>, ...children: unknown[]): HTMLElement;
  place(position: 'before' | 'after' | 'prepend' | 'append' | 'replace', selector: string, el: Element): Element;
  /** A box of your own in place of a part of the site. */
  section(selector: string, how?: { grow?: boolean }): HTMLElement;
  /** That part of the site itself, shown over the page when asked for. */
  popup(selector: string, how?: { side?: 'left' | 'right' | 'center'; width?: number }): { open(): void; close(): void; toggle(): void };
  listen(target: EventTarget, type: string, work: (event: any) => unknown, how?: AddEventListenerOptions): void;
  every(ms: number, work: () => unknown): void; cleanup(work: () => void): void; log(...items: unknown[]): void;
  wait(selector: string, ms?: number): Promise<Element>;
  store: { get<T>(name: string, fallback: T): T; set(name: string, value: unknown): void };
  site: Record<string, (args?: object) => Promise<any>>;
};

/** Reads the site again whenever its DOM changes. `read` returns plain data; keep the element of each item if you want to operate it. */
export function useSite<T>(read: () => T, { root = 'body', wait = 120 }: { root?: string; wait?: number } = {}): T {
  const latest = useRef(read);
  latest.current = read;
  const [value, set] = useState<T>(read);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const again = () => { timer ??= setTimeout(() => { timer = undefined; set(latest.current()); }, wait); };
    const observer = new MutationObserver(again);
    observer.observe(document.querySelector(root) ?? document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'aria-selected', 'aria-checked', 'aria-label', 'hidden', 'href'] });
    addEventListener('hashchange', again); addEventListener('popstate', again);
    again();
    return () => { observer.disconnect(); clearTimeout(timer); removeEventListener('hashchange', again); removeEventListener('popstate', again); };
  }, [root, wait]);
  return value;
}

/** Presses one of the site's own controls, the way a mouse would. */
export function operate(el: Element | null | undefined) {
  if (!el?.isConnected) return false;
  const box = el.getBoundingClientRect();
  const init = { bubbles: true, cancelable: true, composed: true, view: window, button: 0, detail: 1, clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 };
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup'] as const) el.dispatchEvent(type.startsWith('pointer') ? new PointerEvent(type, { ...init, pointerId: 1, isPrimary: true, pointerType: 'mouse' }) : new MouseEvent(type, init));
  (el as HTMLElement).click?.();
  return true;
}
/** Fills one of the site's own fields so that the site notices. */
export function fill(field: Element | null | undefined, value: string) {
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return false;
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}
/** Brings an item into view inside the box that scrolls it, and never moves the page. */
export function nearer(el: Element | null | undefined) {
  let box = el?.parentElement ?? null;
  while (box && !(box.scrollHeight > box.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
  if (!el || !box) return;
  const at = el.getBoundingClientRect(), room = box.getBoundingClientRect();
  if (at.top < room.top) box.scrollTop -= room.top - at.top; else if (at.bottom > room.bottom) box.scrollTop += Math.min(at.bottom - room.bottom, at.top - room.top);
}
export const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

/** State that is still there on the next visit. */
export function useStored<T>(mod: Mod, name: string, start: T): [T, (next: T | ((old: T) => T)) => void] {
  const [value, set] = useState<T>(() => mod.store.get(name, start));
  return [value, useCallback(next => set(old => { const made = typeof next === 'function' ? (next as (old: T) => T)(old) : next; mod.store.set(name, made); return made; }), [mod, name])];
}

/** `keys` like "mod+k", "/" or "Escape"; mod is Command on a Mac and Control elsewhere. Plain keys are ignored while typing. */
export function useHotkey(keys: string, work: () => void) {
  const latest = useRef(work);
  latest.current = work;
  useEffect(() => {
    const parts = keys.toLowerCase().split('+'), key = parts.pop()!;
    const mac = /mac|iphone|ipad/i.test(navigator.platform);
    const press = (event: KeyboardEvent) => {
      const at = event.composedPath()[0] as HTMLElement;
      const command = mac ? event.metaKey : event.ctrlKey;
      if (event.key?.toLowerCase() !== key || parts.includes('mod') !== command || parts.includes('shift') && !event.shiftKey || parts.includes('alt') !== event.altKey) return;
      if (!parts.includes('mod') && key !== 'escape' && (at?.isContentEditable || /^(input|textarea|select)$/i.test(at?.tagName ?? ''))) return;
      event.preventDefault(); event.stopImmediatePropagation(); latest.current();
    };
    addEventListener('keydown', press, true);
    return () => removeEventListener('keydown', press, true);
  }, [keys]);
}
