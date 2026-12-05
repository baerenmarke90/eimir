import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page, type TestInfo, test } from '@playwright/test';
import de from '../../src/i18n/locales/de';
import m5s5 from '../../src/i18n/locales/m5s5';
import recaps from '../../src/i18n/locales/recaps';
import relationshipComponents from '../../src/i18n/locales/relationshipComponents';
import localeFixtures from '../fixtures/locales/de';
import { fulfillDefaultAppIcon } from '../support/appIcon';
import AxeBuilder from '../support/axe';
import { PREFERENCES_WITH_QUOTE } from '../support/dashboardPreferences';
import { fulfillEmptyMomentPlaces } from '../support/photoSources';

const fillCopy = (template: string, values: Record<string, string | number>) =>
  template.replace(/{{(\w+)}}/g, (_, key: string) => String(values[key]));
const lifelinePosition = (position: number, total: number) =>
  fillCopy(m5s5.dashboard.storyLifelinePosition, { position, total });
const lifelineEntry = (position: number, total: number) =>
  fillCopy(m5s5.dashboard.storyLifelineEntryLabel, { position, total });

/*
 * Product Reference v1 R4 calibrates `/today` as the living home of a
 * relationship. The later accepted #1189 product decision deliberately moves
 * the personal focal moment ahead of the practical planning horizon so shared
 * relationship content appears earlier without adding decorative chrome.
 *
 * These tests assert that composition against real rendered pixels with real
 * photographs (the repository's own demo assets), across the Compact,
 * reflow, small-height and Expanded viewports the issue requires, in both
 * themes, with axe, keyboard and reduced-motion coverage.
 */

const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111';
const PARTNER_ID = '44444444-4444-4444-8444-444444444444';
const SPACE_ID = '22222222-2222-4222-8222-222222222222';
const PROFILE_ID = '33333333-3333-4333-8333-333333333333';
const PARTNER_PROFILE_ID = '55555555-5555-4555-8555-555555555555';

const DEMO_IMAGES = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../backend/demo_assets/images',
);
const PHOTO_FOR_ATTACHMENT: Record<string, string> = {
  'att-moment': 'breakfast-coffee-croissants.jpg',
  'att-strip-1': 'dog-outdoors.jpg',
  'att-strip-2': 'lake-sunrise.jpg',
  'att-strip-3': 'cabin-lake.jpg',
  'att-month-reference-3': 'sunset-field.jpg',
  'att-nostalgia': 'lake-sunrise.jpg',
};

// Keep layout fixtures inside the three-day monthly attention window.
// Fixed time preserves real timers and motion; only the calendar is anchored.
const NOW = new Date('2026-10-06T12:00:00.000Z');
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(NOW);
});
/*
 * `occurredOn` is an OpenAPI `format: date` field, so the server sends a bare
 * `YYYY-MM-DD` string. The mock sends the same shape: a full timestamp here
 * would exercise a payload the API never produces and would hide the
 * date-only month classification these tests are meant to cover.
 */
