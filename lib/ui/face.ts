// The face of the chat, from the MoodChat design.
import { clamp, reduced, svg } from './art';

export type Mood = "idle" | "hello" | "listen" | "think" | "talk" | "ask" | "focus" | "happy" | "sad" | "oops" | "side" | "bored" | "sleep" | "wink" | "fly";

/** gx gy gaze · ps pupil · sl sr eye size · tl tr upper lids 0..1 · la lid slant · bl smiling lower lid ·
 *  mx my mw mc mo mt mouth: place, width, curve, open, tilt · fx fy rot sq the whole face */
const base = {
  gx: 0, gy: 0, ps: 1, sl: 1, sr: 1.07, tl: 0, tr: 0, la: 0, bl: 0,
  mx: 0, my: 0, mw: 11, mc: 11, mo: 0, mt: 0, fx: 0, fy: 0, rot: 0, sq: 1,
};
type Pose = typeof base;
const parts = Object.keys(base) as Array<keyof Pose>;

const ink = "#1b1a19";
const white = "#fffdf8";
const { sin, cos, max, min, abs, exp, hypot, PI } = Math;
const f = (value: number) => value.toFixed(2);
let count = 0;

function springFor(part: keyof Pose): [stiffness: number, damping: number] {
  const isLid = part === "tl" || part === "tr" || part === "bl" || part === "la";
  const stiffness = part[0] === "g" ? 620 : isLid ? 380 : part[0] === "m" ? 420 : 210;
  return [stiffness, 2 * Math.sqrt(stiffness) * (part[0] === "g" || isLid ? 0.8 : 0.45)];
}
const springs = Object.fromEntries(parts.map((part) => [part, springFor(part)])) as Record<keyof Pose, [number, number]>;

