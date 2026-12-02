import { expect, type Page, test } from '@playwright/test';
import m5s5 from '../../src/i18n/locales/m5s5';
import AxeBuilder from '../support/axe';
import {
  captureScreenshot,
  installMocks,
  PARTNER,
  signIn,
} from '../support/storyTimelineFixture';

/** "For you" on Neues: what waits for the reader, bundled, removable with Undo. */

const copy = m5s5.notifications;

interface Notice {
  id: string;
  kind: string;
  createdAt: string;
  readAt: string | null;
  [field: string]: unknown;
}

function notice(
  id: string,
  kind: string,
  createdAt: string,
  over: Partial<Notice> = {},
): Notice {
  return {
    id,
    sourceEventId: `event-${id}`,
    kind,
    actorId: PARTNER.id,
    actor: { ...PARTNER, profileAttachmentId: null },
    targetType: null,
    targetId: null,
    target: null,
    createdAt,
    readAt: createdAt,
    ...over,
  };
}

const ALL = () => [
  notice('n1', 'COMMENT_CREATED', '2026-11-29T08:00:00Z', {
    readAt: null,
    targetType: 'MEMORY',
    targetId: 'memory-1',
    target: { targetType: 'MEMORY', targetId: 'memory-1', title: 'A bouquet' },
  }),
  notice('n2', 'PARTNER_KISS', '2026-11-29T07:00:00Z', { readAt: null }),
  notice('n3', 'THINKING_OF_YOU', '2026-11-29T06:00:00Z', { readAt: null }),
  notice('n4', 'PLAN_CREATED', '2026-11-28T18:00:00Z', {
    readAt: null,
    actor: {
      ...PARTNER,
      displayName: 'Alex Winter',
      profileAttachmentId: null,
    },
    targetType: 'PLAN',
    targetId: 'plan-1',
    target: {
      targetType: 'PLAN',
      targetId: 'plan-1',
      title: 'Weekend in Hamburg',
    },
  }),
  notice('n5', 'HEART_HUNT_HIDDEN', '2026-11-26T18:00:00Z'),
  notice('n6', 'HEART_HUNT_FOUND', '2026-11-26T17:00:00Z'),
  notice('n7', 'PARTNER_CHECK_IN', '2026-11-10T17:00:00Z'),
];

async function open(page: Page, initial: Notice[] = ALL()) {
  const server = { items: initial, removed: [] as Notice[], fail: false };
  await page.clock.setFixedTime(new Date('2026-11-29T10:00:00Z'));
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await installMocks(page);
  await page.route(/\/api\/v1\/spaces\/[^/]+\/activity(\?.*)?$/, (route) =>
    route.fulfill({ json: { items: [], nextCursor: null, hasMore: false } }),
  );
  await page.route(/\/notifications(\/[^?]*)?(\?.*)?$/, (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const action = pathname.split('/notifications')[1];
    if (!pathname.startsWith('/api/v1/spaces/')) return route.fallback();
    if (action === '')
      return route.fulfill({
        json: { items: server.items, nextCursor: null, hasMore: false },
      });
    if (action === '/unread-count')
      return route.fulfill({
        json: { unreadCount: server.items.filter((n) => !n.readAt).length },
      });
    if (action === '/read-all') {
      for (const item of server.items) item.readAt ??= '2026-11-29T10:00:00Z';
      return route.fulfill({
        json: { readThrough: '2026-11-29T10:00:00Z', updated: 1 },
      });
    }
    if (action === '/dismiss') {
      if (server.fail) return route.fulfill({ status: 503, json: {} });
      const { notificationIds: ids } = request.postDataJSON() as {
        notificationIds: string[] | null;
      };
      server.removed = server.items.filter((n) =>
        ids ? ids.includes(n.id) : n.readAt,
      );
      server.items = server.items.filter((n) => !server.removed.includes(n));
      return route.fulfill({
        json: {
          dismissedAt: '2026-11-29T10:00:00.123Z',
          updated: server.removed.length,
        },
      });
    }
    if (action === '/restore') {
      expect(request.postDataJSON()).toEqual({
        dismissedAt: '2026-11-29T10:00:00.123Z',
      });
      server.items = [...server.items, ...server.removed].sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt),
      );
      return route.fulfill({ json: { updated: server.removed.length } });
    }
    const read = /^\/([^/]+)\/read$/.exec(action);
    const item = server.items.find(({ id }) => id === read?.[1]);
    if (!item) return route.fallback();
    item.readAt = '2026-11-29T10:00:00Z';
    return route.fulfill({ json: item });
  });
  await signIn(page);
  await page.goto('/more/notifications');
  await expect(
    page.getByRole('heading', { level: 1, name: m5s5.news.title }),
  ).toBeVisible();
  return server;
}

