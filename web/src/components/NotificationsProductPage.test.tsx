// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NotificationsApi } from '../api/generated/apis/NotificationsApi';
import type { M4ProductApis } from '../client/m4Product';
import { SNACKBAR_EVENT, type SnackbarEventDetail } from '../client/snackbar';
import { TaskOriginProvider, useTaskOrigin } from '../client/taskOrigin';
import { i18n } from '../i18n';
import { NotificationsProductPage } from './NotificationsProductPage';

// jsdom has no modal dialog; the menus only need it to open and close.
HTMLDialogElement.prototype.showModal = function showModal() {
  this.open = true;
};
HTMLDialogElement.prototype.close = function close() {
  this.open = false;
};

function LocationProbe({ observe }: { observe: (state: unknown) => void }) {
  const location = useLocation();
  observe(location.state);
  return <div data-testid="location-probe">{location.pathname}</div>;
}

function OriginProbe({
  observe,
}: {
  observe: (origin: ReturnType<typeof useTaskOrigin>) => void;
}) {
  observe(useTaskOrigin());
  return null;
}

const SPACE_ID = 'space-1';

function renderNotificationsPage(
  items: unknown[],
  unreadCount = 1,
  currentAccountId = 'user-self',
): string {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(['m5-s5', 'notifications', SPACE_ID], {
    pages: [
      {
        items,
        nextCursor: null,
      },
    ],
    pageParams: [null],
  });
  queryClient.setQueryData(['m5-s5', 'notification-unread-count', SPACE_ID], {
    unreadCount,
  });

  return renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <NotificationsProductPage
          apis={{ notifications: {} as NotificationsApi } as M4ProductApis}
          spaceId={SPACE_ID}
          currentAccountId={currentAccountId}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(cleanup);

describe('Notifications Product Experience', () => {
  it('renders interactive notification card for comment with target, chevron, and no separate open button', () => {
    const html = renderNotificationsPage([
      {
        id: 'notif-1',
        sourceEventId: 'evt-1',
        kind: 'COMMENT_CREATED',
        actorId: 'user-partner',
        actor: {
          id: 'user-partner',
          displayName: 'Alex',
          profileAttachmentId: null,
        },
        targetType: 'PLAN',
        targetId: 'plan-123',
        target: {
          targetType: 'PLAN',
          targetId: 'plan-123',
          title: 'Konzert im Herbst',
        },
        createdAt: new Date('2026-09-03T18:03:00Z'),
        readAt: null,
      },
    ]);

    expect(html).toContain('Alex');
    expect(html).toContain('Konzert im Herbst');
    expect(html).toContain('href="/plan/plans/plan-123"');
    expect(html).not.toContain('activity-card-chevron');
    expect(html).not.toContain('button-link secondary-link');
    expect(html).not.toContain('>Öffnen<');
  });

  it('renders warm thinking-of-you notification as static card without chevron or fake link', () => {
    const html = renderNotificationsPage([
      {
        id: 'notif-2',
        sourceEventId: 'evt-2',
        kind: 'THINKING_OF_YOU',
        actorId: 'user-partner',
        actor: {
          id: 'user-partner',
          displayName: 'Alex',
          profileAttachmentId: null,
        },
        targetType: null,
        targetId: null,
        target: null,
        createdAt: new Date('2026-09-03T19:00:00Z'),
        readAt: null,
      },
    ]);

    expect(html).toContain('Alex');
    expect(html).toContain('denkt an dich.');
    expect(html).not.toContain('activity-card-chevron');
    expect(html).not.toContain('<a class="notification-open"');
    expect(html).toContain('<button type="button" class="notification-open"');
    expect(html).toContain(i18n.t('m5s5.notifications.markRead'));
  });

  it('renders reminder due notification with target and link', () => {
    const html = renderNotificationsPage([
      {
        id: 'notif-3',
        sourceEventId: 'evt-3',
        kind: 'REMINDER_DUE',
        actorId: null,
        actor: null,
        targetType: 'PLAN',
        targetId: 'plan-456',
        target: {
          targetType: 'PLAN',
          targetId: 'plan-456',
          title: 'Zahnarzttermin',
        },
        createdAt: new Date('2026-09-03T08:00:00Z'),
        readAt: new Date('2026-09-03T08:05:00Z'),
      },
    ]);

    expect(html).toContain('Zahnarzttermin');
    expect(html).toContain('href="/plan/plans/plan-456"');
  });

  it('optimistically updates unread count and read state on card click without waiting for API', async () => {
    const markNotificationRead = vi.fn().mockReturnValue(new Promise(() => {})); // pending promise
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(['m5-s5', 'notifications', SPACE_ID], {
      pages: [
        {
          items: [
            {
              id: 'notif-opt-1',
              sourceEventId: 'evt-1',
              kind: 'COMMENT_CREATED',
              actorId: 'user-partner',
              actor: {
                id: 'user-partner',
                displayName: 'Alex',
                profileAttachmentId: null,
              },
              targetType: 'PLAN',
              targetId: 'plan-123',
              target: {
                targetType: 'PLAN',
                targetId: 'plan-123',
                title: 'Konzertkarte',
              },
              createdAt: new Date('2026-09-03T18:03:00Z'),
              readAt: null,
            },
          ],
          nextCursor: null,
        },
      ],
      pageParams: [null],
    });
    queryClient.setQueryData(['m5-s5', 'notification-unread-count', SPACE_ID], {
      unreadCount: 3,
    });

    let currentState: unknown = null;
    let originContract!: ReturnType<typeof useTaskOrigin>;

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/more/notifications']}>
          <TaskOriginProvider accountId="user-self" spaceId={SPACE_ID}>
            <LocationProbe
              observe={(value) => {
                currentState = value;
              }}
            />
            <OriginProbe
              observe={(origin) => {
                originContract = origin;
              }}
            />
            <Routes>
              <Route
                path="/more/notifications"
                element={
                  <NotificationsProductPage
                    apis={
                      {
                        notifications: {
                          markNotificationRead,
                        } as unknown as NotificationsApi,
                      } as M4ProductApis
                    }
                    spaceId={SPACE_ID}
                    currentAccountId="user-self"
                  />
                }
              />
              <Route
                path="/plan/plans/:planId"
                element={
                  <div data-testid="plan-detail-target">Plan Detail</div>
                }
              />
            </Routes>
          </TaskOriginProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByTestId('location-probe').textContent).toBe(
      '/more/notifications',
    );
    expect(screen.queryByTestId('plan-detail-target')).toBeNull();

    const link = screen.getByRole('link', { name: /Konzertkarte/i });
    fireEvent.click(link);

    // Navigates immediately to expected detail path while markNotificationRead is still pending
    expect(screen.getByTestId('location-probe').textContent).toBe(
      '/plan/plans/plan-123',
    );
    expect(screen.getByTestId('plan-detail-target').textContent).toBe(
      'Plan Detail',
    );
    const taskOriginKey = (currentState as { taskOriginKey?: unknown } | null)
      ?.taskOriginKey;
    expect(taskOriginKey).toMatch(/^task-/);
    expect(originContract.resolveOrigin(taskOriginKey)?.to).toBe(
      '/more/notifications',
    );

    // Unread count decremented immediately in cache without waiting for API resolution
    await waitFor(() => {
      const unreadData = queryClient.getQueryData<{ unreadCount: number }>([
        'm5-s5',
        'notification-unread-count',
        SPACE_ID,
      ]);
      expect(unreadData?.unreadCount).toBe(2);
    });

    // Item marked as read in cache immediately
    await waitFor(() => {
      const listData = queryClient.getQueryData<{
        pages: Array<{ items: Array<{ id: string; readAt: Date | null }> }>;
      }>(['m5-s5', 'notifications', SPACE_ID]);
      expect(listData?.pages[0].items[0].readAt).not.toBeNull();
    });

    // API was called in background
    expect(markNotificationRead).toHaveBeenCalledWith({
      notificationId: 'notif-opt-1',
      spaceId: SPACE_ID,
    });

    await act(async () => originContract.requestReturn(taskOriginKey));
    expect(screen.getByTestId('location-probe').textContent).toBe(
      '/more/notifications',
    );
  });

  it('does not present a loading unread count as a known zero', async () => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, staleTime: Number.POSITIVE_INFINITY },
      },
    });
    queryClient.setQueryData(['m5-s5', 'notifications', SPACE_ID], {
      pages: [{ items: [], nextCursor: null }],
      pageParams: [null],
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <NotificationsProductPage
            apis={
              {
                notifications: {
                  getNotificationUnreadCount: vi.fn(
                    () => new Promise(() => undefined),
                  ),
                },
              } as unknown as M4ProductApis
            }
            spaceId={SPACE_ID}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(
      await screen.findByText(i18n.t('m5s5.notifications.emptyTitle')),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', { name: i18n.t('m5s5.notifications.menu') }),
    );
    expect(
      screen.queryByRole('button', {
        name: i18n.t('m5s5.notifications.markAllRead'),
      }),
    ).toBeNull();
  });

  it('keeps an empty notification list distinct when the unread count fails', async () => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, staleTime: Number.POSITIVE_INFINITY },
      },
    });
    queryClient.setQueryData(['m5-s5', 'notifications', SPACE_ID], {
      pages: [{ items: [], nextCursor: null }],
      pageParams: [null],
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <NotificationsProductPage
            apis={
              {
                notifications: {
                  getNotificationUnreadCount: vi
                    .fn()
                    .mockRejectedValue(new Error('unread unavailable')),
                },
              } as unknown as M4ProductApis
            }
            spaceId={SPACE_ID}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(
      await screen.findByText(i18n.t('m5s5.notifications.emptyTitle')),
    ).toBeTruthy();
  });

  it('does not let one failed mark-read roll back a different notification marked read concurrently', async () => {
    function deferred<T>() {
      let resolve!: (value: T) => void;
      let reject!: (reason?: unknown) => void;
      const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    }

    const pendingA = deferred<void>();
    const pendingB = deferred<void>();
    const markNotificationRead = vi.fn(
      ({ notificationId }: { notificationId: string; spaceId: string }) =>
        notificationId === 'notif-a' ? pendingA.promise : pendingB.promise,
    );
    // Never resolves: keeps the onSettled-triggered refetch from masking the
    // intermediate cache state this test asserts on.
    const getNotifications = vi.fn(() => new Promise(() => undefined));
    const getNotificationUnreadCount = vi.fn(
      () => new Promise(() => undefined),
    );

    function notification(id: string) {
      return {
        id,
        sourceEventId: `evt-${id}`,
        kind: 'THINKING_OF_YOU',
        actorId: 'user-partner',
        actor: null,
        targetType: null,
        targetId: null,
        target: null,
        // Two gestures of one day would be one bundle.
        createdAt: new Date(
          id === 'notif-a' ? '2026-09-03T12:03:00Z' : '2026-09-01T12:03:00Z',
        ),
        readAt: null,
      };
    }

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const listKey = ['m5-s5', 'notifications', SPACE_ID];
    const unreadKey = ['m5-s5', 'notification-unread-count', SPACE_ID];
    queryClient.setQueryData(listKey, {
      pages: [
        {
          items: [notification('notif-a'), notification('notif-b')],
          nextCursor: null,
        },
      ],
      pageParams: [null],
    });
    queryClient.setQueryData(unreadKey, { unreadCount: 2 });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <NotificationsProductPage
            apis={
              {
                notifications: {
                  markNotificationRead,
                  getNotifications,
                  getNotificationUnreadCount,
                },
              } as unknown as M4ProductApis
            }
            spaceId={SPACE_ID}
            currentAccountId="user-self"
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const markReadButtons = screen.getAllByRole('button', {
      name: new RegExp(`${i18n.t('m5s5.notifications.markRead')}$`),
    });
    expect(markReadButtons).toHaveLength(2);

    fireEvent.click(markReadButtons[0]);
    fireEvent.click(markReadButtons[1]);

    await waitFor(() => {
      const unreadData = queryClient.getQueryData<{ unreadCount: number }>(
        unreadKey,
      );
      expect(unreadData?.unreadCount).toBe(0);
    });

    pendingA.reject(new Error('network error marking notif-a as read'));

    await waitFor(() => {
      const unreadData = queryClient.getQueryData<{ unreadCount: number }>(
        unreadKey,
      );
      // notif-a's failure must only undo notif-a's own optimistic delta
      // (unreadCount 0 -> 1), not restore a stale whole-cache snapshot that
      // would also un-read notif-b.
      expect(unreadData?.unreadCount).toBe(1);
    });

    const listData = queryClient.getQueryData<{
      pages: Array<{ items: Array<{ id: string; readAt: Date | null }> }>;
    }>(listKey);
    const itemsById = new Map(
      listData?.pages[0].items.map((item) => [item.id, item]) ?? [],
    );
    expect(itemsById.get('notif-a')?.readAt).toBeNull();
    expect(itemsById.get('notif-b')?.readAt).not.toBeNull();

    pendingB.resolve();
  });
});

