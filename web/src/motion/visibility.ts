/**
 * Visibility controller (Motion Contract M4, M8, M12).
 *
 * An element is visible for motion when all three hold:
 *
 * - the page is visible (`document.visibilityState`, `visibilitychange`);
 * - its kept view is shown: the primary tabs in `PrimaryTabPanels` hide an
 *   inactive tab with the `hidden` attribute on its `[data-primary-tab]`
 *   panel, and mark a panel prepared before its first visit with
 *   `data-primary-tab-prewarm`; both are observed here without changing the
 *   panel component;
 * - it is on screen (`IntersectionObserver`; treated as on screen where the
 *   observer is unavailable).
 *
 * One-shot motion uses `isVisibleNow()` to show its final state instead of
 * playing unseen (M12). Ambient motion subscribes with `observeVisibility()`
 * to pause and resume where it paused (M4, M8).
 */

export const KEPT_VIEW_SELECTOR = '[data-primary-tab]';
/** Set on the page surface while a swipe moves the pages. */
const MOVING_PAGES_ATTRIBUTE = 'data-primary-tab-dragging';
/** A kept view prepared (and possibly resting) before anyone has seen it. */
const PREPARED_VIEW_ATTRIBUTE = 'data-primary-tab-prewarm';

export interface VisibilityState {
  page: boolean;
  keptView: boolean;
  onScreen: boolean;
  visible: boolean;
}

function pageVisible(): boolean {
  return (
    typeof document === 'undefined' || document.visibilityState !== 'hidden'
  );
}

/**
 * Whether the element's kept view is parked (`hidden`). A view prepared
 * before its first visit is unseen but not parked: an opening deferred until
 * its view is shown waits only for a parked view, and a prepared view is
 * shown complete instead (M12).
 */
export function keptViewParked(element: Element): boolean {
  return Boolean(element.closest(KEPT_VIEW_SELECTOR)?.closest('[hidden]'));
}

function keptViewShown(element: Element): boolean {
  const panel = element.closest(KEPT_VIEW_SELECTOR);
  return (
    !panel?.closest('[hidden]') && !panel?.hasAttribute(PREPARED_VIEW_ATTRIBUTE)
  );
}

/**
 * Whether the element's kept view skips its rendering
 * (`content-visibility: hidden`, shell.css): a parked tab, or a prepared
 * view that has drawn and rests until its first visit. Work that only
 * repaints such a view (a map resize) can wait until it is shown again.
 */
export function keptViewSkipped(element: Element): boolean {
  if (keptViewParked(element)) return true;
  return (
    element
      .closest(KEPT_VIEW_SELECTOR)
      ?.getAttribute(PREPARED_VIEW_ATTRIBUTE) === 'rested'
  );
}

/**
 * Calls `listener` each time the element's kept view starts or stops
 * skipping its rendering (`keptViewSkipped`). Returns the unsubscribe
 * function.
 */
export function observeKeptViewSkipped(
  element: Element,
  listener: (skipped: boolean) => void,
): () => void {
  let skipped = keptViewSkipped(element);
  return watchKeptView(element, () => {
    const next = keptViewSkipped(element);
    if (next === skipped) return;
    skipped = next;
    listener(next);
  });
}

/** Calls `listener` when a kept view is parked, shown, prepared or moved. */
function watchKeptView(element: Element, listener: () => void): () => void {
  const panel = element.closest(KEPT_VIEW_SELECTOR);
  if (!panel || typeof MutationObserver !== 'function') return () => undefined;
  const observer = new MutationObserver(listener);
  // A hidden ancestor of the panel also hides the view; the first visit
  // of a prepared panel shows it.
  observer.observe(panel, {
    attributes: true,
    attributeFilter: ['hidden', PREPARED_VIEW_ATTRIBUTE],
  });
  let node: Element | null = panel.parentElement;
  while (node) {
    observer.observe(node, {
      attributes: true,
      attributeFilter: ['hidden', MOVING_PAGES_ATTRIBUTE],
    });
    node = node.parentElement;
  }
  return () => observer.disconnect();
}

/**
 * Whether the element's kept view is the one shown and stands still. Motion
 * outside the view (a flight in the top layer) neither moves nor hides with
 * it, so it may only play while this holds. An element outside the kept views
 * counts as settled.
 */
export function viewSettled(element: Element): boolean {
  return (
    keptViewShown(element) &&
    !(
      element.closest(KEPT_VIEW_SELECTOR) &&
      element.closest(`[${MOVING_PAGES_ATTRIBUTE}]`)
    )
  );
}

/**
 * Calls `listener` each time the element's kept view is left (parked, or
 * moved by a swipe) or settles again. Returns the unsubscribe function.
 */
export function observeViewSettled(
  element: Element,
  listener: (settled: boolean) => void,
): () => void {
  let settled = viewSettled(element);
  return watchKeptView(element, () => {
    const next = viewSettled(element);
    if (next === settled) return;
    settled = next;
    listener(next);
  });
}

function intersectsViewport(element: Element): boolean {
  if (typeof window === 'undefined') return true;
  const rect = element.getBoundingClientRect();
  // Layout-free environments (and elements without a box) count as on screen;
  // the kept-view and page checks above still apply.
  if (rect.width === 0 && rect.height === 0) return true;
  return (
    rect.bottom > 0 &&
    rect.right > 0 &&
    rect.top < window.innerHeight &&
    rect.left < window.innerWidth
  );
}

/** Synchronous check for one-shot motion at the moment it would start. */
export function isVisibleNow(element: Element): VisibilityState {
  const page = pageVisible();
  const keptView = element.isConnected && keptViewShown(element);
  const onScreen = intersectsViewport(element);
  return { page, keptView, onScreen, visible: page && keptView && onScreen };
}

/**
 * Calls `listener` with the new state whenever the element's visibility for
 * motion changes, and once with the initial state. Returns the unsubscribe
 * function.
 */
export function observeVisibility(
  element: Element,
  listener: (state: VisibilityState) => void,
  options: { onScreen?: boolean } = {},
): () => void {
  const trackScreen = options.onScreen ?? true;
  let state = isVisibleNow(element);
  if (!trackScreen)
    state = { ...state, onScreen: true, visible: state.page && state.keptView };
  const emit = (patch: Partial<VisibilityState>) => {
    const next = { ...state, ...patch };
    next.visible = next.page && next.keptView && next.onScreen;
    const changed =
      next.page !== state.page ||
      next.keptView !== state.keptView ||
      next.onScreen !== state.onScreen;
    state = next;
    if (changed) listener(state);
  };
  listener(state);

  const cleanups: Array<() => void> = [];
  if (typeof document !== 'undefined') {
    const onPage = () => emit({ page: pageVisible() });
    document.addEventListener('visibilitychange', onPage);
    cleanups.push(() =>
      document.removeEventListener('visibilitychange', onPage),
    );
  }

  cleanups.push(
    watchKeptView(element, () => emit({ keptView: keptViewShown(element) })),
  );

  if (trackScreen && typeof IntersectionObserver === 'function') {
    const observer = new IntersectionObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (entry) emit({ onScreen: entry.isIntersecting });
    });
    observer.observe(element);
    cleanups.push(() => observer.disconnect());
  }

  return () => {
    for (const cleanup of cleanups) cleanup();
  };
}
