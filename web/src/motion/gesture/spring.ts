/**
 * Sampled spring for the Gesture follow settle (from the gesture test #2071).
 *
 * The spring is integrated once at release and handed to the compositor as a
 * Web Animation with linear keyframes, so the settle keeps running while the
 * main thread renders. It starts with the release velocity, so the element
 * continues from the finger without a visible change of speed.
 */
import { MOTION_CONSTANTS } from '../tokens';

export interface SpringOptions {
  stiffness: number;
  damping: number;
  mass: number;
}

export const SETTLE_SPRING: SpringOptions = MOTION_CONSTANTS.spring;

/** Frame length of the sampled keyframes (60 Hz). */
export const SPRING_FRAME_MS = 1000 / 60;
const STEPS_PER_FRAME = 4;
const MAX_FRAMES = 90;

/**
 * Positions at 60 Hz from `from` to `to`, starting with `velocity` in px/ms.
 * With `clamp` the spring never passes `to` (a dismissed sheet does not
 * bounce back into view).
 */
export function sampleSpring(
  from: number,
  to: number,
  velocity: number,
  options: SpringOptions = SETTLE_SPRING,
  clamp = false,
): number[] {
  const { stiffness, damping, mass } = options;
  const frames = [from];
  let x = from;
  let v = velocity * 1000; // px/s
  const dt = SPRING_FRAME_MS / 1000 / STEPS_PER_FRAME;
  for (let frame = 0; frame < MAX_FRAMES; frame += 1) {
    for (let step = 0; step < STEPS_PER_FRAME; step += 1) {
      const force = -stiffness * (x - to) - damping * v;
      v += (force / mass) * dt;
      x += v * dt;
    }
    if (clamp && from !== to && Math.sign(x - to) !== Math.sign(from - to)) {
      frames.push(to);
      return frames;
    }
    frames.push(x);
    if (Math.abs(x - to) < 0.5 && Math.abs(v) < 20) break;
  }
  frames[frames.length - 1] = to;
  return frames;
}

/** The settle's duration for sampled frames. */
export function springDuration(frames: readonly number[]): number {
  return Math.max(0, frames.length - 1) * SPRING_FRAME_MS;
}

export interface SpringValue {
  /** The value shown right now. */
  readonly value: number;
  /** Stops the settle where it is and returns that value (a new grab). */
  stop(): number;
}

/**
 * Settles one number from `from` to `to` with the settle spring, starting
 * with the release `velocity` (px/ms), and hands each frame's value to
 * `write`. For owners whose moved value is not a plain `transform` (a CSS
 * custom property that several properties read): the gesture writes the
 * same value while the finger is down. `stop()` keeps the current value, so
 * the element can be caught mid-settle. Without `requestAnimationFrame` or
 * with reduced motion the target is written at once.
 */
export function settleValue(
  from: number,
  to: number,
  velocity: number,
  write: (value: number) => void,
  options: {
    clamp?: boolean;
    reducedMotion?: boolean;
    onDone?: () => void;
  } = {},
): SpringValue {
  let value = from;
  let frame = 0;
  const finish = () => {
    value = to;
    write(to);
    options.onDone?.();
  };
  const handle: SpringValue = {
    get value() {
      return value;
    },
    stop() {
      if (frame && typeof cancelAnimationFrame === 'function')
        cancelAnimationFrame(frame);
      frame = 0;
      return value;
    },
  };
  if (
    options.reducedMotion ||
    typeof requestAnimationFrame !== 'function' ||
    Math.abs(from - to) < 0.5
  ) {
    finish();
    return handle;
  }
  const frames = sampleSpring(
    from,
    to,
    velocity,
    SETTLE_SPRING,
    options.clamp ?? false,
  );
  let start = -1;
  const tick = (now: number) => {
    if (start < 0) start = now;
    const index = Math.floor((now - start) / SPRING_FRAME_MS);
    if (index >= frames.length - 1) {
      frame = 0;
      finish();
      return;
    }
    value = frames[index];
    write(value);
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return handle;
}
