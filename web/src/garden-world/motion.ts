/**
 * Continuous motion for the garden's figures (visitors and the couple).
 * Pure helpers, so the engine's poses never snap: a change of pose blends,
 * speed ramps up and down, a turn passes through the side view and a hop
 * picks its painted pose by height, not by a timer.
 */

/** Seconds a pose change blends, by kind of change. */
export const POSE_BLEND = {
  /** A step of a walk or hop cycle: quick, reads as one motion. */
  step: 0.12,
  /** A slow crawl (the snail): the cycle itself is slow. */
  crawl: 0.32,
  /** Starting, stopping, reacting: the figure changes what it does. */
  change: 0.22,
  /** Settling back into rest after a reaction. */
  settle: 0.32,
} as const;

/**
 * Frame-rate independent easing of `current` toward `target`: `rate` is the
 * share of the gap closed per second on a log scale (`1 - exp(-rate dt)`).
 */
export function approach(
  current: number,
  target: number,
  rate: number,
  dt: number,
): number {
  return target + (current - target) * Math.exp(-rate * dt);
}

/**
 * The speed a walker wants at `distance` from its goal: full speed in the
 * open, slowing over its last half second of travel, never quite zero so it
 * always arrives.
 */
export function cruiseSpeed(distance: number, full: number): number {
  const brake = full * 0.5;
  if (brake <= 0) return 0;
  return full * Math.max(0.18, Math.min(1, distance / brake));
}

/**
 * Hop height of a hopping cycle: `phase` counts hops (one hop per unit), the
 * height is a smooth arc that touches the ground between hops.
 */
export function hopHeight(phase: number, height: number): number {
  return Math.abs(Math.sin(phase * Math.PI)) * height;
}

/** The painted pose of a hop: in the air above this share of its height. */
export function hopPose(lift: number, height: number): 'air' | 'ground' {
  return height > 0 && lift > height * 0.35 ? 'air' : 'ground';
}

/**
 * A turn: the horizontal scale eases from one facing to the other, passing
 * through the side view instead of flipping in one frame. Kept away from
 * zero so the figure never vanishes mid-turn.
 */
export function turnScale(current: number, facing: 1 | -1, dt: number): number {
  const next = approach(current, facing, 14, dt);
  if (Math.abs(next - facing) < 0.01) return facing;
  return next;
}

/** Never let a turning figure collapse into a line. */
export function visibleTurn(scale: number): number {
  const min = 0.18;
  if (Math.abs(scale) >= min) return scale;
  return scale < 0 ? -min : min;
}
