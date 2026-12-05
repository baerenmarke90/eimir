/**
 * The motion layer's page turn for the Fotobuch memory world (#2283).
 *
 * Every page of the book is a paper leaf bound at the spine, which lies at
 * the left edge of the open page. A turn is one angle `a` from 0 (lying flat
 * on the right, unturned) to 180 (turned over onto the left side of the
 * spine). The phone shows one page, so a leaf hinged rigidly at the spine
 * would stand edge-on at 90 and leave the view: the page would seem to
 * vanish. Instead the paper folds over, as a page does under the hand: its
 * outer edge travels from the fore-edge across the page to the spine
 * (`w · cos a`), the fold runs half way behind it, and the folded part shows
 * the reverse of the paper, lifted a little towards the viewer around the
 * fold. The page stays in view during the whole turn and slides out over the
 * spine only at its very end; a turn back is the same fold played backwards.
 * The leaf follows the finger while it is dragged (Motion Contract 4.6): a
 * released drag commits on distance or a fling and settles from where it is
 * with the settle spring, seeded with the release velocity, and a new grab
 * catches it mid-settle. On a tap, a button or a key it turns by itself with
 * a frame loop. Each frame writes transforms and opacities only (the fold's
 * mask, the folded flap, its curl light, the shadow it casts on the page
 * part it covers and the shadow on the page beneath). With reduced motion a
 * tap, button or key changes the page behind a calm crossfade, and a
 * released drag lands at once. The timings and the drag values were tuned
 * with the Product Owner in the accepted prototype and are kept unchanged.
 */

import { commitDistance, rubberBand } from './gesture/follow';

/** Timings and geometry of the turn. */
export const ALBUM_TURN = Object.freeze({
  /** The perspective (px) of the stage and of the folded flap. */
  perspective: 1800,
  /** The folded flap rises by this much at the middle of a turn. */
  lift: 18,
  /** The folded flap tilts up from the paper around the fold by at most this much (deg). */
  tilt: 26,
  /** A full automatic turn by tap, button or key, in ms. */
  auto: 700,
  /** Reduced motion: the page changes behind a calm crossfade (ms). */
  reducedFade: 280,
  /** A forward turn completes once the grabbed point is half way to the spine. */
  forwardCommit: 60,
  /** A turn back completes once the returning leaf is this close to lying down. */
  backCommit: 105,
  /** Forward: the finger holds the leaf at least this far (page widths) from the spine. */
  forwardGrabMin: 0.55,
  /** Back: the finger pulls a point this far (page widths) from the spine. */
  backGrab: 0.42,
  /** Resistance at the first and last page: the page lifts at most this much (deg). */
  rubber: 14,
  /** Degrees of lift per degree the finger pulls a refusing page. */
  rubberResistance: 0.35,
  /** The finger holds the refusing page this far (page widths) from the spine. */
  rubberGrab: 0.6,
  /** A refused tap or button: a small lift that falls back. */
  nudge: 9,
  nudgeDuration: 560,
  /** Width of the flap's shadow on the page part it covers (matches the CSS width). */
  lipWidth: 0.16,
});

/** CSS-like cubic Bézier timing, solved for the frame-driven turn. */
export function bezierCurve(x1: number, y1: number, x2: number, y2: number) {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sampleY = (t: number) => ((ay * t + by) * t + cy) * t;
  const slopeX = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x: number) => {
    let t = x;
    for (let step = 0; step < 6; step += 1) {
      const error = sampleX(t) - x;
      const slope = slopeX(t);
      if (Math.abs(error) < 1e-4 || Math.abs(slope) < 1e-6) break;
      t -= error / slope;
    }
    return sampleY(Math.min(1, Math.max(0, t)));
  };
}

export type AlbumCurve = (progress: number) => number;

/** The curves of the book. */
export const ALBUM_CURVES = Object.freeze({
  /** An automatic turn: the paper lifts gently, swings and settles softly. */
  turn: bezierCurve(0.45, 0.05, 0.35, 1),
  /** Constant speed (the crossfade, and the nudge, which shapes itself). */
  steady: (progress: number) => progress,
} satisfies Record<string, AlbumCurve>);

/** The elements one turn writes to, collected once when the turn starts. */
export interface AlbumTurn {
  leaf: HTMLElement;
  /** The printed side of the leaf (faded with reduced motion). */
  front: HTMLElement | null;
  /** The mask that keeps the unfolded part of the front (between spine and fold). */
  fold: HTMLElement | null;
  /** The folded part of the leaf, hinged at the fold. */
  flap: HTMLElement | null;
  /** The reverse of the paper inside the flap. */
  back: HTMLElement | null;
  /** The light of the curl along the fold. */
  curl: HTMLElement | null;
  /** The flap's shadow on the unfolded part beside its edge. */
  lip: HTMLElement | null;
  /** The cast shadow on the page beneath the turning leaf. */
  cast: HTMLElement | null;
  /** The page width in px. */
  width: number;
}

