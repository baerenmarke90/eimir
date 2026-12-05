/**
 * The motion layer's frame-driven motion for the Glas memory world (#2283):
 * the jar that follows the finger sideways or rocks by itself, the loose
 * slips that lag behind, hop and hit the glass, the gingham lid that loosens
 * and clinks on the rim, the tag that keeps hanging while the jar tilts, and
 * the drawn slip that folds in thirds while it is carried back up into the
 * jar's mouth.
 *
 * Each frame writes transforms and opacities only: to at most seven elements
 * of the jar (the pile moves as three layers, never slip by slip), or to the
 * drawn slip's paper, its two flaps and its two attachments. The world owns
 * the elements and hands them in; a loop stops as soon as everything rests.
 * With reduced motion the world never starts any of this and shows each
 * result at once (the drawn slip fades into the page, `fadeInJarSlip`); only the slip pulled up by its tag still follows the
 * finger (direct manipulation, Motion Contract 4.6) and then lands at once.
 * The take-out (the slip rising out of the jar, turning towards the viewer
 * and unfolding on the stage) and laying it down in the page are one sampled
 * timeline each, played as Web Animations on transform and opacity
 * (`JAR_REVEAL`, `playJarStage`). The other one-shot effects (the lid
 * popping, the drop back into the pile) and the candle's ambient loops are
 * CSS (`memory-worlds.css`, jar roles). The jar's values were tuned with the
 * Product Owner in the accepted prototype and are kept unchanged.
 */

import { GESTURE, rubberBand } from './gesture/follow';
import { MEMORY_WORLD_EASING } from './memoryWorldEasing';
import { run } from './run';

/**
 * One timeline for the whole take-out (#2283, Product Owner video
 * 2026-12-04): the slip rises from its place in the pile through the jar's
 * mouth, turns towards the viewer, grows onto the stage and unfolds there,
 * top third first, the bottom third overlapping it, while the room dims and
 * the slip's tag and diary tab appear. Every part plays on the same clock
 * and the ranges overlap, so the slip never comes to rest in between. All
 * of it is sampled here and handed to Web Animations as transform and
 * opacity keyframes: the compositor plays it, a busy main thread cannot
 * stall it, and it can be stopped at any point and continued from exactly
 * there (`jarRevealAt`).
 */
export const JAR_REVEAL = Object.freeze({
  /** The whole take-out in ms. */
  duration: 1600,
  /** Shares of the timeline: [start, end]. */
  rise: Object.freeze([0, 0.56] as const),
  scrim: Object.freeze([0.04, 0.4] as const),
  top: Object.freeze([0.36, 0.8] as const),
  bottom: Object.freeze([0.5, 0.94] as const),
  shade: Object.freeze([0.78, 0.92] as const),
  attach: Object.freeze([0.82, 1] as const),
  /** Laying it down in the page in ms. */
  close: 520,
  /** How far a flap swings past flat before it settles, in deg. */
  overshoot: 7,
  /** How far the slip tips back as it tumbles out of the mouth, in deg. */
  tumble: 38,
  /** Keyframes per second of a sampled timeline. */
  samplesPerSecond: 40,
  /** Where in its range a flap swings furthest and lands (`jarFlapSwing`). */
  flapPeak: 0.7,
});

/** When a flap of the take-out lands, in ms from its start. */
function revealLand(flap: 'top' | 'bottom'): number {
  const [start, end] = JAR_REVEAL[flap];
  return Math.round(
    JAR_REVEAL.duration * (start + JAR_REVEAL.flapPeak * (end - start)),
  );
}

/** Timings of the Glas in ms (the CSS lengths are the jar roles). */
export const JAR_TIMING = Object.freeze({
  /** The commit haptic as the lid jumps up. */
  popHaptic: 120,
  /** The lid has lifted off the mouth: the slip starts to rise. */
  popToStage: 180,
  /** The take-out's top flap lands (`JAR_REVEAL`) … */
  stageTopLand: revealLand('top'),
  /** … then the bottom one. */
  stageBottomLand: revealLand('bottom'),
  /** The take-out rests: the real sheet takes over. */
  stageUnfolded: JAR_REVEAL.duration,
  /** The slip is laid down in the page (`JAR_REVEAL.close`). */
  stageClose: JAR_REVEAL.close,
  /** From laying the slip down until it goes back by itself. */
  stageToReturn: JAR_REVEAL.close + 120,
  /** With reduced motion the drawn slip fades into the page, at most `--duration-transition` (Motion Contract 4.2). */
  calmFade: 180,
  /** Folding the whole slip when it is not pulled by hand. */
  fold: 1000,
  /** The folded slip flies into the jar's mouth. */
  carry: 820,
  /** It lands in the pile (`--memory-jar-drop-duration`), and the return is done. */
  dropLand: 480,
  dropDone: 900,
  /** After this pause without rattling, the lid settles tight again. */
  relax: 2200,
  /** After today's draw a rattle is refused gently, a beat later. */
  refuseDelay: 320,
  /** A hard shake (the tag, a shaken phone) rocks the jar this long first. */
  hardShake: 1360,
  /** A click right after a drag is not a tap. */
  clickReset: 80,
});

