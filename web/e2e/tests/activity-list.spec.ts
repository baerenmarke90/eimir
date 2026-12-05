import { expect, type Page, test } from '@playwright/test';
import m5s5 from '../../src/i18n/locales/m5s5';
import AxeBuilder from '../support/axe';
import {
  captureScreenshot,
  installMocks,
  ME,
  PARTNER,
  SPACE_ID,
  signIn,
  TINY_PNG,
} from '../support/storyTimelineFixture';

/** "What happened lately" on Neues: the trace of both, bundled, every line naming its item. */

const copy = m5s5.activity;

let next = 0;
function entry(
  kind: string,
  who: typeof ME,
  occurredAt: string,
  title: string | null,
  over: Record<string, unknown> = {},
) {
  next += 1;
  const targetType = (over.targetType as string) ?? 'PLACE';
  const targetId = (over.targetId as string) ?? `target-${next}`;
  return {
    id: `activity-${next}`,
    sourceEventId: `event-${next}`,
    kind,
    actorId: who.id,
    actor: { ...who, profileAttachmentId: null },
    targetType,
    targetId,
    target: { targetType, targetId, title, concealed: false },
    photo: null,
    occurredAt,
    createdAt: occurredAt,
    ...over,
  };
}

const photo = (momentId: string) => ({
  kind: 'MEMORY',
  momentId,
  attachmentId: 'photo-1',
  hasThumbnail: false,
});

const memory = (id: string) => ({ targetType: 'MEMORY', targetId: id });

const ITEMS = [
  entry('MEMORY_CREATED', PARTNER, '2026-11-29T09:00:00Z', 'By the lake', {
    ...memory('mem-lake'),
    photo: photo('mem-lake'),
  }),
  entry('COMMENT_CREATED', PARTNER, '2026-11-29T08:40:00Z', 'A bouquet', {
    ...memory('mem-bouquet'),
    photo: photo('mem-bouquet'),
  }),
  entry('COMMENT_CREATED', ME, '2026-11-29T08:20:00Z', 'A bouquet', {
    ...memory('mem-bouquet'),
    photo: photo('mem-bouquet'),
  }),
  entry('PLACE_CREATED', ME, '2026-11-29T07:00:00Z', 'Morning cafe'),
  entry('PLACE_CREATED', ME, '2026-11-29T06:50:00Z', 'Old lighthouse'),
  entry('PLAN_COMPLETED', PARTNER, '2026-11-28T18:00:00Z', 'Weekend away', {
    targetType: 'PLAN',
  }),
  entry('PLAN_CREATED', PARTNER, '2026-11-27T18:00:00Z', 'Our plan', {
    targetType: 'PLAN',
    target: {
      targetType: 'PLAN',
      targetId: 'plan-discreet',
      title: 'Our plan',
      concealed: true,
    },
  }),
  entry('WISH_CREATED', PARTNER, '2026-11-12T18:00:00Z', 'Northern lights', {
    targetType: 'WISH',
  }),
  entry('CHAPTER_CREATED', ME, '2025-10-12T18:00:00Z', 'Second summer', {
    targetType: 'CHAPTER',
  }),
];