const thisMonthDate = (day: number) =>
  `${NOW.getFullYear()}-${String(NOW.getMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
const inDaysDate = (days: number) =>
  new Date(NOW.getTime() + days * 86_400_000).toISOString().slice(0, 10);
const thisMonth = (day: number) =>
  new Date(NOW.getFullYear(), NOW.getMonth(), day, 12, 0, 0).toISOString();
const inDays = (days: number) =>
  new Date(NOW.getTime() + days * 86_400_000).toISOString();

/** The accepted Today section order after the #1189 product follow-up. */
const ACCEPTED_ORDER = [
  '.today-hero',
  '.today-section-moment',
  '.today-section-upcoming',
  '.today-section-retrospective',
  '.today-section-living',
  '.today-section-monthly',
] as const;

const UPCOMING = [
  {
    id: 'plan-1',
    type: 'PLAN',
    titleOrText: 'Flohmarkt am Samstag',
    scheduledAt: inDays(11),
    occurredOn: null,
    createdAt: inDays(-3),
    previewAttachmentId: null,
    previewIsSensitive: false,
  },
  {
    id: 'plan-2',
    type: 'PLAN',
    titleOrText: 'Herbstwanderung',
    scheduledAt: inDays(18),
    occurredOn: null,
    createdAt: inDays(-2),
    previewAttachmentId: null,
    previewIsSensitive: false,
  },
  {
    id: 'plan-3',
    type: 'IMPORTANT_DATE',
    titleOrText: 'Geburtstag von Mira',
    scheduledAt: null,
    occurredOn: inDaysDate(25),
    createdAt: inDays(-9),
    previewAttachmentId: null,
    previewIsSensitive: false,
  },
];

const MOMENT = {
  id: 'mem-moment',
  type: 'MEMORY',
  titleOrText: 'Frühstück in Saarbrücken',
  occurredOn: thisMonthDate(2),
  createdAt: thisMonth(2),
  scheduledAt: null,
  previewAttachmentId: 'att-moment',
  previewIsSensitive: false,
};

const STRIP_PHOTOS = [1, 2, 3].map((n) => ({
  id: `mem-strip-${n}`,
  type: 'MEMORY',
  titleOrText: `Gemeinsamer Moment ${n}`,
  occurredOn: thisMonthDate(3 + n),
  createdAt: thisMonth(3 + n),
  scheduledAt: null,
  previewAttachmentId: `att-strip-${n}`,
  previewIsSensitive: false,
}));

const SHARED_WISH = {
  id: 'wish-1',
  type: 'WISH',
  titleOrText: 'Ein Wochenende am Meer',
  occurredOn: null,
  createdAt: inDays(-40),
  scheduledAt: null,
  previewAttachmentId: null,
  previewIsSensitive: false,
};

// Current-month prose now belongs in monthly highlights. Older shared content
// remains reachable in the independent recent trace, without duplication.
const previousMonthDate = new Date(
  Date.UTC(NOW.getFullYear(), NOW.getMonth() - 1, 3),
)
  .toISOString()
  .slice(0, 10);
const TRACE_ONLY = {
  id: 'hm-1',
  type: 'HEART_MOMENT',
  titleOrText: 'Kleine Alltagsmomente',
  occurredOn: previousMonthDate,
  createdAt: `${previousMonthDate}T12:00:00Z`,
  scheduledAt: null,
  previewAttachmentId: null,
  previewIsSensitive: false,
};

const RICH_SPACE = {
  upcoming: UPCOMING,
  keepsake: MOMENT,
  retrospective: null,
  recentShared: [MOMENT, ...STRIP_PHOTOS, TRACE_ONLY, SHARED_WISH],
  activity: [
    {
      id: 'act-rich-signal',
      kind: 'COMMENT_CREATED',
      actorId: PARTNER_ID,
      targetType: 'WISH',
      targetId: SHARED_WISH.id,
      createdAt: inDays(-1),
      occurredAt: inDays(-1),
      sourceEventId: 'ev-rich-signal',
    },
    {
      id: 'act-recent-heart',
      kind: 'HEART_MOMENT_CREATED',
      actorId: PARTNER_ID,
      actor: { id: PARTNER_ID, displayName: 'Alex' },
      targetType: 'HEART_MOMENT',
      targetId: TRACE_ONLY.id,
      target: {
        targetType: 'HEART_MOMENT',
        targetId: TRACE_ONLY.id,
        title: TRACE_ONLY.titleOrText,
      },
      createdAt: inDays(-2),
      occurredAt: inDays(-2),
      sourceEventId: 'ev-recent-heart',
    },
  ],
};

const ALL_MODULES_SPACE = {
  ...RICH_SPACE,
  retrospective: {
    id: 'rediscovered-moment',
    type: 'HEART_MOMENT',
    titleOrText: 'Our first walk together',
    occurredOn: '2025-01-01',
    createdAt: '2025-01-01T12:00:00Z',
    scheduledAt: null,
    previewAttachmentId: null,
    previewIsSensitive: false,
  },
};

/** `Diesen Monat` with a single photo: one full-width mosaic tile. */
const ONE_MONTHLY_PHOTO_SPACE = {
  upcoming: [],
  keepsake: MOMENT,
  retrospective: null,
  recentShared: [MOMENT, STRIP_PHOTOS[0]],
  activity: [] as unknown[],
};

/** `Diesen Monat` with two photos: two equal mosaic tiles. */
const TWO_MONTHLY_PHOTOS_SPACE = {
  upcoming: [],
  keepsake: MOMENT,
  retrospective: null,
  recentShared: [MOMENT, STRIP_PHOTOS[0], STRIP_PHOTOS[1]],
  activity: [] as unknown[],
};

async function expectNoWcagViolations(page: Page): Promise<void> {
  const result = await new AxeBuilder({ page })
    .withTags([
      'wcag2a',
      'wcag2aa',
      'wcag21a',
      'wcag21aa',
      'wcag22a',
      'wcag22aa',
    ])
    .analyze();
  const summary = result.violations
    .map(
      (violation) =>
        `${violation.id} (${violation.impact ?? 'unknown'}): ${violation.nodes.length} node(s)`,
    )
    .join('\n');
  expect(result.violations, summary || 'No axe violations').toEqual([]);
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const hasOverflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth + 1,
  );
  expect(hasOverflow, 'Page must not overflow horizontally').toBe(false);
}

/*
 * Wait for every running CSS animation and transition to land.
 *
 * The section reveal translates each module 8 px on the Y axis with a
 * staggered delay, and the theme cross-fade runs for 400 ms. Measuring
 * geometry or colour while either is in flight reads a value that never
 * exists on a settled page. Wait for the actual end of those animations
 * rather than for a duration; infinite decorative animations are filtered
 * out so this can never hang.
 */
async function settleMotion(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    // Scroll-driven animations (the stage drift, the photograph parallax) are
    // finite but never finish while the page stands still; they follow the
    // finger, not the clock, so only the document timeline is awaited.
    const finite = document.getAnimations().filter((animation) => {
      const timing = animation.effect?.getTiming();
      return (
        animation.timeline === document.timeline &&
        timing?.iterations !== Number.POSITIVE_INFINITY
      );
    });
    await Promise.all(
      finite.map((animation) => animation.finished.catch(() => undefined)),
    );
  });
}

/**
 * The composition order is a property of the document, not of the pixels.
 *
 * Asserting it in the DOM keeps it meaningful on Expanded, where the
 * `Gerade bei euch` and `Diesen Monat` modules deliberately share a row and
 * therefore have no meaningful top-to-bottom relationship. `expectSingleColumnVisualOrder`
 * covers the Compact case, where document order and visual order must agree.
 */
async function expectNormativeOrder(page: Page): Promise<void> {
  const order = await page.evaluate(
    (selectors) => {
      const present: string[] = [];
      const nodes = [...document.querySelectorAll(selectors.join(','))];
      for (const node of nodes) {
        const match = selectors.find((selector) => node.matches(selector));
        if (match) present.push(match);
      }
      return present;
    },
    ACCEPTED_ORDER as unknown as string[],
  );

  const expected = ACCEPTED_ORDER.filter((selector) =>
    order.includes(selector),
  );
  expect(
    order,
    `Sections must appear in the accepted Today document order: ${expected.join(' -> ')}`,
  ).toEqual(expected);
}

/**
 * On Compact the page is one column, so the accepted order must also be the
 * order the eye reads. Motion is settled first, because the staggered 8 px
 * reveal would otherwise make two adjacent sections compare out of order.
 */
async function expectSingleColumnVisualOrder(page: Page): Promise<void> {
  await settleMotion(page);
  const tops = await page.evaluate(
    (selectors) => {
      const values: number[] = [];
      for (const selector of selectors) {
        const node = document.querySelector(selector);
        if (node) values.push(Math.round(node.getBoundingClientRect().top));
      }
      return values;
    },
    ACCEPTED_ORDER as unknown as string[],
  );

  expect(
    [...tops].sort((a, b) => a - b),
    'Compact sections must read top to bottom in the accepted Today order',
  ).toEqual(tops);
}

type Scenario = {
  upcoming: unknown[];
  keepsake: unknown;
  retrospective: unknown;
  recentShared: unknown[];
  activity: unknown[];
  viewerLocalDate?: string | null;
  summary?: { memories: number; heartMoments: number; milestones: number };
  relationshipDuration?: {
    daysTogether: number;
    startedOn: string;
    displayMode: string;
  } | null;
};

/** The lifeline slider value text, composed from the locale templates. */
function lifelineValue(
  date: string,
  count: number,
  title: string,
  kind: string = m5s5.dashboard.storyLifelineKindMemory,
  position?: [number, number],
): string {
  return (
    position
      ? m5s5.dashboard.storyLifelineValuePosition
      : m5s5.dashboard.storyLifelineValue
  )
    .replace(
      '{{period}}',
      m5s5.dashboard.storyLifelineWeekOf.replace('{{date}}', date),
    )
    .replace(
      '{{entries}}',
      m5s5.dashboard.storyLifelineEntries_other.replace(
        '{{count}}',
        String(count),
      ),
    )
    .replace('{{kind}}', kind)
    .replace('{{title}}', title)
    .replace('{{position}}', String(position?.[0]))
    .replace('{{total}}', String(position?.[1]));
}

/** The single entries of one lifeline week, read when its column opens. */
function lifelineEntriesFor(scenario: Scenario, from: string) {
  const lifeline = lifelineFor(scenario);
  const week = lifeline.weeks.find((candidate) => candidate.weekStart === from);
  if (!week) return { total: 0, items: [] };
  const entry = (
    type: string,
    id: string,
    titleOrText: string,
    previewAttachmentId: string | null = null,
  ) => ({
    type,
    id,
    titleOrText,
    occurredOn: week.weekStart,
    scheduledAt: null,
    createdAt: null,
    previewAttachmentId,
    previewIsSensitive: false,
    previewHasThumbnail: false,
  });
  const items = [
    entry('MILESTONE', `${week.highlight.id}-milestone`, 'Moved in together'),
    week.highlight,
    entry(
      'HEART_MOMENT',
      `${week.highlight.id}-heart`,
      'Thank you for the day',
    ),
  ];
  return { total: items.length, items };
}

/** A lifeline whose weekly parts add up exactly to the scenario totals. */
function lifelineFor(scenario: Scenario) {
  const summary = scenario.summary ?? {
    memories: 0,
    heartMoments: 0,
    milestones: 0,
  };
  const split = (value: number) => {
    const third = Math.floor(value / 3);
    return [third, third, value - 2 * third];
  };
  const [memories, heartMoments, milestones] = [
    split(summary.memories),
    split(summary.heartMoments),
    split(summary.milestones),
  ];
  const titles = [
    'Our first walk',
    'Picnic at the lake',
    'An ordinary Tuesday',
  ];
  return {
    startsOn: scenario.relationshipDuration?.startedOn ?? null,
    today: scenario.viewerLocalDate ?? '2026-11-10',
    weeks: ['2026-05-11', '2026-07-13', '2026-11-09'].map(
      (weekStart, index) => ({
        weekStart,
        memories: memories[index],
        heartMoments: heartMoments[index],
        milestones: milestones[index],
        highlight: {
          type: 'MEMORY',
          id: `lifeline-${index}`,
          titleOrText: titles[index],
          occurredOn: weekStart,
          scheduledAt: null,
          createdAt: null,
          previewAttachmentId: index === 1 ? 'att-strip-2' : null,
          previewIsSensitive: false,
          previewHasThumbnail: false,
        },
      }),
    ),
  };
}

async function installMocks(
  page: Page,
  scenario: Scenario,
  itemLimit: 1 | 2 | 3 = 1,
  presenceState: 'ACTIVE' | 'RECENT' | null | 'ERROR' = null,
  withPartner = true,
): Promise<void> {
  const viewer = { id: ACCOUNT_ID, displayName: 'Lea Sommer' };
  const partner = { id: PARTNER_ID, displayName: 'Alex Berger' };

  await page.route('**/api/v1/**', async (route) => {
    if (await fulfillDefaultAppIcon(route)) return;
    if (await fulfillEmptyMomentPlaces(route)) return;
    const request = route.request();
    const method = request.method();
    const { pathname } = new URL(request.url());
    const fulfillJson = async (body: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify(body),
      });

    if (method === 'GET' && pathname === `/api/v1/spaces/${SPACE_ID}/recaps`) {
      await fulfillJson({
        canCompose: false,
        editions: [],
        periods: [],
        hasMore: false,
      });
      return;
    }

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
        account: viewer,
        tokens: {
          accessExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
          accessToken: 'today-850-access-token',
          refreshExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
          refreshToken: 'today-850-refresh-token',
        },
      });
      return;
    }
    if (method === 'GET' && pathname === '/api/v1/auth/me') {
      await fulfillJson(viewer);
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
        createdAt: '2023-07-01T00:00:00Z',
        partners: withPartner ? [viewer, partner] : [viewer],
      });
      return;
    }

    // This fixture exercises the R4 relationship composition with the
    // account's optional Daily Quote switched off. Mock its real entitlement
    // and preference response explicitly: an unmatched 500 would otherwise
    // insert a quote error card before the focal memory and obscure the
    // viewport contract this suite is meant to verify. The quote's enabled,
    // Free and error states have their own browser coverage.
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/entitlements`
    ) {
      await fulfillJson({
        spaceId: SPACE_ID,
        status: 'ACTIVE',
        tier: 'PREMIUM',
        capabilities: [
          'daily.quote',
          ...(scenario.summary ? ['relationship.passport'] : []),
        ],
        isInGracePeriod: false,
      });
      return;
    }
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/daily-quote`
    ) {
      await fulfillJson({
        checkedOn: '2026-09-22',
        enabled: false,
        quote: null,
      });
      return;
    }
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/daily-quote/catalog`
    ) {
      await fulfillJson({ categories: [], sources: [] });
      return;
    }

    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/configuration`
    ) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { ETag: '"7"' },
        body: JSON.stringify({
          canManageSpaceConfiguration: true,
          dailyContextTimezone: null,
          dailyQuestionsEnabled: false,
          energyCheckInEnabled: false,
          energyVisibilityMode: 'IMMEDIATE',
          loveNotesEnabled: false,
          sharedAchievementsEnabled: false,
          spaceId: SPACE_ID,
          supportGesturesEnabled: true,
          version: 7,
          vibeCheckEnabled: false,
          vibeVisibilityMode: 'IMMEDIATE',
        }),
      });
      return;
    }

    if (method === 'GET' && pathname === `/api/v1/spaces/${SPACE_ID}/profile`) {
      await fulfillJson({
        spaceId: SPACE_ID,
        version: 1,
        relationshipStartedOn: '2023-07-04',
        showRelationshipDuration: true,
        durationDisplayMode: 'YEARS_MONTHS',
      });
      return;
    }
    if (
      method === 'GET' &&
      /^\/api\/v1\/spaces\/[^/]+\/profiles\/[^/]+$/.test(pathname)
    ) {
      const isPartner = pathname.endsWith(partner.id);
      await fulfillJson({
        accountId: isPartner ? partner.id : viewer.id,
        createdAt: '2023-07-01T00:00:00Z',
        displayName: isPartner ? partner.displayName : viewer.displayName,
        id: isPartner ? PARTNER_PROFILE_ID : PROFILE_ID,
        preferences: [],
        profileAttachmentId: null,
        updatedAt: '2023-07-01T00:00:00Z',
        version: 1,
      });
      return;
    }
    if (
      (method === 'GET' || method === 'POST') &&
      pathname === `/api/v1/spaces/${SPACE_ID}/presence`
    ) {
      if (presenceState === 'ERROR') {
        await fulfillJson(
          {
            code: 'PRESENCE_UNAVAILABLE',
            detail: 'Presence is temporarily unavailable.',
            status: 503,
            title: 'Presence unavailable',
          },
          503,
        );
      } else {
        await fulfillJson({ state: presenceState });
      }
      return;
    }
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/notifications/unread-count`
    ) {
      await fulfillJson({ unreadCount: 0 });
      return;
    }
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/activity`
    ) {
      await fulfillJson({
        hasMore: false,
        items: scenario.activity,
        nextCursor: null,
      });
      return;
    }
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/story-lifeline`
    ) {
      await fulfillJson(lifelineFor(scenario));
      return;
    }
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/story-lifeline/entries`
    ) {
      const from = new URL(request.url()).searchParams.get('from') ?? '';
      await fulfillJson(lifelineEntriesFor(scenario, from));
      return;
    }
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/dashboard/preferences`
    ) {
      await fulfillJson({
        items: PREFERENCES_WITH_QUOTE.items.map((item) =>
          item.moduleKey === 'upcoming' ? { ...item, itemLimit } : item,
        ),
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
          partner: withPartner ? partner : null,
        },
        relationshipDuration:
          scenario.relationshipDuration === undefined
            ? {
                daysTogether: 1164,
                startedOn: '2023-07-04',
                displayMode: 'YEARS_MONTHS',
              }
            : scenario.relationshipDuration,
        sharedStorySummary: scenario.summary,
        thinkingOfYouAvailableAt: null,
        upcoming: scenario.upcoming,
        keepsake: scenario.keepsake,
        retrospective: scenario.retrospective,
        viewerLocalDate: scenario.viewerLocalDate,
        recentShared: scenario.recentShared,
      });
      return;
    }
    // STREAM reads use the generated client's authenticated content endpoint.
    // Keep real image bytes here so the existing rendering assertions exercise
    // the same transport contract as the server rather than an unused URL.
    if (
      method === 'GET' &&
      pathname.startsWith(`/api/v1/spaces/${SPACE_ID}/attachments/`) &&
      pathname.endsWith('/content')
    ) {
      const attachmentId = pathname.split('/').slice(-2)[0];
      const file = PHOTO_FOR_ATTACHMENT[attachmentId];
      if (!file) {
        await route.fulfill({ status: 404, body: '' });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'image/jpeg',
        body: readFileSync(path.join(DEMO_IMAGES, file)),
      });
      return;
    }
    if (
      method === 'POST' &&
      /\/attachments\/[^/]+\/read-access$/.test(pathname)
    ) {
      const attachmentId = pathname.split('/').slice(-2)[0];
      await fulfillJson({
        method: 'STREAM',
        url: `/api/v1/spaces/${SPACE_ID}/attachments/${attachmentId}/content`,
        expiresAt: null,
      });
      return;
    }

    await fulfillJson(
      {
        code: 'E2E_UNEXPECTED_REQUEST',
        detail: `The Today R4 test did not define ${method} ${pathname}.`,
        status: 500,
        title: 'Unexpected browser test request',
      },
      500,
    );
  });
}