/** A scripted shake: amplitude in px, period and length in s. */
export interface JarShake {
  amp: number;
  period: number;
  duration: number;
}

/** A tap is one gentle shake; the tag or a shaken phone a good one. */
export const JAR_SHAKES = Object.freeze({
  tap: Object.freeze({ amp: 16, period: 0.38, duration: 0.76 }),
  hard: Object.freeze({ amp: 24, period: 0.44, duration: 1.32 }),
});

/** The jar's artwork box (one unit is 1 px of the 240 × 330 jar). */
export const JAR_GEOMETRY = Object.freeze({
  width: 240,
  /** The jar's mouth, where a returning slip disappears. */
  mouthY: 30,
  /** The folded slip's width when it reaches the mouth. */
  mouthSlip: 38,
});

/** Half the free play of the slips inside the jar, in px. */
export const JAR_WALL = 9;

/**
 * The pile moves as three layers (bottom, middle, top): sideways play in px,
 * turn in deg and lift in px at full slosh, and how high a rattle throws it.
 */
export const JAR_GROUPS = Object.freeze([
  Object.freeze({ k: 4, kr: 2.5, lift: 0, hop: 0.45 }),
  Object.freeze({ k: 7, kr: -4, lift: 2.5, hop: 0.8 }),
  Object.freeze({ k: 11, kr: 6, lift: 5, hop: 1.25 }),
]);

