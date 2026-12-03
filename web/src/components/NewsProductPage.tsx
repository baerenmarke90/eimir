import {
  useInfiniteQuery,
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  type MouseEvent,
  type ReactNode,
  useId,
  useRef,
  useState,
} from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { AuthorSummary } from '../api/generated/models/AuthorSummary';
import type { NotificationItem } from '../api/generated/models/NotificationItem';
import { assertOnlineWrite } from '../client/connectivity';
import { formatRelativeTime } from '../client/formatRecency';
import {
  type M4ProductApis,
  notificationPath,
  opaqueNextCursor,
} from '../client/m4Product';
import { useDismissNotifications } from '../client/notificationDismiss';
import {
  groupNotifications,
  type NotificationEntry,
  type NotificationFamily,
} from '../client/notificationGroups';
import { notificationIcon } from '../client/notificationIcon';
import {
  notificationsListQueryKey,
  notificationUnreadCountQueryKey,
  wirNoticesQueryKey,
} from '../client/notificationQueries';
import {
  beginNotificationRead,
  type NotificationReadAttempt,
} from '../client/notificationRead';
import { getNotificationItemTitle } from '../client/notificationTitle';
import { notificationTopicPath } from '../client/notificationTopics';
import { usePartnerNickname } from '../client/partnerNickname';
import {
  ClientProblemError,
  normalizeClientError,
} from '../client/problemDetails';
import { captureAuthorizedQuery } from '../client/queryIdentity';
import { SETTINGS_CATEGORY_ROUTES } from '../client/routes';
import { useTaskOrigin } from '../client/taskOrigin';
import { optionalDeferredComponent } from '../deferredModules';
import { resolvedLocale, useTranslation } from '../i18n';
import { ActivityLogSection } from './ActivityLogSection';
import { UiState } from './UiState';
import { type ActivityPresentation, ActivityTile } from './ActivityRow';
import { AutoLoadMore } from './AutoLoadMore';
import { EimirIcon } from './EimirIcon';
import {
  ItemMenuOption,
  ItemMenuSheet,
  ItemMenuTrigger,
  leaveItemMenu,
} from './ItemActions';
import { ListEntryIconButton } from './ListEntryActions';
import { PageHeader } from './PageHeader';
import { ProblemState } from './ProblemState';
import type { ShortTaskSheetHandle } from './ShortTaskSheet';
import './ActivityRow.css';
import './NewsProductPage.css';

/**
 * The reply body of a `SUPPORT_REPLY` notice, in its own chunk with its client
 * and styles. Until it has loaded, or when it cannot load, the notice shows
 * its title alone; the list never waits for it.
 */
const SupportReplyNotice = optionalDeferredComponent(() =>
  import('./SupportReplyNotice').then((module) => module.SupportReplyNotice),
);

const PAGE_SIZE = 20;

async function apiCall<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    throw await normalizeClientError(error);
  }
}

