/**
 * Swipe to dismiss a transient surface such as the Snackbar (Motion Contract
 * 4.6).
 *
 * Two Gesture follow bindings share the element: down, and sideways to
 * either side. Whichever axis claims the pointer first owns the gesture and
 * the other one lets go, so a drag moves along one axis only. The element
 * follows the finger 1:1; past the commit distance (or with a fling) it
 * leaves the screen along that axis and `onDismiss` runs once it is gone.
 * Below the distance it springs back. With reduced motion the committed
 * settle is instant, so the surface goes without the slide.
 */
import {
  attachGestureFollow,
  type CommitSide,
  type GestureAxis,
  type GestureFollow,
} from './follow';

export interface SwipeDismissConfig {
  /** The surface left the screen (or reduced motion skipped the slide). */
  onDismiss: () => void;
  /** The person started dragging the surface. */
  onDragStart?: () => void;
  /** The drag ended, committed or not. */
  onDragEnd?: () => void;
}

export interface SwipeDismiss {
  dispose(): void;
}

/** Extra travel past the edge, so the shadow leaves the screen too. */
const LEAVE_GAP_PX = 24;

function pixels(value: string): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * The offset that takes the element fully off screen along `axis` toward
 * `side`, measured from its resting place.
 */
function leaveOffset(
  element: HTMLElement,
  axis: GestureAxis,
  side: CommitSide,
): number {
  if (axis === 'y') {
    // Down: its height plus the gap below it.
    const below = pixels(getComputedStyle(element).bottom);
    return side * (element.offsetHeight + below + LEAVE_GAP_PX);
  }
  // Sideways from the centre: half the viewport plus half the element.
  const viewport = document.documentElement.clientWidth;
  return side * (viewport / 2 + element.offsetWidth / 2 + LEAVE_GAP_PX);
}

export function attachSwipeDismiss(
  element: HTMLElement,
  config: SwipeDismissConfig,
): SwipeDismiss {
  let dismissed = false;
  const followers: Partial<Record<GestureAxis, GestureFollow>> = {};

  const bind = (axis: GestureAxis): GestureFollow =>
    attachGestureFollow(element, {
      axis,
      // Down only; sideways to either side.
      direction: axis === 'y' ? 1 : 'both',
      size: () => (axis === 'y' ? element.offsetHeight : element.offsetWidth),
      threshold: 'pager',
      range: () =>
        axis === 'y'
          ? { min: 0, max: Number.POSITIVE_INFINITY }
          : { min: Number.NEGATIVE_INFINITY, max: Number.POSITIVE_INFINITY },
      committedOffset: (side) => leaveOffset(element, axis, side),
      canStart: () => !dismissed,
      onDragStart: () => {
        // The first axis to claim the pointer owns the gesture.
        followers[axis === 'y' ? 'x' : 'y']?.cancel();
        config.onDragStart?.();
      },
      onDragEnd: () => config.onDragEnd?.(),
      onCommit: () => {
        dismissed = true;
      },
      onSettled: () => config.onDismiss(),
    });

  followers.y = bind('y');
  followers.x = bind('x');

  return {
    dispose() {
      followers.y?.dispose();
      followers.x?.dispose();
    },
  };
}
