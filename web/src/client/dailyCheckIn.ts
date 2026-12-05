import type { NotifyOnChangeProps } from '@tanstack/react-query';
import type { DailyCheckInsApi } from '../api/generated/apis/DailyCheckInsApi';
import type { DailyCheckInTodayView } from '../api/generated/models/DailyCheckInTodayView';
import type { DailyCheckInUpdate } from '../api/generated/models/DailyCheckInUpdate';
import type { ApiResponse } from '../api/generated/runtime';
import { ClientProblemError, normalizeClientError } from './problemDetails';

export const DAILY_CHECK_IN_REFRESH_INTERVAL_MS = 5_000;

export interface DailyCheckInSnapshot {
  projection: DailyCheckInTodayView;
  etag: string;
}

export function dailyCheckInTodayQueryKey(
  accountId: string,
  spaceId: string,
): readonly ['daily-check-in', 'today', string, string] {
  // The response contains caller-owned state plus a privacy-bounded partner
  // projection. Account and Space therefore both belong to the cache identity.
  return ['daily-check-in', 'today', accountId, spaceId] as const;
}

async function snapshotFromResponse(
  response: ApiResponse<DailyCheckInTodayView>,
): Promise<DailyCheckInSnapshot> {
  const projection = await response.value();
  const etag = response.raw.headers.get('ETag');
  if (!etag) {
    throw new ClientProblemError('server', 500, 'DAILY_CHECK_IN_ETAG_MISSING');
  }
  return { projection, etag };
}

export async function loadDailyCheckInToday(
  api: DailyCheckInsApi,
  spaceId: string,
  signal?: AbortSignal,
): Promise<DailyCheckInSnapshot> {
  try {
    return await snapshotFromResponse(
      await api.getDailyCheckInTodayRaw(
        { spaceId },
        signal ? { signal } : undefined,
      ),
    );
  } catch (error) {
    throw await normalizeClientError(error);
  }
}

export async function updateDailyCheckInToday(
  api: DailyCheckInsApi,
  spaceId: string,
  ifMatch: string,
  update: DailyCheckInUpdate,
): Promise<DailyCheckInSnapshot> {
  try {
    return await snapshotFromResponse(
      await api.updateDailyCheckInTodayRaw({
        spaceId,
        ifMatch,
        dailyCheckInUpdate: update,
      }),
    );
  } catch (error) {
    throw await normalizeClientError(error);
  }
}

export function dailyCheckInTodayQueryOptions(
  api: DailyCheckInsApi | null | undefined,
  accountId: string,
  spaceId: string,
) {
  return {
    queryKey: dailyCheckInTodayQueryKey(accountId, spaceId),
    queryFn: ({ signal }: { signal: AbortSignal }) => {
      if (!api) {
        throw new ClientProblemError('unknown');
      }
      return loadDailyCheckInToday(api, spaceId, signal);
    },
    enabled: Boolean(api && accountId && spaceId),
    retry: false,
    staleTime: 0,
    // The periodic read lives in `dailyCheckInLiveRefreshOptions`: it runs
    // only while Wir is shown (#2548 P8).
    // Keep React Query's default deep structural sharing. The response ETag is
    // intentionally caller-owner state only; partner projection can change while
    // that ETag remains stable, so it must never be used as a cache equality key.
    // Current partner DailyCheckIn is deliberately ephemeral. Once the active
    // consumer disappears (module/Space/account switch), do not retain it in a
    // detached React Query cache.
    gcTime: 0,
    refetchOnMount: 'always' as const,
    refetchOnWindowFocus: 'always' as const,
    refetchOnReconnect: 'always' as const,
  };
}

/**
 * Options of the observer that keeps a shown Wir converged with the partner's
 * Daily Check-in (#2548 P8). Vibe and Energy are shared current-day presence
 * signals: focus or reconnect alone is not enough, because the other partner
 * can update from a separate device without any browser lifecycle event here.
 *
 * The read repeats only while `shown` (the Wir tab is the one shown) and the
 * page is visible (`refetchIntervalInBackground: false`). It is a separate
 * observer that never renders on data (`notifyOnChangeProps: []`), so a tab
 * switch re-renders only it, not the Wir page. Mount, focus and reconnect
 * reads stay with the main observer.
 */
export function dailyCheckInLiveRefreshOptions(
  api: DailyCheckInsApi | null | undefined,
  accountId: string,
  spaceId: string,
  shown: boolean,
) {
  return {
    ...dailyCheckInTodayQueryOptions(api, accountId, spaceId),
    refetchInterval: shown
      ? DAILY_CHECK_IN_REFRESH_INTERVAL_MS
      : (false as const),
    refetchIntervalInBackground: false,
    refetchOnMount: false as const,
    refetchOnWindowFocus: false as const,
    refetchOnReconnect: false as const,
    notifyOnChangeProps: [] as NotifyOnChangeProps,
  };
}