async function signInAndOpenToday(page: Page): Promise<void> {
  await page.goto('/today');
  await page.getByLabel(de.login.email).fill('lea@example.org');
  await page.getByLabel(de.login.password).fill('a-long-enough-test-password');
  const quoteResponse = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname ===
        `/api/v1/spaces/${SPACE_ID}/daily-quote` && response.status() === 200,
  );
  await page.getByRole('button', { name: de.login.submit }).click();
  await expect(page).toHaveURL(/\/today$/);
  await expect(page.locator('.today-hero')).toBeVisible();
  await quoteResponse;
  await expect(page.locator('.daily-quote-card')).toHaveCount(0);
}

async function capture(
  page: Page,
  testInfo: TestInfo,
  name: string,
): Promise<void> {
  const filename = `today-r4-${name}.png`;
  const screenshot = await page.screenshot({
    path: testInfo.outputPath(filename),
    fullPage: true,
  });
  const exportDirectory = process.env.SCREENSHOT_EXPORT_DIR;
  if (exportDirectory) {
    mkdirSync(exportDirectory, { recursive: true });
    writeFileSync(path.join(exportDirectory, filename), screenshot);
  }
}

test.describe('Today R4: the living home of a relationship', () => {
  test('renders the real #452 Polaroid with accessible daily dismissal on Compact and Expanded', async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    const retrospective = {
      id: 'mem-nostalgia',
      type: 'MEMORY',
      titleOrText: 'A morning by the lake',
      occurredOn: '2025-10-23',
      createdAt: '2025-10-24T11:00:00Z',
      scheduledAt: null,
      previewAttachmentId: 'att-nostalgia',
      previewIsSensitive: false,
    };
    const earlierMilestone = {
      id: 'milestone-1',
      type: 'MILESTONE',
      titleOrText: 'Our shared milestone',
      occurredOn: '2025-06-02',
      createdAt: '2025-06-02T12:00:00Z',
      scheduledAt: null,
      previewAttachmentId: null,
      previewIsSensitive: false,
    };
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await installMocks(page, {
      ...RICH_SPACE,
      activity: [],
      retrospective,
      viewerLocalDate: '2026-10-23',
      recentShared: [MOMENT, earlierMilestone, SHARED_WISH],
    });
    await signInAndOpenToday(page);

    const paper = page.locator('.today-living-retrospective');
    const media = paper.locator('.today-retrospective-media img');
    await expect(paper).toBeVisible();
    await expect(media).toBeVisible();
    expect(
      await media.evaluate((img) => (img as HTMLImageElement).naturalWidth),
    ).toBeGreaterThan(0);
    await expect(
      page.locator('.today-section-retrospective').getByRole('button', {
        name: m5s5.today.living.retrospectiveDismissToday,
      }),
    ).toBeVisible();
    await expect(
      paper.getByRole('link', {
        name: new RegExp(m5s5.today.living.retrospectiveAction),
      }),
    ).toHaveAttribute('href', '/story/memories/mem-nostalgia');

    await expectNormativeOrder(page);
    await expectSingleColumnVisualOrder(page);
    await expectNoHorizontalOverflow(page);
    await expectNoWcagViolations(page);
    await capture(page, testInfo, 'nostalgia-390-light');

    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await expectNoHorizontalOverflow(page);
    await expectNoWcagViolations(page);
    await capture(page, testInfo, 'nostalgia-390-dark');

    await page.setViewportSize({ width: 320, height: 800 });
    await expectNoHorizontalOverflow(page);
    await capture(page, testInfo, 'nostalgia-320-reflow');

    await page.setViewportSize({ width: 1440, height: 900 });
    await expectNoHorizontalOverflow(page);
    await expectNoWcagViolations(page);
    await capture(page, testInfo, 'nostalgia-1440-expanded-dark');

    await page
      .locator('.today-section-retrospective')
      .getByRole('button', {
        name: m5s5.today.living.retrospectiveDismissToday,
      })
      .click();
    const storedDay = await page.evaluate(() => {
      const marker = window.localStorage.getItem(
        'eimir:today-retrospective-dismissed:v1',
      );
      return marker ? JSON.parse(marker)[2] : null;
    });
    expect(storedDay).toBe('2026-10-23');
    await expect(paper).toHaveCount(0);
    await expect(page.locator('.today-living-milestone')).toBeVisible();
    await expect(
      page.getByText(m5s5.today.living.retrospectiveDismissed),
    ).toHaveCount(1);

    await page.reload();
    await expect(page.locator('.today-hero')).toBeVisible();
    await expect(page.locator('.today-living-retrospective')).toHaveCount(0);
    await expect(page.locator('.today-living-milestone')).toBeVisible();
  });

  test('keeps partner Presence hidden and dormant across Today viewports', async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    const presenceRequests: string[] = [];
    page.on('request', (request) => {
      const pathname = new URL(request.url()).pathname;
      if (pathname === `/api/v1/spaces/${SPACE_ID}/presence`) {
        presenceRequests.push(`${request.method()} ${pathname}`);
      }
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: 'light' });
    await installMocks(page, RICH_SPACE, 1, 'ACTIVE');
    await signInAndOpenToday(page);
    await page.waitForLoadState('networkidle');

    const hero = page.locator('.today-hero');
    await expect(hero.locator('.partner-presence-avatar-state')).toHaveCount(0);
    await expect(hero.locator('.couple-presence-indicator')).toHaveCount(0);
    await expect(
      page.getByText(relationshipComponents.couplePresenceActive),
    ).toHaveCount(0);
    await expect(
      page.getByText(relationshipComponents.couplePresenceRecent),
    ).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
    await expectNoWcagViolations(page);
    await capture(page, testInfo, 'presence-disabled-390-light');

    await page.emulateMedia({ colorScheme: 'dark' });
    await settleMotion(page);
    await expect(hero.locator('.partner-presence-avatar-state')).toHaveCount(0);
    await expectNoWcagViolations(page);
    await capture(page, testInfo, 'presence-disabled-390-dark');

    for (const width of [320, 360, 430]) {
      await page.setViewportSize({ width, height: 844 });
      await settleMotion(page);
      await expect(hero.locator('.partner-presence-avatar-state')).toHaveCount(
        0,
      );
      await expect(hero.locator('.couple-presence-indicator')).toHaveCount(0);
      await expectNoHorizontalOverflow(page);
    }

    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.emulateMedia({ colorScheme: 'light' });
    await settleMotion(page);
    await expect(hero.locator('.partner-presence-avatar-state')).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
    await expectNoWcagViolations(page);
    await capture(page, testInfo, 'presence-disabled-1440-light');

    expect(presenceRequests).toEqual([]);

    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await installMocks(page, RICH_SPACE, 1, null, false);
    await page.reload();
    await page.waitForLoadState('networkidle');
    await expect(page.locator('.today-hero')).toBeVisible();
    await expect(
      page.getByText(relationshipComponents.couplePresenceWaiting),
    ).toBeVisible();
    await expect(page.locator('.partner-presence-avatar-state')).toHaveCount(0);
    expect(presenceRequests).toEqual([]);
  });

  test('composes the full eligible hierarchy on a 390-class phone, in Light and Dark', async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await installMocks(page, ALL_MODULES_SPACE);
    await page.emulateMedia({ colorScheme: 'light' });
    await signInAndOpenToday(page);

    // Every module of the composition is present, in the accepted Today order.
    for (const selector of ACCEPTED_ORDER) {
      await expect(page.locator(selector)).toBeVisible();
    }
    await expectNormativeOrder(page);
    await expectSingleColumnVisualOrder(page);

    // Exactly one contextual module, never a stack of widgets.
    await expect(
      page.locator('.today-section-living .today-living'),
    ).toHaveCount(1);

    // `Euer Moment` leads with a real photograph, not a placeholder.
    const momentImage = page.locator('.today-moment-media img');
    await expect(momentImage).toBeVisible();
    expect(
      await momentImage.evaluate(
        (img) => (img as HTMLImageElement).naturalWidth,
      ),
    ).toBeGreaterThan(0);

    await expectNoHorizontalOverflow(page);
    await expectNoWcagViolations(page);
    await capture(page, testInfo, '390-light');

    await page.emulateMedia({ colorScheme: 'dark' });
    await settleMotion(page);
    await expectNormativeOrder(page);
    await expectNoHorizontalOverflow(page);
    await expectNoWcagViolations(page);
    await capture(page, testInfo, '390-dark');
  });

  test('Classic brings the relationship hero and `Euer Moment` into the first phone viewport', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installMocks(page, RICH_SPACE);
    // #1494 retains these original large-portrait bounds in the saved Classic design.
    await page.route('**/appearance/wir-design', (route) =>
      route.fulfill({
        json: { designId: 'classic', version: 1 },
        headers: { ETag: '"classic:1"' },
      }),
    );
    await signInAndOpenToday(page);

    await settleMotion(page);
    const metrics = await page.evaluate(() => {
      const top = (selector: string) => {
        const node = document.querySelector(selector);
        return node ? Math.round(node.getBoundingClientRect().top) : null;
      };
      return {
        removedDateHeading: document.querySelectorAll('.today-date-heading')
          .length,
        headings: document.querySelectorAll('.today-content h1').length,
        avatar: top('.partner-avatar-pair-action'),
        avatarDiameter: document
          .querySelector('.today-hero .partner-avatar-primary')
          ?.getBoundingClientRect().width,
        relationshipTitle: top('.couple-presence-title'),
        moment: top('.today-section-moment'),
        momentImage: top('.today-moment-media'),
      };
    });

    // Photo-first Wir: no date masthead, larger portraits and a single H1.
    // The focal Memory must still enter the first phone viewport.
    expect(metrics.removedDateHeading).toBe(0);
    expect(metrics.headings).toBe(1);
    expect(metrics.avatarDiameter).toBeGreaterThanOrEqual(115);
    expect(metrics.avatar).not.toBeNull();
    expect(metrics.avatar as number).toBeLessThan(200);
    expect(metrics.relationshipTitle).not.toBeNull();
    expect(metrics.relationshipTitle as number).toBeLessThan(385);
    expect(metrics.relationshipTitle as number).toBeGreaterThan(
      metrics.avatar as number,
    );

    // The page's emotional anchor, and its actual photograph, are both inside
    // the first 844 px viewport rather than a scroll away.
    expect(metrics.moment as number).toBeLessThan(600);
    expect(metrics.momentImage as number).toBeLessThan(700);
  });

  test('Verbunden joins the two portraits with the heart line, in Light and Dark', async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await installMocks(page, RICH_SPACE);
    // #1861: the default design for accounts without an earlier choice.
    await page.route('**/appearance/wir-design', (route) =>
      route.fulfill({
        json: { designId: 'connected', version: 1 },
        headers: { ETag: '"connected:1"' },
      }),
    );
    await page.emulateMedia({ colorScheme: 'light' });
    await signInAndOpenToday(page);
    await settleMotion(page);

    await expect(page.locator('.today-page')).toHaveAttribute(
      'data-wir-design',
      'connected',
    );
    const stage = page.locator('.wir-stage');
    await expect(stage).toBeVisible();
    // The two portraits speak for themselves: no painted names on Wir, and
    // the page heading stays for assistive technology without being painted.
    await expect(stage.locator('.wir-stage-name')).toHaveCount(0);
    await expect(page.locator('.today-content h1')).toHaveCount(1);

    // The heart carries the time together and opens the story overview.
    const bridge = stage.locator('.wir-bridge');
    await expect(bridge).toBeVisible();
    await expect(bridge).toHaveAttribute('href', '/story/our-story');
    await expect(bridge.locator('svg path')).toHaveCount(2);

    const geometry = await page.evaluate(() => {
      const box = (selector: string) =>
        document.querySelector(selector)?.getBoundingClientRect() ?? null;
      const portraits = [
        ...document.querySelectorAll('.wir-stage .partner-avatar'),
      ].map((node) => node.getBoundingClientRect());
      const line = box('.wir-bridge-line');
      return {
        portraits: portraits.map((rect) => ({
          left: rect.left,
          right: rect.right,
          width: rect.width,
          height: rect.height,
        })),
        line: line ? { left: line.left, right: line.right } : null,
      };
    });
    expect(geometry.portraits).toHaveLength(2);
    for (const portrait of geometry.portraits) {
      expect(Math.abs(portrait.width - portrait.height)).toBeLessThan(1);
    }
    // The heart's row stays between the portraits without entering them.
    expect(geometry.line).not.toBeNull();
    expect(geometry.line?.left ?? 0).toBeGreaterThanOrEqual(
      geometry.portraits[0].right,
    );
    expect(geometry.line?.right ?? 0).toBeLessThanOrEqual(
      geometry.portraits[1].left,
    );

    // The portraits lie on the stage (Product Owner, 2026-12-05): each photo
    // fills its ring's box, the ring lies over the photo's edge, the photo
    // casts a shadow and the heart catches the same light.
    const depth = await page.evaluate(() =>
      [
        ...document.querySelectorAll('.wir-stage .partner-avatar-stack > *'),
      ].map((column) => {
        // A portrait without adornments is its own column.
        const photo = column.matches('.partner-avatar')
          ? column
          : column.querySelector('.partner-avatar');
        const ring = getComputedStyle(column, '::before');
        const box = column.getBoundingClientRect();
        const rect = photo?.getBoundingClientRect();
        return {
          ringLeft: box.left + Number.parseFloat(ring.left),
          ringTop: box.top + Number.parseFloat(ring.top),
          ringWidth: Number.parseFloat(ring.width),
          ringZ: Number(ring.zIndex),
          photoLeft: rect?.left ?? Number.NaN,
          photoTop: rect?.top ?? Number.NaN,
          photoWidth: rect?.width ?? Number.NaN,
          photoZ: Number(photo ? getComputedStyle(photo).zIndex : Number.NaN),
          shadow: photo ? getComputedStyle(photo).boxShadow : 'none',
        };
      }),
    );
    expect(depth).toHaveLength(2);
    for (const portrait of depth) {
      expect(Math.abs(portrait.ringLeft - portrait.photoLeft)).toBeLessThan(1);
      expect(Math.abs(portrait.ringTop - portrait.photoTop)).toBeLessThan(1);
      expect(Math.abs(portrait.ringWidth - portrait.photoWidth)).toBeLessThan(
        1,
      );
      expect(portrait.ringZ).toBeGreaterThan(portrait.photoZ);
      expect(portrait.shadow).not.toBe('none');
    }
    expect(
      await page
        .locator('.wir-bridge-line svg')
        .evaluate((node) => getComputedStyle(node).filter),
    ).toContain('drop-shadow');

    await expectNoHorizontalOverflow(page);
    await expectNoWcagViolations(page);
    await capture(page, testInfo, 'connected-390-light');

    await page.emulateMedia({ colorScheme: 'dark' });
    await settleMotion(page);
    await expectNoHorizontalOverflow(page);
    await expectNoWcagViolations(page);
    await capture(page, testInfo, 'connected-390-dark');

    // The bridge keeps its place between the portraits at the narrowest
    // supported width and in the Expanded column.
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 320, height: 720 });
    await settleMotion(page);
    await expect(bridge).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await capture(page, testInfo, 'connected-320-light');

    await page.setViewportSize({ width: 1280, height: 900 });
    await settleMotion(page);
    await expect(bridge).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await expectNoWcagViolations(page);
    await capture(page, testInfo, 'connected-1280-light');
  });

  test('consumes the shared upcoming preference: default 1, explicit 1/2/3', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installMocks(page, RICH_SPACE, 1);
    await signInAndOpenToday(page);

    // #854's default of 1 is visibly effective: one calm, complete entry.
    await expect(page.locator('.today-agenda-row')).toHaveCount(1);
    await expect(
      page.locator('.today-agenda-list').getByText(UPCOMING[0].titleOrText),
    ).toBeVisible();
    await expect(page.getByText(UPCOMING[1].titleOrText)).toHaveCount(0);

    // Today never stores a limit of its own; the section is a pure consumer
    // of the Account+Space Dashboard preference from #848.
    const localStorageKeys = await page.evaluate(() =>
      Object.keys(window.localStorage),
    );
    expect(
      localStorageKeys.filter((key) => /upcoming|dashboard/i.test(key)),
    ).toEqual([]);

    for (const limit of [2, 3] as const) {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await installMocks(page, RICH_SPACE, limit);
      await page.reload();
      await expect(page.locator('.today-agenda-row')).toHaveCount(limit);
      await expectNormativeOrder(page);
      await expectNoHorizontalOverflow(page);
    }
  });

  test('gives each content type its own visual grammar rather than one repeated card', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installMocks(page, RICH_SPACE);
    await signInAndOpenToday(page);

    const grammar = await page.evaluate(() => {
      const read = (selector: string) => {
        const node = document.querySelector(selector);
        if (!node) return null;
        const style = getComputedStyle(node);
        return {
          background: style.backgroundColor,
          radius: style.borderTopLeftRadius,
          shadow: style.boxShadow,
          border: style.borderTopWidth,
        };
      };
      return {
        agenda: read('.today-agenda-row'),
        moment: read('.today-moment-figure'),
        living: read('.today-living'),
        monthly: read('.today-monthly-tile'),
      };
    });

    for (const [name, value] of Object.entries(grammar)) {
      expect(value, `${name} must render`).not.toBeNull();
    }

    // Both stay borderless.
    expect(grammar.agenda?.shadow).toBe('none');
    expect(grammar.agenda?.border).toBe('0px');
    // The last activities live on Neues, not on Wir.
    await expect(page.locator('.today-section-recent')).toHaveCount(0);
    await page.locator('.today-agenda-row').first().hover();
    await expect(page.locator('.today-agenda-row').first()).toHaveCSS(
      'box-shadow',
      'none',
    );

    // The contextual module is a tinted panel, distinct from both.
    expect(grammar.living?.background).not.toBe(grammar.agenda?.background);

    // The retired generic content card is gone for good.
    await expect(page.locator('.today-card')).toHaveCount(0);
    await expect(page.locator('.today-card-badges')).toHaveCount(0);
  });

  test('shows this month as real photos and claims no total it cannot prove', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installMocks(page, RICH_SPACE);
    await signInAndOpenToday(page);

    const strip = page.locator('.today-monthly-tile');
    await expect(strip).toHaveCount(3);
    for (const tile of await strip.all()) {
      const image = tile.locator('img');
      await expect(image).toBeVisible();
      expect(
        await image.evaluate((img) => (img as HTMLImageElement).naturalWidth),
      ).toBeGreaterThan(0);
    }

    // The photo already shown large above is never repeated in the strip.
    const monthlyHrefs = await page
      .locator('.today-monthly-tile')
      .evaluateAll((nodes) =>
        nodes.map((node) => node.getAttribute('href') ?? ''),
      );
    expect(monthlyHrefs.some((href) => href.includes(MOMENT.id))).toBe(false);

    // `recentShared` is capped server-side, so no total is asserted from it.
    const monthlyText = await page
      .locator('.today-section-monthly')
      .innerText();
    expect(monthlyText).not.toMatch(/\d+\s+gemeinsame Momente/);
  });

  test('keeps a single `Diesen Monat` photo as one plain wide band, no carousel behavior (#858)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installMocks(page, ONE_MONTHLY_PHOTO_SPACE);
    await signInAndOpenToday(page);

    await expect(page.locator('.today-monthly-tile')).toHaveCount(1);

    const listOverflow = await page
      .locator('.today-monthly-strip')
      .evaluate((node) => node.scrollWidth > node.clientWidth + 1);
    expect(listOverflow).toBe(false);

    await expectNoHorizontalOverflow(page);
  });

  test('renders two equal monthly mosaic tiles with direct links and no horizontal scrolling', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installMocks(page, TWO_MONTHLY_PHOTOS_SPACE);
    await signInAndOpenToday(page);
    await settleMotion(page);

    const rects = await page
      .locator('.today-monthly-tile')
      .evaluateAll((nodes) =>
        nodes.map((node) => node.getBoundingClientRect()),
      );
    expect(rects).toHaveLength(2);

    expect(Math.round(rects[0].top)).toBe(Math.round(rects[1].top));
    expect(rects[0].width).toBeCloseTo(rects[1].width, 0);
    expect(rects[0].height).toBe(200);
    expect(rects[1].right).toBeLessThanOrEqual(390);
    expect(
      await page.locator('.today-monthly-strip').evaluate((node) => ({
        display: getComputedStyle(node).display,
        overflow: node.scrollWidth > node.clientWidth + 1,
        scrollSnapType: getComputedStyle(node).scrollSnapType,
      })),
    ).toEqual({ display: 'grid', overflow: false, scrollSnapType: 'none' });

    await expectNoHorizontalOverflow(page);
    await expectNoWcagViolations(page);
    await capture(page, testInfo, 'monthly-mosaic-two-390');
  });

  for (const width of [320, 390]) {
    test(`renders a three-photo monthly mosaic with a spanning lead and no page overflow at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      await installMocks(page, RICH_SPACE, 3);
      await signInAndOpenToday(page);
      await settleMotion(page);

      const rects = await page
        .locator('.today-monthly-tile')
        .evaluateAll((nodes) =>
          nodes.map((node) => node.getBoundingClientRect()),
        );
      expect(rects).toHaveLength(3);

      expect(Math.round(rects[0].top)).toBe(Math.round(rects[1].top));
      expect(rects[0].height).toBe(266);
      expect(rects[1].height).toBe(130);
      expect(rects[2].height).toBe(130);
      expect(rects[0].width / rects[1].width).toBeCloseTo(1.35, 1);
      expect(rects[1].left).toBeCloseTo(rects[2].left, 0);
      expect(rects[2].top - rects[1].bottom).toBe(6);
      expect(
        await page
          .locator('.today-monthly-strip')
          .evaluate((node) => node.scrollWidth > node.clientWidth + 1),
      ).toBe(false);

      await expectNoHorizontalOverflow(page);
    });
  }

  test('keeps monthly photos independent of the authoritative activity targets', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installMocks(page, RICH_SPACE);
    await signInAndOpenToday(page);

    /*
     * Compare the content tiles themselves, not every anchor in the section.
     * A section's own "Alle anzeigen" link and a Heart Moment row both point
     * at `/story`, which is shared navigation rather than a repeated item.
     */
    const hrefsOf = async (selector: string) =>
      page
        .locator(selector)
        .evaluateAll((nodes) =>
          nodes.map((node) => node.getAttribute('href') ?? ''),
        );

    const monthlyHrefs = await hrefsOf('.today-monthly-tile[href]');
    expect(monthlyHrefs.length).toBeGreaterThan(0);

    // Every photo of the month is in the strip. The last activities that
    // once repeated them below now live on Neues.
    for (const photo of STRIP_PHOTOS) {
      expect(monthlyHrefs).toContain(`/story/memories/${photo.id}`);
    }
    await expect(page.locator('.today-section-recent')).toHaveCount(0);

    await expectNormativeOrder(page);
  });

  test('omits `Diesen Monat` and gives real shared text deliberate focal treatment when no photo exists', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installMocks(page, {
      upcoming: [UPCOMING[0]],
      keepsake: null,
      retrospective: null,
      recentShared: [TRACE_ONLY, SHARED_WISH],
      activity: [],
    });
    await signInAndOpenToday(page);

    await expect(page.locator('.today-section-monthly')).toHaveCount(0);
    await expect(
      page.getByRole('link', { name: recaps.profileLink }),
    ).toHaveCount(0);
    await expect(page.locator('.today-moment-figure')).toHaveCount(0);
    await expect(page.locator('.today-moment-text')).toBeVisible();
    await expect(page.getByText(TRACE_ONLY.titleOrText)).toBeVisible();

    // The text-first state remains compact and content-led, not a large empty
    // photo-shaped frame holding the best part of the first viewport.
    const textFocalHeight = await page
      .locator('.today-moment-text')
      .evaluate((node) => Math.round(node.getBoundingClientRect().height));
    expect(textFocalHeight).toBeLessThan(220);

    // Planning already owns the current horizon, so the contextual slot does
    // not duplicate it with an unrelated Wish fallback.
    await expect(page.locator('.today-section-living')).toHaveCount(0);

    await expectNormativeOrder(page);
    await expectNoHorizontalOverflow(page);
    await expectNoWcagViolations(page);
    await capture(page, testInfo, 'text-first-no-photo-390-light');
  });

  test('shows a current partner comment once while retaining the other monthly photos', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installMocks(page, {
      ...RICH_SPACE,
      // The partner commented on the second photo of the month, which
      // `Diesen Monat` and `Zuletzt bei euch` would otherwise show again.
      activity: [
        {
          id: 'act-1',
          kind: 'COMMENT_CREATED',
          actorId: PARTNER_ID,
          targetType: 'MEMORY',
          targetId: STRIP_PHOTOS[0].id,
          createdAt: inDays(-1),
          occurredAt: inDays(-1),
          sourceEventId: 'ev-1',
        },
      ],
    });
    await signInAndOpenToday(page);

    // The signal takes the contextual slot, because its target is not the
    // photo already featured as `Euer Moment`.
    await expect(page.locator('.today-living-partner_signal')).toHaveCount(1);

    // Current attention owns this event until it is opened; its later quiet
    // history is covered by app-continuity-polish.spec.ts. Monthly content
    // still avoids repeating the contextual photo.
    const links = await page
      .locator('.today-content a')
      .evaluateAll((nodes) =>
        nodes.map((node) => node.getAttribute('href') ?? ''),
      );
    const commentedHref = `/story/memories/${STRIP_PHOTOS[0].id}`;
    expect(links.filter((href) => href === commentedHref)).toHaveLength(1);
    await expect(page.locator('.today-section-recent')).toHaveCount(0);

    // The other photos of the month are untouched, so nothing over-filtered.
    await expect(page.locator('.today-monthly-tile')).toHaveCount(2);
    await expectNormativeOrder(page);
  });

  test('skips a partner comment about the current `Euer Moment` and falls through the chain', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installMocks(page, {
      ...RICH_SPACE,
      // The partner commented on the very photo shown large above.
      activity: [
        {
          id: 'act-1',
          kind: 'COMMENT_CREATED',
          actorId: PARTNER_ID,
          targetType: 'MEMORY',
          targetId: MOMENT.id,
          createdAt: inDays(-1),
          occurredAt: inDays(-1),
          sourceEventId: 'ev-1',
        },
      ],
    });
    await signInAndOpenToday(page);

    // Selecting it would have duplicated `Euer Moment`. Because `Demnächst`
    // already owns the current planning horizon, R4 does not fill the slot
    // with a Wish or Plan fallback just to preserve a fixed stack.
    await expect(page.locator('.today-living-partner_signal')).toHaveCount(0);
    await expect(page.locator('.today-living-wish')).toHaveCount(0);
    await expect(page.locator('.today-living')).toHaveCount(0);
    await expectNormativeOrder(page);
  });

  test('omits `Gerade bei euch` entirely when nothing qualifies', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installMocks(page, {
      upcoming: [UPCOMING[0]],
      keepsake: MOMENT,
      retrospective: null,
      recentShared: [MOMENT, TRACE_ONLY],
      activity: [],
    });
    await signInAndOpenToday(page);

    await expect(page.locator('.today-section-living')).toHaveCount(0);
    await expect(page.locator('.today-section-upcoming')).toBeVisible();
    await expect(page.locator('.today-section-moment')).toBeVisible();
    await expectNormativeOrder(page);
  });

  test('drops `Demnächst` and keeps the rest coherent when nothing is upcoming', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installMocks(page, { ...RICH_SPACE, upcoming: [] });
    await signInAndOpenToday(page);

    await expect(page.locator('.today-section-upcoming')).toHaveCount(0);
    await expect(page.locator('.today-agenda-row')).toHaveCount(0);
    await expect(page.locator('.today-section-moment')).toBeVisible();
    await expectNormativeOrder(page);
    await expectNoHorizontalOverflow(page);
    await expectNoWcagViolations(page);
  });

  test('reflows at 320 CSS px without horizontal overflow or a forced side-by-side layout', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 320, height: 844 });
    await installMocks(page, RICH_SPACE, 3);
    await signInAndOpenToday(page);

    await expectNormativeOrder(page);
    await expectSingleColumnVisualOrder(page);
    await expectNoHorizontalOverflow(page);

    // With three items, `Demnächst` is a horizontal swipe carousel (#858):
    // tiles sit side by side on one row rather than stacking vertically.
    const rects = await page
      .locator('.today-agenda-row')
      .evaluateAll((nodes) =>
        nodes.map((node) => node.getBoundingClientRect()),
      );
    const tops = new Set(rects.map((rect) => Math.round(rect.top)));
    expect(tops.size).toBe(1);
    const lefts = rects.map((rect) => Math.round(rect.left));
    expect(new Set(lefts).size).toBe(lefts.length);

    // The carousel's own overflow is what pages horizontally, not the page.
    const listOverflow = await page
      .locator('.today-agenda-list')
      .evaluate((node) => node.scrollWidth > node.clientWidth + 1);
    expect(listOverflow).toBe(true);

    // Nothing else is clipped away to fake a fit.
    const clipped = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          '.today-section-body, .today-agenda-row, .today-living',
        ),
      ].some((node) => node.scrollWidth > node.clientWidth + 1),
    );
    expect(clipped).toBe(false);

    await expectNoWcagViolations(page);
    await capture(page, testInfo, '320-reflow');

    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    const heroBounds = await page
      .locator('.today-hero .partner-avatar-pair')
      .evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return { left: rect.left, right: rect.right, viewport: innerWidth };
      });
    expect(heroBounds.left).toBeGreaterThanOrEqual(0);
    expect(heroBounds.right).toBeLessThanOrEqual(heroBounds.viewport);
  });

  test('keeps hero and `Demnächst` from consuming a small-height phone screen', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 640 });
    await installMocks(page, RICH_SPACE);
    await signInAndOpenToday(page);

    await settleMotion(page);
    const momentTop = await page
      .locator('.today-section-moment')
      .evaluate((node) => Math.round(node.getBoundingClientRect().top));
    // The emotional anchor still starts within the short viewport.
    expect(momentTop).toBeLessThan(640);

    await expectNoHorizontalOverflow(page);
    await capture(page, testInfo, 'small-height-390x640');
  });

  test('adapts the same hierarchy on 1440 Expanded without becoming a dashboard', async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await installMocks(page, RICH_SPACE);
    await page.emulateMedia({ colorScheme: 'light' });
    await signInAndOpenToday(page);

    await expectNormativeOrder(page);
    await expect(page.locator('.today-living')).toHaveCount(1);

    // Expanded spends its width on placing the two smallest modules beside
    // each other, rather than stretching either across the whole canvas.
    await settleMotion(page);
    const sideBySide = await page.evaluate(() => {
      const living = document.querySelector('.today-section-living');
      const monthly = document.querySelector('.today-section-monthly');
      if (!living || !monthly) return null;
      const a = living.getBoundingClientRect();
      const b = monthly.getBoundingClientRect();
      return { sameRow: Math.abs(a.top - b.top) < 4, livingWidth: a.width };
    });
    expect(sideBySide?.sameRow).toBe(true);
    expect(sideBySide?.livingWidth).toBeLessThan(800);

    await expectNoHorizontalOverflow(page);
    await expectNoWcagViolations(page);
    await capture(page, testInfo, '1440-light');

    await page.emulateMedia({ colorScheme: 'dark' });
    await settleMotion(page);
    await expectNoWcagViolations(page);
    await capture(page, testInfo, '1440-dark');
  });

  test('Classic preserves the R4 composition at the remaining Compact and wide evidence widths', async ({
    page,
  }, testInfo) => {
    await installMocks(page, RICH_SPACE);
    // The new default is compact Warm; this regression protects the retained original.
    await page.route('**/appearance/wir-design', (route) =>
      route.fulfill({
        json: { designId: 'classic', version: 1 },
        headers: { ETag: '"classic:1"' },
      }),
    );
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 360, height: 800 });
    await signInAndOpenToday(page);

    for (const viewport of [
      { width: 360, height: 800, name: '360-light' },
      { width: 430, height: 932, name: '430-light' },
      { width: 1920, height: 1080, name: '1920-light' },
    ]) {
      await page.setViewportSize({
        width: viewport.width,
        height: viewport.height,
      });
      await settleMotion(page);
      await expectNormativeOrder(page);
      await expectNoHorizontalOverflow(page);
      const diameter = await page
        .locator('.today-hero .partner-avatar-primary')
        .evaluate((node) => node.getBoundingClientRect().width);
      expect(diameter).toBeGreaterThanOrEqual(
        viewport.width >= 768 ? 140 : 105,
      );
      await capture(page, testInfo, viewport.name);
    }
  });

  test('stays readable and axe-clean at 200 percent layout zoom', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1280, height: 1024 });
    await installMocks(page, RICH_SPACE);
    await signInAndOpenToday(page);
    await page.evaluate(() => {
      document.documentElement.style.zoom = '200%';
    });

    await expectNormativeOrder(page);
    await expectNoHorizontalOverflow(page);
    await expectNoWcagViolations(page);
    await capture(page, testInfo, '1280-zoom-200');
  });

  test('reaches every module by keyboard with a visible focus ring', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installMocks(page, RICH_SPACE);
    await signInAndOpenToday(page);

    const reachable = new Set<string>();
    const wanted = [
      'partner-avatar-pair-action',
      'today-agenda-row',
      'today-moment',
      'today-living-action',
      'today-monthly-tile',
    ];

    for (let i = 0; i < 60; i += 1) {
      await page.keyboard.press('Tab');
      const focused = await page.evaluate(() => {
        const node = document.activeElement as HTMLElement | null;
        if (!node) return null;
        const style = getComputedStyle(node);
        return {
          classes: node.className?.toString() ?? '',
          outlineWidth: style.outlineWidth,
        };
      });
      if (!focused) continue;
      for (const name of wanted) {
        if (focused.classes.includes(name)) {
          reachable.add(name);
          if (name === 'partner-avatar-pair-action') {
            expect(focused.outlineWidth).toBe('3px');
          }
        }
      }
      if (reachable.size === wanted.length) break;
    }

    expect([...reachable].sort()).toEqual([...wanted].sort());
    await expect(
      page.locator('.today-hero .partner-avatar-pair-action'),
    ).toHaveAttribute('aria-label', /.+/);

    // No focus trap: focus keeps advancing out of the page content.
    await expect(page.locator('.today-section-monthly')).toBeVisible();
  });

  test('conveys the whole composition with reduced motion, animating nothing', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await installMocks(page, ALL_MODULES_SPACE);
    await signInAndOpenToday(page);

    for (const selector of ACCEPTED_ORDER) {
      await expect(page.locator(selector)).toBeVisible();
    }
    await expectNormativeOrder(page);

    const transitions = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          '.today-agenda-row-link, .today-recent-tile, .today-moment-figure, .today-monthly-tile, .today-living-action',
        ),
      ].map((node) => getComputedStyle(node).transitionDuration),
    );
    expect(transitions.length).toBeGreaterThan(0);
    // A press eases several properties (`scale`, `filter`), so each element
    // lists one duration per property; every one of them must be zero.
    for (const durations of transitions) {
      for (const duration of durations.split(',')) {
        expect(duration.trim()).toBe('0s');
      }
    }

    // Content is fully opaque without waiting for a reveal animation.
    const opacities = await page.evaluate(() =>
      [...document.querySelectorAll('.today-section')].map((node) =>
        Number.parseFloat(getComputedStyle(node).opacity),
      ),
    );
    for (const opacity of opacities) {
      expect(opacity).toBe(1);
    }

    await capture(page, testInfo, 'reduced-motion-390');
  });

  test('navigates from the composed modules to their real routes', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installMocks(page, RICH_SPACE);
    await signInAndOpenToday(page);

    // `Euer Moment` opens the memory it shows.
    await expect(page.locator('.today-moment-link')).toHaveAttribute(
      'href',
      `/story/memories/${MOMENT.id}`,
    );

    // `Diesen Monat` links into Momente's Zeitleiste view (#858 follow-up),
    // and each tile into its memory.
    await expect(
      page.locator('.today-section-monthly .today-section-link'),
    ).toHaveAttribute('href', '/story?tab=timeline');
    await expect(page.locator('.today-monthly-tile').first()).toHaveAttribute(
      'href',
      `/story/memories/${STRIP_PHOTOS[0].id}`,
    );

    // `Demnächst` offers the full planning surface.
    await expect(
      page.locator('.today-section-upcoming .today-section-link'),
    ).toHaveAttribute('href', '/plan');

    // The last activities live on Neues, reached from Mehr.
    await expect(page.locator('.today-recent-activity-link')).toHaveCount(0);
  });

  test('never shows the internal `keepsake` term to users', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installMocks(page, RICH_SPACE);
    await signInAndOpenToday(page);

    const visibleText = (
      await page.locator('.today-content').innerText()
    ).toLowerCase();
    expect(visibleText).not.toContain('keepsake');
    expect(visibleText).toContain(m5s5.today.keepsake.kicker.toLowerCase());
  });
});

for (const [width, theme] of [
  [390, 'light'],
  [1280, 'dark'],
] as const) {
  test(`monthly captions overlay photos and keep one accessible date at ${width} ${theme}`, async ({
    page,
  }, info) => {
    const date = new Date(`${thisMonthDate(4)}T00:00:00Z`);
    const numeric = new Intl.DateTimeFormat('de', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(date);
    const readable = new Intl.DateTimeFormat('de', {
      dateStyle: 'long',
      timeZone: 'UTC',
    }).format(date);
    await installMocks(page, {
      ...RICH_SPACE,
      recentShared: [
        MOMENT,
        { ...STRIP_PHOTOS[0], titleOrText: `Erinnerung vom ${numeric}` },
        STRIP_PHOTOS[1],
      ],
    });
    await page.setViewportSize({ width, height: 1000 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await signInAndOpenToday(page);
    const tile = page.locator('.today-monthly-tile').first();
    await expect(tile.locator('.today-monthly-caption')).toHaveText(readable);
    await expect(tile.locator('time')).toHaveCount(0);
    const authored = page.locator('.today-monthly-tile').nth(1);
    await expect(authored).toContainText(STRIP_PHOTOS[1].titleOrText);
    await expect(authored.locator('time')).toHaveCount(0);
    await expect(authored).toHaveAccessibleName(
      `${STRIP_PHOTOS[1].titleOrText} · 05.10.2026`,
    );
    const style = await tile.evaluate((node) => ({
      underline: getComputedStyle(node).textDecorationLine,
      caption: getComputedStyle(
        node.querySelector('.today-monthly-caption') ?? node,
      ).backgroundColor,
    }));
    expect(style).toEqual({ underline: 'none', caption: 'rgba(0, 0, 0, 0)' });
    await tile.scrollIntoViewIfNeeded();
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement)
        document.activeElement.blur();
    });
    await expectNoWcagViolations(page);
    await expectNoHorizontalOverflow(page);
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement)
        document.activeElement.blur();
    });
    await page.screenshot({
      path: info.outputPath(`monthly-${width}-${theme}.png`),
      fullPage: false,
    });
  });
}

for (const [width, theme, largeText] of [
  [360, 'light', false],
  [360, 'dark', false],
  [390, 'light', false],
  [390, 'dark', false],
  [430, 'light', false],
  [430, 'dark', false],
  [320, 'light', true],
  [1280, 'dark', false],
] as const) {
  test(`monthly mosaic and story reference states at ${width} ${theme}${largeText ? ' 200% text' : ''}`, async ({
    page,
  }, info) => {
    test.setTimeout(120_000);
    await page.clock.setFixedTime(new Date('2026-11-10T12:00:00Z'));
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.addInitScript(
      ({ accountId, spaceId }) => {
        localStorage.setItem(
          `${JSON.stringify(['eimir-passport-statistics-v1', location.origin, accountId, spaceId])}:wir`,
          'true',
        );
      },
      { accountId: ACCOUNT_ID, spaceId: SPACE_ID },
    );
    const names = localeFixtures.monthStory.photoTitles;
    const photos = STRIP_PHOTOS.map((photo, index) => ({
      ...photo,
      titleOrText: names[index],
      occurredOn: `2026-11-${String(8 + index).padStart(2, '0')}`,
      createdAt: '2026-11-10T08:00:00Z',
      previewAttachmentId:
        index === 2 ? 'att-month-reference-3' : photo.previewAttachmentId,
      previewIsSensitive: index === 2,
    }));
    const scenario: Scenario = {
      ...RICH_SPACE,
      recentShared: [MOMENT, photos[0]],
      summary: { memories: 29, heartMoments: 9, milestones: 5 },
      relationshipDuration: {
        startedOn: '2026-05-13',
        daysTogether: 181,
        displayMode: 'DAYS',
      },
      viewerLocalDate: '2026-11-10',
    };
    await installMocks(page, scenario);
    await signInAndOpenToday(page);
    const duration = page.locator('.today-hero-duration-link');
    await expect(duration).toHaveText('181 Tage zusammen');
    for (const count of [1, 2, 3]) {
      if (count > 1) {
        scenario.recentShared = [MOMENT, ...photos.slice(0, count)];
        await page.reload();
      }
      if (largeText)
        await page.addStyleTag({
          content: 'html { font-size: 200% !important; }',
        });
      await expect(page.locator('.today-monthly-tile')).toHaveCount(count);
      await expect(page.locator('.today-section-monthly h2')).toHaveText(
        'Euer November',
      );
      await expect(
        page.locator('.today-section-monthly .today-section-link'),
      ).toHaveText('Alle Momente');
      const story = page.locator('.shared-story-summary');
      // The caption total is exactly the sum of the three parts below it.
      await expect(story.locator('.shared-story-summary-caption')).toHaveText(
        '43 festgehaltene Momente seit Mai',
      );
      await expect(story).not.toContainText('181 Tage');
      const lifeline = story.getByRole('slider', {
        name: m5s5.dashboard.storyLifelineAria,
      });
      await expect(lifeline).toBeVisible();
      await expect(lifeline).toHaveAttribute(
        'aria-valuetext',
        lifelineValue('9. November', 17, 'An ordinary Tuesday'),
      );
      await expect(story.locator('.shared-story-summary-row')).toHaveCount(3);
      for (const row of await story
        .locator('.shared-story-summary-row')
        .all()) {
        const box = await row.boundingBox();
        expect(box?.height).toBeGreaterThanOrEqual(44);
      }
      await expect(
        story.getByRole('link', { name: '29 Erinnerungen', exact: true }),
      ).toHaveAttribute('href', '/story?tab=timeline&type=MEMORY');
      await expect(
        story.getByRole('link', { name: '9 Herzmomente', exact: true }),
      ).toHaveAttribute('href', '/story?tab=timeline&type=HEART_MOMENT');
      await expect(
        story.getByRole('link', { name: '5 Meilensteine', exact: true }),
      ).toHaveAttribute('href', '/story?tab=timeline&type=MILESTONE');
      const month = page.locator('.today-section-monthly');
      await expect
        .poll(() =>
          month
            .locator('img')
            .first()
            .evaluate((img: HTMLImageElement) => img.naturalWidth),
        )
        .toBeGreaterThan(0);
      if (count === 3) {
        const sensitive = month.locator('.today-monthly-tile').last();
        await expect(sensitive.locator('.sensitive-media-cover')).toBeVisible();
        await expect(
          sensitive.locator('.today-monthly-sensitive-label'),
        ).toHaveText('Sensibler Inhalt');
        await expect(sensitive.locator('.sensitive-media-blurred')).toHaveCSS(
          'filter',
          'blur(12px)',
        );
        await expect(sensitive).toHaveAccessibleName(
          `${names[2]} · 10.11.2026 · Sensibler Inhalt`,
        );
        await expect(sensitive.getByRole('button')).toHaveCount(0);
        const labelLayout = await sensitive.evaluate((node) => {
          const label = node.querySelector('.today-monthly-sensitive-label');
          const caption = node.querySelector('.today-monthly-caption');
          if (!label || !caption)
            throw new Error('Missing sensitive tile copy');
          const text = document.createRange();
          text.selectNodeContents(label);
          return {
            labelBottom: text.getBoundingClientRect().bottom,
            captionTop: caption.getBoundingClientRect().top,
          };
        });
        expect(labelLayout.labelBottom).toBeLessThanOrEqual(
          labelLayout.captionTop,
        );
      }
      const overflow = await month
        .locator('.today-monthly-strip')
        .evaluate((node) => node.scrollWidth > node.clientWidth + 1);
      expect(overflow).toBe(false);
      const first = month.locator('.today-monthly-tile').first();
      await page.keyboard.press('Tab');
      await first.focus();
      await expect(first).toBeFocused();
      await expect(first).toHaveCSS('outline-style', 'solid');
      await expect(first.locator('.today-monthly-tile-media')).toHaveCSS(
        'transition-duration',
        '0s',
      );
      await expectNoHorizontalOverflow(page);
      await expectNoWcagViolations(page);
      await page.evaluate(() => {
        if (document.activeElement instanceof HTMLElement)
          document.activeElement.blur();
      });
      await capture(
        page,
        info,
        `month-story-${width}-${theme}-${count}${largeText ? '-large-text' : ''}`,
      );
      await month.screenshot({
        path: info.outputPath(
          `today-month-reference-${count}-${width}-${theme}.png`,
        ),
      });
      await story.evaluate((node) => node.scrollIntoView({ block: 'center' }));
      await story.screenshot({
        path: info.outputPath(
          `today-story-reference-${count}-${width}-${theme}.png`,
        ),
      });
      if (count === 1) {
        // Stepping back through the lifeline previews earlier weeks on demand.
        await lifeline.focus();
        await page.keyboard.press('ArrowLeft');
        await page.keyboard.press('ArrowLeft');
        const preview = story.getByRole('link', {
          name: /Picnic at the lake/,
        });
        await expect(preview).toBeVisible();
        await expect(preview).toHaveAttribute(
          'href',
          '/story/memories/lifeline-1',
        );
        await expect
          .poll(() =>
            preview
              .locator('img')
              .first()
              .evaluate((img: HTMLImageElement) => img.naturalWidth),
          )
          .toBeGreaterThan(0);
        await expectNoHorizontalOverflow(page);
        await story.screenshot({
          path: info.outputPath(
            `today-story-lifeline-preview-${width}-${theme}.png`,
          ),
        });
        // Up and down choose single entries of the week, read on demand.
        await page.keyboard.press('ArrowUp');
        const heart = story.getByRole('link', {
          name: /Thank you for the day/,
        });
        await expect(heart).toBeVisible();
        await expect(heart).toContainText(
          m5s5.dashboard.storyLifelineKindHeartMoment,
        );
        await expect(lifeline).toHaveAttribute(
          'aria-valuetext',
          lifelineValue(
            '13. Juli',
            13,
            'Thank you for the day',
            m5s5.dashboard.storyLifelineKindHeartMoment,
            [3, 3],
          ),
        );
        await expect(
          story.locator(
            '[data-lifeline-column="1"] .shared-story-lifeline-dot.is-selected.story-kind-heartMoments',
          ),
        ).toHaveCount(1);
        // Pagination dots are the non-gesture way through the week.
        const pager = story.locator('.shared-story-lifeline-pager');
        await expect(pager).toHaveAccessibleName(lifelinePosition(3, 3));
        const dots = pager.getByRole('button');
        await expect(dots).toHaveCount(3);
        await expect(
          pager.getByRole('button', { name: lifelineEntry(3, 3) }),
        ).toHaveAttribute('aria-current', 'true');
        for (const dot of await dots.all()) {
          const box = await dot.boundingBox();
          expect(box?.width).toBeGreaterThanOrEqual(24);
          expect(box?.height).toBeGreaterThanOrEqual(24);
        }
        await pager.getByRole('button', { name: lifelineEntry(1, 3) }).click();
        const milestone = story.getByRole('link', {
          name: /Moved in together/,
        });
        await expect(milestone).toBeVisible();
        await expect(pager).toHaveAccessibleName(lifelinePosition(1, 3));
        await expect(
          pager.getByRole('button', { name: lifelineEntry(1, 3) }),
        ).toHaveAttribute('aria-current', 'true');
        // A left swipe on the card brings the next entry without opening
        // the one under the pointer.
        // Keep the card clear of the floating create action.
        await milestone.evaluate((node) =>
          node.scrollIntoView({ block: 'center' }),
        );
        const card = await milestone.boundingBox();
        if (!card) throw new Error('Missing lifeline preview');
        const swipeX = card.x + card.width / 2 + 30;
        const swipeY = card.y + card.height / 2;
        await page.mouse.move(swipeX, swipeY);
        await page.mouse.down();
        await page.mouse.move(swipeX - 30, swipeY, { steps: 4 });
        await page.mouse.move(swipeX - 70, swipeY, { steps: 4 });
        await page.mouse.up();
        await expect(page).toHaveURL(/\/today$/);
        await expect(
          story.getByRole('link', { name: /Picnic at the lake/ }),
        ).toBeVisible();
        await pager.getByRole('button', { name: lifelineEntry(1, 3) }).click();
        await expect(milestone).toBeVisible();
        // Compact on Wir: the preview floats inside the graphic, no list.
        await expect(story.locator('.shared-story-lifeline-fan')).toHaveCount(
          0,
        );
        await expectNoHorizontalOverflow(page);
        await story.screenshot({
          path: info.outputPath(
            `today-story-lifeline-entry-${width}-${theme}.png`,
          ),
        });
        await lifeline.focus();
        await page.keyboard.press('Escape');
        await expect(preview).toHaveCount(0);
        await expect(milestone).toHaveCount(0);
      }
    }
    scenario.summary = { memories: 3, heartMoments: 2, milestones: 0 };
    scenario.relationshipDuration = {
      startedOn: '2026-05-13',
      daysTogether: 182,
      displayMode: 'DAYS',
    };
    scenario.viewerLocalDate = '2026-11-11';
    await page.clock.setFixedTime(new Date('2026-11-11T12:00:00Z'));
    await page.reload();
    if (largeText)
      await page.addStyleTag({
        content: 'html { font-size: 200% !important; }',
      });
    const story = page.locator('.shared-story-summary');
    await expect(duration).toHaveText('182 Tage zusammen');
    await expect(story.locator('.shared-story-summary-caption')).toHaveText(
      '5 festgehaltene Momente seit Mai',
    );
    await expect(story.locator('.shared-story-summary-row')).toHaveCount(2);
    await expect(story.getByRole('slider')).toBeVisible();
    await story.evaluate((node) => node.scrollIntoView({ block: 'center' }));
    await story.screenshot({
      path: info.outputPath(`today-story-two-categories-${width}-${theme}.png`),
    });
    scenario.relationshipDuration = null;
    await page.reload();
    if (largeText)
      await page.addStyleTag({
        content: 'html { font-size: 200% !important; }',
      });
    await expect(duration).toHaveCount(0);
    await expect(story.locator('.shared-story-summary-caption')).toHaveText(
      '5 festgehaltene Momente seit Mai',
    );
    await expectNoHorizontalOverflow(page);
    await story.evaluate((node) => node.scrollIntoView({ block: 'center' }));
    await story.screenshot({
      path: info.outputPath(`today-story-no-duration-${width}-${theme}.png`),
    });
    await story
      .getByRole('link', { name: '3 Erinnerungen', exact: true })
      .focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/story\?tab=timeline&type=MEMORY$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/today$/);
    await expect(story.locator('.shared-story-summary-caption')).toHaveText(
      '5 festgehaltene Momente seit Mai',
    );
  });
}

for (const width of [390, 1280] as const) {
  // #1861: the bottom bar names the place, so no root tab repeats it as a
  // visible title. The heading stays for assistive technology.
  test(`Wir, Momente, Planen and Mehr keep their heading without a visible title at ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await installMocks(page, { ...RICH_SPACE });
    await signInAndOpenToday(page);
    for (const [tab, label, path] of [
      ['Wir', 'Wir', '/today'],
      ['Momente', 'Momente', '/story'],
      ['Planen', 'Planen', '/plan'],
      ['Mehr', 'Alles Weitere', '/more'],
    ] as const) {
      await page
        .locator('a.shell-nav-link:visible')
        .filter({ hasText: new RegExp(`^${tab}$`) })
        .first()
        .click();
      await expect(page).toHaveURL(new RegExp(`${path}$`));
      const title = page.getByRole('heading', {
        level: 1,
        name: label,
        exact: true,
      });
      await expect(title).toHaveCount(1);
      const clip = await title.evaluate((heading) => {
        const box = heading.parentElement?.getBoundingClientRect();
        return { width: box?.width, height: box?.height };
      });
      expect(clip).toEqual({ width: 1, height: 1 });
      await expectNoHorizontalOverflow(page);
    }
  });
}

