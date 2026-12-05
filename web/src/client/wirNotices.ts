import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import type { NotificationsApi } from '../api/generated/apis/NotificationsApi';
import type { DashboardItem } from '../api/generated/models/DashboardItem';
import { DashboardItemType } from '../api/generated/models/DashboardItemType';
import type { WirNotice } from '../api/generated/models/WirNotice';
import {
  notificationUnreadCountQueryKey,
  wirNoticesQueryKey,
} from './notificationQueries';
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

/** Still on its first read; a failed, paused or disabled one holds nothing. */
export function isFirstRead(query: {
  isLoading: boolean;
  failureCount: number;
}): boolean {
  return query.isLoading && query.failureCount === 0;
}

/**
 * The unread notices of the `wirNotices` reel, read once for the whole Wir
 * page.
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
