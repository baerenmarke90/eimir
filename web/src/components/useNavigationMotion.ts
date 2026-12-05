import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react';
import {
  type PrimaryTabPeekGeometry,
  setPrimaryTabPeek,
} from '../client/primaryTabPeek';
import { PRIMARY_APP_ROUTES, primaryTabIndex } from '../client/routes';
import { isDocumentLeaveBlocked } from '../client/useDocumentLeaveGuard';
import {
  commitDistance,
  decideRelease,
  GESTURE,
  resolveOwnership,
  rubberBand,
} from '../motion/gesture/follow';
import { sampleSpring, springDuration } from '../motion/gesture/spring';
import { VelocityTracker } from '../motion/gesture/velocity';
import { haptic } from '../motion/haptics';
import {
  prefersReducedMotion,
  subscribeReducedMotion,
} from '../motion/reducedMotion';
import {
  crossfade,
  type NavigateDirection,
  navigate as navigateMotion,
} from '../motion/replace';
import { run } from '../motion/run';
import {
  closeTask,
  measureTaskPage,
  openTask,
  type TaskPage,
} from '../motion/taskEntry';

const EDGE_INSET = 24;
const ENTRY_OPACITY = 0.92;
// Count only page-level loading states and the visible overview panel.
// A kept primary tab renders its page inside a visible tab panel.
const PAGE_PARENTS = [
  ':scope >',
  ':scope > .primary-tab-panel:not([hidden], [data-primary-tab-peek], [data-primary-tab-prewarm]) >',
];
const PEEK_PANEL = ':scope > .primary-tab-panel[data-primary-tab-peek]';
/** A cancelled or never-committed route change releases the drag state. */
const COMMIT_FALLBACK_MS = 800;
const ROUTE_LOADING = PAGE_PARENTS.flatMap((parent) => [
  `${parent} .ui-state-loading`,
  `${parent} .page > .ui-state-loading`,
  `${parent} .page > [role="tabpanel"]:not([hidden]) > .ui-state-loading`,
]).join(', ');
const CURRENT_PAGE = PAGE_PARENTS.map((parent) => `${parent} .page`).join(', ');
const BLOCKED_TARGETS =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="switch"], [role="slider"], [role="tablist"], [draggable="true"], video, audio, .place-map-viewport, .media-gallery, .eimir-media-snap-track, [data-primary-tab-swipe-block]';

/**
 * The pager follows the finger 1:1 toward a neighbour that exists; past the
 * end of the tab row it gives a little with rubber-banding (Gesture follow,
 * Motion Contract 4.6), never a neighbour that does not exist.
 */
function dragOffset(
  base: number,
  dx: number,
  width: number,
  neighbours: { previous: boolean; next: boolean },
): number {
  const min = neighbours.next ? -width : 0;
  const max = neighbours.previous ? width : 0;
  const bound = Math.max(min, Math.min(max, base));
  const overscroll = base - bound;
  // A re-grab starts at the drawn edge. Apply resistance to further outward
  // movement, and let a reversal follow the finger immediately.
  if (overscroll * dx > 0)
    return rubberBand(
      bound + overscroll / GESTURE.edgeResistance + dx,
      min,
      max,
    );
  return rubberBand(base + dx, Math.min(min, base), Math.max(max, base));
}

interface Settle {
  committing: boolean;
  /** Jump to the end state now and report the outcome. */
  finish: () => void;
  /** Drop the animations without reporting. */
  abort: () => void;
  /** Stop where the pages are now and return that offset (interruption). */
  grab: () => number;
  /** Which way the pages travel: 1 reveals the next tab, -1 the previous one. */
  direction: number;
}

/**
 * The release handoff of the pager (Gesture follow into Replace `navigate`):
 * the current page and the revealed neighbour continue together from where
 * the finger left them, with the release velocity, through the sampled
 * settle spring. The end state is applied before the animation starts, so
 * nothing is held with `fill: forwards`. Returns null when there is nothing
 * to animate (reduced motion, no Web Animations, already at rest), so the
 * caller applies the outcome immediately.
 */
