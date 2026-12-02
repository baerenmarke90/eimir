import { type ReactNode, useLayoutEffect, useRef } from 'react';

/**
 * Cards of different heights in even columns. The list keeps its reading order for
 * keyboards and screen readers; the stylesheet assigns the columns, and each entry only
 * learns how many pixel rows its card needs. Without measuring, rows simply align.
 */
export function NoteMasonry({ children }: { children: ReactNode }) {
  const list = useRef<HTMLUListElement>(null);

  useLayoutEffect(() => {
    const element = list.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const measure = (card: HTMLElement) => {
      const height = Math.ceil(card.getBoundingClientRect().height);
      card.parentElement?.style.setProperty('--card-rows', String(height));
    };
    const sizes = new ResizeObserver((entries) => {
      for (const { target } of entries) measure(target as HTMLElement);
    });
    const watch = () => {
      sizes.disconnect();
      for (const card of element.querySelectorAll<HTMLElement>(
        '[data-masonry]',
      )) {
        measure(card);
        sizes.observe(card);
      }
      element.dataset.measured = '';
    };
    watch();
    const entries = new MutationObserver(watch);
    entries.observe(element, { childList: true });
    return () => {
      sizes.disconnect();
      entries.disconnect();
    };
  }, []);

  return (
    <div className="shared-note-columns">
      <ul ref={list} className="shared-note-list">
        {children}
      </ul>
    </div>
  );
}