/** Where the finger has pulled the jar: a soft limit of 46 px. */
export function jarFollow(dx: number): number {
  return 46 * Math.tanh(dx / 70);
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

/** The cubic ease-in-out of the fold and the carry. */
export function jarEaseInOut(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

/* ---------- The jar ---------- */

interface Spring {
  y: number;
  v: number;
}

export interface JarSim {
  /** The jar's sideways offset (px) and speed, and its tilt (deg). */
  x: number;
  v: number;
  tilt: number;
  /** The slips' slosh inside the glass (px) and its speed. */
  s: number;
  sv: number;
  /** A shaken phone's push and tilt. */
  ext: number;
  extTilt: number;
  /** Where the finger holds the jar. */
  target: number;
  dragging: boolean;
  script: (JarShake & { start: number }) | null;
  lastImpact: number;
  hops: Spring[];
  lid: Spring;
  lidTurn: Spring;
  /** How loose the lid sits (0 tight … 1 about to pop). */
  loose: number;
  looseTarget: number;
  tag: Spring;
  last: number;
}

export function createJarSim(): JarSim {
  return {
    x: 0,
    v: 0,
    tilt: 0,
    s: 0,
    sv: 0,
    ext: 0,
    extTilt: 0,
    target: 0,
    dragging: false,
    script: null,
    lastImpact: Number.NEGATIVE_INFINITY,
    hops: [
      { y: 0, v: 0 },
      { y: 0, v: 0 },
      { y: 0, v: 0 },
    ],
    lid: { y: 0, v: 0 },
    lidTurn: { y: 0, v: 0 },
    loose: 0,
    looseTarget: 0,
    tag: { y: 0, v: 0 },
    last: 0,
  };
}

function spring(
  sp: Spring,
  goal: number,
  stiffness: number,
  damping: number,
  dt: number,
) {
  sp.v += (stiffness * (goal - sp.y) - damping * sp.v) * dt;
  sp.y += sp.v * dt;
}

function still(sp: Spring) {
  return Math.abs(sp.y) < 0.05 && Math.abs(sp.v) < 0.5;
}

/** How a frame ends: still moving, at rest, or resting with a loosened lid. */
export type JarRest = 'moving' | 'rest' | 'loose';

/**
 * One frame of the jar at `now` (ms). A held jar follows the hand closely;
 * let go, it rocks back and settles. The slips are loose: they lag behind
 * the jar, slide downhill and hit the wall, which calls `onImpact` with the
 * impact's strength (0..1). At rest everything is set exactly to zero.
 */
export function stepJar(
  m: JarSim,
  now: number,
  onImpact: (intensity: number) => void = () => undefined,
): JarRest {
  const dt = m.last ? clamp((now - m.last) / 1000, 0.001, 0.034) : 1 / 60;
  m.last = now;
  let target = 0;
  let held = false;
  if (m.dragging) {
    target = m.target;
    held = true;
  } else if (m.script) {
    const t = (now - m.script.start) / 1000;
    if (t >= m.script.duration) m.script = null;
    else {
      target =
        m.script.amp *
        Math.sin((2 * Math.PI * t) / m.script.period) *
        (1 - t / m.script.duration);
      held = true;
    }
  }
  const k = held ? 700 : 160;
  const c = held ? 45 : 7;
  const a = k * (target - m.x) - c * m.v;
  m.v += a * dt;
  m.x += m.v * dt;
  m.ext *= 0.82;
  m.extTilt *= 0.9;
  m.tilt = clamp(m.x * 0.25 + m.extTilt, -14, 14);
  const downhill = 900 * Math.sin((m.tilt * Math.PI) / 180);
  const sa = -(a + m.ext) - 49 * m.s - 4 * m.sv + downhill;
  m.sv += sa * dt;
  m.s += m.sv * dt;
  if (Math.abs(m.s) > JAR_WALL) {
    const side = Math.sign(m.s);
    m.s = side * JAR_WALL;
    if (Math.sign(m.sv) === side) {
      const speed = Math.abs(m.sv);
      m.sv = -m.sv * 0.25;
      if (speed > 110 && now - m.lastImpact > 90) {
        m.lastImpact = now;
        // Visual feedback only; the count comes from the finger.
        onImpact(Math.min(1, speed / 420));
      }
    }
  }
  for (const hop of m.hops) spring(hop, 0, 500, 22, dt);
  spring(m.lid, 0, 700, 26, dt);
  spring(m.lidTurn, 0, 600, 24, dt);
  // The tag keeps hanging while the jar tilts, and swings a little.
  spring(m.tag, -m.tilt * 0.8, 120, 6, dt);
  m.loose += (m.looseTarget - m.loose) * Math.min(1, dt * 8);
  const settled =
    !held &&
    Math.abs(m.x) < 0.05 &&
    Math.abs(m.v) < 0.5 &&
    Math.abs(m.s) < 0.05 &&
    Math.abs(m.sv) < 0.5 &&
    Math.abs(m.ext) < 1 &&
    Math.abs(m.extTilt) < 0.05 &&
    m.hops.every(still) &&
    still(m.lid) &&
    still(m.lidTurn) &&
    still(m.tag) &&
    Math.abs(m.loose - m.looseTarget) < 0.002;
  if (!settled) return 'moving';
  m.last = 0;
  if (m.looseTarget !== 0) return 'loose';
  m.x = 0;
  m.v = 0;
  m.s = 0;
  m.sv = 0;
  m.ext = 0;
  m.extTilt = 0;
  m.tilt = 0;
  m.loose = 0;
  return 'rest';
}

/** The transforms of one frame, for the parts of the jar. */
export interface JarPose {
  body: string;
  shadow: string;
  groups: string[];
  lid: string;
  tag: string;
}

export function jarPose(m: JarSim): JarPose {
  const sl = m.s / JAR_WALL;
  const lift = Math.abs(sl);
  return {
    body: `translate3d(${m.x.toFixed(2)}px, 0, 0) rotate(${m.tilt.toFixed(2)}deg)`,
    shadow: `translate3d(${(m.x * 0.85).toFixed(2)}px, 0, 0)`,
    groups: JAR_GROUPS.map((g, index) => {
      const y = -lift * g.lift + m.hops[index].y;
      return `translate3d(${(sl * g.k).toFixed(2)}px, ${y.toFixed(2)}px, 0) rotate(${(sl * g.kr).toFixed(2)}deg)`;
    }),
    lid: `translate3d(0, ${(-3 * m.loose + m.lid.y).toFixed(2)}px, 0) rotate(${(2.5 * m.loose + m.lidTurn.y).toFixed(2)}deg)`,
    tag: `rotate(${(-18 + m.tag.y).toFixed(2)}deg)`,
  };
}

/** The jar's moving parts, owned by the world. */
export interface JarParts {
  jar: HTMLElement | null;
  body: HTMLElement | null;
  shadow: HTMLElement | null;
  groups: readonly (HTMLElement | null)[];
  lid: HTMLElement | null;
  tag: HTMLElement | null;
}

export interface JarDriver {
  /** Starts the loop if it is not running. */
  kick(): void;
  /** The finger holds the jar this far sideways (px). */
  hold(target: number): void;
  /** The finger lets go. */
  release(): void;
  /** Whether the finger or a scripted shake moves the jar. */
  busy(): boolean;
  /** Rocks the jar by itself. */
  shake(script: JarShake): void;
  /** The slips hop, and the lid clinks on the rim when `lid` is set. */
  clink(intensity: number, lid: boolean): void;
  /** The lid loosens towards `target` (0..1). */
  loosen(target: number): void;
  /** Ends a shake at once and lets the lid settle (the lid pops now). */
  calm(): void;
  /** A shaken phone's sideways acceleration (m/s², gravity removed). */
  push(lateral: number): void;
  /** Stops the loop and leaves every part untransformed. */
  stop(): void;
}

/**
 * The jar's frame loop. `parts` is read every frame; `onImpact` hears the
 * slips hit the glass. `clock` and `random` are injectable for tests.
 */
export function createJarDriver(
  parts: () => JarParts,
  onImpact: (intensity: number) => void,
  {
    clock = () => performance.now(),
    random = Math.random,
  }: { clock?: () => number; random?: () => number } = {},
): JarDriver {
  const m = createJarSim();
  let handle = 0;
  /** A frame is being computed: an impact's clink must not start a second loop. */
  let stepping = false;

  const write = () => {
    const p = parts();
    const pose = jarPose(m);
    if (p.body) p.body.style.transform = pose.body;
    if (p.shadow) p.shadow.style.transform = pose.shadow;
    p.groups.forEach((el, index) => {
      if (el) el.style.transform = pose.groups[index];
    });
    if (p.lid) p.lid.style.transform = pose.lid;
    if (p.tag) p.tag.style.transform = pose.tag;
  };

  const clear = () => {
    const p = parts();
    for (const el of [p.body, p.shadow, ...p.groups, p.lid, p.tag])
      if (el) el.style.transform = '';
    if (p.jar) delete p.jar.dataset.shaking;
  };

  const frame = () => {
    handle = 0;
    stepping = true;
    let rest: JarRest;
    try {
      rest = stepJar(m, clock(), onImpact);
    } finally {
      stepping = false;
    }
    if (rest === 'rest') {
      clear();
      return;
    }
    write();
    if (rest === 'loose') {
      // Resting with a loosened lid: keep the pose, stop the loop.
      const jar = parts().jar;
      if (jar) delete jar.dataset.shaking;
      return;
    }
    handle = requestAnimationFrame(frame);
  };

  const kick = () => {
    if (handle || stepping) return;
    const jar = parts().jar;
    if (jar) jar.dataset.shaking = 'true';
    m.last = 0;
    handle = requestAnimationFrame(frame);
  };

  return {
    kick,
    hold(target) {
      m.script = null;
      m.dragging = true;
      m.target = target;
      kick();
    },
    release() {
      m.dragging = false;
    },
    busy() {
      return m.dragging || m.script !== null;
    },
    shake(script) {
      m.dragging = false;
      m.script = { ...script, start: clock() };
      kick();
    },
    clink(intensity, lid) {
      m.hops.forEach((hop, index) => {
        hop.v -=
          (60 + 150 * intensity) *
          JAR_GROUPS[index].hop *
          (0.7 + random() * 0.6);
      });
      if (lid) {
        m.lid.v -= 70 + 150 * intensity;
        m.lidTurn.v += (random() - 0.5) * 80 * intensity;
      }
      kick();
    },
    loosen(target) {
      m.looseTarget = target;
      kick();
    },
    calm() {
      m.script = null;
      m.dragging = false;
      m.looseTarget = 0;
      kick();
    },
    push(lateral) {
      if (m.dragging || m.script) return;
      m.ext = lateral * 320;
      m.extTilt = m.extTilt * 0.6 + clamp(lateral * 0.5, -8, 8) * 0.4;
      kick();
    },
    stop() {
      if (handle) cancelAnimationFrame(handle);
      handle = 0;
      clear();
    },
  };
}

/* ---------- The drawn slip: out of the jar, onto the stage and back down ---------- */

/** The pose of the stage's slip, relative to its own place on the stage. */
export interface JarSlipPose {
  x: number;
  y: number;
  sx: number;
  sy: number;
  /** Turn in the screen plane, deg. */
  rot: number;
  /** Tipped back about its horizontal axis, deg (0 faces the viewer). */
  tilt: number;
}

/** Everything one moment of the take-out shows. */
export interface JarRevealFrame {
  pose: JarSlipPose;
  /** The flaps' turns in deg: top from -180, bottom from 180, both to 0. */
  top: number;
  bottom: number;
  scrim: number;
  /** The shadow of the folded slip (0) or of the open sheet (1). */
  shade: number;
  attach: number;
}

/** A box on screen: its centre and size. */
export interface JarBox {
  cx: number;
  cy: number;
  w: number;
  h: number;
}

/** The drawn slip in the pile, on screen: its box (unturned) and its turn. */
export interface JarSlipOnScreen extends JarBox {
  rot: number;
}

/** The way of one take-out, relative to the stage slip's centre. */
export interface JarRevealPath {
  from: JarSlipPose;
  /** Bezier handles: up out of the mouth, then down onto the stage. */
  c1: { x: number; y: number };
  c2: { x: number; y: number };
}

const REST: JarSlipPose = Object.freeze({
  x: 0,
  y: 0,
  sx: 1,
  sy: 1,
  rot: 0,
  tilt: 0,
});

function mix(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

/** Where `t` is inside `[start, end]`, from 0 to 1. */
function within(t: number, [start, end]: readonly [number, number]) {
  return clamp((t - start) / (end - start), 0, 1);
}

/** Smooth start and end, no overshoot. */
function smooth(t: number) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** Up and back down again: 0 at both ends, 1 halfway. */
function arch(t: number) {
  return t <= 0 || t >= 1 ? 0 : Math.sin(Math.PI * t);
}

/** A soft start and a long, calm arrival (the rise). */
function arrive(t: number) {
  return 1 - (1 - t) ** 3 * (1 + 1.2 * t);
}

/**
 * A flap's swing from folded (0) to flat (1): it starts gently, swings a
 * little past flat and settles, without a stop on the way.
 */
export function jarFlapSwing(t: number): number {
  const over = JAR_REVEAL.overshoot / 180;
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const peak = JAR_REVEAL.flapPeak;
  if (t < peak) return (1 + over) * smooth(t / peak);
  const v = (t - peak) / (1 - peak);
  return 1 + over * Math.cos(1.5 * Math.PI * v) * (1 - v);
}

function bezier(p0: number, p1: number, p2: number, p3: number, t: number) {
  const u = 1 - t;
  return (
    u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3
  );
}

/**
 * The take-out's way: from the slip in the pile (or, unmeasured, from
 * below the stage) up out of the jar's mouth and down onto the stage.
 * `stage` is the open slip's place on the stage, `mouth` the jar's mouth
 * on screen.
 */
export function jarRevealPath(
  stage: JarBox,
  slip: JarSlipOnScreen | null,
  mouth: { x: number; y: number } | null,
  viewportHeight: number,
): JarRevealPath {
  const folded = stage.h / 3;
  if (!slip || stage.w <= 0 || folded <= 0) {
    const y = viewportHeight - stage.cy + folded;
    return {
      from: { x: 0, y, sx: 0.3, sy: 0.3, rot: -8, tilt: JAR_REVEAL.tumble },
      c1: { x: 0, y: y * 0.4 },
      c2: { x: 0, y: y * 0.1 },
    };
  }
  const from: JarSlipPose = {
    x: slip.cx - stage.cx,
    y: slip.cy - stage.cy,
    sx: Math.max(0.04, slip.w / stage.w),
    sy: Math.max(0.04, slip.h / folded),
    rot: slip.rot,
    tilt: 0,
  };
  const out = mouth ?? { x: slip.cx, y: slip.cy - 80 };
  const lift = Math.max(48, (slip.cy - out.y) * 0.9);
  return {
    from,
    // Straight up towards the mouth, and beyond it …
    c1: { x: out.x - stage.cx, y: out.y - stage.cy - lift },
    // … then it arrives on the stage from above.
    c2: { x: 0, y: Math.min(0, out.y - stage.cy) - 40 },
  };
}

/** The take-out at `t` (0 to 1). */
export function jarRevealAt(path: JarRevealPath, t: number): JarRevealFrame {
  const rise = within(t, JAR_REVEAL.rise);
  const along = arrive(rise);
  const grow = smooth(within(rise, [0.08, 1]));
  const turn = smooth(rise);
  const { from, c1, c2 } = path;
  return {
    pose: {
      x: bezier(from.x, c1.x, c2.x, 0, along),
      y: bezier(from.y, c1.y, c2.y, 0, along),
      sx: mix(from.sx, 1, grow),
      sy: mix(from.sy, 1, grow),
      rot: mix(from.rot, 0, turn),
      // It tips back as it tumbles out, then turns to face the viewer.
      tilt:
        mix(from.tilt, 0, turn) +
        JAR_REVEAL.tumble * arch(smooth(within(rise, [0, 0.8]))),
    },
    top: 180 * (jarFlapSwing(within(t, JAR_REVEAL.top)) - 1),
    bottom: 180 * (1 - jarFlapSwing(within(t, JAR_REVEAL.bottom))),
    scrim: smooth(within(t, JAR_REVEAL.scrim)),
    shade: smooth(within(t, JAR_REVEAL.shade)),
    attach: smooth(within(t, JAR_REVEAL.attach)),
  };
}

/**
 * Laying the slip down: from wherever the take-out is (also halfway, when it
 * was laid down early) onto its place in the page (`to`), unfolding the rest
 * of the way while the room brightens. `s` runs from 0 to 1.
 */
export function jarLayDownAt(
  start: JarRevealFrame,
  to: JarSlipPose,
  s: number,
): JarRevealFrame {
  const e = smooth(s);
  const settle = smooth(clamp(s / 0.7, 0, 1));
  const pose = start.pose;
  return {
    pose: {
      x: mix(pose.x, to.x, e),
      y: mix(pose.y, to.y, e),
      sx: mix(pose.sx, to.sx, e),
      sy: mix(pose.sy, to.sy, e),
      rot: mix(pose.rot, to.rot, e),
      tilt: mix(pose.tilt, to.tilt, e),
    },
    top: mix(start.top, 0, settle),
    bottom: mix(start.bottom, 0, settle),
    scrim: mix(start.scrim, 0, e),
    shade: mix(start.shade, 1, settle),
    attach: mix(start.attach, 1, settle),
  };
}

/** The pose that puts the stage's slip onto `target` (its place in the page). */
export function jarLayDownPose(
  stage: JarBox,
  target: JarBox | null,
  turn: number,
): JarSlipPose {
  if (!target || stage.w <= 0) return { ...REST, y: 24, sx: 0.96, sy: 0.96 };
  const k = target.w / stage.w;
  return {
    x: target.cx - stage.cx,
    y: target.cy - stage.cy,
    sx: k,
    sy: k,
    rot: turn,
    tilt: 0,
  };
}

/** The pose as one transform (always the same function list). */
export function jarPoseTransform(pose: JarSlipPose): string {
  return (
    `translate(${pose.x.toFixed(2)}px, ${pose.y.toFixed(2)}px) ` +
    `perspective(900px) rotateX(${pose.tilt.toFixed(2)}deg) ` +
    `rotate(${pose.rot.toFixed(2)}deg) ` +
    `scale(${pose.sx.toFixed(4)}, ${pose.sy.toFixed(4)})`
  );
}

/** The stage's parts that the take-out moves. */
export interface JarRevealParts {
  scrim: HTMLElement | null;
  paper: HTMLElement | null;
  top: HTMLElement | null;
  bottom: HTMLElement | null;
  /** The shadow of the folded slip, and of the open sheet. */
  shadeFolded: HTMLElement | null;
  shadeOpen: HTMLElement | null;
  attach: readonly HTMLElement[];
}

/** A playing timeline of the stage. */
export interface JarStagePlay {
  /** Where it is now, from 0 to 1. */
  progress(): number;
  /** True once every part rests at its end; false when it was cancelled. */
  finished: Promise<boolean>;
  /** Stops every part where it is, then drops the animations. */
  cancel(): void;
}

function keyframesFor(
  frameAt: (t: number) => JarRevealFrame,
  count: number,
): Record<string, Keyframe[]> {
  const out: Record<string, Keyframe[]> = {
    scrim: [],
    paper: [],
    top: [],
    bottom: [],
    shadeFolded: [],
    shadeOpen: [],
    attach: [],
  };
  for (let index = 0; index <= count; index += 1) {
    const offset = index / count;
    const frame = frameAt(offset);
    out.scrim.push({ offset, opacity: frame.scrim });
    out.paper.push({ offset, transform: jarPoseTransform(frame.pose) });
    out.top.push({ offset, transform: `rotateX(${frame.top.toFixed(2)}deg)` });
    out.bottom.push({
      offset,
      transform: `rotateX(${frame.bottom.toFixed(2)}deg)`,
    });
    out.shadeFolded.push({ offset, opacity: 1 - frame.shade });
    out.shadeOpen.push({ offset, opacity: frame.shade });
    out.attach.push({ offset, opacity: frame.attach });
  }
  return out;
}

/**
 * Plays `frameAt` over `duration` on the stage's parts as one timeline of
 * Web Animations (`fill: both`, so the last frame holds until the caller
 * shows the same state by itself and cancels). Null without Web Animations
 * or a duration: the caller shows the end at once.
 */
export function playJarStage(
  parts: JarRevealParts,
  frameAt: (t: number) => JarRevealFrame,
  duration: number,
): JarStagePlay | null {
  const paper = parts.paper;
  if (!(duration > 0) || !paper || typeof paper.animate !== 'function')
    return null;
  const count = Math.max(
    8,
    Math.round((duration / 1000) * JAR_REVEAL.samplesPerSecond),
  );
  const keyframes = keyframesFor(frameAt, count);
  const targets: [HTMLElement | null, Keyframe[]][] = [
    [parts.scrim, keyframes.scrim],
    [paper, keyframes.paper],
    [parts.top, keyframes.top],
    [parts.bottom, keyframes.bottom],
    [parts.shadeFolded, keyframes.shadeFolded],
    [parts.shadeOpen, keyframes.shadeOpen],
    ...parts.attach.map((el): [HTMLElement, Keyframe[]] => [
      el,
      keyframes.attach,
    ]),
  ];
  // Created in one go, the parts start together on the next frame, after
  // whatever the main thread still has to do for it (a mount, a layout):
  // no part runs ahead of the others, and nothing is skipped.
  const animations: Animation[] = [];
  for (const [el, frames] of targets) {
    if (!el) continue;
    animations.push(
      el.animate(frames, { duration, easing: 'linear', fill: 'both' }),
    );
  }
  const first = animations[0];
  return {
    progress() {
      const time = Number(first?.currentTime ?? duration);
      return clamp(time / duration, 0, 1);
    },
    finished: Promise.all(animations.map((a) => a.finished)).then(
      () => true,
      () => false,
    ),
    cancel() {
      for (const animation of animations) animation.cancel();
    },
  };
}

/**
 * With reduced motion the drawn slip appears in the page with a calm
 * crossfade instead of the take-out (opacity only, Motion Contract 4.2).
 */
export function fadeInJarSlip(el: HTMLElement | null): void {
  run(el, [{ opacity: 0 }, { opacity: 1 }], {
    duration: JAR_TIMING.calmFade,
    easing: MEMORY_WORLD_EASING.soft,
    channel: 'jar-calm-fade',
    willChange: 'opacity',
  });
}

/* ---------- Putting the slip back: it folds as it goes up ---------- */

/** The way from the slip in the page to the jar's mouth. */
export interface FoldTrack {
  /** 0 = open, 1 = folded in thirds. */
  p: number;
  /** Where the hand has pulled the slip, in px (negative = up). */
  dragY: number;
  tx: number;
  ty: number;
  ts: number;
  /** Distance from the slip to the jar's mouth, in px. */
  dist: number;
}

/**
 * A pulled slip folds on once it is this far folded (or flung up, see
 * `foldCommitDistance`); less springs back.
 */
export const FOLD_COMMIT = 0.45;
/** The finger moves this far before the slip follows it. */
export const FOLD_SLOP = GESTURE.slopPx;
/** The pull folds the slip completely over this share of the way. */
const FOLD_SPAN = 0.6;
/** Beyond the jar's mouth the pull gives way (rubber band), at this share of the way. */
const FOLD_REACH = 1.05;

/** Measures the way from the slip to the jar's mouth, before anything moves. */
export function measureFold(paper: DOMRect, jar: DOMRect): FoldTrack | null {
  if (paper.width === 0) return null;
  const scale = jar.width / JAR_GEOMETRY.width;
  const ty =
    jar.top + JAR_GEOMETRY.mouthY * scale - (paper.top + paper.height / 2);
  return {
    p: 0,
    dragY: 0,
    tx: jar.left + jar.width / 2 - (paper.left + paper.width / 2),
    ty,
    ts: (JAR_GEOMETRY.mouthSlip * scale) / paper.width,
    dist: Math.max(120, -ty),
  };
}

/**
 * The slip follows the hand towards the jar 1:1 and folds on the way. Below
 * its resting place and beyond the jar's mouth it gives way with the shared
 * rubber band instead of a hard stop (Motion Contract 4.6).
 */
export function dragFold(track: FoldTrack, dy: number): void {
  setFoldY(track, rubberBand(dy, -track.dist * FOLD_REACH, 0));
}

/** Places the slip at `dragY` (already banded) and derives its fold. */
export function setFoldY(track: FoldTrack, dragY: number): void {
  track.dragY = dragY;
  track.p = clamp(-dragY / (track.dist * FOLD_SPAN), 0, 1);
}

/**
 * The finger offset that puts the slip where it is now: the inverse of the
 * rubber band in `dragFold`, so a slip caught mid-settle continues from
 * where it is without a jump.
 */
export function foldFingerOffset(track: FoldTrack): number {
  const min = -track.dist * FOLD_REACH;
  const resistance = GESTURE.edgeResistance;
  if (track.dragY > 0) return track.dragY / resistance;
  if (track.dragY < min) return min + (track.dragY - min) / resistance;
  return track.dragY;
}

/** The upward pull (px) after which a released slip folds on into the jar. */
export function foldCommitDistance(track: FoldTrack): number {
  return FOLD_COMMIT * FOLD_SPAN * track.dist;
}

/** The two flaps for a fold `p`: the bottom third folds first, then the top. */
export function foldFlaps(p: number): { bottom: number; top: number } {
  return { bottom: clamp(p * 2, 0, 1), top: clamp(p * 2 - 1, 0, 1) };
}

/** The drawn slip's moving parts, owned by the world. */
export interface FoldParts {
  paper: HTMLElement;
  top: HTMLElement | null;
  bottom: HTMLElement | null;
  diary: HTMLElement | null;
  back: HTMLElement | null;
}

/**
 * Paints the slip folded `p` (0 open … 1 folded) and carried `carry` of the
 * way (0 where the hand left it … 1 in the jar's mouth).
 */
export function paintFold(
  parts: FoldParts,
  track: FoldTrack,
  p: number,
  carry: number,
): void {
  const flaps = foldFlaps(p);
  if (parts.bottom)
    parts.bottom.style.transform = `rotateX(${(flaps.bottom * 180).toFixed(2)}deg)`;
  if (parts.top)
    parts.top.style.transform = `rotateX(${(-flaps.top * 180).toFixed(2)}deg)`;
  if (parts.diary) parts.diary.style.opacity = String(clamp(1 - p * 5, 0, 1));
  if (parts.back)
    parts.back.style.opacity = String(clamp(1 - (p - 0.35) * 5, 0, 1));
  const e = jarEaseInOut(carry);
  const s0 = 1 - 0.12 * p;
  const x = track.tx * e;
  const y =
    track.dragY + (track.ty - track.dragY) * e - 56 * Math.sin(Math.PI * e);
  const s = s0 + (track.ts - s0) * e;
  const r = 6 * Math.sin(Math.PI * e) - 4 * e;
  parts.paper.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${s.toFixed(4)}) rotate(${r.toFixed(2)}deg)`;
  parts.paper.style.opacity =
    carry > 0.82 ? String(clamp(1 - (carry - 0.82) / 0.18, 0, 1)) : '';
}

export function clearFold(parts: FoldParts): void {
  for (const el of [
    parts.paper,
    parts.top,
    parts.bottom,
    parts.diary,
    parts.back,
  ]) {
    if (!el) continue;
    el.style.transform = '';
    el.style.opacity = '';
  }
}

/**
 * Runs `onFrame(t)` with `t` from 0 to 1 over `ms`, then `onDone`. Returns a
 * cancel function. Without a duration it paints the end at once.
 */
export function runJarTween(
  ms: number,
  onFrame: (t: number) => void,
  onDone: () => void,
  clock: () => number = () => performance.now(),
): () => void {
  if (ms <= 0) {
    onFrame(1);
    onDone();
    return () => undefined;
  }
  let handle = 0;
  const start = clock();
  const frame = () => {
    const t = clamp((clock() - start) / ms, 0, 1);
    onFrame(t);
    if (t >= 1) {
      handle = 0;
      onDone();
      return;
    }
    handle = requestAnimationFrame(frame);
  };
  handle = requestAnimationFrame(frame);
  return () => {
    if (handle) cancelAnimationFrame(handle);
    handle = 0;
  };
}
