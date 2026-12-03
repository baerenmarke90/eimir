import { type RefObject, useLayoutEffect } from 'react';
import type { HeartEmotion } from '../api/generated/models/HeartEmotion';

type HeartEmotionValue = (typeof HeartEmotion)[keyof typeof HeartEmotion];

/**
 * While a feeling colours the page, the browser chrome and the app shell
 * follow it; they are released when the feeling goes or the page leaves.
 * `null` leaves the chrome alone.
 */
export function useHeartEmotionChrome(
  surface: RefObject<HTMLElement | null>,
  emotion: HeartEmotionValue | null,
  onSheet: boolean,
) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: the ref object is stable; its element is read when the feeling changes.
  useLayoutEffect(() => {
    const element = surface.current;
    const meta = document.querySelector<HTMLMetaElement>(
      'meta[name="theme-color"]',
    );
    if (!emotion || !element || element.dataset.heartEmotion !== emotion)
      return;
    const previousSurface = document.documentElement.style.getPropertyValue(
      '--active-heart-emotion-surface',
    );
    const previousAccent = document.documentElement.style.getPropertyValue(
      '--active-heart-emotion-accent',
    );
    const update = () => {
      const color = getComputedStyle(element)
        .getPropertyValue('--heart-emotion-surface')
        .trim();
      if (color) {
        // On the diary page the feeling colours the slip, not the page.
        if (meta && !onSheet) meta.content = color;
        document.documentElement.style.setProperty(
          '--active-heart-emotion-surface',
          color,
        );
        document.documentElement.style.setProperty(
          '--active-heart-emotion-accent',
          getComputedStyle(element)
            .getPropertyValue('--heart-emotion-accent')
            .trim(),
        );
      }
    };
    update();
    const theme = new MutationObserver(update);
    theme.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => {
      theme.disconnect();
      if (previousSurface)
        document.documentElement.style.setProperty(
          '--active-heart-emotion-surface',
          previousSurface,
        );
      else
        document.documentElement.style.removeProperty(
          '--active-heart-emotion-surface',
        );
      if (previousAccent)
        document.documentElement.style.setProperty(
          '--active-heart-emotion-accent',
          previousAccent,
        );
      else
        document.documentElement.style.removeProperty(
          '--active-heart-emotion-accent',
        );
      const background = getComputedStyle(document.documentElement)
        .getPropertyValue('--color-background')
        .trim();
      if (background && meta) meta.content = background;
    };
  }, [emotion, onSheet]);
}
