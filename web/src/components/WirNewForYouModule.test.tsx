// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotificationsApi } from '../api/generated/apis/NotificationsApi';
import type { DashboardItem } from '../api/generated/models/DashboardItem';
import type { WirNotice } from '../api/generated/models/WirNotice';
import { notificationUnreadCountQueryKey } from '../client/notificationQueries';
import { MORE_NOTIFICATIONS_ROUTE } from '../client/routes';
import { useWirNotices } from '../client/wirNotices';
import { i18n, resolvedLocale } from '../i18n';
import type { MomentImageLoader } from './WirMomentGallery';
import { WirNewForYouModule } from './WirNewForYouModule';

// The reel style comes from the personal appearance (#2345); `null` is circles.
const reelStyle = vi.hoisted(() => ({
  value: null as null | {
    style: 'circles' | 'tiles' | 'chips';
    pending: boolean;
  },
}));
vi.mock('../client/wirReelStyleContext', () => ({
  useWirReelStyleId: () => reelStyle.value,
}));

const SPACE = 'space';
const ME = 'me';
const PARTNER = 'partner';
const CREATED = new Date('2026-11-27T08:00:00Z');

function notice(
  overrides: Partial<WirNotice> & Pick<WirNotice, 'id' | 'kind'>,
): WirNotice {
  return {
    sourceEventId: `event-${overrides.id}`,
    actorId: PARTNER,
    targetType: null,
    targetId: null,
    createdAt: CREATED,
    readAt: null,
    ...overrides,
  } as WirNotice;
}

/** The reel as the Wir page mounts it, with the notices the page reads. */
function Reel({
  notificationsApi,
  upcoming,
  visible,
  loadMemoryImage,
}: {
  notificationsApi: Pick<
    NotificationsApi,
    'getWirNotices' | 'markNotificationRead' | 'getNotificationUnreadCount'
  >;
  upcoming: DashboardItem[];
  visible: boolean;
  loadMemoryImage?: MomentImageLoader;
}) {
  const { notices } = useWirNotices({
    api: notificationsApi,
    spaceId: SPACE,
    visible,
  });
  return (
    <WirNewForYouModule
      notificationsApi={notificationsApi}
      accountId={ME}
      spaceId={SPACE}
      notices={notices}
      upcoming={upcoming}
      viewerLocalDate={new Date('2026-11-27T00:00:00Z')}
      visible={visible}
      loadMemoryImage={loadMemoryImage}
    />
  );
}

function renderModule({
  items = [],
  upcoming = [],
  visible = true,
  loadMemoryImage,
}: {
  items?: WirNotice[];
  upcoming?: DashboardItem[];
  visible?: boolean;
  loadMemoryImage?: MomentImageLoader;
} = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  // The server forgets a notice once it is read, like the real read.
  const read = new Set<string>();
  const getWirNotices = vi.fn(async () => ({
    items: items.filter((item) => !read.has(item.id)),
  }));
  const markNotificationRead = vi.fn(
    async ({ notificationId }: { notificationId: string }) => {
      read.add(notificationId);
      return {};
    },
  );
  const getNotificationUnreadCount = vi.fn(async () => ({
    unreadCount: items.filter((item) => !read.has(item.id)).length,
  }));
  const api = {
    getWirNotices,
    markNotificationRead,
    getNotificationUnreadCount,
  } as unknown as Pick<
    NotificationsApi,
    'getWirNotices' | 'markNotificationRead' | 'getNotificationUnreadCount'
  >;
  const result = render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Reel
          notificationsApi={api}
          upcoming={upcoming}
          visible={visible}
          loadMemoryImage={loadMemoryImage}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return {
    ...result,
    client,
    getWirNotices,
    markNotificationRead,
    getNotificationUnreadCount,
  };
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  reelStyle.value = null;
});

