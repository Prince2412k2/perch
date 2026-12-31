// The history of a site's changes as a graph, newest first. Any point can be gone back to.
import type { Row } from '../history';

const step = 14, height = 40, middle = height / 2;
const x = (lane: number) => 8 + lane * step;

export function Versions({ rows, restore }: { rows: Row[]; restore(id: string): void }) {
  if (!rows.length) return <p>No changes yet. Each one you make can be gone back to here.</p>;
  const width = x(Math.max(...rows.map(row => row.lane))) + 8;
  return <ol class="versions">{rows.map(row => <li key={row.id} class={row.current ? 'current' : undefined} aria-current={row.current ? 'true' : undefined}>
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {row.lines.map((line, i) => <path key={i} d={line.part === 'through' ? `M${x(line.from)} 0V${height}`
        : line.part === 'below' ? `M${x(line.from)} ${middle}V${height}` : `M${x(line.from)} 0C${x(line.from)} ${middle} ${x(line.to)} 0 ${x(line.to)} ${middle}`}/>)}
      <circle cx={x(row.lane)} cy={middle} r={row.current ? 5.5 : 4}/>
    </svg>
    <div><span title={row.label}>{row.label}</span><small>{new Date(row.at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</small></div>
    {row.current ? <em>Now</em> : <button type="button" onClick={() => restore(row.id)}>Go back</button>}
  </li>)}</ol>;
}
