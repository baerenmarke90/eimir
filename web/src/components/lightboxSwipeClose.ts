/**
 * Swipe down to close the photo viewer (Motion Contract 4.6 Gesture follow
 * into Exit `surface-exit`, 4.12).
 *
 * While the finger is down the stage follows it 1:1 on the vertical axis
 * (`transform` written once per animation frame, no React render per move),
 * and the scrim and the footer fade with the same offset, so they are always
 * exactly as faded as the photo is pulled away, also when the finger
 * reverses. Upward the stage gives way with the shared rubber-band.
 *
 * Ownership: a horizontal start rejects the gesture, so the native
 * scroll-snap carousel keeps paging. A zoomed photo (`[data-zoomed="true"]`)
 * belongs to panzoom, and a second finger (pinch) cancels the swipe. Videos,
 * the voice player and controls are excluded.
 *
 * Release: the swipe commits on distance (the `sheet` preset of the stage
 * height) or a downward fling, decided once at release. The stage continues
 * at its release velocity on the settle spring, off screen on commit or back
 * to rest on cancel. Grabbing a stage that is returning stops it where it is
 * and keeps tracking. With reduced motion the stage still tracks the finger;
 * only the settle is instant.
 *
 * The close (`onClose`, the viewer's history-aware close) runs when the exit
 * settle lands, so the photo is not unmounted mid-travel; the decision is
 * made at release and cannot be lost: a fallback closes after
 * `CLOSE_FALLBACK_MS` if the settle never reports, and a commit cannot be
 * caught.
 */
import {
  commitDistance,
  decideRelease,
  GESTURE,
  type Ownership,
  resolveOwnership,
  rubberBand,
} from '../motion/gesture/follow';
import { type SpringValue, settleValue } from '../motion/gesture/spring';
import { VelocityTracker } from '../motion/gesture/velocity';
import { haptic } from '../motion/haptics';
import { prefersReducedMotion } from '../motion/reducedMotion';

/** The settle's upper bound: the close lands no later than this. */
export const CLOSE_FALLBACK_MS = 900;

const EXCLUDED =
  'button, a, input, select, textarea, video, audio, [role="slider"], .panzoom-exclude, .media-lightbox-voice, [data-zoomed="true"]';

export interface LightboxSwipeCloseOptions {
  /** The moved element: the photo stage. */
  stage: HTMLElement;
  /** Faded with the drag progress (scrim, footer). */
  linked: () => Array<HTMLElement | null>;
  onClose: () => void;
}

export interface LightboxSwipeClose {
  dispose(): void;
}

