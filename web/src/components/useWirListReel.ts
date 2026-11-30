import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
} from 'react';
import { captureFollowing, settleFollowing } from '../motion/replace';

/** A swipe has ended when the reel rested this long with no finger on it. */
const REST_MS = 140;
/** What moves along when a card grows or the reel follows another card. */
export const WIR_PAGE = '.today-page';

/** The card the reel rests on; the last one counts once its end is reached. */
function cardInView(reel: HTMLElement): HTMLElement | null {
  const cards = [...reel.children].filter(
    (card): card is HTMLElement => card instanceof HTMLElement,
  );
  if (cards.length < 2) return cards[0] ?? null;
  if (
    reel.scrollLeft > 0 &&
    reel.scrollLeft >= reel.scrollWidth - reel.clientWidth - 2
  )
    return cards[cards.length - 1];
  const first = cards[0].offsetLeft;
  return cards.reduce((best, card) =>
    Math.abs(card.offsetLeft - first - reel.scrollLeft) <
    Math.abs(best.offsetLeft - first - reel.scrollLeft)
      ? card
      : best,
  );
}

/**
 * The reel is as high as the card it rests on, so a short card leaves no hole.
 * The height changes only after a swipe has settled, in one step; what lies
 * below follows with `translate` (no layout property is animated). Wide
 * screens show the cards next to each other and have no reel.
 */
export function useWirListReel(
  ref: RefObject<HTMLElement | null>,
  contents: string,
) {
  const swiping = useRef(false);
  const resize = useCallback(() => {
    const reel = ref.current;
    if (!reel) return;
    const card = reel.scrollWidth > reel.clientWidth ? cardInView(reel) : null;
    const value = card?.offsetHeight ? `${card.offsetHeight}px` : '';
    if (reel.style.getPropertyValue('--wir-list-card-height') === value) return;
    if (value) reel.style.setProperty('--wir-list-card-height', value);
    else reel.style.removeProperty('--wir-list-card-height');
  }, [ref]);

  // Nothing changes the height while the finger or the reel still moves.
  useLayoutEffect(() => {
    if (!swiping.current) resize();
  });

  // biome-ignore lint/correctness/useExhaustiveDependencies: new cards are observed too
  useEffect(() => {
    const reel = ref.current;
    if (!reel) return;
    let rest = 0;
    let touching = false;
    const settle = () => {
      if (touching) return;
      swiping.current = false;
      const before = captureFollowing(reel, WIR_PAGE);
      resize();
      settleFollowing(before);
    };
    const wait = () => {
      swiping.current = true;
      window.clearTimeout(rest);
      rest = window.setTimeout(settle, REST_MS);
    };
    const onScroll = () => {
      // Focus moved into a clipped card must not push the others up.
      if (reel.scrollTop !== 0) reel.scrollTop = 0;
      wait();
    };
    const onTouch = (event: TouchEvent) => {
      touching = event.touches.length > 0;
      if (!touching) wait();
    };
    const observer =
      typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver(() => {
            if (!swiping.current && !touching) resize();
          });
    for (const card of reel.children) observer?.observe(card);
    observer?.observe(reel);
    reel.addEventListener('scroll', onScroll, { passive: true });
    reel.addEventListener('touchstart', onTouch, { passive: true });
    reel.addEventListener('touchend', onTouch, { passive: true });
    reel.addEventListener('touchcancel', onTouch, { passive: true });
    return () => {
      window.clearTimeout(rest);
      swiping.current = false;
      observer?.disconnect();
      reel.removeEventListener('scroll', onScroll);
      reel.removeEventListener('touchstart', onTouch);
      reel.removeEventListener('touchend', onTouch);
      reel.removeEventListener('touchcancel', onTouch);
    };
  }, [contents, resize, ref]);

  return resize;
}
