import { expect, type Page, test } from '@playwright/test';
import de from '../../src/i18n/locales/de';
import en from '../../src/i18n/locales/en.json' with { type: 'json' };
import m5s5 from '../../src/i18n/locales/m5s5';
import { fulfillDefaultAppIcon } from '../support/appIcon';
import AxeBuilder from '../support/axe';
import { waitForSettledMotion } from '../support/settledMotion';

const ACCOUNT_ID = '00000000-0000-0000-0000-000000000001';
const PARTNER_ID = '00000000-0000-0000-0000-000000000002';
const SPACE_ID = '00000000-0000-0000-0000-000000000010';
const PROFILE_ID = '00000000-0000-0000-0000-000000000020';

function daysAgo(n: number): string {
  return new Date(Date.now() - n * 24 * 3600 * 1000).toISOString();
}

function inDays(n: number): string {
  return new Date(Date.now() + n * 24 * 3600 * 1000).toISOString();
}

/** A few plans, so the section stands in its usual place. */
const UPCOMING_ITEMS = [
  { id: 'p1', type: 'PLAN', titleOrText: 'Wanderung', scheduledAt: inDays(2) },
  {
    id: 'p2',
    type: 'PLAN',
    titleOrText: 'Kino-Abend mit Popcorn',
    scheduledAt: inDays(4),
  },
  { id: 'p3', type: 'PLAN', titleOrText: 'Brunch', scheduledAt: inDays(7) },
  {
    id: 'p4',
    type: 'PLAN',
    titleOrText: 'Wochenendtrip an die Ostsee',
    scheduledAt: inDays(12),
  },
];

/**
 * Reproduces the real-demo composition complaint (#790/#791 fourth
 * follow-up): four recent shared items of different kinds, mirroring the
 * canonical Lea/Alex-shaped content this section normally shows. This is
 * enough to reproduce the reported activity-log/left-column/dead-space
 * problem on a real desktop viewport.
 */
// Current-month text now appears once in monthly highlights. Keep the Memory
// outside this month so the existing trace layout and focus checks retain it.
const now = new Date();
const previousMonthDate = new Date(
  Date.UTC(now.getFullYear(), now.getMonth() - 1, 2),
)
  .toISOString()
  .slice(0, 10);
const RECENT_SHARED_ITEMS = [
  {
    id: 'r1',
    type: 'HEART_MOMENT',
    titleOrText: 'Danke, dass du heute für mich da warst.',
    occurredOn: daysAgo(0),
  },
  {
    id: 'r2',
    type: 'MEMORY',
    titleOrText: 'Ein Wochenende am Wasser',
    occurredOn: previousMonthDate,
  },
  {
    id: 'r3',
    type: 'MILESTONE',
    titleOrText: 'Ein Jahr in unserer Wohnung',
    occurredOn: daysAgo(4),
  },
  {
    id: 'r4',
    type: 'CHAPTER',
    titleOrText: 'Sommer 2026',
    occurredOn: daysAgo(6),
  },
  {
    id: 'r5',
    type: 'COLLECTION',
    titleOrText: 'Filme für Regentage',
    occurredOn: daysAgo(8),
  },
];

// Activity chronology is independent of content occurrence dates. Content
// Wir already features above (the moment, the promoted Milestone) is not
// repeated in the trace (#2063, Product Owner 2026-11-19).
const TRACE_TILE_COUNT = 3;
const FEATURED_TITLES = [
  RECENT_SHARED_ITEMS[0].titleOrText,
  RECENT_SHARED_ITEMS[2].titleOrText,
];
const ACTIVITY_ITEMS = RECENT_SHARED_ITEMS.map((item, index) => ({
  id: `activity-${index}`,
  sourceEventId: `source-${index}`,
  kind: index === 0 ? 'COMMENT_CREATED' : `${item.type}_CREATED`,
  actorId: PARTNER_ID,
  actor: { id: PARTNER_ID, displayName: 'Ben' },
  occurredAt: daysAgo(index),
  createdAt: daysAgo(index),
  targetId: item.id,
  targetType: item.type,
  target: { targetId: item.id, targetType: item.type, title: item.titleOrText },
}));

/** The entries Wir does not feature above, as rows. */
const LISTED = ['r2', 'r4', 'r5'];
const rows = (page: Page) =>
  page.locator('.today-section-recent .activity-row');
