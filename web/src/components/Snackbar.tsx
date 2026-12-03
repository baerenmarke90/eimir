import { useEffect, useRef, useState } from 'react';
import {
  SNACKBAR_DURATION_MS,
  SNACKBAR_EVENT,
  type SnackbarEventDetail,
} from '../client/snackbar';
import { useTranslation } from '../i18n';
import { attachSwipeDismiss } from '../motion/gesture/swipeDismiss';

/**
 * The `docs/COMPONENT-CONTRACTS.md` §9.2 Snackbar — a brief, non-critical
 * confirmation, at most one action: an optional reversible action such as
 * „Rückgängig“, otherwise dismiss.
 *
 * Rendered once from `AppShell`, listening for `postSnackbar()` calls from
 * anywhere in the tree (`client/snackbar.ts`), the same decoupled
 * window-event pattern `productReadCache.ts` already uses for its
 * fallback/network events — a mutation's `onSuccess` should not need to
 * know or care which screen happens to be mounted when it completes.
 *
 * It can be swiped away down or to either side (Motion Contract 4.6): it
 * follows the finger, leaves past the commit distance and springs back
 * below it. Its time pauses while it is held. The action and the close
 * button stay the keyboard and screen-reader way to act on it.
 */
export function Snackbar() {
  const { t } = useTranslation();
  const [current, setCurrent] = useState<SnackbarEventDetail | null>(null);
  const [held, setHeld] = useState(false);
  const surfaceRef = useRef<HTMLDivElement>(null);
  // What is left of the current Snackbar's time after a pause.
  const remaining = useRef<{ id: number; ms: number } | null>(null);

  useEffect(() => {
    function onSnackbar(event: Event) {
      setHeld(false);
      setCurrent((event as CustomEvent<SnackbarEventDetail | null>).detail);
    }
    window.addEventListener(SNACKBAR_EVENT, onSnackbar);
    return () => window.removeEventListener(SNACKBAR_EVENT, onSnackbar);
  }, []);

  useEffect(() => {
    if (!current || held) return;
    const ms =
      remaining.current?.id === current.id
        ? remaining.current.ms
        : SNACKBAR_DURATION_MS;
    const started = Date.now();
    const timeout = window.setTimeout(() => setCurrent(null), ms);
    return () => {
      window.clearTimeout(timeout);
      remaining.current = {
        id: current.id,
        ms: Math.max(0, ms - (Date.now() - started)),
      };
    };
  }, [current, held]);

  const currentId = current?.id;
  useEffect(() => {
    const element = surfaceRef.current;
    if (currentId === undefined || !element) return;
    const swipe = attachSwipeDismiss(element, {
      onDismiss: () => {
        setHeld(false);
        setCurrent((shown) => (shown?.id === currentId ? null : shown));
      },
      onDragStart: () => setHeld(true),
      onDragEnd: () => setHeld(false),
    });
    return () => swipe.dispose();
  }, [currentId]);

  if (!current) return null;

  return (
    <div
      key={current.id}
      ref={surfaceRef}
      className="snackbar"
      role="status"
      aria-live="polite"
      data-testid="snackbar"
      data-held={held ? 'true' : undefined}
    >
      <span className="snackbar-message">
        {t(current.messageKey, current.messageOptions ?? {})}
      </span>
      {current.action ? (
        <button
          type="button"
          className="snackbar-action"
          onClick={() => {
            const action = current.action;
            setCurrent(null);
            action?.run();
          }}
        >
          {t(current.action.labelKey)}
        </button>
      ) : (
        <button
          type="button"
          className="snackbar-dismiss"
          onClick={() => setCurrent(null)}
          aria-label={t('common.close')}
        >
          ×
        </button>
      )}
    </div>
  );
}