test('the add action stays put while a tab slides in', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await installMocks(page, { ...RICH_SPACE });
  await signInAndOpenToday(page);
  await expect(page.locator('[data-floating-create]:visible')).toHaveCount(1);
  // Keep the real slide observable even when Chromium misses a frame on CI.
  // Motion reads its roles from the root element and caches them by the
  // root's attributes, so the longer role goes on the root's own style: a
  // rule on `.product-main` was never read, and the 180 ms slide could end
  // before the first sampled frame after the tap.
  await page.evaluate(() => {
    document.documentElement.style.setProperty(
      '--duration-transition',
      '600ms',
    );
  });
  for (const [label, destination] of [
    ['Momente', '/story'],
    ['Planen', '/plan'],
    ['Wir', '/today'],
  ]) {
    const tab = page
      .locator('a.shell-nav-link:visible')
      .filter({ hasText: new RegExp(`^${label}$`) })
      .first();
    const samples = await tab.evaluate((anchor, nextPath) => {
      if (!(anchor instanceof HTMLAnchorElement)) {
        throw new Error('Primary tab is missing its navigation link.');
      }
      const positions = new Set<string>();
      let slidePositions = 0;
      const sample = () => {
        const sliding = document.querySelector('main[data-navigation-slide]');
        for (const node of document.querySelectorAll(
          '[data-floating-create]',
        )) {
          const box = node.getBoundingClientRect();
          if (box.width > 0 && getComputedStyle(node).visibility !== 'hidden') {
            positions.add(`${Math.round(box.x)},${Math.round(box.y)}`);
            if (sliding) slidePositions++;
          }
        }
        return sliding;
      };
      sample();
      anchor.click();
      return new Promise<{ positions: string[]; slidePositions: number }>(
        (resolve, reject) => {
          let frame: number;
          // The address changes before the destination commits and sets the
          // slide marker. On a slow runner a loop that only waited for the
          // address ended before the slide began and measured nothing, so the
          // slide must have been seen before it can count as finished.
          let sawSlide = false;
          const timeout = window.setTimeout(() => {
            cancelAnimationFrame(frame);
            reject(
              new Error(
                sawSlide
                  ? 'The tab slide did not complete.'
                  : 'The tab slide did not start.',
              ),
            );
          }, 5000);
          const tick = () => {
            const sliding = sample();
            if (sliding) sawSlide = true;
            if (sawSlide && !sliding && window.location.pathname === nextPath) {
              clearTimeout(timeout);
              resolve({ positions: [...positions], slidePositions });
            } else {
              frame = requestAnimationFrame(tick);
            }
          };
          frame = requestAnimationFrame(tick);
        },
      );
    }, destination);
    await expect(page).toHaveURL(new RegExp(`${destination}$`));
    await expect(page.locator('main[data-navigation-slide]')).toHaveCount(0);
    await expect(page.locator('[data-floating-create]:visible')).toHaveCount(1);
    expect(samples.slidePositions).toBeGreaterThan(0);
    expect(samples.positions).toHaveLength(1);
  }
});