const titles = (page: Page) =>
  page.locator('.today-section-recent .activity-title');

function notice(
  id: string,
  kind: string,
  targetType: string | null = null,
  targetId: string | null = null,
) {
  return {
    id,
    sourceEventId: `${id}-event`,
    kind,
    actorId: PARTNER_ID,
    actor: { id: PARTNER_ID, displayName: 'Ben' },
    targetType,
    targetId,
    target: targetId ? { targetType, targetId, title: `About ${id}` } : null,
    createdAt: daysAgo(0),
    readAt: null,
    preview: null,
  };
}

function pinnedNote(id: string) {
  const person = { id: PARTNER_ID, displayName: 'Ben' };
  return {
    id,
    title: 'Door code',
    body: 'Ring twice',
    creator: person,
    createdBy: PARTNER_ID,
    editor: person,
    editedBy: PARTNER_ID,
    createdAt: daysAgo(1),
    editedAt: daysAgo(1),
    pinned: true,
    wirTitleOnly: false,
    version: 1,
    capabilities: { canEdit: true, canDelete: true },
  };
}

interface Mocks {
  notices: Record<string, unknown>[];
  pinned: Record<string, unknown>[];
  items: Record<string, unknown>[];
  /** Module keys hidden in the personal arrangement. */
  hidden: string[];
  /** Resolves when the notices may answer. */
  noticesGate?: Promise<void>;
  requests: string[];
}

