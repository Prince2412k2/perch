import { useEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type KeyboardEvent, type ReactNode, type SelectHTMLAttributes } from 'react';
import { Icon, type IconName } from './icons';
import { nearer } from './site';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'solid' | 'outline' | 'quiet'; size?: 'small' | 'normal'; icon?: IconName };
export const Button = ({ kind = 'outline', size = 'normal', icon, children, ...rest }: ButtonProps) =>
  <button type="button" {...rest} className={`k-btn ${rest.className ?? ''}`} data-kind={kind} data-size={size}>{icon && <Icon name={icon}/>}{children}</button>;
export const IconButton = ({ icon, label, size = 'normal', ...rest }: Omit<ButtonProps, 'children' | 'kind'> & { icon: IconName; label: string }) =>
  <button type="button" title={label} aria-label={label} {...rest} className={`k-btn ${rest.className ?? ''}`} data-kind="quiet" data-square="" data-size={size}><Icon name={icon}/></button>;

export const Input = ({ icon, bare, after, ...rest }: InputHTMLAttributes<HTMLInputElement> & { icon?: IconName; bare?: boolean; after?: ReactNode }) =>
  <label className="k-field" data-bare={bare ? '' : undefined}>{icon && <Icon name={icon}/>}<input aria-label={rest.placeholder} spellCheck={false} autoComplete="off" {...rest}/>{after}</label>;
export const Select = ({ options, ...rest }: SelectHTMLAttributes<HTMLSelectElement> & { options: { value: string; label: string }[] }) =>
  <label className="k-field"><select {...rest}>{options.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>;
export const Switch = ({ on, onChange, children }: { on: boolean; onChange(on: boolean): void; children: ReactNode }) =>
  <label className="k-switch"><input type="checkbox" role="switch" checked={on} onChange={event => onChange(event.target.checked)}/><span>{children}</span></label>;

export function Tabs<T extends string>({ items, value, onChange, look = 'pill', label }: { items: { id: T; label: ReactNode; count?: number }[]; value: T; onChange(id: T): void; look?: 'pill' | 'line'; label: string }) {
  const move = (event: KeyboardEvent) => {
    const by = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!by) return;
    const at = (items.findIndex(item => item.id === value) + by + items.length) % items.length;
    onChange(items[at]!.id);
    (event.currentTarget.children[at] as HTMLElement).focus({ preventScroll: true });
  };
  return <div className="k-tabs" role="tablist" aria-label={label} data-look={look} onKeyDown={move}>{items.map(item =>
    <button type="button" role="tab" key={item.id} aria-selected={item.id === value} tabIndex={item.id === value ? 0 : -1} onClick={() => onChange(item.id)}>{item.label}{item.count !== undefined && <> <small>{item.count}</small></>}</button>)}</div>;
}

export function Avatar({ name, src, size = 28 }: { name: string; src?: string; size?: number }) {
  let hash = 7;
  for (const char of name.toLowerCase()) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const initials = name.replace(/[^\p{L}\p{N} ]/gu, '').split(' ').filter(Boolean).slice(0, 2).map(part => part[0]!.toUpperCase()).join('') || '?';
  return <span className="k-avatar" aria-hidden="true" style={{ width: size, height: size, fontSize: size * 0.38, background: `oklch(0.42 0.07 ${hash % 360})`, color: `oklch(0.96 0.02 ${hash % 360})` }}>{src ? <img src={src} alt=""/> : initials}</span>;
}
export const Tag = ({ tone, children }: { tone?: 'accent' | 'good' | 'warn' | 'bad'; children: ReactNode }) => <span className="k-tag" data-tone={tone} style={{ '--tone': `var(--${tone})` } as any}>{children}</span>;
export const Kbd = ({ children }: { children: ReactNode }) => <kbd className="k-kbd">{children}</kbd>;
export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => <div className="k-empty"><strong>{title}</strong>{children}</div>;
export const Skeleton = ({ rows = 6 }: { rows?: number }) => <div className="k-skeleton" role="status" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <i key={i} style={{ width: `${90 - (i * 23) % 45}%` }}/>)}</div>;

/** One line of a list. `wide` puts title and note side by side, like a table. */
export type RowProps = { lead?: ReactNode; title: ReactNode; note?: ReactNode; meta?: ReactNode; actions?: ReactNode; strong?: boolean; layout?: 'stack' | 'wide' };
export const Row = ({ lead, title, note, meta, actions, strong, layout = 'stack' }: RowProps) => <>
  {lead}<div className="k-main"><span className="k-line k-title">{title}</span>{note && <span className="k-line k-note">{note}</span>}</div>
  <div onClick={event => event.stopPropagation()}>{actions && <div className="k-actions">{actions}</div>}<span className="k-meta">{meta}</span></div></>;

/** A list operated by mouse, arrow keys, j/k and Enter. */
export function List<T>({ items, id, row, onOpen, selected, label, empty }: { items: T[]; id(item: T): string; row(item: T): RowProps; onOpen(item: T): void; selected?: string; label: string; empty?: ReactNode }) {
  const [at, move] = useState(-1);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (at >= 0) nearer(box.current?.children[at]); }, [at]);
  const press = (event: KeyboardEvent) => {
    if (event.target !== event.currentTarget) return;
    const by = /^(ArrowDown|j)$/.test(event.key) ? 1 : /^(ArrowUp|k)$/.test(event.key) ? -1 : 0;
    if (by) { event.preventDefault(); move(Math.max(0, Math.min(items.length - 1, at + by))); }
    if (event.key === 'Enter' && items[at]) { event.preventDefault(); onOpen(items[at]!); }
  };
  if (!items.length) return <>{empty ?? <Empty title="Nothing here"/>}</>;
  return <div className="k-list" role="listbox" aria-label={label} tabIndex={0} ref={box} onKeyDown={press}>{items.map((item, i) => {
    const props = row(item), key = id(item);
    return <div className="k-row" role="option" key={key} aria-selected={key === selected || i === at} data-strong={props.strong ? '' : undefined} data-layout={props.layout} data-lead={props.lead ? undefined : 'none'} onClick={() => { move(i); onOpen(item); }}><Row {...props}/></div>;
  })}</div>;
}
