/**
 * Create task entry and exit (Motion Contract 4.2, `navigate` `task-open` and
 * `task-close`; #2594).
 *
 * A create task (a route that ends in `/new`, opened from an add action)
 * rises like a sheet and sinks away again when it is left:
 *
 * - open: the arriving editor page rises by `TASK_TRAVEL_PX` with the
 *   positioned page's `top` offset (the shell's one sanctioned offset, as
 *   `left` is for forward and back), on `--duration-context` and
 *   `--easing-sheet`, while the main surface fades up from 0 on
 *   `--duration-transition`. The page is never transformed: a transform would
 *   make it the containing block of its fixed composer controls, which would
 *   then travel with it and jump when it settles;
 * - close: React has already removed the editor page when the shell sees the
 *   route change. The detached node keeps its subtree and its typed values,
 *   so it is shown once more, inert and `aria-hidden`, in a fixed exit layer
 *   at the place it had on screen. That layer sinks by `TASK_TRAVEL_PX` and
 *   fades out on `--duration-transition` (compositor only: the layer is
 *   viewport sized, so fixed controls in the editor stay where they were),
 *   and the destination fades up from 0 after a short hold, so the two pages
 *   are never seen through each other (no double exposure);
 * - reduced motion: no travel. The editor fades in, and on close it fades out
 *   over the destination, each within `REDUCED_TASK_FADE_MS` (M9 allows a
 *   short opacity change of at most `--duration-transition`, a role that is
 *   `0ms` under reduced motion, so the layer keeps its value here like the
 *   Momentwolke's `REDUCED_FADE_S`; a test keeps it equal to the role).
 *
 * Navigation, focus and typing never wait for any of this (M10). Every
 * animation ends on its own clock (M2), and a newer route change cancels the
 * running one (M11).
 */
import { prefersReducedMotion } from './reducedMotion';
import { NAVIGATE_TRAVEL_PX } from './replace';
import { run } from './run';
import { durationMs, easing } from './tokens';

/** How far the editor rises on open and sinks on close (Motion Contract 4.2). */
export const TASK_TRAVEL_PX = NAVIGATE_TRAVEL_PX;

/**
 * Reduced motion: the editor's crossfade (ms). Equal to the normal value of
 * `--duration-transition` (`motion.duration.standard`), the bound M9 gives.
 */
export const REDUCED_TASK_FADE_MS = 180;

/**
 * Share of the destination's fade-up (`--duration-context`) that it holds at
 * 0 while the closing editor fades out above it.
 */
export const TASK_RETURN_HOLD = 0.4;

/** The class of the exit layer (`motion.css`). */
export const TASK_EXIT_LAYER = 'motion-task-exit-layer';

/** Where an open editor page sits, for its exit after React removed it. */
export interface TaskPage {
  page: HTMLElement;
  /** Document coordinates: the viewport top plus the scroll at measurement. */
  documentTop: number;
  left: number;
  width: number;
}

/**
 * Measure the editor page before its entrance moves it, so the exit can
 * show it where it was.
 */
export function measureTaskPage(page: HTMLElement): TaskPage {
  const rect = page.getBoundingClientRect();
  return {
    page,
    documentTop: rect.top + window.scrollY,
    left: rect.left,
    width: rect.width,
  };
}

/** The running parts of an open; either is null when it cannot animate. */
export interface TaskOpen {
  /** The page's `top` offset (none with reduced motion). */
  rise: Animation | null;
  /** The main surface's fade-up. */
  fade: Animation | null;
}

/** The open: the page rises, the main surface fades up. */
export function openTask(
  main: HTMLElement,
  page: HTMLElement | null,
): TaskOpen {
  if (prefersReducedMotion())
    return {
      rise: null,
      fade: run(main, [{ opacity: 0 }, { opacity: 1 }], {
        duration: REDUCED_TASK_FADE_MS,
        easing: 'linear',
        channel: 'opacity',
      }),
    };
  return {
    rise: run(page, [{ top: `${TASK_TRAVEL_PX}px` }, { top: '0px' }], {
      duration: durationMs('context'),
      easing: easing('sheet'),
      channel: 'navigate',
    }),
    fade: run(main, [{ opacity: 0 }, { opacity: 1 }], {
      duration: durationMs('transition'),
      easing: easing('standard'),
      channel: 'opacity',
    }),
  };
}

/**
 * Build the exit layer around the detached editor page. The frame keeps the
 * shell's `product-main` class (a `div`, never the `main` landmark), so the
 * page keeps the look its own rules give it under the main surface.
 */
function exitLayer(task: TaskPage, scrollY: number): HTMLElement {
  const layer = document.createElement('div');
  layer.className = TASK_EXIT_LAYER;
  layer.setAttribute('aria-hidden', 'true');
  layer.inert = true;
  const frame = document.createElement('div');
  frame.className = 'product-main';
  frame.style.top = `${task.documentTop - scrollY}px`;
  frame.style.left = `${task.left}px`;
  frame.style.width = `${task.width}px`;
  frame.append(task.page);
  layer.append(frame);
  // The destination may reuse these ids (labels, headings, fields): the
  // layer must never duplicate one while it is shown.
  for (const element of [
    task.page,
    ...task.page.querySelectorAll<HTMLElement>('[id]'),
  ])
    element.removeAttribute('id');
  return layer;
}

/**
 * The close: show the removed editor page sinking away above the
 * destination. Returns null when there is nothing to show: the page is still
 * in the document (the same component stayed), or nothing can animate.
 * `scrollY` is the document scroll the editor last had.
 */
export function closeTask(
  main: HTMLElement,
  task: TaskPage,
  scrollY: number,
): { layer: HTMLElement; animations: Animation[] } | null {
  if (task.page.isConnected || typeof document === 'undefined') return null;
  const reduced = prefersReducedMotion();
  const duration = reduced ? REDUCED_TASK_FADE_MS : durationMs('transition');
  if (!(duration > 0)) return null;
  const layer = exitLayer(task, scrollY);
  document.body.append(layer);
  const sink = run(
    layer,
    reduced
      ? [{ opacity: 1 }, { opacity: 0 }]
      : [
          { opacity: 1, translate: '0 0' },
          { opacity: 0, translate: `0 ${TASK_TRAVEL_PX}px` },
        ],
    {
      duration,
      easing: reduced ? 'linear' : easing('standard'),
      willChange: reduced ? 'opacity' : 'opacity, translate',
    },
  );
  if (!sink) {
    layer.remove();
    return null;
  }
  // The layer's own style is its end state: should a frame be painted
  // between the end of the exit and its removal, nothing shows.
  layer.style.opacity = '0';
  const animations = [sink];
  const remove = () => layer.remove();
  sink.finished.then(remove, remove);
  if (!reduced) {
    const arrive = run(
      main,
      // The curve belongs to the fade after the hold only: on the whole
      // timing it would end the hold early, while the editor is still seen.
      [
        { opacity: 0 },
        { opacity: 0, offset: TASK_RETURN_HOLD, easing: easing('standard') },
        { opacity: 1 },
      ],
      {
        duration: durationMs('context'),
        easing: 'linear',
        channel: 'opacity',
      },
    );
    if (arrive) animations.push(arrive);
  }
  return { layer, animations };
}