describe('Removing notifications', () => {
  const at = (minutes: number) => new Date(Date.now() - minutes * 60_000);
  function gesture(id: string, minutes: number, readAt: Date | null = null) {
    return {
      id,
      sourceEventId: `evt-${id}`,
      kind: 'THINKING_OF_YOU',
      actorId: 'user-partner',
      actor: { id: 'user-partner', displayName: 'Alex' },
      targetType: null,
      targetId: null,
      target: null,
      createdAt: at(minutes),
      readAt,
    };
  }

  function setup(items: unknown[], dismissResult?: Promise<unknown>) {
    const never = () => new Promise(() => undefined);
    const dismissedAt = new Date('2026-11-29T10:00:00.123Z');
    const api = {
      dismissNotifications: vi.fn(
        () =>
          dismissResult ??
          Promise.resolve({ dismissedAt, updated: items.length }),
      ),
      restoreNotifications: vi.fn().mockResolvedValue({ updated: 1 }),
      markNotificationRead: vi.fn(never),
      getNotifications: vi.fn(never),
      getNotificationUnreadCount: vi.fn(never),
    };
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, staleTime: Number.POSITIVE_INFINITY },
      },
    });
    const listKey = ['m5-s5', 'notifications', SPACE_ID];
    queryClient.setQueryData(listKey, {
      pages: [{ items, nextCursor: null }],
      pageParams: [null],
    });
    queryClient.setQueryData(['m5-s5', 'notification-unread-count', SPACE_ID], {
      unreadCount: 1,
    });
    const posted: SnackbarEventDetail[] = [];
    window.addEventListener(SNACKBAR_EVENT, (event) => {
      posted.push((event as CustomEvent<SnackbarEventDetail>).detail);
    });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <NotificationsProductPage
            apis={{ notifications: api } as unknown as M4ProductApis}
            spaceId={SPACE_ID}
            currentAccountId="user-self"
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const choose = (menu: RegExp | string, option: string) => {
      fireEvent.click(screen.getByRole('button', { name: menu }));
      fireEvent.click(
        screen.getByRole('button', { name: new RegExp(`^${option}`) }),
      );
    };
    const rows = () => document.querySelectorAll('.notification-row').length;
    return { api, queryClient, listKey, posted, dismissedAt, choose, rows };
  }

  const ROW_MENU = new RegExp(
    `^${i18n.t('m5s5.notifications.rowMenu', { title: '' })}`,
  );

  it('removes a whole bundle and offers Undo by the moment of removal', async () => {
    const h = setup([gesture('a', 0), gesture('b', 0)]);
    h.choose(ROW_MENU, i18n.t('m5s5.notifications.remove'));
    await waitFor(() => expect(h.posted).toHaveLength(1));
    expect(h.api.dismissNotifications).toHaveBeenCalledWith({
      spaceId: SPACE_ID,
      notificationsDismiss: { notificationIds: ['a', 'b'] },
    });
    expect(
      await screen.findByText(i18n.t('m5s5.notifications.emptyTitle')),
    ).toBeTruthy();
    h.posted[0].action?.run();
    await waitFor(() =>
      expect(h.api.restoreNotifications).toHaveBeenCalledWith({
        spaceId: SPACE_ID,
        notificationsRestore: { dismissedAt: h.dismissedAt },
      }),
    );
  });

  it('removes every read one and keeps the unread', async () => {
    const h = setup([gesture('a', 0), gesture('b', 60 * 24 * 10, at(1))]);
    h.choose(
      i18n.t('m5s5.notifications.menu'),
      i18n.t('m5s5.notifications.removeRead'),
    );
    await waitFor(() => expect(h.posted).toHaveLength(1));
    expect(h.api.dismissNotifications).toHaveBeenCalledWith({
      spaceId: SPACE_ID,
      notificationsDismiss: { notificationIds: null },
    });
    await waitFor(() => expect(h.rows()).toBe(1));
  });

  it('keeps the rows and says so when removing fails', async () => {
    const failure = Promise.reject(new Error('unreachable'));
    failure.catch(() => undefined);
    const h = setup([gesture('a', 0)], failure);
    h.choose(ROW_MENU, i18n.t('m5s5.notifications.remove'));
    await waitFor(() =>
      expect(h.posted[0]?.messageKey).toBe('m5s5.notifications.removeFailed'),
    );
    expect(h.rows()).toBe(1);
  });

  it('offers no Undo once another list owns the screen', async () => {
    const h = setup([gesture('a', 0)]);
    h.choose(ROW_MENU, i18n.t('m5s5.notifications.remove'));
    await waitFor(() => expect(h.posted).toHaveLength(1));
    h.queryClient.removeQueries({ queryKey: h.listKey, exact: true });
    h.posted[0].action?.run();
    expect(h.api.restoreNotifications).not.toHaveBeenCalled();
  });

  it('opens a bundle and reads all of it', async () => {
    const h = setup([gesture('a', 0), gesture('b', 0)]);
    const bundle = document.querySelector<HTMLButtonElement>(
      '.notification-row .notification-open',
    );
    if (!bundle) throw new Error('bundle missing');
    fireEvent.click(bundle);
    expect(bundle.getAttribute('aria-expanded')).toBe('true');
    await waitFor(() =>
      expect(h.api.markNotificationRead).toHaveBeenCalledTimes(2),
    );
  });
});