function acosDeg(value: number) {
  return (Math.acos(Math.max(-1, Math.min(1, value))) * 180) / Math.PI;
}

function cosDeg(angle: number) {
  return Math.cos((angle * Math.PI) / 180);
}

/** Where the paper lies at a turn angle, in px from the spine. */
export interface AlbumFold {
  /** The fold line: the unfolded front reaches from the spine to here. */
  fold: number;
  /** The outer edge of the folded paper (negative: beyond the spine). */
  edge: number;
  /** How far the flap tilts up from flat around the fold (deg). */
  tilt: number;
  /** How far the flap rises towards the viewer (px). */
  lift: number;
}

/**
 * The fold of a page of width `width` at turn angle `pose`: the outer edge
 * lies at `width · cos a`, the fold half way between it and the fore-edge.
 */
export function albumFold(pose: number, width: number): AlbumFold {
  // The paper rests flat on either side; a settle's swing never passes it.
  const angle = Math.min(180, Math.max(0, pose));
  const sin = Math.sin((angle * Math.PI) / 180);
  const edge = width * cosDeg(angle);
  return {
    fold: (width + edge) / 2,
    edge,
    tilt: ALBUM_TURN.tilt * sin,
    lift: ALBUM_TURN.lift * sin,
  };
}

const px = (value: number) => `${value.toFixed(2)}px`;

/**
 * Writes one frame of a turn: the mask that keeps the front between spine
 * and fold, the flap folded over at the fold and lifted a little (it shows
 * the reverse of the paper), the curl light along the fold, the flap's
 * shadow on the front beside its edge and the cast shadow on the page
 * beneath, which begins at the fold.
 */
export function paintTurn(turn: AlbumTurn, pose: number) {
  const angle = Math.min(180, Math.max(0, pose));
  const sin = Math.sin((angle * Math.PI) / 180);
  const w = turn.width;
  const { fold, edge, tilt, lift } = albumFold(angle, w);
  const folded = w - fold;
  // The mask slides left by the folded width and the front slides back, so
  // the front stays in place and ends at the fold.
  if (turn.fold)
    turn.fold.style.transform = `translate3d(${px(-folded)}, 0, 0)`;
  if (turn.front)
    turn.front.style.transform = `translate3d(${px(folded)}, 0, 0)`;
  if (turn.flap) {
    turn.flap.style.opacity = folded > 0.5 ? '1' : '0';
    turn.flap.style.transform = `translate3d(${px(fold)}, 0, 0) perspective(${ALBUM_TURN.perspective}px) translate3d(0, 0, ${px(lift)}) rotateY(${(tilt - 180).toFixed(3)}deg)`;
  }
  // The reverse inside the flap: the part of the leaf beyond the fold.
  if (turn.back) turn.back.style.transform = `translate3d(${px(-fold)}, 0, 0)`;
  if (turn.curl) turn.curl.style.opacity = (sin ** 0.6).toFixed(3);
  if (turn.lip) {
    const lipWidth = ALBUM_TURN.lipWidth * w;
    turn.lip.style.transform = `translate3d(${px(edge - lipWidth)}, 0, 0)`;
    turn.lip.style.opacity = (edge > 0 ? sin ** 0.8 : 0).toFixed(3);
  }
  if (turn.cast) {
    const spread = 0.06 + 0.34 * sin;
    turn.cast.style.transform = `translate3d(${px(fold)}, 0, 0) scaleX(${spread.toFixed(3)})`;
    turn.cast.style.opacity = (sin ** 0.7).toFixed(3);
  }
}

/** Reduced motion: the leaving page fades out, or the returning one fades in. */
export function paintFade(turn: AlbumTurn, forward: boolean, progress: number) {
  if (!turn.front) return;
  turn.front.style.opacity = (forward ? 1 - progress : progress).toFixed(3);
}

/** The small lift of a refused turn at `progress` (0 to 1) of the nudge. */
export function nudgeAngle(progress: number) {
  return Math.sin(Math.PI * ALBUM_CURVES.turn(progress)) * ALBUM_TURN.nudge;
}

/** What a drag turns: forward or back, or a refusing page at the book's end. */
export interface AlbumDrag {
  forward: boolean;
  rubber: boolean;
  /** Distance (px) from the spine of the leaf point the finger holds. */
  grab: number;
}

