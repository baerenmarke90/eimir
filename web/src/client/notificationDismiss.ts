import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { NotificationsApi } from '../api/generated/apis/NotificationsApi';
import type { NotificationItem } from '../api/generated/models/NotificationItem';
import { assertOnlineWrite } from './connectivity';
import {
  notificationsListQueryKey,
  notificationUnreadCountQueryKey,
} from './notificationQueries';
import { normalizeClientError } from './problemDetails';
import { captureAuthorizedQuery } from './queryIdentity';
import { postSnackbar } from './snackbar';

type NotificationPages = {
  pages: Array<{ items: NotificationItem[]; nextCursor: string | null }>;
  pageParams: unknown[];
};

/** What one request may name; the server refuses more. */
const REQUEST_LIMIT = 200;

const UNDO_LABEL = 'm5s5.notifications.undo';

/**
 * Take notices out of the own list: the given ones, or every read one. The
 * server confirms first, then the rows leave at once and Undo is offered.
 */
export function useDismissNotifications(
  api: NotificationsApi,
  spaceId: string,
) {
  const queryClient = useQueryClient();
  const listKey = notificationsListQueryKey(spaceId);
  const countKey = notificationUnreadCountQueryKey(spaceId);

  function refresh() {
    // The list key is a prefix: the Wir notices refresh with it.
    void queryClient.invalidateQueries({ queryKey: listKey });
    void queryClient.invalidateQueries({ queryKey: countKey, exact: true });
  }

  return useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async (notificationIds: string[] | null) => {
      const isCurrent = captureAuthorizedQuery(queryClient, listKey);
      const ids = notificationIds?.slice(0, REQUEST_LIMIT) ?? null;
      assertOnlineWrite();
      try {
        const result = await api.dismissNotifications({
          spaceId,
          notificationsDismiss: { notificationIds: ids },
        });
        return { ...result, ids, isCurrent };
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    onSuccess: ({ dismissedAt, updated, ids, isCurrent }) => {
      // Another Account or Space owns the screen now: nothing to show or undo.
      if (!isCurrent()) return;
      queryClient.setQueryData<NotificationPages>(listKey, (current) =>
        current
          ? {
              ...current,
              pages: current.pages.map((page) => ({
                ...page,
                items: page.items.filter((item) =>
                  ids ? !ids.includes(item.id) : !item.readAt,
                ),
              })),
            }
          : current,
      );
      refresh();
      postSnackbar(
        'm5s5.notifications.removed',
        { count: updated },
        updated > 0
          ? {
              labelKey: UNDO_LABEL,
              run: () => {
                if (!isCurrent()) return;
                void (async () => {
                  assertOnlineWrite();
                  await api.restoreNotifications({
                    spaceId,
                    notificationsRestore: { dismissedAt },
                  });
                })()
                  .catch(() => postSnackbar('m5s5.notifications.undoFailed'))
                  .finally(refresh);
              },
            }
          : undefined,
      );
    },
    onError: () => postSnackbar('m5s5.notifications.removeFailed'),
  });
}