function isPlainPrimaryClick(event: MouseEvent): boolean {
  return (
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

function format(value: Date, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(resolvedLocale(), options).format(value);
}

const GAME_ENTRIES = {
  heartHunt: 'heartHunt',
  picture: 'pingPong',
  whoOfUs: 'perspective',
  wishDetective: 'wishes',
  ourMoments: 'moments',
} as const;

type NameOf = (actor: AuthorSummary) => string;

function bundleTitle(
  family: NotificationFamily,
  items: NotificationItem[],
  t: ReturnType<typeof useTranslation>['t'],
  nameOf: NameOf,
): string {
  const count = items.length;
  if (family !== 'gesture')
    return t('m5s5.notifications.bundle.game', {
      game: t(`games.entries.${GAME_ENTRIES[family]}.title`),
      count,
    });
  const actor = items[0].actor;
  return actor
    ? t('m5s5.notifications.bundle.gesture', { name: nameOf(actor), count })
    : t('m5s5.notifications.bundle.gestureAnon', { count });
}

/** Opens what a notice is about; a notice without a place to go is only read. */
function NoticeTarget({
  item,
  className,
  onRead,
  onOpen,
  children,
}: {
  item: NotificationItem;
  className: string;
  onRead: (item: NotificationItem) => void;
  onOpen: (event: MouseEvent, path: string) => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const path = notificationPath(item);
  if (path)
    return (
      <Link
        className={className}
        to={path}
        onClick={(event) => {
          onRead(item);
          onOpen(event, path);
        }}
      >
        {children}
      </Link>
    );
  // A reply is text to read and select, so it never becomes one button.
  if (item.readAt || item.kind === 'SUPPORT_REPLY')
    return <div className={className}>{children}</div>;
  return (
    <button type="button" className={className} onClick={() => onRead(item)}>
      {children}
      <span className="sr-only">{t('m5s5.notifications.markRead')}</span>
    </button>
  );
}

/**
 * One notice for the reader, in the look of every other news line: the kind
 * tile with the person on its corner, the line, the time. An unread notice
 * carries the unread dot.
 */
function NoticeRow({
  entry,
  presentation,
  nameOf,
  onRead,
  onOpen,
  onMenu,
  menuOpen,
}: {
  entry: NotificationEntry;
  presentation: ActivityPresentation;
  nameOf: NameOf;
  onRead: (item: NotificationItem) => void;
  onOpen: (event: MouseEvent, path: string) => void;
  onMenu: (trigger: HTMLElement) => void;
  menuOpen: boolean;
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();
  const { family, items } = entry;
  const [item] = items;
  const unread = items.some(({ readAt }) => !readAt);
  const { currentAccountId } = presentation;
  const title = family
    ? bundleTitle(family, items, t, nameOf)
    : getNotificationItemTitle(item, t, currentAccountId, nameOf);

  const body = (
    <>
      <ActivityTile
        icon={notificationIcon(item)}
        actor={item.actor}
        {...presentation}
      />
      <span className="activity-copy">
        <span className="activity-title">
          {/* Own element, so the title stays one text apart from its unread mark. */}
          <span>{title}</span>
          {unread ? (
            <>
              <span className="news-unread-dot" aria-hidden="true" />
              <span className="sr-only">{`, ${t('m5s5.news.unread')}`}</span>
            </>
          ) : null}
        </span>
        {item.kind === 'SUPPORT_REPLY' &&
        item.targetType === 'SUPPORT_REPORT' &&
        item.targetId ? (
          <SupportReplyNotice reportId={item.targetId} />
        ) : null}
        <span className="activity-meta">
          <time dateTime={item.createdAt.toISOString()}>
            {formatRelativeTime(item.createdAt, t)}
          </time>
        </span>
      </span>
    </>
  );

  return (
    <li className="activity-row" data-unread={unread || undefined}>
      <div className="news-notice-line">
        {family ? (
          <button
            type="button"
            className="activity-open"
            aria-expanded={expanded}
            aria-controls={detailsId}
            onClick={() => {
              setExpanded(!expanded);
              for (const one of items) onRead(one);
            }}
          >
            {body}
            <span className="activity-chevron" aria-hidden="true">
              <EimirIcon name="chevron-right" />
            </span>
          </button>
        ) : (
          <NoticeTarget
            item={item}
            className="activity-open"
            onRead={onRead}
            onOpen={onOpen}
          >
            {body}
          </NoticeTarget>
        )}
        <ListEntryIconButton
          icon="more"
          className="news-notice-more"
          label={t('m5s5.notifications.rowMenu', { title })}
          aria-haspopup="dialog"
          aria-expanded={menuOpen}
          onClick={(event) => onMenu(event.currentTarget)}
        />
      </div>
      {family ? (
        <ul id={detailsId} className="activity-details" hidden={!expanded}>
          {items.map((one) => (
            <li key={one.id}>
              <NoticeTarget
                item={one}
                className="activity-detail"
                onRead={onRead}
                onOpen={onOpen}
              >
                <span>
                  {getNotificationItemTitle(one, t, currentAccountId, nameOf)}
                </span>
                <time dateTime={one.createdAt.toISOString()}>
                  {format(one.createdAt, { timeStyle: 'short' })}
                </time>
              </NoticeTarget>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/**
 * Neues: one place for what is new. "For you" holds the unread notices that
 * wait for the reader and is left out while nothing waits; below it stands
 * the couple's trace of both partners. Wir's "new for you" leads here.
 */
export function NewsProductPage({
  apis,
  spaceId,
  profilesApi,
  mediaApis,
  currentAccountId,
}: ActivityPresentation & { apis: M4ProductApis }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { captureOrigin } = useTaskOrigin();
  const { relationshipLabel } = usePartnerNickname();
  const nameOf: NameOf = (actor) =>
    relationshipLabel(
      actor.id,
      actor.displayName,
      t('couplePresencePartnerFallback'),
    );
  const presentation = { spaceId, profilesApi, mediaApis, currentAccountId };
  const forYouHeadingId = useId();
  const recentHeadingId = useId();
  const queryClient = useQueryClient();
  const listKey = notificationsListQueryKey(spaceId);
  const unreadKey = notificationUnreadCountQueryKey(spaceId);

  const notificationsQuery = useInfiniteQuery({
    queryKey: listKey,
    queryFn: ({ pageParam }) =>
      apiCall(() =>
        apis.notifications.getNotifications({
          spaceId,
          cursor: pageParam,
          limit: PAGE_SIZE,
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: opaqueNextCursor,
    retry: false,
  });
  const unreadQuery = useQuery({
    queryKey: unreadKey,
    queryFn: () =>
      apiCall(() => apis.notifications.getNotificationUnreadCount({ spaceId })),
    retry: false,
  });

  type MarkReadSubmission = {
    attempt: NotificationReadAttempt;
    send: () => Promise<unknown>;
  };
  const markOne = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async ({ attempt, send }: MarkReadSubmission) => {
      try {
        await attempt.perform(send);
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    onError: (_error, { attempt }) => attempt.rollback(),
    onSettled: (_result, _error, { attempt }) => {
      void attempt.refresh();
    },
  });
  function markNotificationRead(notificationId: string) {
    const attempt = beginNotificationRead(queryClient, spaceId, notificationId);
    if (!attempt) return;
    const api = apis.notifications;
    markOne.mutate({
      attempt,
      send: () => api.markNotificationRead({ notificationId, spaceId }),
    });
  }
  type MarkAllSubmission = {
    spaceId: string;
    isCurrentUnread: () => boolean;
    isCurrentList: () => boolean;
    send: () => Promise<unknown>;
  };
  // Bulk read is intentionally server-confirmed, unlike reversible single-row
  // optimism. A pending bulk intent survives route remounts in the same Space.
  const markAllKey = [
    'notification-mark-all',
    currentAccountId ?? null,
    spaceId,
  ] as const;
  const isMarkAllPending =
    useIsMutating({ mutationKey: markAllKey, exact: true }) > 0;
  const markAll = useMutation({
    mutationKey: markAllKey,
    networkMode: 'always',
    retry: false,
    mutationFn: ({ isCurrentUnread, send }: MarkAllSubmission) => {
      if (!isCurrentUnread()) throw new ClientProblemError('permission');
      assertOnlineWrite();
      return apiCall(send);
    },
    onSuccess: async (_result, submission) => {
      if (!submission.isCurrentUnread()) return;
      const refreshes = [
        queryClient.invalidateQueries({
          queryKey: notificationUnreadCountQueryKey(submission.spaceId),
          exact: true,
        }),
      ];
      if (submission.isCurrentList())
        refreshes.push(
          queryClient.invalidateQueries({
            queryKey: notificationsListQueryKey(submission.spaceId),
            exact: true,
          }),
        );
      // Reading everything also empties the Wir reel (#2345).
      refreshes.push(
        queryClient.invalidateQueries({
          queryKey: wirNoticesQueryKey(submission.spaceId),
          exact: true,
        }),
      );
      await Promise.all(refreshes);
    },
  });
  function markAllNotificationsRead() {
    if (queryClient.isMutating({ mutationKey: markAllKey, exact: true }) > 0)
      return;
    const isCurrentUnread = captureAuthorizedQuery(queryClient, unreadKey);
    if (!isCurrentUnread()) return;
    const current = queryClient.getQueryData<{ unreadCount: number }>(
      unreadKey,
    );
    if (!current || current.unreadCount < 1) return;
    const api = apis.notifications;
    const requestedSpaceId = spaceId;
    markAll.mutate({
      spaceId: requestedSpaceId,
      isCurrentUnread,
      isCurrentList: captureAuthorizedQuery(queryClient, listKey),
      send: () => api.markAllNotificationsRead({ spaceId: requestedSpaceId }),
    });
  }

  const dismiss = useDismissNotifications(apis.notifications, spaceId);
  /** 'page', or the key of the row whose menu is open. */
  const [menu, setMenu] = useState<string | null>(null);
  const menuSheet = useRef<ShortTaskSheetHandle>(null);
  const pageTrigger = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef<HTMLElement | null>(null);

  const items =
    notificationsQuery.data?.pages.flatMap((page) => page.items) ?? [];
  const entries = groupNotifications(items).flatMap((group) => group.entries);
  // A notice read during this visit keeps its place until the page is left,
  // so a row never disappears under the finger.
  const held = useRef(new Set<string>());
  for (const entry of entries)
    if (entry.items.some(({ readAt }) => !readAt)) held.current.add(entry.key);
  const forYou = entries.filter(({ key }) => held.current.has(key));
  const shownAbove = new Set(
    forYou.flatMap((entry) => entry.items.map((item) => item.sourceEventId)),
  );
  const chosen = forYou.find(({ key }) => key === menu);
  const unreadCount = unreadQuery.data?.unreadCount ?? 0;
  const hasUnread = unreadCount > 0;
  const shownUnread = items.filter(({ readAt }) => !readAt).length;

  const readItem = (item: NotificationItem) => {
    if (!item.readAt) markNotificationRead(item.id);
  };
  function openPath(event: MouseEvent, path: string) {
    if (!isPlainPrimaryClick(event)) return;
    const taskOriginKey = captureOrigin();
    if (!taskOriginKey) return;
    event.preventDefault();
    void navigate(path, { state: { taskOriginKey } });
  }
  function openSettings(path: string) {
    leaveItemMenu(
      menuSheet,
      () => {
        // Back in the settings returns here, not to the settings overview.
        const taskOriginKey = captureOrigin();
        void navigate(
          path,
          taskOriginKey ? { state: { taskOriginKey } } : undefined,
        );
      },
      () => setMenu(null),
    );
  }

  return (
    <div className="page news-page">
      <PageHeader
        title={t('m5s5.news.title')}
        titleAction={
          <ItemMenuTrigger
            label={t('m5s5.news.menu')}
            open={menu === 'page'}
            triggerRef={pageTrigger}
            onOpen={() => {
              restoreFocus.current = pageTrigger.current;
              setMenu('page');
            }}
          />
        }
      />
      <ItemMenuSheet
        open={menu === 'page' || Boolean(chosen)}
        title={
          chosen
            ? chosen.family
              ? bundleTitle(chosen.family, chosen.items, t, nameOf)
              : getNotificationItemTitle(
                  chosen.items[0],
                  t,
                  currentAccountId,
                  nameOf,
                )
            : t('m5s5.news.title')
        }
        sheetRef={menuSheet}
        restoreFocusRef={restoreFocus}
        onClose={() => setMenu(null)}
      >
        {chosen ? (
          <>
            {chosen.items.some(({ readAt }) => !readAt) ? (
              <ItemMenuOption
                icon="check"
                title={t('m5s5.notifications.markRead')}
                onClick={() => {
                  setMenu(null);
                  chosen.items.forEach(readItem);
                }}
              />
            ) : null}
            <ItemMenuOption
              icon="benachrichtigungen"
              title={t('m5s5.notifications.muteKind')}
              hint={t('m5s5.notifications.muteKindHint')}
              onClick={() =>
                openSettings(notificationTopicPath(chosen.items[0].kind))
              }
            />
            <ItemMenuOption
              icon="trash"
              title={t('m5s5.notifications.remove')}
              hint={t('m5s5.notifications.removeHint')}
              disabled={dismiss.isPending}
              onClick={() => {
                setMenu(null);
                dismiss.mutate(chosen.items.map(({ id }) => id));
              }}
            />
          </>
        ) : (
          <>
            {hasUnread || isMarkAllPending ? (
              <ItemMenuOption
                icon="check"
                title={t(
                  isMarkAllPending
                    ? 'm5s5.notifications.markingAllRead'
                    : 'm5s5.notifications.markAllRead',
                )}
                disabled={isMarkAllPending}
                onClick={() => {
                  setMenu(null);
                  markAllNotificationsRead();
                }}
              />
            ) : null}
            <ItemMenuOption
              icon="einstellungen"
              title={t('m5s5.notifications.settings')}
              onClick={() =>
                openSettings(SETTINGS_CATEGORY_ROUTES.notifications)
              }
            />
          </>
        )}
      </ItemMenuSheet>

      {notificationsQuery.error ? (
        <ProblemState
          error={notificationsQuery.error}
          onRetry={() => void notificationsQuery.refetch()}
        />
      ) : null}
      {unreadQuery.error ? (
        <ProblemState
          error={unreadQuery.error}
          onRetry={() => void unreadQuery.refetch()}
        />
      ) : null}
      {markOne.error && markOne.variables?.attempt.isCurrentList() ? (
        <ProblemState error={markOne.error} />
      ) : null}
      {markAll.error &&
      markAll.variables?.isCurrentUnread() &&
      markAll.variables.spaceId === spaceId ? (
        <ProblemState error={markAll.error} />
      ) : null}

      {/* Until "for you" has its first answer the page shows one loading
          state: the trace below would otherwise appear first and be pushed
          down by "for you", and some of its rows would vanish again once
          they are known to stand above (layout shift). */}
      {notificationsQuery.isPending ? (
        <UiState kind="loading" title={t('states.loading.title')} />
      ) : (
        <>
          {forYou.length > 0 ? (
            <section className="news-section" aria-labelledby={forYouHeadingId}>
              <h2 id={forYouHeadingId} className="news-section-title">
                {t('m5s5.news.forYou')}
              </h2>
              <ul className="activity-rows">
                {forYou.map((entry) => (
                  <NoticeRow
                    key={entry.key}
                    entry={entry}
                    presentation={presentation}
                    nameOf={nameOf}
                    onRead={readItem}
                    onOpen={openPath}
                    menuOpen={menu === entry.key}
                    onMenu={(trigger) => {
                      restoreFocus.current = trigger;
                      setMenu(entry.key);
                    }}
                  />
                ))}
              </ul>
            </section>
          ) : null}
          {/* Unread notices beyond the first page still belong to "for you". */}
          {notificationsQuery.hasNextPage && shownUnread < unreadCount ? (
            <AutoLoadMore
              query={notificationsQuery}
              className="secondary"
              blocked={notificationsQuery.isFetchingNextPage}
            >
              {notificationsQuery.isFetchingNextPage
                ? t('m5s5.notifications.loadingMore')
                : t('m5s5.news.loadMoreForYou')}
            </AutoLoadMore>
          ) : null}

          <ActivityLogSection
            apis={apis}
            headingId={recentHeadingId}
            shownAbove={shownAbove}
            {...presentation}
          />
          <p className="news-retention">{t('m5s5.news.retention')}</p>
        </>
      )}
    </div>
  );
}
