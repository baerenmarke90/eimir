import {
  type Query,
  useIsFetching,
  useQueryClient,
} from '@tanstack/react-query';
import { useCallback } from 'react';
import { surfaceRefreshDecision } from '../client/surfaceRefreshPolicy';
import { PullToRefreshIndicator } from './PullToRefreshIndicator';

/**
 * Whether a pull refreshes `query`: yes, unless every observer declares its
 * read current for good (`staleTime: Infinity` or `'static'`). Those reads
 * keep their own renewal contract, for example the session's Space
 * entitlement (`spaceEntitlement.ts`: app start, a long resume, a denial),
 * a written-once support reply or a date idea image. Refetching them on a
 * pull only woke their observers across every kept tab (#2548 P2).
 */
export function refreshesOnPull(query: Query): boolean {
  return query.observers.some((observer) => {
    const { staleTime } = observer.options;
    const resolved =
      typeof staleTime === 'function' ? staleTime(query) : staleTime;
    return resolved !== Infinity && resolved !== 'static';
  });
}

/**
 * Default refresh contract for safe authenticated product surfaces.
 *
 * Query ownership stays with each mounted page. Refetching only active
 * observers means the shell does not encode domain query keys or wake unrelated
 * inactive caches, while still refreshing the complete visible surface.
 */
export function AppSurfacePullToRefresh({ pathname }: { pathname: string }) {
  const queryClient = useQueryClient();
  const activeFetches = useIsFetching();
  const decision = surfaceRefreshDecision(pathname);
  const enabled = decision.mode === 'pull_to_refresh';

  const refreshActiveSurface = useCallback(async () => {
    await queryClient.refetchQueries({
      type: 'active',
      predicate: refreshesOnPull,
    });
  }, [queryClient]);

  if (!enabled) return null;
  return (
    <PullToRefreshIndicator
      enabled={enabled}
      blocked={activeFetches > 0}
      onRefresh={refreshActiveSurface}
    />
  );
}