export function attachLightboxSwipeClose({
  stage,
  linked,
  onClose,
}: LightboxSwipeCloseOptions): LightboxSwipeClose {
  const tracker = new VelocityTracker();
  const pointers = new Set<number>();
  let pointer: number | null = null;
  let ownership: Ownership = 'pending';
  let startX = 0;
  let startY = 0;
  let base = 0;
  let offset = 0;
  let peak = 0;
  let beyond = false;
  let frame = 0;
  let settle: SpringValue | null = null;
  let closing = false;
  let fallback: ReturnType<typeof setTimeout> | null = null;

  const height = () => stage.getBoundingClientRect().height || 1;
  const exitOffset = () =>
    Math.max(height(), typeof window === 'undefined' ? 0 : window.innerHeight);

  const write = (value: number) => {
    offset = value;
    stage.style.transform = value === 0 ? '' : `translateY(${value}px)`;
    const progress = Math.min(1, Math.max(0, value / exitOffset()));
    const opacity = value <= 0 ? '' : String(1 - progress);
    for (const element of linked())
      if (element) element.style.opacity = opacity;
  };

  const flush = () => {
    frame = 0;
    write(offset);
  };

  const schedule = () => {
    if (frame) return;
    if (typeof requestAnimationFrame === 'function')
      frame = requestAnimationFrame(flush);
    else flush();
  };

  const cancelFrame = () => {
    if (frame && typeof cancelAnimationFrame === 'function')
      cancelAnimationFrame(frame);
    frame = 0;
  };

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    if (fallback !== null) clearTimeout(fallback);
    fallback = null;
    stage.style.willChange = '';
    onClose();
  };

  const settleTo = (target: number, velocity: number, done?: () => void) => {
    const from = offset;
    settle = settleValue(from, target, velocity, write, {
      clamp: done !== undefined,
      reducedMotion: prefersReducedMotion(),
      onDone: () => {
        settle = null;
        if (!done) stage.style.willChange = '';
        done?.();
      },
    });
  };

  const release = (event: PointerEvent, cancelled: boolean) => {
    pointer = null;
    cancelFrame();
    if (ownership !== 'claim') {
      ownership = 'pending';
      return;
    }
    ownership = 'pending';
    write(offset);
    const finger = cancelled
      ? 0
      : tracker.velocity({ t: event.timeStamp, p: event.clientY });
    const velocity = offset < 0 ? finger * GESTURE.edgeResistance : finger;
    const decision = cancelled
      ? 'cancel'
      : decideRelease({
          travel: offset,
          peak,
          velocity,
          threshold: commitDistance('sheet', height()),
        });
    if (decision === 'commit') {
      closing = true;
      haptic('commit');
      fallback = setTimeout(close, CLOSE_FALLBACK_MS);
      settleTo(exitOffset(), Math.max(0, velocity), close);
    } else settleTo(0, velocity);
  };

  const down = (event: PointerEvent) => {
    // A pointer that lifted outside the stage left no `pointerup` here.
    if (pointer === null) pointers.clear();
    pointers.add(event.pointerId);
    if (closing) return;
    if (pointers.size > 1) {
      // A second finger is a pinch: the swipe gives the photo back.
      if (pointer !== null) release(event, true);
      return;
    }
    if (event.button !== undefined && event.button > 0) return;
    const target = event.target as Element | null;
    if (target?.closest?.(EXCLUDED)) return;
    const settling = settle !== null;
    if (settle) base = settle.stop();
    else base = offset;
    settle = null;
    pointer = event.pointerId;
    startX = event.clientX;
    startY = event.clientY;
    offset = base;
    peak = Math.max(0, base);
    beyond = base >= commitDistance('sheet', height());
    // Catching a returning stage continues the swipe it belongs to.
    ownership = settling ? 'claim' : 'pending';
    tracker.reset();
    tracker.add(event.timeStamp, event.clientY);
  };

  const move = (event: PointerEvent) => {
    if (event.pointerId !== pointer) return;
    const dx = event.clientX - startX;
    const dy = event.clientY - startY;
    if (ownership === 'pending') {
      ownership = resolveOwnership('y', dx, dy);
      if (ownership === 'reject') {
        pointer = null;
        return;
      }
      if (ownership !== 'claim') return;
      try {
        stage.setPointerCapture?.(event.pointerId);
      } catch {
        // A synthetic or already released pointer cannot be captured.
      }
      stage.style.willChange = 'transform';
    }
    event.preventDefault();
    tracker.addEvent(event, 'y');
    offset = rubberBand(base + dy, 0, Number.POSITIVE_INFINITY);
    peak = Math.max(peak, offset);
    const past = offset >= commitDistance('sheet', height());
    if (past !== beyond) {
      beyond = past;
      haptic('threshold');
    }
    schedule();
  };

  const up = (event: PointerEvent) => {
    pointers.delete(event.pointerId);
    if (event.pointerId !== pointer) return;
    release(event, event.type === 'pointercancel');
  };

  const hide = () => {
    if (document.visibilityState !== 'hidden' || closing) return;
    pointer = null;
    ownership = 'pending';
    cancelFrame();
    settle?.stop();
    settle = null;
    stage.style.willChange = '';
    write(0);
  };

  // Capture: panzoom stops the photo's pointerdown from bubbling.
  const options = { capture: true } as const;
  stage.addEventListener('pointerdown', down, options);
  stage.addEventListener('pointermove', move, options);
  stage.addEventListener('pointerup', up, options);
  stage.addEventListener('pointercancel', up, options);
  document.addEventListener('visibilitychange', hide);

  return {
    dispose() {
      cancelFrame();
      settle?.stop();
      settle = null;
      if (fallback !== null) clearTimeout(fallback);
      fallback = null;
      stage.removeEventListener('pointerdown', down, options);
      stage.removeEventListener('pointermove', move, options);
      stage.removeEventListener('pointerup', up, options);
      stage.removeEventListener('pointercancel', up, options);
      document.removeEventListener('visibilitychange', hide);
    },
  };
}