function settlePages(
  surface: HTMLElement,
  from: number,
  to: number,
  velocity: number,
  direction: number,
  place: (offset: number) => void,
  onSettled: () => void,
): Settle | null {
  if (prefersReducedMotion() || Math.abs(from - to) < 0.5) return null;
  const width = window.innerWidth;
  const frames = sampleSpring(from, to, velocity, undefined, true);
  const duration = springDuration(frames);
  const current = surface.querySelector<HTMLElement>(CURRENT_PAGE);
  // The panel survives a lazy neighbour replacing its loading placeholder.
  const peek = surface.querySelector<HTMLElement>(PEEK_PANEL);
  place(to);
  const options = {
    duration,
    easing: 'linear',
    channel: 'gesture',
    willChange: 'transform',
  } as const;
  const animations = [
    run(
      current,
      frames.map((value) => ({ transform: `translate3d(${value}px, 0, 0)` })),
      options,
    ),
    run(
      peek,
      frames.map((value) => ({
        transform: `translate3d(${direction * width + value}px, 0, 0)`,
      })),
      options,
    ),
  ].filter((animation): animation is Animation => animation !== null);
  if (!animations.length) return null;
  let open = true;
  let pending = animations.length;
  const stopAnimations = () => {
    for (const animation of animations) {
      animation.onfinish = null;
      animation.cancel();
    }
  };
  const finish = () => {
    if (!open) return;
    open = false;
    stopAnimations();
    place(to);
    onSettled();
  };
  for (const animation of animations)
    animation.onfinish = () => {
      if (--pending === 0) finish();
    };
  return {
    committing: to !== 0,
    finish,
    abort: () => {
      open = false;
      stopAnimations();
    },
    grab: () => {
      // The linear keyframes are interpolated the same way here, so the
      // pages stop exactly where they are drawn.
      const time = Number(animations[0]?.currentTime ?? duration);
      const position = Math.min(
        frames.length - 1,
        Math.max(0, (time / duration) * (frames.length - 1)),
      );
      const index = Math.floor(position);
      const next = frames[Math.min(frames.length - 1, index + 1)] ?? to;
      const offset =
        (frames[index] ?? to) +
        (next - (frames[index] ?? to)) * (position - index);
      stopAnimations();
      place(offset);
      return offset;
    },
    direction,
  };
}

const OPEN_OVERLAY = 'dialog[open], [aria-modal="true"], [role="menu"]';

/** The main column a revealed neighbour is laid into, in page coordinates. */
function peekGeometry(surface: HTMLElement): PrimaryTabPeekGeometry {
  const box = surface.getBoundingClientRect();
  const paddingTop = Number.parseFloat(getComputedStyle(surface).paddingTop);
  return {
    left: box.left,
    width: box.width,
    origin: box.top + window.scrollY + (paddingTop || 0),
  };
}

function editingActive(): boolean {
  return Boolean(
    isDocumentLeaveBlocked() ||
      document.body.style.overflow === 'hidden' ||
      document.activeElement?.matches(
        'input, textarea, select, [contenteditable]:not([contenteditable="false"])',
      ) ||
      window.getSelection()?.isCollapsed === false ||
      (window.visualViewport && window.visualViewport.scale !== 1),
  );
}

function scrollRegionOwnsGesture(
  target: Element,
  surface: HTMLElement,
): boolean {
  for (
    let node: Element | null = target;
    node && node !== surface;
    node = node.parentElement
  ) {
    const style = window.getComputedStyle(node);
    // A vertical scroller can compute overflow-x:auto without owning any
    // horizontal gesture. Keep explicit carousels and real horizontal overflow.
    const verticalOnlyScroller =
      /(auto|scroll)/.test(style.overflowY) &&
      node.scrollHeight > node.clientHeight + 1 &&
      node.scrollWidth <= node.clientWidth + 1;
    if (
      (/(auto|scroll)/.test(style.overflowX) && !verticalOnlyScroller) ||
      style.touchAction === 'none' ||
      style.touchAction === 'pan-x'
    )
      return true;
  }
  return false;
}

interface Gesture {
  id: number;
  target: Element;
  x: number;
  y: number;
  width: number;
  scrollY: number;
  horizontal: boolean;
  /** Keep the original decision until the new contact actually pans sideways. */
  interrupted: Settle | null;
  /** Drawn offset at the start of this contact. */
  base: number;
  offset: number;
  /** Which way the pages travel: 1 reveals the next tab, -1 the previous one. */
  direction: number;
  /** The neighbour currently shown beside the page, if any. */
  peek: string | null;
  /** The furthest travel toward each neighbour, for the reversal cancel. */
  peakNext: number;
  peakPrevious: number;
  velocity: VelocityTracker;
}

