/**
 * Replace / Exit `surface-exit` presence (Motion Contract 4.2; moved from
 * `components/useOverlayPresence.ts` in #2073 without behavior change).
 *
 * Given a surface ref, presence writes `data-presence` on that element
 * itself, so it can measure a running surface animation first: an
 * interrupted surface then reverses from where it stands (M11,
 * `surfaceHandoff.ts`).
 */
import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useReducedMotion } from './reducedMotion';
import { captureSurface, handOffSurface } from './surfaceHandoff';

export type PresentationPresenceState = 'open' | 'exiting';
export type OverlayPresenceState = PresentationPresenceState;

/**
 * Presentation-only presence for short-lived UI that needs a real exit phase.
 *
 * The semantic owner remains authoritative: `open=false` is immediate state.
 * When motion is enabled, presentation stays mounted only until its real CSS
 * completion signal calls `completeExit`. Reduced motion never introduces a
 * retained exit phase. Callers own all domain, focus, and modality semantics.
 */
export function usePresentationPresence(
  open: boolean,
  surfaceRef?: RefObject<Element | null>,
): {
  present: boolean;
  presenceState: PresentationPresenceState;
  completeExit: () => void;
} {
  const [retained, setRetained] = useState(open);
  const motionEnabled = !useReducedMotion();
  const openRef = useRef(open);
  openRef.current = open;

  useEffect(() => {
    if (open) {
      setRetained(true);
      return;
    }
    if (!motionEnabled) setRetained(false);
  }, [motionEnabled, open]);

  const present = open || (retained && motionEnabled);
  const presenceState: PresentationPresenceState =
    !open && present ? 'exiting' : 'open';

  const appliedRef = useRef<PresentationPresenceState | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: it must see the surface element after every commit; the attribute check keeps it cheap.
  useLayoutEffect(() => {
    const element = surfaceRef?.current ?? null;
    if (!element) {
      appliedRef.current = null;
      return;
    }
    if (element.getAttribute('data-presence') === presenceState) {
      appliedRef.current = presenceState;
      return;
    }
    // A freshly mounted surface has nothing running to hand over.
    const snapshot = appliedRef.current === null ? [] : captureSurface(element);
    element.setAttribute('data-presence', presenceState);
    appliedRef.current = presenceState;
    handOffSurface(
      element,
      snapshot,
      presenceState === 'exiting' ? 'exit' : 'enter',
    );
  });

  const completeExit = useCallback(() => {
    // A stale completion signal from an interrupted exit must never tear down
    // a reopened presentation. Only authoritative closed state releases it.
    if (!openRef.current) setRetained(false);
  }, []);

  return { present, presenceState, completeExit };
}

/**
 * Semantic alias for modal/sheet consumers. Keeping this name preserves the
 * #1215 overlay contract while other short-lived presentation states can reuse
 * the same lifecycle without creating another retained-presence machine.
 */
export function useOverlayPresence(
  open: boolean,
  surfaceRef?: RefObject<Element | null>,
): {
  present: boolean;
  presenceState: OverlayPresenceState;
  completeExit: () => void;
} {
  return usePresentationPresence(open, surfaceRef);
}