/** Two eyes and a mouth. Every part chases its place on a spring, so any mood flows into any other. */
export function createFace(changed: (mood: Mood) => void) {
  const line = { fill: "none", stroke: ink, class: "drawn", "stroke-width": 7, "stroke-linecap": "round", "stroke-linejoin": "round" };
  const id = `mood-eye-${count++}`;
  const eyes = [-1, 1].map((side) => ({
    side,
    clip: svg("path"),
    white: svg("path", { fill: white }),
    pupil: svg("ellipse", { fill: ink }),
    shut: svg("path", line),
  }));
  const mouth = svg("path", { ...line, fill: ink, class: "drawn filled" });
  const head = svg("g", {}, ...eyes.flatMap(({ side, white: ball, pupil, shut }) => [ball, svg("g", { "clip-path": `url(#${id}${side})` }, pupil), shut]), mouth);
  const node = svg(
    "svg",
    { class: "eyes", viewBox: "0 0 200 140", "aria-hidden": "true" },
    svg("defs", {}, ...eyes.map(({ side, clip }) => svg("clipPath", { id: `${id}${side}` }, clip))),
    head,
  );

  let gaze = { x: 0.3, y: -0.2 };
  let tilt = 0;
  const poses: Record<Mood, (t: number) => Partial<Pose>> = {
    idle: (t) => ({ gx: gaze.x, gy: gaze.y, rot: tilt, fy: sin(t * 1.8) * 1.2 }),
    hello: (t) => ({ gy: -0.1, ps: 1.2, sl: 1.08, sr: 1.14, bl: t > 0.5 ? 0.2 : 0, mw: 14, mc: 7, mo: 17, rot: sin(t * 8) * 7 * max(0, 1.4 - t), fy: -abs(sin(t * 7)) * 9 * max(0, 1.4 - t) }),
    listen: () => ({ gx: gaze.x, gy: gaze.y, ps: 1.12, sl: 1.05, sr: 1.12, mw: 6, mc: 5, fy: 3, rot: gaze.x * 3 }),
    think: (t) => held > 0 ? { gx: gaze.x, gy: gaze.y, ps: 0.95, tl: 0.1, tr: 0.06, mw: 6, mc: 1, mt: -3, rot: gaze.x * 5 } : ({ gx: 0.15 + sin(t * 1.5) * 0.75, gy: -0.85, tl: 0.06, tr: 0.06, mw: 7, mc: 0, mt: -6, mx: sin(t * 1.5) * 7, rot: sin(t * 0.75) * 5 }),
    talk: (t) => ({ gx: gaze.x * 0.5, gy: gaze.y * 0.6, ps: 1.08, mw: 10 + sin(t * 9) * 3, mc: 5, mo: max(0, sin(t * 15) * 9 + sin(t * 8.3) * 6 + 5), rot: sin(t * 2.4) * 3, fy: sin(t * 7.5) * 1.6 }),
    // Carried or thrown: all eyes for where this is going
    fly: () => ({ gx: gaze.x, gy: gaze.y, ps: 0.72, sl: 1.16, sr: 1.24, mw: 6, mc: 3, mo: 10, my: 3, rot: gaze.x * -9 }),
    // Big hopeful eyes that keep going from the person to the buttons and back
    ask: (t) => ({ gx: sin(t * 0.9) * 0.2, gy: sin(t * 1.5) > 0.2 ? 0.85 : -0.05, ps: 1.42, sl: 1.13, sr: 1.19, mw: 7, mc: -4, my: 3, rot: 5 + sin(t * 1.5) * 2, fy: sin(t * 3) * 1.3 }),
    // One eye half shut, following whatever is being pointed at
    focus: () => ({ gx: gaze.x, gy: gaze.y, ps: 0.92, sr: 1.16, tl: 0.3, bl: 0.05, mw: 6, mc: 0, mt: 4, mx: 3, rot: gaze.x * 4 }),
    happy: (t) => ({ gy: -0.1, ps: 1.35, bl: 0.3, sl: 1.04, sr: 1.1, mw: 13, mc: 16, my: -2, rot: sin(t * 7) * 5 * exp(-t), fy: -abs(sin(t * 7)) * 12 * exp(-t * 1.2) }),
    sad: (t) => ({ gx: -0.2, gy: 0.6, ps: 1.2, tl: 0.14, tr: 0.14, la: 0.24, mw: 8, mc: -8, my: 7, fy: 4 + sin(t * 1.5) }),
    oops: (t) =>
      t < 1.1
        ? { ps: 0.5, sl: 1.12, sr: 1.18, mw: 9, mc: -11, my: 8, fx: t < 0.5 ? sin(t * 50) * 4 : 0 }
        : { gx: -0.55, gy: 0.6, ps: 0.9, sl: 1.1, sr: 1.16, tl: 0.12, tr: 0.12, la: 0.26, mw: 9, mc: -11, my: 8, fy: 4 },
    side: (t) => ({ gx: -0.85 + (sin(t * 1.4) > 0.8 ? 1.7 : 0), gy: 0.05, tl: 0.47, tr: 0.47, mw: 9, mc: 0 }),
    bored: (t) => ({ gx: sin(t * 0.5) * 0.35, gy: -0.45, tl: 0.4, tr: 0.43, mw: 25, mc: 0, mt: 1.5, my: 3, fy: 4 + sin(t * 1.4) * 1.5, rot: 1.5 }),
    sleep: (t) => ({ tl: 0.62, tr: 0.62, bl: 0.4, mw: 4, mc: -3, mo: 7 + sin(t * 1.5) * 3, my: 2, fy: 7 + sin(t * 1.5) * 3, sq: 1 + sin(t * 1.5) * 0.025, rot: 6 }),
    wink: (t) => ({ gx: 0.2, gy: -0.1, ps: 1.15, tl: 0.98, mw: 13, mc: 14, mt: -5, rot: -7, sq: t < 0.1 ? 0.8 : 1 }),
  };

  /** Little things it does by itself when nobody asks for anything: how long, and what. */
  const acts: [number, (t: number) => Partial<Pose>][] = [
    [2.4, (t) => ({ gx: sin(t * 2.6) * 0.5, gy: -0.45, bl: 0.24, mw: 5, mc: 3, mo: 3 + sin(t * 9) * 2, rot: sin(t * 5.2) * 6, fy: -abs(sin(t * 5.2)) * 4 })], // hums
    [1.7, () => ({ gx: 0.75, gy: -0.35, sr: 1.24, tl: 0.16, mw: 6, mc: 4, mx: 4, rot: 9 })], // wonders
    [1.6, (t) => ({ tl: 0.34, tr: 0.34, bl: 0.4, mw: 8, mc: 4, mo: 17 * sin(min(1, t / 1.5) * PI), sq: 1 + 0.12 * sin(min(1, t / 1.5) * PI), rot: -4 })], // yawns
    [1.5, (t) => ({ gx: t < 0.75 ? -0.95 : 0.95, gy: 0.1, sl: 1.08, sr: 1.14, mw: 5, mc: 0 })], // checks both sides
  ];
  let act: { left: number; age: number; pose: (t: number) => Partial<Pose> } | undefined;
  let nextAct = 6;

  const now: Pose = { ...base, sq: 0.2 };
  const speed = Object.fromEntries(parts.map((part) => [part, 0])) as Pose;
  let mood: Mood = "idle";
  let age = 0;
  let endsAt = 0;
  let calm = 0;
  let nextLook = 0.8;
  let nextBlink = 2;
  let blink = -1;
  let held = 0;
  let pokes = 0;
  let last = 0;
  let timer = 0;

  function drawEye({ side, clip, white: ball, pupil, shut }: (typeof eyes)[number], closing: number) {
    const isLeft = side < 0;
    const size = isLeft ? now.sl : now.sr;
    const wide = 30 * size * (1 - side * now.gx * 0.05);
    const high = 33 * size;
    const x0 = side * 37;
    const y0 = -8;
    let upper = isLeft ? now.tl : now.tr;
    let lower = now.bl;
    if (upper < 0.62) upper += (0.62 - upper) * closing;
    if (lower < 0.4) lower += (0.4 - lower) * closing;
    const lid = (x: number) => -high + 2 * high * upper - (1 - (x / wide) ** 2) * high * 0.12 * min(1, upper * 5) + now.la * x * side;
    const cheek = (x: number) => high - 2 * high * lower - (1 - (x / wide) ** 2) * high * 0.55 * min(1, lower * 3.4) * (1 - closing);
    let shape = "";
    for (let step = 0; step < 56; step++) {
      const angle = (step / 56) * PI * 2;
      // A touch uneven, like cut paper
      const radius = 1 + 0.018 * sin(angle * 2 + (isLeft ? 1 : 2.4)) + 0.012 * sin(angle * 3 + (isLeft ? 0 : 1));
      const x = cos(angle) * wide * radius;
      const top = upper > 0.005 ? lid(x) : -999;
      const bottom = lower > 0.005 ? cheek(x) : 999;
      const y = top > bottom ? (top + bottom) / 2 : clamp(sin(angle) * high * radius, top, bottom);
      shape += `${step ? "L" : "M"}${f(x0 + x)} ${f(y0 + y)}`;
    }
    ball.setAttribute("d", `${shape}Z`);
    clip.setAttribute("d", `${shape}Z`);
    const top = max(-high, upper > 0.005 ? lid(0) : -high);
    const bottom = min(high, lower > 0.005 ? cheek(0) : high);
    const isShut = bottom - top < 8;
    const radius = 17.5 * now.ps * size;
    const reach = max(1, hypot(now.gx, now.gy));
    const lookX = now.gx / reach;
    const lookY = now.gy / reach;
    pupil.setAttribute("cx", f(x0 + lookX * (wide - radius * 0.55)));
    pupil.setAttribute("cy", f(y0 + lookY * (high - radius * 0.6)));
    pupil.setAttribute("rx", f(max(0, radius * (1 - abs(lookX) * 0.1))));
    pupil.setAttribute("ry", f(max(0, radius * 1.06)));
    ball.setAttribute("opacity", isShut ? "0" : "1");
    pupil.setAttribute("opacity", isShut ? "0" : "1");
    shut.setAttribute("opacity", isShut ? "1" : "0");
    const y = y0 + min(high * 0.2, (top + bottom) / 2);
    const arc = mood === "wink" ? -13 : 13;
    shut.setAttribute("d", `M${f(x0 - wide * 0.72)} ${f(y - arc * 0.23)}Q${f(x0)} ${f(y + arc)} ${f(x0 + wide * 0.72)} ${f(y - arc * 0.23)}`);
  }

  function draw() {
    // The face slides a little with the gaze, so the head seems to turn.
    head.setAttribute("transform", `translate(${f(100 + now.fx + now.gx * 7)} ${f(68 + now.fy + now.gy * 5)}) rotate(${f(now.rot)}) scale(${f(2 - now.sq)} ${f(now.sq)})`);
    const closing = blink < 0 ? 0 : sin(min(1, blink / 0.17) * PI);
    for (const eye of eyes) drawEye(eye, closing);
    const wide = max(2, now.mw);
    const open = max(0, now.mo);
    const x = now.mx + now.gx * 3;
    const y = 35 + now.my;
    const [left, right] = [`${f(x - wide)} ${f(y - now.mt / 2)}`, `${f(x + wide)} ${f(y + now.mt / 2)}`];
    const under = y + now.mc + open * 1.2;
    mouth.setAttribute(
      "d",
      `M${left}Q${f(x)} ${f(y + now.mc)} ${right}` +
        (open > 0.6 ? `C${f(x + wide)} ${f(under)} ${f(x - wide)} ${f(under)} ${left}Z` : `Q${f(x)} ${f(y + now.mc)} ${left}`),
    );
  }

  function set(next: Mood, duration = 0) {
    if (next !== mood && !reduced.matches) {
      if (blink < 0) blink = 0;
      speed.sq -= 1.6;
    }
    if (next !== mood || next === "hello" || next === "happy") age = 0;
    mood = next;
    act = undefined;
    endsAt = duration ? age + duration / 1000 : 0;
    calm = 0;
    changed(mood);
    if (!reduced.matches) return run();
    clearTimeout(timer);
    Object.assign(now, base, poses[mood](2));
    draw();
    if (duration) timer = window.setTimeout(() => set("idle"), duration);
  }

  function live(dt: number) {
    age += dt;
    held -= dt;
    if (endsAt && age > endsAt) set("idle");
    if (blink >= 0 && (blink += dt) > 0.17) blink = -1;
    if (mood !== "sleep" && mood !== "wink" && (nextBlink -= dt) < 0) {
      blink = 0;
      nextBlink = Math.random() < 0.2 ? 0.28 : 1.8 + Math.random() * 3.4;
    }
    if (mood === "idle") {
      calm += dt;
      nextLook -= dt;
      if (act) { act.age += dt; if ((act.left -= dt) < 0) act = undefined; }
      else if ((nextAct -= dt) < 0 && held < 0) {
        const [left, pose] = acts[calm > 17 ? 2 : Math.floor(Math.random() * acts.length)]!;
        act = { left, age: 0, pose };
        nextAct = left + 5 + Math.random() * 7;
      }
      if (calm > 25) set("bored");
      else if (nextLook < 0 && held < 0) {
        nextLook = 0.5 + Math.random() * 2.2;
        const angle = Math.random() * PI * 2;
        const reach = Math.random() < 0.35 ? 0 : 0.5 + Math.random() * 0.5;
        gaze = { x: cos(angle) * reach, y: sin(angle) * reach * 0.8 };
        tilt = Math.random() < 0.35 ? (Math.random() - 0.5) * 14 : 0;
      }
    } else if (mood === "bored" && age > 14) set("sleep");
    const goal = { ...base, ...(act ? act.pose(act.age) : poses[mood](age)) };
    const steps = max(1, Math.ceil(dt * 120));
    for (let step = 0; step < steps; step++) {
      for (const part of parts) {
        const [stiffness, damping] = springs[part];
        speed[part] += ((stiffness * (goal[part] - now[part]) - damping * speed[part]) * dt) / steps;
        now[part] += (speed[part] * dt) / steps;
      }
    }
    draw();
  }

  // It is on every page all day, so it draws less when it is small, and not at all once it sleeps there.
  let quiet = false;
  let frame = 0;
  const run = () => { if (!frame && !reduced.matches) { last = performance.now(); frame = requestAnimationFrame(tick); } };
  const tick = (time: number) => {
    frame = 0;
    if (quiet && mood === "sleep" && age > 5) return;
    frame = requestAnimationFrame(tick);
    if (quiet && time - last < 38) return;
    live(clamp((time - last) / 1000, 0, 0.05));
    last = time;
  };
  if (reduced.matches) Object.assign(now, base);
  draw();
  run();

  return {
    node,
    set,
    get mood() {
      return mood;
    },
    /** Each way from -1 to 1. */
    look(x: number, y: number, seconds = 1.6) {
      gaze = { x: clamp(x, -1, 1), y: clamp(y, -1, 1) };
      held = seconds;
      act = undefined;
      calm = 0;
      tilt = gaze.x * 4;
    },
    lookAt(x: number, y: number, seconds?: number) {
      const box = node.getBoundingClientRect();
      this.look((x - box.x - box.width / 2) / 260, (y - box.y - box.height / 2) / 260, seconds);
    },
    /** Small and in the corner. */
    quiet(on: boolean) { quiet = on; run(); },
    stop() { cancelAnimationFrame(frame); clearTimeout(timer); },
    blink: () => (blink = 0),
    /** A nudge that the springs swing out: `up` lifts it, `flat` squashes it. */
    nudge(up: number, flat = 0) { if (reduced.matches) return; speed.fy -= up; speed.sq -= flat; },
    poke() {
      this.nudge(70, 1.5);
      pokes++;
      setTimeout(() => pokes--, 4000);
      if (pokes > 3) set("side", 2600);
      else set("wink", 1000);
    },
  };
}
export type Face = ReturnType<typeof createFace>;