/**
 * The arriving content fades up from `ENTRY_OPACITY` on the main surface
 * (Replace `crossfade` on the motion layer). Only opacity: a transform would
 * make the main element the containing block of fixed controls, including the
 * contextual add action and composer toolbar.
 */
function animateContent(
  surface: HTMLElement,
  owner: RefObject<(() => void) | null>,
  opacity: number,
): void {
  owner.current?.();
  const animation = crossfade(surface, { from: opacity });
  if (!animation) return;
  surface.dataset.navigationMotion = 'content';
  trackMotion(animation, owner, () => {
    delete surface.dataset.navigationMotion;
  });
}

/**
 * Releases a route entrance on its own finish or cancel (M2), cancels it when
 * reduced motion is switched on mid-way (M9), and lets only the newest
 * entrance clear the shared attribute (M11).
 */
function trackMotion(
  animation: Animation,
  owner: RefObject<(() => void) | null>,
  release: () => void,
): void {
  const complete = () => {
    if (owner.current !== cancel) return;
    owner.current = null;
    release();
    animation.onfinish = null;
    animation.oncancel = null;
    stopWatching();
  };
  const cancel = () => {
    animation.cancel();
    complete();
  };
  const stopWatching = subscribeReducedMotion(() => {
    if (prefersReducedMotion()) cancel();
  });
  owner.current = cancel;
  animation.onfinish = complete;
  animation.oncancel = complete;
}

/**
 * Brings the routed page in from the side its direction names (Replace
 * `navigate`, Motion Contract 4.2). Only the page's horizontal offset moves,
 * never the main shell, so fixed actions stay fixed and scroll restoration
 * keeps its own coordinates.
 */
/**
 * Mirrors "pages move sideways" (a swipe or a slide) onto the shell, so the
 * bar and the content column style themselves from one attribute on an
 * ancestor. A `:has()` on the surface's attributes would make every swipe
 * re-check the ancestors' `:has()` rules and restyle the whole document.
 */
function syncPagesMoving(surface: HTMLElement): void {
  surface
    .closest('.product-shell')
    ?.toggleAttribute(
      'data-pages-moving',
      surface.hasAttribute('data-primary-tab-dragging') ||
        surface.hasAttribute('data-navigation-slide'),
    );
}

function animatePageSlide(
  surface: HTMLElement,
  owner: RefObject<(() => void) | null>,
  direction: NavigateDirection,
): boolean {
  owner.current?.();
  const page = surface.querySelector<HTMLElement>(CURRENT_PAGE);
  // The page is positioned while `data-navigation-slide` is set (shell.css),
  // so set it before the first frame of the offset.
  surface.dataset.navigationSlide = 'true';
  syncPagesMoving(surface);
  const animation = navigateMotion(page, direction, {
    offset:
      direction === 'next' || direction === 'previous' ? 'slide' : 'inset',
  });
  if (!animation) {
    delete surface.dataset.navigationSlide;
    syncPagesMoving(surface);
    return false;
  }
  // Clip the page's visual bounds for the complete animation, including after
  // touchend has released the drag state.
  trackMotion(animation, owner, () => {
    delete surface.dataset.navigationSlide;
    syncPagesMoving(surface);
  });
  return true;
}

/**
 * A create task rises like a sheet (Replace `navigate` `task-open`, Motion
 * Contract 4.2): its page moves with the shell's positioned offset, the main
 * surface fades up. Returns where the page sits, for its exit.
 */
function animateTaskOpen(
  surface: HTMLElement,
  mainOwner: RefObject<(() => void) | null>,
  pageOwner: RefObject<(() => void) | null>,
): TaskPage | null {
  mainOwner.current?.();
  pageOwner.current?.();
  const page = surface.querySelector<HTMLElement>(CURRENT_PAGE);
  // Measured before the entrance offsets it.
  const task = page ? measureTaskPage(page) : null;
  surface.dataset.navigationSlide = 'true';
  syncPagesMoving(surface);
  const { rise, fade } = openTask(surface, page);
  if (rise)
    trackMotion(rise, pageOwner, () => {
      delete surface.dataset.navigationSlide;
      syncPagesMoving(surface);
    });
  else {
    delete surface.dataset.navigationSlide;
    syncPagesMoving(surface);
  }
  if (fade) {
    surface.dataset.navigationMotion = 'create';
    trackMotion(fade, mainOwner, () => {
      delete surface.dataset.navigationMotion;
    });
  }
  return task;
}

