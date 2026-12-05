import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { prefersReducedMotion } from '../motion/reducedMotion';

/**
 * A finite strip of cards with native scroll snap: the centred card is the
 * selected one, buttons and pins move it, and the finger always wins.
 */
export function useSnapStrip({
  ids,
  activeIndex,
  initialId,
  onSelect,
}: {
  ids: readonly string[];
  activeIndex: number;
  /** The card a restored view starts at. */
  initialId?: string;
  onSelect: (index: number) => void;
}) {
  const track = useRef<HTMLUListElement>(null);
  const initialized = useRef(false);
  const wanted = useRef(initialId);
  const scrollFrame = useRef<number | null>(null);
  const requestedIndex = useRef<number | null>(null);
  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;
  const selectRef = useRef(onSelect);
  selectRef.current = onSelect;

  const centerSlide = useCallback((index: number, behavior: ScrollBehavior) => {
    const element = track.current;
    const slide = element?.children[index];
    if (!element || !(slide instanceof HTMLElement)) return;
    const viewport = element.getBoundingClientRect();
    const bounds = slide.getBoundingClientRect();
    const delta =
      (bounds.left + bounds.right - viewport.left - viewport.right) / 2;
    if (Math.abs(delta) < 1) {
      requestedIndex.current = null;
      return;
    }
    // A definite destination allows rapid button presses to supersede an
    // in-flight scroll instead of stopping at an intermediate snap point.
    element.scrollTo({ left: element.scrollLeft + delta, behavior });
  }, []);

  useLayoutEffect(() => {
    const element = track.current;
    if (!element || initialized.current) return;
    const index = wanted.current ? ids.indexOf(wanted.current) : 0;
    // A restored source may arrive on a later authorized projection page.
    if (index < 0) return;
    const initialize = () => {
      if (!element.clientWidth || initialized.current) return;
      initialized.current = true;
      centerSlide(index, 'instant');
    };
    initialize();
    if (initialized.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      initialize();
      if (initialized.current) observer.disconnect();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ids, centerSlide]);

  useEffect(
    () => () => {
      if (scrollFrame.current !== null)
        window.cancelAnimationFrame(scrollFrame.current);
    },
    [],
  );

  const readSelection = useCallback(() => {
    const element = track.current;
    const first = element?.firstElementChild;
    if (!element || !first) return;
    const viewport = element.getBoundingClientRect();
    if (!viewport.width) return;
    let nearest = 0;
    const second = first.nextElementSibling;
    if (second) {
      // All columns share one CSS grid size. The signed step also follows
      // RTL and includes the actual gap at the current viewport size.
      const bounds = first.getBoundingClientRect();
      const step = second.getBoundingClientRect().left - bounds.left;
      if (!step) return;
      const distance =
        (viewport.left + viewport.right - bounds.left - bounds.right) / 2;
      nearest = Math.max(
        0,
        Math.min(element.children.length - 1, Math.ceil(distance / step - 0.5)),
      );
    }
    if (requestedIndex.current !== null && requestedIndex.current !== nearest)
      return;
    requestedIndex.current = null;
    if (nearest !== activeIndexRef.current) selectRef.current(nearest);
  }, []);

  const onScroll = useCallback(() => {
    if (scrollFrame.current !== null) return;
    scrollFrame.current = window.requestAnimationFrame(() => {
      scrollFrame.current = null;
      readSelection();
    });
  }, [readSelection]);

  const takeScrollOwnership = useCallback(() => {
    initialized.current = true;
    requestedIndex.current = null;
  }, []);

  /** Moves the strip to a card; the caller owns the selection itself. */
  const show = useCallback(
    (index: number) => {
      initialized.current = true;
      requestedIndex.current = index;
      centerSlide(index, prefersReducedMotion() ? 'instant' : 'smooth');
    },
    [centerSlide],
  );

  const step = useCallback(
    (delta: number) => {
      const count = track.current?.children.length ?? 0;
      const next = Math.max(
        0,
        Math.min(
          count - 1,
          (requestedIndex.current ?? activeIndexRef.current) + delta,
        ),
      );
      show(next);
      selectRef.current(next);
    },
    [show],
  );

  return {
    track,
    step,
    show,
    takeScrollOwnership,
    trackProps: {
      onScroll,
      onScrollEnd: readSelection,
      onPointerDown: takeScrollOwnership,
      onWheel: takeScrollOwnership,
      onKeyDown: takeScrollOwnership,
    },
  };
}
