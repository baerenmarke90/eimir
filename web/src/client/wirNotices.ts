import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef } from 'react';
import type { NotificationsApi } from '../api/generated/apis/NotificationsApi';
import type { DashboardItem } from '../api/generated/models/DashboardItem';
import { DashboardItemType } from '../api/generated/models/DashboardItemType';
import type { WirNotice } from '../api/generated/models/WirNotice';
import {
  notificationUnreadCountQueryKey,
  wirNoticesQueryKey,
} from './notificationQueries';
import { usePrimaryTabActive } from './primaryTabActive';
import { normalizeClientError } from './problemDetails';

/** Comments and reactions share one circle: that of the newest one. */
export const FOLDED_NOTICE_KINDS: ReadonlySet<string> = new Set([
  'COMMENT_CREATED',
  'PHOTO_REACTION',
]);

/** The kinds that get a circle in the `wirNotices` reel. */
export const WIR_NOTICE_KINDS: ReadonlySet<string> = new Set([
  ...FOLDED_NOTICE_KINDS,
  'WISH_DATE_PROPOSED',
  'WISH_DATE_COUNTERED',
  'WISH_SELECTION_SHARED',
  'WISH_SELECTION_READY',
  'WISH_SELECTION_RANDOM_REQUESTED',
  'COLLECTION_SENT',
  'SHARED_NOTE_CREATED',
  'PICTURE_PING_PONG_FINISHED',
  'HEART_HUNT_FOUND',
]);

function dayKey(value: Date, timeZone?: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(value);
}

type TitledItem = DashboardItem & { titleOrText: string };

/** Today's plans from the dashboard read, in the person's own day. */
export function todayPlans(
  upcoming: readonly DashboardItem[],
  viewerLocalDate: Date | null | undefined,
): TitledItem[] {
  if (!viewerLocalDate) return [];
  const today = dayKey(viewerLocalDate, 'UTC');
  return upcoming.filter((item): item is TitledItem => {
    if (item.type !== DashboardItemType.PLAN || !item.titleOrText?.trim())
      return false;
    if (item.scheduledAt) return dayKey(item.scheduledAt) === today;
    const start = item.scheduledOn ?? item.occurredOn;
    if (!start) return false;
    const end = item.scheduledUntil ?? start;
    return dayKey(start, 'UTC') <= today && dayKey(end, 'UTC') >= today;
  });
}

/** The content the `wirNotices` reel shows, by authorized target id. */
export function reelTargetIds(
  notices: readonly WirNotice[],
  upcoming: readonly DashboardItem[],
  viewerLocalDate: Date | null | undefined,
): string[] {
  const ids = todayPlans(upcoming, viewerLocalDate).map(({ id }) => id);
  let folded = false;
  for (const { kind, targetId } of notices) {
    if (!WIR_NOTICE_KINDS.has(kind)) continue;
    if (FOLDED_NOTICE_KINDS.has(kind)) {
      if (folded) continue;
      folded = true;
    }
    if (targetId) ids.push(targetId);
  }
  return ids;
}

/** Still on its first read; a failed, paused or disabled one holds nothing. */
export function isFirstRead(query: {
  isLoading: boolean;
  failureCount: number;
}): boolean {
  return query.isLoading && query.failureCount === 0;
}

/**
 * The unread notices of the `wirNotices` reel, read once for the whole Wir
 * page: the reel shows them, the last activities leave their content out.
 */
export function useWirNotices({
  api,
  spaceId,
  visible: shown,
}: {
  api:
    | Pick<NotificationsApi, 'getWirNotices' | 'getNotificationUnreadCount'>
    | undefined;
  spaceId: string;
  visible: boolean;
}): { notices: readonly WirNotice[]; settled: boolean } {
  const queryClient = useQueryClient();
  const visible = shown && Boolean(api);
  // The shell's unread count (same key, same read): Wir notices are unread
  // notices, so while it is zero there is nothing to ask for.
  const unread = useQuery({
    queryKey: notificationUnreadCountQueryKey(spaceId),
    queryFn: () => {
      if (!api) throw new Error('Notifications API is unavailable.');
      return api.getNotificationUnreadCount({ spaceId });
    },
    enabled: visible,
    staleTime: 30_000,
  });
  const unreadCount = unread.data?.unreadCount ?? 0;
  const query = useQuery({
    queryKey: wirNoticesQueryKey(spaceId),
    queryFn: async ({ signal }) => {
      if (!api) throw new Error('Notifications API is unavailable.');
      try {
        return await api.getWirNotices({ spaceId }, { signal });
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    enabled: visible && unreadCount > 0,
  });
  // A changed count (a poll, a push, a read elsewhere) reads the tiles again.
  useEffect(() => {
    if (visible && unreadCount > 0)
      void queryClient.invalidateQueries({
        queryKey: wirNoticesQueryKey(spaceId),
      });
  }, [queryClient, spaceId, unreadCount, visible]);
  const notices = useMemo(
    () => (visible && unreadCount > 0 ? (query.data?.items ?? []) : []),
    [visible, unreadCount, query.data],
  );
  return {
    notices,
    settled: !visible || !(isFirstRead(unread) || isFirstRead(query)),
  };
}

/**
 * The ids left out while Wir shows only grow: content whose circle was just
 * opened, or whose note was unpinned, comes back once another page covers Wir,
 * never under the finger. A changed scope (a hidden module) starts over.
 */
export function useHeldTargetIds(
  ids: readonly string[],
  scope: string,
): ReadonlySet<string> {
  const active = usePrimaryTabActive();
  const held = useRef<{ scope: string; ids: ReadonlySet<string> }>({
    scope,
    ids: new Set(),
  });
  const next: ReadonlySet<string> =
    active && held.current.scope === scope
      ? new Set([...held.current.ids, ...ids])
      : new Set(ids);
  useEffect(() => {
    held.current = { scope, ids: next };
  });
  return next;
}