async function installMocks(
  page: Page,
  values: Partial<Mocks> = {},
): Promise<Mocks> {
  const mocks: Mocks = {
    notices: [],
    pinned: [],
    items: ACTIVITY_ITEMS,
    hidden: [],
    requests: [],
    ...values,
  };
  await page.route('**/api/v1/**', async (route) => {
    if (await fulfillDefaultAppIcon(route)) return;
    const request = route.request();
    const method = request.method();
    const { pathname } = new URL(request.url());
    if (method === 'GET') mocks.requests.push(pathname);
    const fulfillJson = async (body: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify(body),
      });

    if (method === 'GET' && pathname === '/api/v1/instance/status') {
      await fulfillJson({
        maintenanceMode: false,
        registrationAvailable: true,
        registrationUnavailableReason: null,
        auth: {
          localPassword: true,
          passkey: true,
          magicLink: true,
          oidc: false,
        },
      });
      return;
    }
    if (method === 'POST' && pathname === '/api/v1/auth/sign-in') {
      await fulfillJson({
        account: { displayName: 'Anna', id: ACCOUNT_ID },
        tokens: {
          accessExpiresAt: new Date(Date.now() + 3600_000).toISOString(),
          accessToken: 'today-recent-trace-access-token',
          refreshExpiresAt: new Date(Date.now() + 86400_000).toISOString(),
          refreshToken: 'today-recent-trace-refresh-token',
        },
      });
      return;
    }
    if (method === 'GET' && pathname === '/api/v1/auth/capabilities') {
      await fulfillJson({ serverAdmin: false });
      return;
    }
    if (method === 'GET' && pathname === '/api/v1/auth/memberships') {
      await fulfillJson([
        { role: 'MEMBER', spaceId: SPACE_ID, status: 'ACTIVE' },
      ]);
      return;
    }
    if (method === 'GET' && pathname === `/api/v1/spaces/${SPACE_ID}`) {
      await fulfillJson({
        id: SPACE_ID,
        createdAt: '2026-01-01T00:00:00Z',
        partners: [
          { id: ACCOUNT_ID, displayName: 'Anna' },
          { id: PARTNER_ID, displayName: 'Ben' },
        ],
      });
      return;
    }
    if (
      method === 'GET' &&
      (pathname === `/api/v1/spaces/${SPACE_ID}/profiles/${ACCOUNT_ID}` ||
        pathname === `/api/v1/spaces/${SPACE_ID}/profiles/${PARTNER_ID}`)
    ) {
      const isPartner = pathname.endsWith(PARTNER_ID);
      await fulfillJson({
        accountId: isPartner ? PARTNER_ID : ACCOUNT_ID,
        createdAt: '2026-01-01T00:00:00Z',
        displayName: isPartner ? 'Ben' : 'Anna',
        id: isPartner ? '00000000-0000-0000-0000-000000000022' : PROFILE_ID,
        preferences: [],
        profileAttachmentId: null,
        updatedAt: '2026-01-01T00:00:00Z',
        version: 1,
      });
      return;
    }
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/activity`
    ) {
      await fulfillJson({
        hasMore: false,
        items: mocks.items,
        nextCursor: null,
      });
      return;
    }
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/notifications/unread-count`
    ) {
      await fulfillJson({ unreadCount: mocks.notices.length });
      return;
    }
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/notifications/wir`
    ) {
      await mocks.noticesGate;
      await fulfillJson({ items: mocks.notices });
      return;
    }
    const read = pathname.match(/\/notifications\/([^/]+)\/read$/);
    if (method === 'POST' && read) {
      mocks.notices = mocks.notices.filter(({ id }) => id !== read[1]);
      await fulfillJson({ ...notice('x', 'x'), readAt: daysAgo(0) });
      return;
    }
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/dashboard/preferences`
    ) {
      await fulfillJson({
        items: mocks.hidden.map((moduleKey) => ({
          moduleKey,
          visible: false,
          version: 1,
        })),
      });
      return;
    }
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/dashboard`
    ) {
      await fulfillJson({
        space: {
          spaceId: SPACE_ID,
          partner: { id: PARTNER_ID, displayName: 'Ben' },
        },
        relationshipDuration: { daysTogether: 250, startedOn: '2026-01-01' },
        retrospective: null,
        upcoming: UPCOMING_ITEMS,
        recentShared: RECENT_SHARED_ITEMS,
      });
      return;
    }
    await fulfillJson({}, 200);
  });
  // The shared support answers this read with nothing pinned.
  await page.route('**/shared-notes?*pinned=true*', (route) =>
    route.fulfill({
      json: { items: mocks.pinned, nextCursor: null, hasMore: false },
    }),
  );
  return mocks;
}

async function signIn(page: Page): Promise<void> {
  await page.getByLabel(de.login.email).fill('anna@example.org');
  await page.getByLabel(de.login.password).fill('a-long-enough-test-password');
  await page.getByRole('button', { name: de.login.submit }).click();
  await expect(page).toHaveURL(/\/today$/);
}

test('the last activities are rows of one calm card in authoritative order', async ({
  page,
}) => {
  await installMocks(page);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/today');
  await signIn(page);
  const tiles = rows(page);
  await expect(tiles).toHaveCount(TRACE_TILE_COUNT);
  await expect(
    page.locator('.today-section-recent .today-section-subline'),
  ).toHaveCount(0);

  // The featured story and the promoted Milestone stay in their modules and
  // are not repeated in the trace, which keeps the remaining authoritative
  // activity order (#2063).
  await expect(page.locator('.today-moment-text')).toHaveCount(1);
  await expect(page.locator('.today-living-milestone')).toHaveCount(1);
  for (const title of FEATURED_TITLES)
    await expect(tiles.filter({ hasText: title })).toHaveCount(0);
  await expect(tiles.first()).toContainText(ACTIVITY_ITEMS[1].target.title);
  await expect(tiles.nth(2)).toContainText(ACTIVITY_ITEMS[4].target.title);

  // One surface with separating lines, never a card per entry.
  await expect(page.locator('.today-section-recent ul')).toHaveCount(1);
  for (const tile of await tiles.all())
    await expect(tile).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(tiles.first()).toHaveCSS('border-top-width', '0px');
  await expect(tiles.nth(1)).toHaveCSS('border-top-width', '1px');
  // No day headings; every row tells its time in relative words.
  await expect(page.locator('.today-section-recent h2')).toHaveCount(1);
  await expect(tiles.first().locator('time')).toHaveText(m5s5.common.yesterday);

  await tiles.last().scrollIntoViewIfNeeded();
  await expect(page.locator('.today-section-recent')).not.toHaveAttribute(
    'data-wir-reveal',
    'pending',
  );
  await waitForSettledMotion(page);

  await expect(tiles).toHaveText(
    ACTIVITY_ITEMS.filter(
      (item) => !FEATURED_TITLES.includes(item.target.title),
    )
      .slice(0, TRACE_TILE_COUNT)
      .map((item) => new RegExp(item.target.title)),
  );
  await expect(tiles.first()).toContainText(m5s5.activityAction.MEMORY_CREATED);

  // Data, order, and navigation are unchanged.
  await expect(
    page.getByRole('link', { name: /Alle Aktivitäten ansehen/ }),
  ).toHaveAttribute('href', '/today/activity');

  const dimensions = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth);

  const result = await new AxeBuilder({ page }).analyze();
  expect(result.violations).toEqual([]);
});

test('the rows are keyboard-focusable with a visible focus ring', async ({
  page,
}) => {
  await installMocks(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/today');
  await signIn(page);
  await expect(rows(page)).toHaveCount(TRACE_TILE_COUNT);

  const firstTile = rows(page).first().getByRole('link');
  // Real Tab-key traversal (not element.focus()) so :focus-visible actually
  // engages, matching how a keyboard user reaches this tile.
  for (let attempt = 0; attempt < 40; attempt++) {
    const isFocused = await firstTile.evaluate(
      (el) => document.activeElement === el,
    );
    if (isFocused) break;
    await page.keyboard.press('Tab');
  }
  await expect(firstTile).toBeFocused();

  const outline = await firstTile.evaluate((el) => {
    const style = getComputedStyle(el);
    return { width: style.outlineWidth, style: style.outlineStyle };
  });
  expect(outline.style).not.toBe('none');
  expect(Number.parseFloat(outline.width)).toBeGreaterThan(0);
});

test('the rows stay regression-free on mobile and in dark mode', async ({
  page,
}, info) => {
  await installMocks(page);
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/today');
  await signIn(page);
  await expect(rows(page)).toHaveCount(TRACE_TILE_COUNT);

  // Mobile keeps the already-accepted single, full-width stacked column -
  // no unnecessary redesign of an already-approved viewport.
  const lefts = await rows(page).evaluateAll((nodes) =>
    nodes.map((node) => node.getBoundingClientRect().left),
  );
  expect(new Set(lefts).size).toBe(1);

  const dimensions = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth);

  const section = page.locator('.today-section-recent');
  const heading = await section.locator('h2').boundingBox();
  const action = await section.locator('.today-section-action a').boundingBox();
  expect(action?.x).toBeGreaterThan((heading?.x ?? 0) + (heading?.width ?? 0));
  expect(Math.abs((action?.y ?? 0) - (heading?.y ?? 0))).toBeLessThan(20);
  await section.screenshot({
    path: info.outputPath('wir-activity-heading-390-dark.png'),
  });
  const result = await new AxeBuilder({ page }).analyze();
  expect(result.violations).toEqual([]);
});

test('Today and Activities show the same event titles and order in dark mode', async ({
  page,
}) => {
  await installMocks(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/today');
  await signIn(page);
  await expect(rows(page)).toHaveCount(TRACE_TILE_COUNT);

  const traceTitles = await titles(page).allTextContents();
  expect(traceTitles).toHaveLength(TRACE_TILE_COUNT);
  await page.getByRole('link', { name: /Alle Aktivitäten ansehen/ }).click();
  await expect(page).toHaveURL(/\/today\/activity$/);
  // The kept Today tab is hidden, not discarded.
  const activityTitles = page.locator('.activity-title:visible');
  await expect(activityTitles).toHaveCount(ACTIVITY_ITEMS.length);
  // Activities lists everything; Wir leaves out what it already features.
  expect(
    (await activityTitles.allTextContents())
      .filter((title) => !FEATURED_TITLES.includes(title))
      .slice(0, TRACE_TILE_COUNT),
  ).toEqual(traceTitles);
  const result = await new AxeBuilder({ page }).analyze();
  expect(result.violations).toEqual([]);
});

test('content of a circle and of a pinned note is not told again, and nothing jumps', async ({
  page,
}) => {
  const gate = Promise.withResolvers<void>();
  const mocks = await installMocks(page, {
    notices: [
      notice('n1', 'COLLECTION_SENT', 'COLLECTION', 'r5'),
      notice('n2', 'COMMENT_CREATED', 'MEMORY', 'r2'),
    ],
    pinned: [pinnedNote('r6')],
    items: [
      ...ACTIVITY_ITEMS,
      {
        ...ACTIVITY_ITEMS[4],
        id: 'activity-note',
        kind: 'SHARED_NOTE_CREATED',
        targetType: 'SHARED_NOTE',
        targetId: 'r6',
      },
      {
        ...ACTIVITY_ITEMS[3],
        id: 'activity-older',
        targetId: 'r7',
        target: { targetType: 'CHAPTER', targetId: 'r7', title: 'Spring' },
        occurredAt: daysAgo(40),
      },
    ],
    noticesGate: gate.promise,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/today');
  await signIn(page);
  // Until the notices are known the rows wait instead of jumping.
  await expect(page.locator('.today-section-upcoming')).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
  gate.resolve();
  await expect(titles(page)).toHaveText(['Sommer 2026', 'Spring']);
  // Shared with the reel: one read of the notices, one page of activities.
  const count = (suffix: string) =>
    mocks.requests.filter((path) => path.endsWith(suffix)).length;
  expect(count('/activity')).toBe(1);

  // Opening a circle removes it at once; its row comes on the next return.
  const circle = page.locator('.wir-notice-item a').first();
  await circle.click();
  await expect(page).not.toHaveURL(/\/today$/);
  // The opened page covers Wir; only then may the row come back.
  await expect(titles(page).first()).toBeHidden();
  await page.goBack();
  await expect(page).toHaveURL(/\/today$/);
  await expect(titles(page)).toHaveText([
    'Sommer 2026',
    RECENT_SHARED_ITEMS[4].titleOrText,
    'Spring',
  ]);
});

test('a hidden reel and hidden notes leave nothing out', async ({ page }) => {
  await installMocks(page, {
    notices: [notice('n1', 'COLLECTION_SENT', 'COLLECTION', 'r5')],
    pinned: [pinnedNote('r4')],
    hidden: ['new_for_you', 'pinned_note'],
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/today');
  await signIn(page);
  await expect(titles(page)).toHaveText(
    RECENT_SHARED_ITEMS.filter(({ id }) => LISTED.includes(id)).map(
      ({ titleOrText }) => titleOrText,
    ),
  );
});

for (const width of [360, 390, 430, 1280]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`the rows fit at ${width} ${colorScheme}, also with 200 % text`, async ({
      page,
    }, info) => {
      await installMocks(page);
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.setViewportSize({ width, height: 844 });
      await page.goto('/today');
      await signIn(page);
      await expect(rows(page)).toHaveCount(TRACE_TILE_COUNT);
      const section = page.locator('.today-section-recent');
      for (const size of ['100%', '200%']) {
        await page.evaluate((value) => {
          document.documentElement.style.fontSize = value;
        }, size);
        for (const link of await section.getByRole('link').all())
          expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
        await section.screenshot({
          path: info.outputPath(
            `wir-recent-${width}-${colorScheme}-${size.slice(0, -1)}.png`,
          ),
        });
      }
      const result = await new AxeBuilder({ page })
        .include('.today-section-recent')
        .analyze();
      expect(result.violations).toEqual([]);
    });
  }
}

test('a bundle opens in place and the rows speak English', async ({
  browser,
}) => {
  const context = await browser.newContext({ locale: 'en-GB' });
  const page = await context.newPage();
  const place = (id: string, title: string) => ({
    ...ACTIVITY_ITEMS[4],
    id,
    kind: 'PLACE_CREATED',
    targetType: 'PLACE',
    targetId: id,
    target: { targetType: 'PLACE', targetId: id, title },
    occurredAt: daysAgo(1),
  });
  await installMocks(page, {
    items: [place('p8', 'Corner Cafe'), place('p9', 'Old Mill')],
  });
  await page.goto('/today');
  await page.getByLabel(en.login.email).fill('anna@example.org');
  await page.getByLabel(en.login.password).fill('a-long-enough-test-password');
  await page.getByRole('button', { name: en.login.submit }).click();
  await expect(rows(page)).toHaveCount(1);
  const bundle = rows(page).getByRole('button');
  await expect(bundle).toContainText(en.m5s5.common.yesterday);
  await bundle.focus();
  await page.keyboard.press('Enter');
  await expect(bundle).toHaveAttribute('aria-expanded', 'true');
  await expect(
    rows(page).getByRole('link', { name: /Corner Cafe/ }),
  ).toBeVisible();
  await expect(
    rows(page).getByRole('link', { name: /Old Mill/ }),
  ).toBeVisible();
  await context.close();
});
