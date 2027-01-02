// Icons and small helpers shared by the chat's parts.
type Child = Node | string;
export function svg(tag: string, attributes: Record<string, string | number> = {}, ...children: Child[]): SVGElement {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  node.append(...children);
  return node;
}
export const icons = {
  close: "m5 5 10 10M15 5 5 15",
  back: "M12 4.5 6.5 10l5.500 5.500",
  notes: "M5.500 3.500h9A1.500 1.500 0 0 1 16 5v10a1.500 1.500 0 0 1-1.500 1.500h-9A1.500 1.500 0 0 1 4 15V5a1.500 1.500 0 0 1 1.500-1.500zM7 7.500h6M7 10.500h6M7 13.500h3",
  pick: "M8.500 8.500l3 8 1.700-3.300L16.500 11.500zM4 8V5.500A1.500 1.500 0 0 1 5.500 4H8M12 4h2.500A1.500 1.500 0 0 1 16 5.500V8M4 12v2.500A1.500 1.500 0 0 0 5.500 16H7",
  draw: "M4 16l.8-3.600L13 4.200a1.700 1.700 0 0 1 2.400 0l.4.4a1.700 1.700 0 0 1 0 2.400L7.600 15.200zM11.500 5.700l2.800 2.800",
  undo: "M7 4.500 3.500 8 7 11.500M4 8h7.500a4 4 0 0 1 0 8H8",
  wider: "M10 15.500V5M5.500 9 10 4.500 14.500 9",
  check: "m4 10.500 4 4 8-9",
  compose: "M9 3.5H6A2.5 2.5 0 0 0 3.5 6v8A2.5 2.5 0 0 0 6 16.5h8a2.5 2.5 0 0 0 2.5-2.5v-3M9 11l1-3 5.5-5.5 2 2L12 10z",
  image: "M5.500 3h9A2.500 2.500 0 0 1 17 5.500v9a2.500 2.500 0 0 1-2.500 2.500h-9A2.500 2.500 0 0 1 3 14.500v-9A2.500 2.500 0 0 1 5.500 3zM3 11.500c2-2.200 4-2.200 5.500-.300s3.500 2.600 5 1.500 2.500-1 3.500-.500M14.300 7.200a1.500 1.500 0 1 1-3 0 1.500 1.500 0 0 1 3 0z",
  send: "M10 16V4.5M5 9.5l5-5 5 5",
  stop: "M7 6h6a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z",
  menu: "M3.500 7h13M3.500 13h8.500",
  eye: "M2.500 10S5.500 5 10 5s7.500 5 7.500 5-3 5-7.500 5-7.500-5-7.500-5zM12 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0z",
  hidden: "M2.500 10S5.500 5 10 5s7.500 5 7.500 5-3 5-7.500 5-7.500-5-7.500-5zM4 16 16 4",
  shield: "M10 3l5.500 2v4.500c0 3.500-2.300 6-5.500 7.500-3.200-1.500-5.500-4-5.500-7.500V5z",
  every: "M7 10.500V5.200a1.200 1.200 0 0 1 2.400 0V9M9.400 9V4.100a1.200 1.200 0 0 1 2.400 0V9M11.800 9V5.200a1.200 1.200 0 0 1 2.400 0v5.600c0 3.500-1.900 5.700-4.800 5.700-2.300 0-3.600-1.100-4.700-3.300l-1.300-2.600a1.200 1.200 0 0 1 2.100-1.100L7 11.500",
  never: "M11 2.800 4.800 11.200h4.700L9 17.200l6.200-8.400h-4.700z",
  more: "M10 4.500v11M4.500 10h11",
  bigger: "M8.500 4H4v4.500M4 4l5 5M11.500 16H16v-4.500M16 16l-5-5",
  smaller: "M4.500 9H9V4.500M9 9 4 4M15.500 11H11v4.500M11 11l5 5",
  next: "m8 6 4 4-4 4",
  auto: "M5 4h10a1.500 1.500 0 0 1 1.500 1.500v6a1.500 1.500 0 0 1-1.500 1.500H5a1.500 1.500 0 0 1-1.500-1.500v-6A1.500 1.500 0 0 1 5 4zM7 16.500h6M10 13v3.500",
  light: "M13 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM10 2.500v1.500M10 16v1.500M2.500 10H4M16 10h1.500M4.700 4.700l1 1M14.300 14.300l1 1M15.300 4.700l-1 1M5.700 14.300l-1 1",
  dark: "M16.500 11.800A6.800 6.800 0 0 1 8.200 3.500a6.800 6.800 0 1 0 8.300 8.300z",
};
export type IconName = keyof typeof icons;
export const Icon = ({ name }: { name: IconName }) => <svg class="i" viewBox="0 0 20 20" aria-hidden="true"><path d={icons[name]}/></svg>;
export const IconButton = ({ name, label, onClick, class: extra = '', ...rest }: { name: IconName; label: string; onClick(event: MouseEvent): void; class?: string; [more: string]: unknown }) =>
  <button type="button" class={`icon ${extra}`} title={label} aria-label={label} onClick={onClick} {...rest}><Icon name={name}/></button>;

export const reduced = matchMedia('(prefers-reduced-motion: reduce)');
export const clamp = (value: number, low = 0, high = 1) => Math.max(low, Math.min(high, value));
