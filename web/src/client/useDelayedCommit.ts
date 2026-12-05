import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Keeps a change that the server cannot take back for a short undo period and
 * commits it afterwards. Leaving the page or the app commits at once, so the
 * person's decision is never lost; only `undo` drops it.
 */
export function useDelayedCommit<T>(
  commit: (value: T) => void,
  delayMs: number,
) {
  const [waiting, setWaiting] = useState<T | null>(null);
  const pendingRef = useRef<{ value: T; timer: number } | null>(null);
  const commitRef = useRef(commit);
  commitRef.current = commit;

  /** Take the waiting value away, so it can be committed or dropped only once. */
  const take = useCallback(() => {
    const pending = pendingRef.current;
    if (!pending) return null;
    window.clearTimeout(pending.timer);
    pendingRef.current = null;
    setWaiting(null);
    return pending;
  }, []);
  const flush = useCallback(() => {
    const pending = take();
    if (pending) commitRef.current(pending.value);
  }, [take]);
  const undo = useCallback(() => {
    take();
  }, [take]);
  const start = useCallback(
    (value: T) => {
      flush();
      pendingRef.current = {
        value,
        timer: window.setTimeout(flush, delayMs),
      };
      setWaiting(value);
    },
    [delayMs, flush],
  );

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [flush]);

  return { waiting, start, undo, flush };
}
