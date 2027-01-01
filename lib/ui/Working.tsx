// Shows on the page itself that it is being worked on, and where. It never takes part in pictures or clicks.
export type Work = {
  /** Out of sight for the moment in which a picture is taken. */
  still: boolean;
  /** Where the last thing was done, and how many times something was pressed. */
  point?: { x: number; y: number }; presses: number;
};

export function Working({ work, name, waiting, closed, stop }: { work: Work; name: string; waiting: boolean; closed: boolean; stop(): void }) {
  const { point } = work;
  return <div class={`work${waiting ? ' waiting' : ''}${work.still ? ' still' : ''}`}>
    <div class="glow" aria-hidden="true"/>
    {point && <div class={`hand${point.x > innerWidth - 90 ? ' flip' : ''}`} aria-hidden="true" style={{ transform: `translate(${point.x}px, ${point.y}px)` }}>
      {work.presses > 0 && <i class="ring" key={work.presses}/>}
      <svg viewBox="0 0 24 24"><path d="M3 2.500l16.500 7.200-7 2.300-2.600 7.200z"/></svg><span>{name}</span></div>}
    {closed && !waiting && <div class="tell"><i class="dot"/><span role="status">{name} is working here</span><button type="button" class="halt" onClick={stop}>Stop</button></div>}
  </div>;
}