/*
 * The shared moment rotates through its memory's pictures (Wir). The server
 * lists only ready, non-sensitive ones; the page rotates only while it can be
 * seen, never inside the moment's link, and not at all with reduced motion.
 */
const GALLERY_SPACE = {
  ...RICH_SPACE,
  keepsake: {
    ...MOMENT,
    gallery: ['att-moment', 'att-strip-1', 'att-strip-2'].map((id) => ({
      attachmentId: id,
      mediaType: 'IMAGE',
      hasThumbnail: false,
    })),
  },
};

test.describe('Wir: the shared moment rotates through its pictures', () => {
  test('changes the picture on its own, keeps the link intact and shows nothing over the photograph', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installMocks(page, GALLERY_SPACE);
    await signInAndOpenToday(page);

    const frame = page.locator('.wir-moment-frame');
    await expect(frame).toBeVisible();
    const current = () =>
      page.evaluate(() =>
        Number(
          document
            .querySelector('.wir-moment-slide[data-state="active"]')
            ?.getAttribute('data-index'),
        ),
      );
    expect(await current()).toBe(0);
    // Only the picture on show is exposed; the others are warm but hidden.
    await expect(
      frame.locator('.wir-moment-slide:not([aria-hidden="true"])'),
    ).toHaveCount(1);
    // Nothing sits over the photograph: no progress marks and no control.
    await expect(frame.locator('button')).toHaveCount(0);
    await expect(frame.locator('.wir-moment-marks')).toHaveCount(0);
    await expect(frame.locator('a.today-moment')).toHaveCount(1);

    // A resting mouse holds the picture, so the pointer leaves the frame first.
    await page.mouse.move(1, 1);
    await expect.poll(current, { timeout: 12_000 }).toBe(1);
  });

  test('shows one still picture and no controls with reduced motion', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 390, height: 844 });
    await installMocks(page, GALLERY_SPACE);
    await signInAndOpenToday(page);

    await expect(page.locator('.wir-moment-gallery')).toBeVisible();
    await expect(page.locator('.wir-moment-frame button')).toHaveCount(0);
    await page.waitForTimeout(7000);
    await expect(
      page.locator('.wir-moment-slide[data-state="active"]'),
    ).toHaveCount(1);
    await expect(page.locator('.wir-moment-slide[data-entering]')).toHaveCount(
      0,
    );
  });
});
