import { onlineManager } from '@tanstack/react-query';
import { type ComponentType, useEffect, useSyncExternalStore } from 'react';
import { isCapacitorNativePlatform } from '../client/config';
import { isClientOnline } from '../client/connectivity';

/**
 * Whether the code of a chunk can be there: online, shipped with the app, or
 * possibly kept by the service worker. A failed import is remembered by the
 * browser until the page loads anew, so a hopeless one is never started.
 */
function canLoadCode(): boolean {
  return (
    isClientOnline() ||
    isCapacitorNativePlatform() ||
    Boolean(navigator.serviceWorker?.controller)
  );
}

export interface OptionalModule<P extends object> {
  subscribe: (listener: () => void) => () => void;
  request: () => void;
  current: () => ComponentType<P> | null;
  missing: () => boolean;
}

/** The part, or nothing while its code is not there. */
export function OptionalPart<P extends object>({
  chunk,
  partProps,
}: {
  chunk: OptionalModule<P>;
  partProps: P;
}) {
  const Loaded = useSyncExternalStore(
    chunk.subscribe,
    chunk.current,
    () => null,
  );
  useEffect(() => {
    chunk.request();
    return onlineManager.subscribe(chunk.request);
  }, [chunk]);
  return Loaded ? <Loaded {...partProps} /> : null;
}

/** True while the code is known not to be there, so nothing of it shows. */
export function useModuleMissing<P extends object>(
  chunk: OptionalModule<P>,
): boolean {
  return useSyncExternalStore(chunk.subscribe, chunk.missing, () => false);
}

/**
 * A part of a page in its own chunk that the page can do without: when its
 * code cannot load, only this part is left out. Without a connection it waits
 * for the return; a load that failed is over until the app is opened again.
 */
export function optionalModule<P extends object>(
  load: () => Promise<ComponentType<P>>,
): OptionalModule<P> {
  const listeners = new Set<() => void>();
  let loaded: ComponentType<P> | null = null;
  let missing = false;
  let started = false;

  function settle(component: ComponentType<P> | null) {
    loaded = component;
    missing = !component;
    for (const listener of listeners) listener();
  }

  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    request: () => {
      if (started) return;
      if (!canLoadCode()) {
        settle(null);
        return;
      }
      started = true;
      load().then(settle, () => settle(null));
    },
    current: () => loaded,
    missing: () => missing,
  };
}