/**
 * The editor of a create task that was just left sinks away above the
 * destination (Replace `navigate` `task-close`). False when there is nothing
 * to show, and the destination takes its usual entrance.
 */
function animateTaskClose(
  surface: HTMLElement,
  task: TaskPage,
  scrollY: number,
  mainOwner: RefObject<(() => void) | null>,
  exitOwner: RefObject<(() => void) | null>,
): boolean {
  mainOwner.current?.();
  exitOwner.current?.();
  const closed = closeTask(surface, task, scrollY);
  if (!closed) return false;
  const [sink, arrive] = closed.animations;
  if (sink)
    trackMotion(sink, exitOwner, () => {
      closed.layer.remove();
    });
  if (arrive) {
    surface.dataset.navigationMotion = 'task-close';
    trackMotion(arrive, mainOwner, () => {
      delete surface.dataset.navigationMotion;
    });
  }
  return true;
}

/** Animate committed destinations and give direct feedback during a root swipe. */
export function useNavigationMotion({
  surfaceRef,
  pathname,
  routeKey,
  skipEntry = false,
  createEntry = false,
  returning = false,
  swipeEnabled = true,
  onNavigate,
}: {
  surfaceRef: RefObject<HTMLElement | null>;
  pathname: string;
  routeKey: string;
  skipEntry?: boolean;
  createEntry?: boolean;
  /** The route change is a Back/return to where the person came from. */
  returning?: boolean;
  /** A map opened from a Moment keeps its task's return gesture boundary. */
  swipeEnabled?: boolean;
  onNavigate: (root: string) => void;
}): void {
  const navigateRef = useRef(onNavigate);
  navigateRef.current = onNavigate;
  const currentRoute = useRef(routeKey);
  currentRoute.current = routeKey;
  // Read when the route changes; it must not restart a running motion itself.
  const returningRef = useRef(returning);
  returningRef.current = returning;
  const suppressClick = useRef(false);
  const pendingCreateTap = useRef<{
    x: number;
    y: number;
    destination: string;
  } | null>(null);
  const previousPath = useRef(pathname);
  const mainMotionCleanup = useRef<(() => void) | null>(null);
  const pageSlideCleanup = useRef<(() => void) | null>(null);
  const taskExitCleanup = useRef<(() => void) | null>(null);
  // The open create task's page and the document scroll it last had.
  const openTaskPage = useRef<TaskPage | null>(null);
  const taskScrollY = useRef(0);
  // The committed swipe already travelled the pages; no second entry motion.
  const settledSwipe = useRef(false);

  useLayoutEffect(() => {
    const tap = pendingCreateTap.current;
    if (!tap) return;
    if (pathname !== tap.destination) {
      pendingCreateTap.current = null;
      return;
    }
    // The fixed plus belongs to each individual page. Hit-test the real
    // destination after its portal mounts, including on a slower WebView.
    const frame = window.requestAnimationFrame(() => {
      if (currentRoute.current !== routeKey || pendingCreateTap.current !== tap)
        return;
      pendingCreateTap.current = null;
      const action = document
        .elementFromPoint(tap.x, tap.y)
        ?.closest<HTMLElement>('[data-floating-create]');
      if (
        action?.closest<HTMLElement>('[data-primary-tab]')?.dataset
          .primaryTab === pathname &&
        !action.closest('[inert], [hidden]')
      )
        action.click();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [pathname, routeKey]);

  useLayoutEffect(() => {
    const surface = surfaceRef.current;
    const previous = previousPath.current;
    const changedPage = previous !== pathname;
    previousPath.current = pathname;
    const settled = settledSwipe.current;
    if (changedPage) settledSwipe.current = false;
    const before = primaryTabIndex(previous);
    const after = primaryTabIndex(pathname);
    // Tapping and history navigation slide the page in from the side they
    // travel to; a swipe has already moved the pages under the finger.
    // Nested tasks keep their own entry motion.
    const tabDirection =
      before >= 0 && after >= 0 && before !== after
        ? Math.sign(after - before)
        : 0;
    // The create task that this change leaves, if any.
    const leftTask = changedPage ? openTaskPage.current : null;
    if (changedPage) openTaskPage.current = null;
    if (!surface || !changedPage || settled) return;

    // A create task's editor rises on open and sinks away when it is left
    // (Motion Contract 4.2, `task-open` / `task-close`). Both keep a short
    // fade with reduced motion. Leaving one task for another opens the new one.
    if (
      leftTask &&
      !createEntry &&
      animateTaskClose(
        surface,
        leftTask,
        taskScrollY.current,
        mainMotionCleanup,
        taskExitCleanup,
      )
    )
      return () => {
        mainMotionCleanup.current?.();
        taskExitCleanup.current?.();
      };
    if (createEntry && !skipEntry) {
      const arriveTask = () => {
        openTaskPage.current = animateTaskOpen(
          surface,
          mainMotionCleanup,
          pageSlideCleanup,
        );
        taskScrollY.current = window.scrollY;
      };
      let taskObserver: MutationObserver | undefined;
      // A lazy editor shows its loading fallback first; it rises when its
      // page arrives on the same route.
      if (surface.querySelector(ROUTE_LOADING)) {
        taskObserver = new MutationObserver(() => {
          if (
            currentRoute.current !== routeKey ||
            surface.querySelector(ROUTE_LOADING)
          )
            return;
          taskObserver?.disconnect();
          arriveTask();
        });
        taskObserver.observe(surface, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['hidden'],
        });
      } else arriveTask();
      return () => {
        taskObserver?.disconnect();
        mainMotionCleanup.current?.();
        pageSlideCleanup.current?.();
      };
    }
    if (skipEntry || prefersReducedMotion()) return;

    // Start the root handoff on the committed destination, even if it still
    // displays loading UI. The content reveal below waits for usable data.
    // The direction follows the spatial model of the Motion Contract (4.2):
    // primary tabs move laterally in tab order like a pager; a Back or task
    // return comes in from the inline start; opening a deeper page (a detail,
    // a further step) comes in from the inline end. A create task has its
    // own entry and exit (above), and any other change (a tab chosen from a detail page, a
    // switch between a tab and its peer view such as the map) is in place:
    // the content only fades.
    const direction: NavigateDirection =
      tabDirection > 0
        ? 'next'
        : tabDirection < 0
          ? 'previous'
          : returningRef.current
            ? 'back'
            : after < 0
              ? 'forward'
              : 'in-place';
    // A lazy route shows only its loading fallback at first, without a page
    // to move; its page then travels when it arrives.
    let slid =
      direction !== 'in-place' &&
      animatePageSlide(surface, pageSlideCleanup, direction);

    const arrive = () => {
      if (surface.hasAttribute('data-primary-tab-dragging')) return;
      if (!slid && direction !== 'in-place')
        slid = animatePageSlide(surface, pageSlideCleanup, direction);
      animateContent(surface, mainMotionCleanup, ENTRY_OPACITY);
    };
    let observer: MutationObserver | undefined;
    // The destination and its loading status commit immediately. Its entry
    // motion belongs to the first available content on that same route.
    if (surface.querySelector(ROUTE_LOADING)) {
      observer = new MutationObserver(() => {
        if (
          currentRoute.current !== routeKey ||
          surface.querySelector(ROUTE_LOADING)
        )
          return;
        observer?.disconnect();
        arrive();
      });
      observer.observe(surface, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['hidden'],
      });
    } else {
      arrive();
    }
    return () => {
      observer?.disconnect();
      mainMotionCleanup.current?.();
      pageSlideCleanup.current?.();
    };
  }, [createEntry, pathname, routeKey, skipEntry, surfaceRef]);

  // The exit of a create task shows its editor where it was on screen.
  useEffect(() => {
    const follow = () => {
      if (openTaskPage.current) taskScrollY.current = window.scrollY;
    };
    window.addEventListener('scroll', follow, { passive: true });
    return () => {
      window.removeEventListener('scroll', follow);
      taskExitCleanup.current?.();
    };
  }, []);

  // Bind ownership before the committed destination can receive another touch.
  useLayoutEffect(() => {
    const surface = surfaceRef.current;
    const index = primaryTabIndex(pathname);
    if (!surface || index < 0 || !swipeEnabled) return;
    // The browser keeps only vertical panning on this surface (shell.css),
    // so a horizontal swipe never scrolls and its moves need no cancelling.
    surface.setAttribute('data-primary-swipe', '');
    const neighbours = {
      previous: Boolean(PRIMARY_APP_ROUTES[index - 1]),
      next: Boolean(PRIMARY_APP_ROUTES[index + 1]),
    };
    let gesture: Gesture | null = null;
    let settle: Settle | null = null;
    let frame = 0;
    let fallback = 0;
    let reducedMotion = prefersReducedMotion();
    const applyDrag = (drag: Gesture) => {
      if (reducedMotion) return;
      if (!surface.hasAttribute('data-primary-tab-dragging')) {
        surface.dataset.primaryTabDragging = 'true';
        syncPagesMoving(surface);
      }
      surface.style.setProperty('--primary-tab-offset', `${drag.offset}px`);
      surface.style.setProperty(
        '--primary-tab-peek-offset',
        `${drag.direction * drag.width + drag.offset}px`,
      );
    };
    const clearDrag = () => {
      if (frame) window.cancelAnimationFrame(frame);
      frame = 0;
      delete surface.dataset.primaryTabDragging;
      syncPagesMoving(surface);
      surface.style.removeProperty('--primary-tab-offset');
      surface.style.removeProperty('--primary-tab-peek-offset');
      setPrimaryTabPeek(null);
    };
    // A drag that ends without a settle (multitouch, scroll, overlay).
    const abortGesture = () => {
      if (!gesture) return;
      const interrupted = gesture.interrupted;
      gesture = null;
      overlays.disconnect();
      if (interrupted) interrupted.finish();
      else clearDrag();
    };
    // An overlay may open during a swipe. Inspect it when the document changes
    // instead of searching every retained tab on each touch sample.
    const overlays = new MutationObserver(() => {
      if (gesture && document.querySelector(OPEN_OVERLAY)) abortGesture();
    });
    const stopWatchingMotion = subscribeReducedMotion(() => {
      reducedMotion = prefersReducedMotion();
      if (!reducedMotion) return;
      settle?.finish();
      if (gesture?.interrupted) abortGesture();
      if (gesture) {
        gesture.peek = null;
        clearDrag();
      }
    });
    const teardown = () => {
      window.clearTimeout(fallback);
      settle?.abort();
      settle = null;
      gesture = null;
      clearDrag();
    };
    // A running settle finishes at once when the app is interrupted, so a
    // committed swipe is never lost to a paused animation.
    const interrupt = () => {
      settle?.finish();
      abortGesture();
    };
    const start = (event: TouchEvent) => {
      const grabbed = settle;
      settle = null;
      abortGesture();
      mainMotionCleanup.current?.();
      pageSlideCleanup.current?.();
      suppressClick.current = false;
      const touch = event.touches[0];
      const width = window.innerWidth;
      if (
        currentRoute.current !== routeKey ||
        event.defaultPrevented ||
        event.touches.length !== 1 ||
        !touch ||
        touch.clientX < EDGE_INSET ||
        touch.clientX > width - EDGE_INSET ||
        !(event.target instanceof Element) ||
        event.target.closest(BLOCKED_TARGETS) ||
        editingActive() ||
        document.querySelector(OPEN_OVERLAY) ||
        (grabbed && scrollRegionOwnsGesture(event.target, surface))
      ) {
        // A settle that cannot be grabbed lands where it was headed.
        if (grabbed) {
          settle = grabbed;
          grabbed.finish();
        }
        return;
      }
      // Grabbing settling pages stops them where they are and continues the
      // same swipe from there, without a jump (Motion Contract 4.6).
      const offset = grabbed ? grabbed.grab() : 0;
      if (grabbed) settledSwipe.current = false;
      gesture = {
        id: touch.identifier,
        target: event.target,
        x: touch.clientX,
        y: touch.clientY,
        width,
        scrollY: window.scrollY,
        horizontal: false,
        interrupted: grabbed,
        base: offset,
        offset,
        direction: grabbed?.direction ?? 0,
        peek: null,
        peakNext: Math.max(0, -offset),
        peakPrevious: Math.max(0, offset),
        velocity: new VelocityTracker(),
      };
      if (grabbed)
        gesture.peek =
          PRIMARY_APP_ROUTES[index + grabbed.direction]?.path ?? null;
      gesture.velocity.add(event.timeStamp, touch.clientX);
      overlays.observe(document.body, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['open', 'role', 'aria-modal'],
      });
    };
    const move = (event: TouchEvent) => {
      if (!gesture) return;
      const touch = event.touches[0];
      if (
        currentRoute.current !== routeKey ||
        event.defaultPrevented ||
        event.touches.length !== 1 ||
        !touch ||
        touch.identifier !== gesture.id ||
        // Editing is checked at the start and the release, not per sample:
        // reading the selection forces style and layout on every move.
        Math.abs(window.scrollY - gesture.scrollY) > 1
      ) {
        abortGesture();
        return;
      }
      const dx = touch.clientX - gesture.x;
      const dy = touch.clientY - gesture.y;
      if (!gesture.horizontal) {
        // One ownership rule for every Gesture follow owner: vertical page
        // scrolling wins an ambiguous start (Motion Contract 4.6).
        const ownership = resolveOwnership('x', dx, dy);
        if (ownership === 'pending') return;
        // A tap or ordinary vertical scroll never needs to measure the
        // overflow of every ancestor. Resolve nested ownership before the
        // first horizontal move is claimed.
        if (
          ownership === 'reject' ||
          !surface.contains(gesture.target) ||
          scrollRegionOwnsGesture(gesture.target, surface)
        ) {
          abortGesture();
          return;
        }
        gesture.horizontal = true;
        gesture.interrupted = null;
      }
      suppressClick.current = true;
      gesture.velocity.add(event.timeStamp, touch.clientX);
      const distance = gesture.base + dx;
      const direction = distance < 0 ? 1 : -1;
      const neighbour = PRIMARY_APP_ROUTES[index + direction];
      gesture.direction = direction;
      gesture.offset = dragOffset(gesture.base, dx, gesture.width, neighbours);
      gesture.peakNext = Math.max(gesture.peakNext, -gesture.offset);
      gesture.peakPrevious = Math.max(gesture.peakPrevious, gesture.offset);
      // One haptic per page change: the commit on release. No tick while
      // dragging past the commit distance, it would double the commit.
      // The neighbour joins the drag like the next page of a pager, but only
      // when the pages may move (reduced motion keeps the pages still, since
      // a whole page travelling sideways is large-area motion).
      const peek = reducedMotion ? null : (neighbour?.path ?? null);
      if (gesture.peek !== peek) {
        gesture.peek = peek;
        // Measure the column while layout is still clean, then reveal.
        const geometry = peek ? peekGeometry(surface) : null;
        applyDrag(gesture);
        setPrimaryTabPeek(peek, geometry);
      } else if (!reducedMotion && !frame)
        frame = window.requestAnimationFrame(() => {
          frame = 0;
          if (gesture) applyDrag(gesture);
        });
    };
    const end = (event: TouchEvent) => {
      const current = gesture;
      if (!current) return;
      if (current.interrupted) {
        // A tap or a release within touch slop keeps the first decision.
        suppressClick.current = current.interrupted.committing;
        const released = event.changedTouches[0];
        const destination =
          PRIMARY_APP_ROUTES[index + current.interrupted.direction];
        if (
          current.interrupted.committing &&
          destination &&
          !event.touches.length &&
          released?.identifier === current.id &&
          current.target.closest('[data-floating-create]') &&
          resolveOwnership(
            'x',
            released.clientX - current.x,
            released.clientY - current.y,
          ) === 'pending'
        ) {
          pendingCreateTap.current = {
            x: released.clientX,
            y: released.clientY,
            destination: destination.path,
          };
          if (event.cancelable) event.preventDefault();
        }
        abortGesture();
        return;
      }
      gesture = null;
      overlays.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
      frame = 0;
      if (
        currentRoute.current !== routeKey ||
        !current.horizontal ||
        event.touches.length ||
        editingActive() ||
        document.querySelector(OPEN_OVERLAY) ||
        Math.abs(window.scrollY - current.scrollY) > 1
      ) {
        clearDrag();
        return;
      }
      const touch = Array.from(event.changedTouches).find(
        (item) => item.identifier === current.id,
      );
      if (!touch) {
        clearDrag();
        return;
      }
      const dx = touch.clientX - current.x;
      const dy = touch.clientY - current.y;
      const width = current.width;
      const distance = current.base + dx;
      const direction = distance < 0 ? 1 : -1;
      const destination = PRIMARY_APP_ROUTES[index + direction];
      current.direction = direction;
      current.offset = dragOffset(current.base, dx, width, neighbours);
      // Velocity toward larger x in px/ms, measured up to the release (Motion
      // Contract 4.6, the #2073 tracker). Past the end of the tab row the
      // pages moved slower than the finger.
      const finger = current.velocity.velocity({
        t: event.timeStamp,
        p: touch.clientX,
      });
      const pageVelocity = destination
        ? finger
        : finger * GESTURE.edgeResistance;
      const decision =
        destination && Math.abs(dx) >= Math.abs(dy) * GESTURE.axisDominance
          ? decideRelease({
              travel: Math.abs(current.offset),
              peak: direction === 1 ? current.peakNext : current.peakPrevious,
              velocity: -direction * pageVelocity,
              threshold: commitDistance('pager', width),
            })
          : 'cancel';
      const commit = decision === 'commit';
      const finishCommit = () => {
        if (!destination) return;
        settle = null;
        settledSwipe.current = true;
        navigateRef.current(destination.path);
        // The route change releases the drag (this effect is replaced). If it
        // never commits, release it here instead of leaving the pages parked.
        fallback = window.setTimeout(() => {
          settledSwipe.current = false;
          settle?.abort();
          settle = null;
          clearDrag();
        }, COMMIT_FALLBACK_MS);
      };
      const finishSnapBack = () => {
        settle?.abort();
        settle = null;
        clearDrag();
      };
      if (commit) haptic('commit');
      applyDrag(current);
      settle = settlePages(
        surface,
        current.offset,
        commit ? -direction * width : 0,
        pageVelocity,
        direction,
        (offset) => applyDrag({ ...current, offset }),
        commit ? finishCommit : finishSnapBack,
      );
      if (settle) return;
      // Nothing to animate: apply the outcome immediately.
      clearDrag();
      if (commit) finishCommit();
    };
    const click = (event: MouseEvent) => {
      if (!suppressClick.current || event.detail === 0) return;
      suppressClick.current = false;
      event.preventDefault();
      event.stopPropagation();
    };
    const pointer = () => {
      suppressClick.current = false;
      pendingCreateTap.current = null;
    };
    surface.addEventListener('touchstart', start, { passive: true });
    // Passive (#2559 P7): `touch-action: pan-y` already keeps a horizontal
    // swipe from scrolling, so scrolling never waits for this listener.
    surface.addEventListener('touchmove', move, { passive: true });
    surface.addEventListener('touchend', end, { passive: false });
    surface.addEventListener('touchcancel', abortGesture, { passive: true });
    surface.addEventListener('contextmenu', abortGesture);
    surface.addEventListener('click', click, true);
    surface.addEventListener('pointerdown', pointer, true);
    // A second finger can land outside main; it still cancels this gesture.
    const multiTouch = (event: TouchEvent) => {
      if (event.touches.length !== 1) abortGesture();
    };
    document.addEventListener('touchstart', multiTouch, { passive: true });
    document.addEventListener('visibilitychange', interrupt);
    window.addEventListener('blur', interrupt);
    window.addEventListener('resize', interrupt);
    return () => {
      surface.removeAttribute('data-primary-swipe');
      overlays.disconnect();
      stopWatchingMotion();
      teardown();
      mainMotionCleanup.current?.();
      pageSlideCleanup.current?.();
      surface.removeEventListener('touchstart', start);
      surface.removeEventListener('touchmove', move);
      surface.removeEventListener('touchend', end);
      surface.removeEventListener('touchcancel', abortGesture);
      surface.removeEventListener('contextmenu', abortGesture);
      surface.removeEventListener('click', click, true);
      surface.removeEventListener('pointerdown', pointer, true);
      document.removeEventListener('touchstart', multiTouch);
      document.removeEventListener('visibilitychange', interrupt);
      window.removeEventListener('blur', interrupt);
      window.removeEventListener('resize', interrupt);
    };
  }, [pathname, routeKey, surfaceRef, swipeEnabled]);
}