/** The grab distance of a drag that starts `fromSpine` px from the spine. */
export function dragGrab(
  forward: boolean,
  rubber: boolean,
  fromSpine: number,
  width: number,
) {
  if (rubber) return ALBUM_TURN.rubberGrab * width;
  if (forward)
    return Math.min(
      width,
      Math.max(ALBUM_TURN.forwardGrabMin * width, fromSpine),
    );
  return ALBUM_TURN.backGrab * width;
}

/**
 * The turn angle for a finger offset `dx`. Forward, the finger holds the
 * leaf point under it: that point's projection (grab · cos a) stays under
 * the finger. Back, the finger pulls a point of the returning leaf that
 * starts `backGrab` page widths left of the spine. Flat on either side is
 * where the paper rests, so the angle stays between 0 and 180. Without a
 * page, the leaf only lifts and gives way with rubber-banding.
 */
export function dragAngle(drag: AlbumDrag, dx: number) {
  if (drag.rubber) {
    const pull = Math.max(0, drag.forward ? -dx : dx);
    return rubberBand(
      acosDeg(1 - pull / drag.grab),
      0,
      0,
      ALBUM_TURN.rubberResistance,
      ALBUM_TURN.rubber,
    );
  }
  if (drag.forward) return acosDeg(1 + Math.min(0, dx) / drag.grab);
  return acosDeg(-1 + Math.max(0, dx) / drag.grab);
}

/**
 * The finger offset at which `dragAngle` reaches `angle`: a leaf caught
 * mid-settle continues from its pose without a jump.
 */
export function dragOffset(drag: AlbumDrag, angle: number) {
  if (drag.rubber) {
    const lift = Math.min(Math.max(0, angle), ALBUM_TURN.rubber * 0.999);
    const pull = drag.grab * (1 - cosDeg(lift / ALBUM_TURN.rubberResistance));
    return drag.forward ? -pull : pull;
  }
  if (drag.forward) return -drag.grab * (1 - cosDeg(angle));
  return drag.grab * (1 + cosDeg(angle));
}

/**
 * The finger travel (px, in the turn's direction) that commits a drag: where
 * the leaf reaches its commit angle (the grabbed point half way to the spine
 * forward, the returning leaf close to lying down back).
 */
export function commitTravel(forward: boolean, grab: number) {
  const fraction = forward
    ? 1 - cosDeg(ALBUM_TURN.forwardCommit)
    : 1 + cosDeg(ALBUM_TURN.backCommit);
  return commitDistance(
    { fraction, minPx: 0, maxPx: Number.POSITIVE_INFINITY },
    grab,
  );
}

/** Frame length (ms) over which the release velocity is turned into degrees. */
const VELOCITY_STEP_MS = 16;
/** The fastest angular release velocity handed to the settle spring (deg/ms). */
const MAX_ANGLE_VELOCITY = 1.5;

/**
 * The leaf's angular velocity (deg/ms) when the finger lets go at offset `dx`
 * moving `vx` px/ms: the settle spring continues the leaf at the speed it
 * had under the finger.
 */
export function releaseAngleVelocity(drag: AlbumDrag, dx: number, vx: number) {
  const change =
    dragAngle(drag, dx + vx * VELOCITY_STEP_MS) - dragAngle(drag, dx);
  const velocity = change / VELOCITY_STEP_MS;
  return Math.max(-MAX_ANGLE_VELOCITY, Math.min(MAX_ANGLE_VELOCITY, velocity));
}

/**
 * Runs one value from `from` to `to` over `ms` with `curve`, handing it to
 * `paint` every frame, then calls `done`. Returns a cancel function. Without
 * `requestAnimationFrame` (or without a duration) it paints the end at once.
 */
export function runAlbumTween(
  from: number,
  to: number,
  ms: number,
  curve: AlbumCurve,
  paint: (value: number) => void,
  done: () => void,
): () => void {
  if (ms <= 0 || typeof requestAnimationFrame !== 'function') {
    paint(to);
    done();
    return () => undefined;
  }
  let frame: number | undefined;
  // Start and frames read the same clock (a frame's own timestamp may come
  // from another one in some engines).
  const start = performance.now();
  const step = () => {
    const progress = Math.min(1, Math.max(0, (performance.now() - start) / ms));
    paint(from + (to - from) * curve(progress));
    if (progress < 1) {
      frame = requestAnimationFrame(step);
      return;
    }
    frame = undefined;
    done();
  };
  frame = requestAnimationFrame(step);
  return () => {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
  };
}