async function open(
  page: Page,
  {
    items = ITEMS,
    alone = false,
    path = '/more/notifications',
    photoFails = false,
  } = {},
) {
  const scopes: string[] = [];
  await page.clock.setFixedTime(new Date('2026-11-29T10:00:00Z'));
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await installMocks(page);
  await page.route(/\/api\/v1\/spaces\/[^/]+$/, (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({
          json: {
            id: SPACE_ID,
            createdAt: '2026-01-01T00:00:00Z',
            partners: alone ? [ME] : [ME, PARTNER],
          },
        })
      : route.fallback(),
  );
  await page.route(
    /\/attachments\/photo-1\/(content|thumbnail|original)/,
    (r) =>
      photoFails
        ? r.abort()
        : r.fulfill({ contentType: 'image/png', body: TINY_PNG }),
  );
  // Nothing waits for the reader: "for you" stays away.
  await page.route(/\/api\/v1\/spaces\/[^/]+\/notifications(\?.*)?$/, (route) =>
    route.fulfill({ json: { items: [], nextCursor: null, hasMore: false } }),
  );
  await page.route(/\/api\/v1\/spaces\/[^/]+\/activity(\?.*)?$/, (route) => {
    const scope =
      new URL(route.request().url()).searchParams.get('scope') ?? '';
    scopes.push(scope);
    return route.fulfill({
      json: {
        items: items.filter(({ actorId }) =>
          scope === 'own'
            ? actorId === ME.id
            : scope === 'partner'
              ? actorId !== ME.id
              : true,
        ),
        nextCursor: null,
        hasMore: false,
      },
    });
  });
  await signIn(page);
  await page.goto(path);
  await expect(
    page.getByRole('heading', { level: 1, name: m5s5.news.title }),
  ).toBeVisible();
  return scopes;
}

const rows = (page: Page) => page.locator('.activity-row');
const headings = (page: Page) => page.locator('.activity-group > h3');

test('shows everything of both by period, content first', async ({ page }) => {
  await open(page);
  const { today, yesterday, week } = m5s5.notifications.period;
  await expect(headings(page)).toHaveText([
    today,
    yesterday,
    week,
    'November',
    'Oktober 2025',
  ]);
  await expect(rows(page)).toHaveCount(7);
  await expect(page.locator('.activity-featured')).toHaveCount(1);
  await expect(rows(page).first()).toContainText('By the lake');
  await expect(rows(page).first()).toContainText(
    m5s5.activitySentence.MEMORY_CREATED.replace('{{name}}', 'Alex').replace(
      '{{title}}',
      'By the lake',
    ),
  );
  await expect(
    page.getByRole('heading', { level: 2, name: m5s5.news.recent }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { level: 2, name: m5s5.news.forYou }),
  ).toHaveCount(0);
  await expect(page.getByText(m5s5.news.retention)).toHaveCount(1);
  // A concealed plan shows its list title and the lock, never a picture.
  const concealed = rows(page).filter({ hasText: 'Our plan' });
  await expect(concealed.locator('.discreet-lock')).toBeVisible();
  await expect(concealed.locator('img')).toHaveCount(0);
});

test('a bundle opens to its single entries', async ({ page }) => {
  await open(page);
  const comments = rows(page).nth(1);
  await expect(comments).toContainText('A bouquet');
  await expect(comments).toContainText(copy.fromBoth);
  const places = rows(page).nth(2);
  await expect(places).toContainText(
    copy.bundle.PLACE_CREATED.replace('{{count}}', '2'),
  );
  await expect(places).toContainText(copy.fromYou);
  const button = places.getByRole('button');
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await expect(places.getByRole('link')).toHaveCount(0);
  await button.click();
  await expect(places.getByRole('link')).toHaveText([
    /Morning cafe/,
    /Old lighthouse/,
  ]);
});

test('shows both without a filter and reads them all at once', async ({
  page,
}) => {
  const scopes = await open(page);
  await expect(page.getByRole('tab')).toHaveCount(0);
  await expect(rows(page).filter({ hasText: 'By the lake' })).toHaveCount(1);
  await expect.poll(() => [...new Set(scopes)]).toEqual(['all']);
});

test('the former Activity address opens Neues', async ({ page }) => {
  await open(page, { path: '/today/activity' });
  await expect(page).toHaveURL(/\/more\/notifications$/);
});

test('alone there is nothing to tell apart', async ({ page }) => {
  await open(page, {
    alone: true,
    items: ITEMS.filter((i) => i.actorId === ME.id),
  });
  await expect(rows(page)).toHaveCount(3);
  await expect(page.getByRole('tab')).toHaveCount(0);
});

test('an empty trace invites', async ({ page }) => {
  await open(page, { items: [] });
  await expect(page.getByText(copy.emptyTitle)).toBeVisible();
});

test('reflow and accessibility in Light and Dark', async ({ page }, info) => {
  await open(page);
  await expect(rows(page)).toHaveCount(7);
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    for (const width of [360, 390, 430, 1280]) {
      await page.setViewportSize({ width, height: 1000 });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await captureScreenshot(page, info, `list-${width}-${colorScheme}.png`, {
        fullPage: true,
      });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  }
  await page.setViewportSize({ width: 360, height: 800 });
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);
  await captureScreenshot(page, info, 'list-large-text-360.png', {
    fullPage: true,
  });
});

test('a picture that cannot load leaves its motif centred in the tile', async ({
  page,
}) => {
  // The picture fails from the first load: after a reload a picture loaded
  // once can come from the cache and never reach a blocking route.
  await open(page, { photoFails: true });
  const tile = page.locator('.activity-motif:has(.story-media-placeholder)');
  await expect(tile.first()).toBeVisible();
  const offsets = await tile.first().evaluate((node) => {
    const box = node.getBoundingClientRect();
    const icon = node.querySelector('svg')?.getBoundingClientRect();
    if (!icon) throw new Error('The motif is missing.');
    return [
      icon.x + icon.width / 2 - box.x - box.width / 2,
      icon.y + icon.height / 2 - box.y - box.height / 2,
    ].map(Math.abs);
  });
  for (const offset of offsets) expect(offset).toBeLessThanOrEqual(1);
});
