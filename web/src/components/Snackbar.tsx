import {
  type AnimationEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  SNACKBAR_DURATION_MS,
  SNACKBAR_EVENT,
  type SnackbarEventDetail,
} from '../client/snackbar';
import { useTranslation } from '../i18n';
import { attachSwipeDismiss } from '../motion/gesture/swipeDismiss';
import { useReducedMotion } from '../motion/reducedMotion';

/** The catalogue Exit the retained Snackbar plays (`shell.css`). */
const EXIT_ANIMATION = 'eimir-motion-exit-leave';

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
 *
 * It rises in and leaves with an Exit (Motion Contract 4.12). Its state
 * changes at once; only the presentation of the previous Snackbar stays,
 * inert and hidden from assistive technology, until its own Exit ends
 * (4.2 presence). A swiped one already left on the gesture, and with
 * reduced motion nothing is retained.
 */
export function Snackbar() {
  const { t } = useTranslation();
  const [current, setCurrent] = useState<SnackbarEventDetail | null>(null);
  const [held, setHeld] = useState(false);
  const surfaceRef = useRef<HTMLDivElement>(null);
  // What is left of the current Snackbar's time after a pause.
  const remaining = useRef<{ id: number; ms: number } | null>(null);
  const reduced = useReducedMotion();
  // The previous Snackbar, kept only while its Exit plays (Motion Contract
  // 4.2 presence): `current` is authoritative and changes at once.
  const [leaving, setLeaving] = useState<SnackbarEventDetail | null>(null);
  const shownRef = useRef<SnackbarEventDetail | null>(null);
  // A swiped Snackbar already left on the gesture and never exits again.
  const swipedId = useRef<number | null>(null);
  useLayoutEffect(() => {
    const previous = shownRef.current;
    shownRef.current = current;
    if (!previous || previous.id === current?.id) return;
    if (reduced || swipedId.current === previous.id) {
      setLeaving(null);
      return;
    }
    setLeaving(previous);
  }, [current, reduced]);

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
        swipedId.current = currentId;
        setHeld(false);
        setCurrent((shown) => (shown?.id === currentId ? null : shown));
      },
      onDragStart: () => setHeld(true),
      onDragEnd: () => setHeld(false),
    });
    return () => swipe.dispose();
  }, [currentId]);

  if (!current && !leaving) return null;

  // Release the retained copy on its own Exit only: an Enter it may still
  // have been playing when it turned into the leaving copy is not its end.
  function release(event: AnimationEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return;
    if (event.animationName !== EXIT_ANIMATION) return;
    const id = leaving?.id;
    setLeaving((shown) => (shown?.id === id ? null : shown));
  }

  return (
    <>
      {leaving && leaving.id !== current?.id ? (
        <div
          key={leaving.id}
          className="snackbar"
          data-presence="exiting"
          aria-hidden="true"
          inert
          onAnimationEnd={release}
        >
          <span className="snackbar-message">
            {t(leaving.messageKey, leaving.messageOptions ?? {})}
          </span>
          {leaving.action ? (
            <span className="snackbar-action">
              {t(leaving.action.labelKey)}
            </span>
          ) : (
            <span className="snackbar-dismiss">×</span>
          )}
        </div>
      ) : null}
      {current ? (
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
      ) : null}
    </>
  );
}