describe('WirNewForYouModule (#2345 B)', () => {
  it('renders nothing and reads nothing while hidden in Settings', async () => {
    const { container, getWirNotices } = renderModule({ visible: false });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(getWirNotices).not.toHaveBeenCalled();
    expect(container.innerHTML).toBe('');
  });

  it('stays away and asks for no tiles while nothing is unread or planned today', async () => {
    const { container, getWirNotices, getNotificationUnreadCount } =
      renderModule();
    await waitFor(() =>
      expect(getNotificationUnreadCount).toHaveBeenCalledTimes(1),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(getWirNotices).not.toHaveBeenCalled();
    expect(container.innerHTML).toBe('');
  });

  it("keeps a timed plan's time in its circle, at full size", async () => {
    renderModule({
      upcoming: [
        {
          type: 'PLAN',
          id: 'plan-2',
          titleOrText: 'Cooking class',
          occurredOn: null,
          scheduledOn: new Date('2026-11-27T00:00:00Z'),
          scheduledAt: new Date('2026-11-27T18:30:00Z'),
          createdAt: null,
        } as DashboardItem,
      ],
      items: [],
    });
    const tile = (await screen.findByText('Cooking class')).closest('li');
    const face = tile?.querySelector('.wir-notice-face');
    expect(face?.querySelector('.wir-notice-face-time')).not.toBeNull();
    expect(face?.querySelector('.eimir-icon-kalender')).toBeNull();
  });

  it('puts today first, then the newest notice, as a swipeable Wir track', async () => {
    renderModule({
      upcoming: [
        {
          type: 'PLAN',
          id: 'plan-1',
          titleOrText: 'Dinner with Lena',
          occurredOn: null,
          scheduledOn: new Date('2026-11-27T00:00:00Z'),
          scheduledAt: null,
          createdAt: null,
        } as DashboardItem,
      ],
      items: [
        notice({
          id: 'n-list',
          kind: 'COLLECTION_SENT',
          targetType: 'COLLECTION',
          targetId: 'list-1',
          target: {
            targetType: 'COLLECTION',
            targetId: 'list-1',
            title: 'Groceries',
          },
          preview: { items: ['Strawberries', 'Baguette'], moreItems: 5 },
        }),
      ],
    });
    await screen.findByText('Groceries');
    const section = await screen.findByRole('region', {
      name: i18n.t('wirNotices.title'),
    });
    const tiles = [...section.querySelectorAll('li')];
    // The heading and the reel enter as one module, like every Wir section.
    expect(section.hasAttribute('data-wir-reveal')).toBe(true);
    expect(section.querySelector('ul')?.className).toContain('wir-lists-row');
    expect(tiles[0].textContent).toContain('Dinner with Lena');
    expect(tiles[0].textContent).toContain(i18n.t('wirNotices.lines.allDay'));
    // An all-day plan has no time to show: its circle shows the calendar.
    expect(
      tiles[0].querySelector('.wir-notice-face .eimir-icon-kalender'),
    ).not.toBeNull();
    expect(tiles[1].textContent).toContain('Groceries');
    // The circle holds no shrunken text: the list icon stands for its entries,
    // and the link still reads how many are open.
    const listFace = tiles[1].querySelector('.wir-notice-face');
    expect(listFace?.textContent).toBe('');
    expect(listFace?.querySelector('.eimir-icon-checklist')).not.toBeNull();
    expect(tiles[1].textContent).toContain(
      i18n.t('wirNotices.lines.moreItems', { count: 6 }),
    );
    // No "see all" circle: the reel itself scrolls through everything new.
    for (const tile of tiles)
      expect(tile.querySelector('a')?.getAttribute('href')).not.toBe(
        MORE_NOTIFICATIONS_ROUTE,
      );
    // Lines never name the partner.
    expect(section.textContent).not.toContain('{{name}}');
  });

  it('folds comments and reactions into one tile and reads all of them when opened', async () => {
    const { client, markNotificationRead } = renderModule({
      items: [
        notice({
          id: 'n-comment',
          kind: 'COMMENT_CREATED',
          targetType: 'MEMORY',
          targetId: 'memory-1',
          target: {
            targetType: 'MEMORY',
            targetId: 'memory-1',
            title: 'Sunday by the sea',
          },
          preview: {
            text: 'I want to go back there.',
            items: [],
            moreItems: 0,
          },
        }),
        notice({
          id: 'n-reaction',
          kind: 'PHOTO_REACTION',
          targetType: 'MEMORY',
          targetId: 'memory-2',
          preview: { reaction: 'LOVE', items: [], moreItems: 0 },
        }),
      ],
    });
    client.setQueryData(notificationUnreadCountQueryKey(SPACE), {
      unreadCount: 2,
    });
    const title = await screen.findByText('Sunday by the sea');
    const tile = title.closest('a');
    // Without a cover the circle shows the bubble; the link reads the words.
    const face = tile?.querySelector('.wir-notice-face');
    expect(face?.textContent).toBe('');
    expect(face?.querySelector('.eimir-icon-comment')).not.toBeNull();
    expect(tile?.textContent).toContain('I want to go back there.');
    expect(tile?.textContent).toContain(
      i18n.t('wirNotices.lines.more', { count: 1 }),
    );
    if (!tile) throw new Error('missing tile');
    fireEvent.click(tile);

    await waitFor(() => expect(markNotificationRead).toHaveBeenCalledTimes(2));
    expect(markNotificationRead).toHaveBeenCalledWith({
      spaceId: SPACE,
      notificationId: 'n-comment',
    });
    expect(markNotificationRead).toHaveBeenCalledWith({
      spaceId: SPACE,
      notificationId: 'n-reaction',
    });
    await waitFor(() =>
      expect(screen.queryByText('Sunday by the sea')).toBeNull(),
    );
  });

  it("fills a comment's circle with its Moment's cover and a bubble badge", async () => {
    const loadMemoryImage = vi.fn(async () => ({
      blob: new Blob(['cover'], { type: 'image/jpeg' }),
    }));
    renderModule({
      loadMemoryImage: loadMemoryImage as unknown as MomentImageLoader,
      items: [
        notice({
          id: 'n-comment',
          kind: 'COMMENT_CREATED',
          targetType: 'MEMORY',
          targetId: 'memory-1',
          target: {
            targetType: 'MEMORY',
            targetId: 'memory-1',
            title: 'Sunday by the sea',
          },
          preview: {
            text: 'I want to go back there.',
            coverAttachmentId: 'cover-1',
            coverHasThumbnail: true,
            items: [],
            moreItems: 0,
          },
        }),
      ],
    });
    const tile = (await screen.findByText('Sunday by the sea')).closest('a');
    await waitFor(() =>
      expect(loadMemoryImage).toHaveBeenCalledWith(
        'memory-1',
        'cover-1',
        expect.anything(),
        'thumbnail',
      ),
    );
    const frame = tile?.querySelector('.wir-notice-face-frame');
    expect(frame?.getAttribute('aria-hidden')).toBe('true');
    expect(frame?.querySelector('.wir-notice-face-photo')).not.toBeNull();
    expect(
      frame?.querySelector('.wir-notice-badge .eimir-icon-comment'),
    ).not.toBeNull();
    expect(frame?.textContent).not.toContain('I want to go back there.');
    expect(tile?.textContent).toContain('I want to go back there.');
  });

  it("shows a shared note's icon instead of its opening in the circle", async () => {
    renderModule({
      items: [
        notice({
          id: 'n-note',
          kind: 'SHARED_NOTE_CREATED',
          targetType: 'SHARED_NOTE',
          targetId: 'note-1',
          target: {
            targetType: 'SHARED_NOTE',
            targetId: 'note-1',
            title: 'Packing',
          },
          preview: { text: 'Bring the blue towel', items: [], moreItems: 0 },
        }),
      ],
    });
    const tile = (await screen.findByText('Packing')).closest('a');
    const face = tile?.querySelector('.wir-notice-face');
    expect(face?.textContent).toBe('');
    expect(face?.querySelector('.eimir-icon-notes')).not.toBeNull();
    expect(tile?.textContent).toContain('Bring the blue towel');
  });

  it('lets a card arrive once per device and never again on return', async () => {
    const items = [notice({ id: 'n-heart', kind: 'HEART_HUNT_FOUND' })];
    const first = renderModule({ items });
    const heart = await screen.findByText(i18n.t('wirNotices.titles.heart'));
    expect(heart.closest('li')?.className).toContain('wir-card-arrive');
    first.unmount();

    renderModule({ items });
    const again = await screen.findByText(i18n.t('wirNotices.titles.heart'));
    expect(again.closest('li')?.className).not.toContain('wir-card-arrive');
  });

  it('shows larger tiles with up to three list entries in the tiles style (#2345)', async () => {
    reelStyle.value = { style: 'tiles', pending: false };
    const { markNotificationRead } = renderModule({
      items: [
        notice({
          id: 'n-list',
          kind: 'COLLECTION_SENT',
          targetType: 'COLLECTION',
          targetId: 'list-1',
          target: {
            targetType: 'COLLECTION',
            targetId: 'list-1',
            title: 'Groceries',
          },
          preview: { items: ['Strawberries', 'Baguette'], moreItems: 5 },
        }),
        notice({
          id: 'n-date',
          kind: 'WISH_DATE_PROPOSED',
          targetType: 'WISH',
          targetId: 'wish-1',
          target: { targetType: 'WISH', targetId: 'wish-1', title: 'Picnic' },
          appointmentStart: new Date('2026-11-29T10:00:00Z'),
        }),
      ],
    });
    const section = await screen.findByRole('region', {
      name: i18n.t('wirNotices.title'),
    });
    await screen.findByText('Groceries');
    expect(section.querySelector('ul')?.className).toContain('wir-reel-tiles');
    const list = screen.getByText('Groceries').closest('a');
    expect(list?.className).toContain('wir-ntile');
    expect(list?.textContent).toContain('Strawberries');
    expect(list?.textContent).toContain('Baguette');
    expect(list?.textContent).toContain(
      i18n.t('wirNotices.lines.moreItems', { count: 5 }),
    );
    const date = screen.getByText('Picnic').closest('a');
    expect(date?.textContent).toContain(
      new Intl.DateTimeFormat(resolvedLocale(), { day: 'numeric' }).format(
        new Date('2026-11-29T10:00:00Z'),
      ),
    );
    if (!list) throw new Error('missing tile');
    fireEvent.click(list);
    await waitFor(() =>
      expect(markNotificationRead).toHaveBeenCalledWith({
        spaceId: SPACE,
        notificationId: 'n-list',
      }),
    );
  });

  it('renders nothing while the reel style is not known yet', async () => {
    reelStyle.value = { style: 'circles', pending: true };
    const { container, getWirNotices } = renderModule({
      items: [notice({ id: 'n-heart', kind: 'HEART_HUNT_FOUND' })],
    });
    await waitFor(() => expect(getWirNotices).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(container.innerHTML).toBe('');
  });

  it('shows compact chips with a short line per kind in the chips style (#2345)', async () => {
    reelStyle.value = { style: 'chips', pending: false };
    const at = new Date('2026-11-27T17:30:00Z');
    const day = new Date('2026-11-29T10:00:00Z');
    renderModule({
      upcoming: [
        {
          type: 'PLAN',
          id: 'plan-1',
          titleOrText: 'Dinner with Lena',
          occurredOn: null,
          scheduledOn: null,
          scheduledAt: at,
          createdAt: null,
        } as DashboardItem,
      ],
      items: [
        notice({
          id: 'n-comment',
          kind: 'COMMENT_CREATED',
          targetType: 'MEMORY',
          targetId: 'memory-1',
          target: {
            targetType: 'MEMORY',
            targetId: 'memory-1',
            title: 'Sunday by the sea',
          },
          preview: { text: 'Again!', items: [], moreItems: 0 },
        }),
        notice({
          id: 'n-date',
          kind: 'WISH_DATE_PROPOSED',
          targetType: 'WISH',
          targetId: 'wish-1',
          target: { targetType: 'WISH', targetId: 'wish-1', title: 'Picnic' },
          appointmentStart: day,
        }),
      ],
    });
    const section = await screen.findByRole('region', {
      name: i18n.t('wirNotices.title'),
    });
    await waitFor(() =>
      expect(section.querySelectorAll('a.wir-nchip')).toHaveLength(3),
    );
    expect(section.querySelector('ul')?.className).toContain('wir-reel-chips');
    // Unlike draft C, the chips keep the visible title (Product Owner 2026-11-28).
    expect(section.querySelector('h2')?.className).not.toContain('sr-only');
    const texts = [...section.querySelectorAll('.wir-nchip-text')].map(
      (element) => element.textContent,
    );
    const locale = resolvedLocale();
    const time = new Intl.DateTimeFormat(locale, {
      hour: '2-digit',
      minute: '2-digit',
    }).format(at);
    expect(texts[0]).toBe(
      i18n.t('wirNotices.chip.timed', { time, title: 'Dinner with Lena' }),
    );
    expect(texts[1]).toBe(
      i18n.t('wirNotices.chip.quoteOn', {
        quote: 'Again!',
        title: 'Sunday by the sea',
      }),
    );
    expect(texts[2]).toBe(
      i18n.t('wirNotices.chip.dated', {
        title: 'Picnic',
        weekday: new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(
          day,
        ),
        day: new Intl.DateTimeFormat(locale, { day: 'numeric' }).format(day),
      }),
    );
    // The link still reads the title, the kind, the quote and the line.
    const comment = screen.getByRole('link', { name: /Sunday by the sea/ });
    expect(comment.textContent).toContain(i18n.t('wirNotices.kinds.comment'));
    expect(comment.textContent).toContain('Again!');
  });

  it('renders repeated list entries without key clashes in the tiles style', async () => {
    reelStyle.value = { style: 'tiles', pending: false };
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    renderModule({
      items: [
        notice({
          id: 'n-list',
          kind: 'COLLECTION_SENT',
          targetType: 'COLLECTION',
          targetId: 'list-1',
          target: {
            targetType: 'COLLECTION',
            targetId: 'list-1',
            title: 'Groceries',
          },
          preview: { items: ['Milk', 'Milk', 'Bread'], moreItems: 0 },
        }),
      ],
    });
    const list = (await screen.findByText('Groceries')).closest('a');
    expect(list?.querySelectorAll('.wir-ntile-check')).toHaveLength(3);
    expect(
      error.mock.calls.some((call) => String(call[0]).includes('same key')),
    ).toBe(false);
    error.mockRestore();
  });
});