const rows = (page: Page) => page.locator('.news-section .activity-row');
const menu = (page: Page) =>
  page.getByRole('button', { name: m5s5.news.menu, exact: true });
const option = (page: Page, name: string) =>
  page
    .getByRole('dialog')
    .getByRole('button', { name: new RegExp(`^${name}`) });

test('shows only what waits, bundles one day and opens the bundle', async ({
  page,
}) => {
  await open(page);
  await expect(
    page.getByRole('heading', { level: 2, name: m5s5.news.forYou }),
  ).toBeVisible();
  // Read notices are not waiting any more: three entries, one a bundle.
  await expect(rows(page)).toHaveCount(3);
  await expect(page.locator('.activity-row[data-unread]')).toHaveCount(3);
  // Every line wears the kind tile with the person on its corner.
  await expect(rows(page).first().locator('.activity-tile')).toBeVisible();
  // The nickname or first name, and the item it is about.
  await expect(rows(page).nth(2)).toContainText(
    m5s5.notificationAction.PLAN_CREATED_WITH_TARGET.replace(
      '{{name}}',
      'Alex',
    ).replace('{{target}}', 'Weekend in Hamburg'),
  );
  await expect(page.getByText('Alex Winter')).toHaveCount(0);
  const bundle = rows(page).nth(1);
  await expect(bundle).toContainText(
    copy.bundle.gesture.replace('{{name}}', 'Alex').replace('{{count}}', '2'),
  );
  await bundle.locator('.activity-open').click();
  await expect(bundle.locator('.activity-detail')).toHaveCount(2);
  // Read during the visit, it keeps its place without the dot.
  await expect(bundle).not.toHaveAttribute('data-unread', 'true');
  await expect(rows(page)).toHaveCount(3);
  await expect(page.getByText(m5s5.news.retention)).toBeVisible();
});

test('removes one entry from its menu and brings it back', async ({ page }) => {
  await open(page);
  await rows(page).nth(1).locator('.news-notice-more').click();
  await option(page, copy.remove).click();
  await expect(rows(page)).toHaveCount(2);
  await page.getByRole('button', { name: copy.undo, exact: true }).click();
  await expect(rows(page)).toHaveCount(3);
});

test('reads everything and opens the settings from the page menu', async ({
  page,
}) => {
  await open(page);
  await menu(page).click();
  await option(page, copy.markAllRead).click();
  await expect(page.locator('.activity-row[data-unread]')).toHaveCount(0);
  await menu(page).click();
  await expect(option(page, copy.markAllRead)).toHaveCount(0);
  await option(page, copy.settings).click();
  await expect(page).toHaveURL(/\/more\/settings\/notifications$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/more\/notifications$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('without anything waiting there is no "for you"', async ({ page }) => {
  await open(
    page,
    ALL().map((item) => ({ ...item, readAt: '2026-11-29T09:00:00Z' })),
  );
  await expect(
    page.getByRole('heading', { level: 2, name: m5s5.news.recent }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { level: 2, name: m5s5.news.forYou }),
  ).toHaveCount(0);
});

test('a failed removal keeps the entry', async ({ page }) => {
  const server = await open(page);
  server.fail = true;
  await rows(page).first().locator('.news-notice-more').click();
  await option(page, copy.remove).click();
  await expect(page.getByText(copy.removeFailed)).toBeVisible();
  await expect(rows(page)).toHaveCount(3);
});

test('reflow, targets and accessibility in Light and Dark', async ({
  page,
}, info) => {
  await open(page);
  await expect(rows(page)).toHaveCount(3);
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    for (const width of [360, 390, 430, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await captureScreenshot(page, info, `list-${width}-${colorScheme}.png`);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    const box = await page.locator('.news-notice-more').first().boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
    await menu(page).click();
    await captureScreenshot(page, info, `menu-390-${colorScheme}.png`);
    await page.keyboard.press('Escape');
    await expect(menu(page)).toBeFocused();
  }
  await page.setViewportSize({ width: 360, height: 800 });
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);
  await captureScreenshot(page, info, 'list-large-text-360.png');
});
