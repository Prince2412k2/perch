// Shows on the page itself that it is being worked on, and where. It never takes part in pictures or clicks.
export type Work = {
  /** Out of sight for the moment in which a picture is taken. */
  still: boolean;
  /** Where the last thing was done, and how many times something was pressed. */
  point?: { x: number; y: number }; presses: number;
};

/** A plain arrow in big pixels, as in the first windows: the one sharp thing, so that it is found on any page. */
const pixels = ['X', 'XX', 'X.X', 'X..X', 'X...X', 'X....X', 'X.....X', 'X......X', 'X.......X', 'X........X', 'X.....XXXXX', 'X..X..X', 'X.X X..X', 'XX  X..X', 'X    X..X', '     X..X', '      XX'];
const arrow = (kind: string) => pixels.flatMap((row, y) => [...row].map((dot, x) => dot === kind ? `M${x} ${y}h1v1h-1z` : '')).join('');

export function Working({ work, name, waiting, closed, stop }: { work: Work; name: string; waiting: boolean; closed: boolean; stop(): void }) {
  const { point } = work;
  return <div class={`work${waiting ? ' waiting' : ''}${work.still ? ' still' : ''}`}>
    <div class="frame" aria-hidden="true"/>
    {point && <div class="hand" aria-hidden="true" style={{ transform: `translate(${point.x}px, ${point.y}px)` }}>
      {work.presses > 0 && <i class="ring" key={work.presses}/>}
      <svg viewBox="0 0 11 17" shape-rendering="crispEdges"><path fill="#000" d={arrow('X')}/><path fill="#fff" d={arrow('.')}/></svg></div>}
    {closed && !waiting && <div class="tell"><i class="dot"/><span role="status">{name} is working here</span><button type="button" class="halt" onClick={stop}>Stop</button></div>}
  </div>;
}
