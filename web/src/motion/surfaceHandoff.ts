/**
 * Replace / Exit interruption for the surface catalogue keyframes (Motion
 * Contract 4.2, M11). Measures the running Enter `surface` / Exit
 * `surface-exit` animations before a state flip, and after the flip starts
 * the new CSS animation where the old one stood, with a short overlay from
 * the measured value so nothing jumps.
 *
 * The CSS animation is seeked rather than cancelled: its own `animationend`
 * still ends the exit (5.4 Surfaces), and the overlay converges into it.
 */
import { prefersReducedMotion } from './reducedMotion';
import { run } from './run';
import { easing } from './tokens';

const SURFACE_ANIMATIONS = new Set([
  'eimir-motion-surface-in',
  'eimir-motion-surface-out',
  'eimir-motion-backdrop-in',
  'eimir-motion-backdrop-out',
]);

/** Less than a frame left: the new animation simply plays. */
const MIN_HANDOFF_MS = 16;

export interface SurfaceSnapshotEntry {
  target: Element;
  pseudoElement: string | null;
  /** Linear time fraction of the old animation, 0..1. */
  progress: number;
  translate: string;
  opacity: string;
}
export type SurfaceSnapshot = readonly SurfaceSnapshotEntry[];

function isSurfaceAnimation(animation: Animation): boolean {
  const name = (animation as Partial<CSSAnimation>).animationName;
  return (
    typeof name === 'string' &&
    SURFACE_ANIMATIONS.has(name) &&
    animation.playState === 'running' &&
    // Layer code that inspects running animations considers only the
    // document timeline (4.2 `scroll-state`).
    animation.timeline === document.timeline
  );
}

function surfaceAnimations(root: Element | null): Animation[] {
  if (!root || typeof root.getAnimations !== 'function') return [];
  return root.getAnimations({ subtree: true }).filter(isSurfaceAnimation);
}

/** Before the flip: the surface animations running under `root` (root included). */
export function captureSurface(root: Element | null): SurfaceSnapshot {
  if (prefersReducedMotion()) return [];
  const snapshot: SurfaceSnapshotEntry[] = [];
  for (const animation of surfaceAnimations(root)) {
    const effect = animation.effect as KeyframeEffect | null;
    const target = effect?.target;
    if (!effect || !target) continue;
    const pseudoElement = effect.pseudoElement ?? null;
    const style = getComputedStyle(target, pseudoElement);
    snapshot.push({
      target,
      pseudoElement,
      progress: effect.getComputedTiming().progress ?? 0,
      translate: style.translate,
      opacity: style.opacity,
    });
  }
  return snapshot;
}

/**
 * After the flip (the DOM already carries the new state): seeks each new
 * surface animation to the point that mirrors the old one, and overlays the
 * measured translate/opacity so it converges into the CSS animation.
 */
export function handOffSurface(
  root: Element | null,
  snapshot: SurfaceSnapshot,
  direction: 'enter' | 'exit',
): void {
  if (snapshot.length === 0 || !root || prefersReducedMotion()) return;
  // Reading the animations flushes style, so the new CSS animations exist.
  for (const animation of surfaceAnimations(root)) {
    const effect = animation.effect as KeyframeEffect | null;
    if (!effect) continue;
    const pseudoElement = effect.pseudoElement ?? null;
    const entry = snapshot.find(
      (candidate) =>
        candidate.target === effect.target &&
        candidate.pseudoElement === pseudoElement,
    );
    if (!entry) continue;
    const total = Number(effect.getComputedTiming().duration);
    if (!(total > 0)) continue;
    // The share the old animation travelled is what the reverse covers.
    const remaining = total * entry.progress;
    if (remaining < MIN_HANDOFF_MS) continue;
    animation.currentTime = total - remaining;
    // Element.animate on `::backdrop` is not reliably supported; the backdrop
    // is opacity only and the seek alone keeps it continuous.
    if (pseudoElement !== null) continue;
    run(
      entry.target,
      // A lone keyframe defaults to offset 1; offset 0 starts from the
      // measured value and ends on the CSS animation underneath.
      [{ translate: entry.translate, opacity: entry.opacity, offset: 0 }],
      {
        duration: remaining,
        easing: easing(direction === 'enter' ? 'enter' : 'exit'),
        channel: 'surface-handoff',
      },
    );
  }
}
