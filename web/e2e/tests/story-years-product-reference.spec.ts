import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  expect,
  type Locator,
  type Page,
  type TestInfo,
  test,
} from '@playwright/test';
import de from '../../src/i18n/locales/de';
import recapCopy from '../../src/i18n/locales/recaps';
import { fulfillDefaultAppIcon } from '../support/appIcon';
import AxeBuilder from '../support/axe';

const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111';
const PARTNER_ID = '99999999-9999-4999-8999-999999999999';
const SPACE_ID = '22222222-2222-4222-8222-222222222222';
const PROFILE_ID = '33333333-3333-4333-8333-333333333333';

const ME = { id: ACCOUNT_ID, displayName: 'Lea Sommer' };
const PARTNER = { id: PARTNER_ID, displayName: 'Alex Winter' };
const CAPABILITIES = { canEdit: true, canDelete: true, canComment: true };
const AVAILABLE_YEARS = [2026, 2025, 2024];

/** Real pictures for the evidence, one per attachment. */
const PHOTOS: Record<string, Buffer> = Object.fromEntries(
  [
    ['attachment-winter-walk', 'recap-lake-dusk'],
    ['year-2026', 'recap-lake-warm'],
    ['film-2025', 'recap-lake'],
    ['film-2025-01', 'recap-lake-mono'],
    ['film-2025-03', 'recap-lake-detail'],
    ['film-2025-12', 'recap-lake-warm'],
  ].map(([id, file]) => [
    id,
    fs.readFileSync(
      fileURLToPath(new URL(`../fixtures/${file}.webp`, import.meta.url)),
    ),
  ]),
);
/** A chapter that begins in January 2025 and ends in June. */
const WINTER_CHAPTER = {
  id: 'chapter-winter-water',
  title: 'Winter by the water',
  startOn: '2025-01-05',
  endOn: '2025-06-30',
};
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

async function captureScreenshot(
  target: Page | Locator,
  testInfo: TestInfo,
  fileName: string,
  options?: { fullPage?: boolean },
): Promise<void> {
  const outputPath = testInfo.outputPath(fileName);
  await target.screenshot({ path: outputPath, ...options });
  const exportDir = process.env.SCREENSHOT_EXPORT_DIR;
  if (exportDir) {
    fs.mkdirSync(exportDir, { recursive: true });
    fs.copyFileSync(outputPath, path.join(exportDir, fileName));
  }
}

function annualItems2025() {
  return [
    {
      kind: 'MEMORY',
      effectiveDate: '2025-01-12T00:00:00Z',
      memory: {
        id: 'memory-winter-walk',
        title: 'Winter walk by the lake',
        happenedOn: '2025-01-12',
        createdAt: '2025-01-12T12:00:00Z',
        author: ME,
        capabilities: CAPABILITIES,
        attachments: [
          {
            id: 'attachment-winter-walk',
            position: 0,
            status: 'READY',
            mediaType: 'IMAGE',
            mimeType: 'image/png',
            hasThumbnail: true,
            isSensitive: false,
            width: 1200,
            height: 750,
            size: 1024,
          },
        ],
      },
    },
    {
      kind: 'HEART_MOMENT',
      effectiveDate: '2025-03-08T00:00:00Z',
      heartMoment: {
        id: 'heart-spring-note',
        text: 'A note worth keeping',
        emotion: 'GRATEFUL',
        happenedOn: '2025-03-08',
        createdAt: '2025-03-08T18:00:00Z',
        author: PARTNER,
        capabilities: CAPABILITIES,
        attachment: null,
      },
    },
    {
      kind: 'MILESTONE',
      effectiveDate: '2025-06-17T00:00:00Z',
      milestone: {
        id: 'milestone-anniversary',
        title: 'Our anniversary',
        happenedOn: '2025-06-17',
        createdAt: '2025-06-17T09:00:00Z',
        author: ME,
        capabilities: CAPABILITIES,
      },
    },
    {
      kind: 'MEMORY',
      effectiveDate: '2025-12-14T00:00:00Z',
      memory: {
        id: 'memory-winter-market',
        title: 'Evening at the winter market',
        happenedOn: '2025-12-14',
        createdAt: '2025-12-14T20:00:00Z',
        author: PARTNER,
        capabilities: CAPABILITIES,
        attachments: [],
      },
    },
  ];
}

async function installMocks(page: Page): Promise<void> {
  await page.route('**/api/v1/**', async (route) => {
    if (await fulfillDefaultAppIcon(route)) return;
    const request = route.request();
    const method = request.method();
    const url = new URL(request.url());
    const pathname = url.pathname;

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
        account: ME,
        tokens: {
          accessExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
          accessToken: 'story-years-access-token',
          refreshExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
          refreshToken: 'story-years-refresh-token',
        },
      });
      return;
    }

    if (method === 'GET' && pathname === '/api/v1/auth/me') {
      await fulfillJson(ME);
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
        createdAt: '2023-06-17T00:00:00Z',
        partners: [ME, PARTNER],
      });
      return;
    }

    if (method === 'GET' && pathname === `/api/v1/spaces/${SPACE_ID}/profile`) {
      await fulfillJson({
        spaceId: SPACE_ID,
        version: 1,
        relationshipStartedOn: '2023-06-17',
        showRelationshipDuration: true,
      });
      return;
    }

    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/profile-preferences`
    ) {
      await fulfillJson({ items: [] });
      return;
    }

    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/profiles/${ACCOUNT_ID}`
    ) {
      await fulfillJson({
        accountId: ACCOUNT_ID,
        createdAt: '2023-06-17T00:00:00Z',
        displayName: ME.displayName,
        id: PROFILE_ID,
        preferences: [],
        profileAttachmentId: null,
        updatedAt: '2023-06-17T00:00:00Z',
        version: 1,
      });
      return;
    }

    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/profiles/${PARTNER_ID}`
    ) {
      await fulfillJson({
        accountId: PARTNER_ID,
        createdAt: '2023-06-17T00:00:00Z',
        displayName: PARTNER.displayName,
        id: '44444444-4444-4444-8444-444444444444',
        preferences: [],
        profileAttachmentId: null,
        updatedAt: '2023-06-17T00:00:00Z',
        version: 1,
      });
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
      method === 'POST' &&
      pathname.includes('/attachments/') &&
      pathname.endsWith('/read-access')
    ) {
      const match = pathname.match(/\/attachments\/([^/]+)\/read-access/);
      const attachmentId = match ? match[1] : 'attachment';
      await fulfillJson({
        method: 'STREAM',
        url: `/api/v1/spaces/${SPACE_ID}/attachments/${attachmentId}/content`,
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      });
      return;
    }

    if (
      method === 'GET' &&
      pathname.includes('/attachments/') &&
      pathname.endsWith('/content')
    ) {
      const id = pathname.split('/attachments/')[1].split('/')[0];
      await route.fulfill(
        PHOTOS[id]
          ? { status: 200, contentType: 'image/webp', body: PHOTOS[id] }
          : { status: 200, contentType: 'image/png', body: TINY_PNG },
      );
      return;
    }

    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/timeline`
    ) {
      const year = url.searchParams.get('year');
      const items = year === '2025' ? annualItems2025() : [];
      const chapters = year === null || year === '2025';
      // The whole-diary month index: what each year holds.
      const months = [
        { month: '2026-12', count: 3 },
        { month: '2026-05', count: 45 },
        { month: '2025-12', count: 1 },
        { month: '2025-06', count: 1 },
        { month: '2025-03', count: 1 },
        { month: '2025-01', count: 1 },
        { month: '2024-04', count: 1 },
      ].filter((entry) => year === null || entry.month.startsWith(year));
      await fulfillJson({
        items,
        yearPhotos:
          url.searchParams.get('includeYearPhotos') === 'true'
            ? [
                {
                  year: 2026,
                  kind: 'MEMORY',
                  momentId: 'memory-2026',
                  attachmentId: 'year-2026',
                  hasThumbnail: true,
                },
                {
                  year: 2025,
                  kind: 'MEMORY',
                  momentId: 'memory-winter-walk',
                  attachmentId: 'attachment-winter-walk',
                  hasThumbnail: true,
                },
              ]
            : [],
        chapterMarkers:
          year === '2025' ? [{ ...WINTER_CHAPTER, position: 0 }] : [],
        chapterPeriods: year === '2025' ? [WINTER_CHAPTER] : [],
        monthIndex:
          url.searchParams.get('includeChapters') === 'true' &&
          !url.searchParams.get('cursor')
            ? { months, chapters: chapters ? [WINTER_CHAPTER] : [] }
            : null,
        availableYears: AVAILABLE_YEARS,
        hasMore: false,
        nextCursor: null,
      });
      return;
    }

    await fulfillJson({}, 200);
  });
}

async function signIn(page: Page, target = '/story/years'): Promise<void> {
  await page.goto(target);
  await page.getByLabel(de.login.email).fill('lea@example.org');
  await page.getByLabel(de.login.password).fill('a-long-enough-test-password');
  await page.getByRole('button', { name: de.login.submit }).click();
  await expect(page.getByLabel(de.login.email)).toHaveCount(0);
}

async function openAnnualDetail(page: Page): Promise<void> {
  await signIn(page, '/story/years/2025');
  await page.goto('/story/years/2025');
  await page.waitForSelector('.story-year-months');
}

function expectNoHorizontalOverflow(page: Page): Promise<void> {
  return expect
    .poll(() =>
      page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
    )
    .toBe(true);
}

test.describe('Our Years Product Reference (#868)', () => {
  test('390-class index uses authoritative available years and captures Compact evidence', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installMocks(page);
    await signIn(page);
    await page.goto('/story/years');

    await expect(
      page.getByRole('heading', { name: de.storyYears.title, level: 1 }),
    ).toBeVisible();
    await expect(page.locator('.story-year-link')).toHaveCount(3);
    await expect(
      page.getByRole('link', {
        name: de.storyYears.openYear.replace('{{year}}', '2025'),
      }),
    ).toBeVisible();
    await expectNoHorizontalOverflow(page);

    await captureScreenshot(
      page,
      testInfo,
      '01-story-years-index-390-light.png',
      { fullPage: true },
    );
  });

  test('390-class annual detail is chronological, differentiated, and captures Light evidence', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installMocks(page);
    await openAnnualDetail(page);

    await expect(
      page.getByRole('heading', {
        name: '2025',
        level: 1,
      }),
    ).toBeVisible();
    const months = page.locator('.story-year-month-header h2');
    await expect(months).toHaveCount(4);
    await expect(page.locator('.story-card-memory')).toHaveCount(2);
    await expect(page.locator('.story-card-heart-moment')).toHaveCount(1);
    await expect(page.locator('.story-card-milestone')).toHaveCount(1);
    await expect(page.locator('.story-card-memory.has-image')).toHaveCount(1);

    const cards = page.locator('.story-card');
    await expect(cards.first()).toContainText('Winter walk by the lake');
    await expect(cards.last()).toContainText('Evening at the winter market');
    await expectNoHorizontalOverflow(page);

    await captureScreenshot(
      page,
      testInfo,
      '02-story-year-2025-390-light.png',
      { fullPage: true },
    );
  });

  test('390-class annual detail captures Dark evidence', async ({
    page,
  }, testInfo) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.addInitScript(() =>
      window.localStorage.setItem('eimir.theme', 'system'),
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await installMocks(page);
    await openAnnualDetail(page);

    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await captureScreenshot(page, testInfo, '03-story-year-2025-390-dark.png', {
      fullPage: true,
    });
  });

  test('320 CSS px reflows without horizontal overflow', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await installMocks(page);
    await openAnnualDetail(page);
    await expectNoHorizontalOverflow(page);

    await captureScreenshot(
      page,
      testInfo,
      '04-story-year-2025-320-reflow.png',
      { fullPage: true },
    );
  });

  test('1440 Expanded preserves the same annual story hierarchy', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installMocks(page);
    await openAnnualDetail(page);

    await expect(page.locator('.story-year-months')).toBeVisible();
    await expect(page.locator('.story-card')).toHaveCount(4);
    await captureScreenshot(
      page,
      testInfo,
      '05-story-year-2025-1440-expanded.png',
      { fullPage: true },
    );
  });

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`annual archive is axe-clean at 390x844 in ${colorScheme} mode`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await page.addInitScript(() =>
        window.localStorage.setItem('eimir.theme', 'system'),
      );
      await page.setViewportSize({ width: 390, height: 844 });
      await installMocks(page);
      await openAnnualDetail(page);

      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(results.violations).toEqual([]);
    });
  }

  async function installFreeFilms(page: Page, status = 200): Promise<void> {
    await page.route(`**/api/v1/spaces/${SPACE_ID}/recaps?**`, (route) =>
      status === 200
        ? route.fulfill({
            json: {
              canCompose: false,
              editions: [],
              periods: [],
              hasMore: false,
            },
          })
        : route.fulfill({ status, json: { title: 'Unavailable', status } }),
    );
  }

  for (const [width, scheme, large] of [
    [360, 'light', true],
    [390, 'dark', false],
    [430, 'light', false],
    [1280, 'light', false],
  ] as const) {
    test(`Free shows every year and one pitch at ${width} ${scheme}`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 844 });
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await page.addInitScript(() =>
        window.localStorage.setItem('eimir.theme', 'system'),
      );
      await installMocks(page);
      await installFreeFilms(page);
      await signIn(page);
      await page.goto('/story/years');
      await expect(page.locator('.story-year-link')).toHaveCount(3);
      // 2026 and 2025 have a year photo; 2024 stands as a tinted card.
      await expect(page.locator('.story-year-link img')).toHaveCount(2);
      await expect(page.locator('.story-year-film')).toHaveCount(0);
      const pitch = page.locator('.story-films-pitch');
      await expect(pitch).toContainText(de.storyYears.pitchTitle);
      if (large)
        await page.addStyleTag({
          content: 'html { font-size: 200% !important; }',
        });
      await expectNoHorizontalOverflow(page);
      await captureScreenshot(
        page,
        testInfo,
        `06-years-free-${width}-${scheme}.png`,
        { fullPage: true },
      );
      const results = await new AxeBuilder({ page })
        .include('.story-years-page')
        .analyze();
      expect(results.violations).toEqual([]);
      await page
        .getByRole('link', {
          name: de.storyYears.openYear.replace('{{year}}', '2025'),
        })
        .click();
      await expect(page.locator('.story-year-months')).toBeVisible();
      // The pitch stands once, and nothing on the year page asks for Pro.
      await expect(pitch).toHaveCount(0);
      await expect(page.locator('.story-month-film')).toHaveCount(0);
      await expectNoHorizontalOverflow(page);
    });
  }

  test('unreachable films never hide the years', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installMocks(page);
    await installFreeFilms(page, 503);
    await signIn(page);
    await page.goto('/story/years');
    await expect(page.locator('.story-year-link')).toHaveCount(3);
    const notice = page.locator('.story-films-notice');
    await expect(notice).toContainText(de.storyYears.filmsUnavailable);
    await expect(page.locator('.story-films-pitch')).toHaveCount(0);
    await installFreeFilms(page);
    await notice.getByRole('button', { name: de.common.retry }).click();
    await expect(page.locator('.story-films-pitch')).toBeVisible();
    await expect(notice).toHaveCount(0);
  });

  test('the menu opens the diary of the year and explains the films', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installMocks(page);
    await openAnnualDetail(page);
    const menu = page.getByRole('button', { name: de.storyYears.menu });
    await menu.click();
    const sheet = page.getByRole('dialog');
    await sheet.getByRole('button', { name: recapCopy.about }).click();
    await expect(sheet).toContainText(recapCopy.aboutBody);
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await expect(menu).toBeFocused();
    await menu.click();
    await sheet.getByRole('button', { name: de.storyYears.diary }).click();
    await expect(page).toHaveURL(/\/story\?tab=timeline&year=2025&order=ASC$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/story\/years\/2025$/);
  });

  /** A ready film; `photo` names its highlight's picture. */
  function edition(
    id: string,
    year: number,
    month: number | null,
    options: { photo?: string; growing?: boolean } = {},
  ) {
    const startsOn = `${year}-${String(month ?? 1).padStart(2, '0')}-01`;
    return {
      id,
      kind: month ? 'MONTH' : 'YEAR',
      year,
      month: month ?? 0,
      variant: 0,
      version: 1,
      startsOn,
      throughOn: month ? startsOn : `${year}-12-31`,
      isPartial: options.growing ?? false,
      status: 'READY',
      theme: 'MOMENTS',
      generatedAt: '2026-12-01T10:00:00Z',
      savedAt: options.growing ? null : '2026-12-01T10:00:00Z',
      locale: 'de-DE',
      headline: null,
      introduction: null,
      sources: options.photo
        ? [
            {
              key: `MEMORY:${id}`,
              id: `memory-${id}`,
              kind: 'MEMORY',
              occurredOn: startsOn,
              version: 1,
              title: 'Winter walk by the lake',
              excerpt: null,
              previewAttachmentId: options.photo,
              previewIsSensitive: false,
              available: true,
            },
          ]
        : [],
      reflections: [],
      ownDraft: null,
    };
  }

  /** Pro: films for 2026 (growing, no photos yet) and a full 2025. */
  async function installProFilms(page: Page): Promise<void> {
    const films = [
      edition('film-2026', 2026, null, { growing: true }),
      edition('film-2026-12', 2026, 12, { growing: true }),
      edition('film-2025', 2025, null, { photo: 'film-2025' }),
      edition('film-2025-01', 2025, 1, { photo: 'film-2025-01' }),
      edition('film-2025-03', 2025, 3, { photo: 'film-2025-03' }),
      edition('film-2025-06', 2025, 6),
      edition('film-2025-12', 2025, 12, { photo: 'film-2025-12' }),
    ];
    await page.route(`**/api/v1/spaces/${SPACE_ID}/recaps?**`, (route) => {
      const search = new URL(route.request().url()).searchParams;
      const kind = search.get('kind');
      const year = search.get('year');
      return route.fulfill({
        json: {
          canCompose: true,
          editions: films.filter(
            (film) =>
              (!kind || film.kind === kind) &&
              (!year || String(film.year) === year),
          ),
          periods: [],
          hasMore: false,
        },
      });
    });
  }

  for (const [width, scheme] of [
    [360, 'light'],
    [390, 'light'],
    [390, 'dark'],
    [430, 'light'],
    [1280, 'light'],
    [1280, 'dark'],
  ] as const) {
    test(`years and recap films follow the approved design at ${width} ${scheme}`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 844 });
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await page.addInitScript(() =>
        window.localStorage.setItem('eimir.theme', 'system'),
      );
      await installMocks(page);
      await installProFilms(page);
      await signIn(page);
      await page.goto('/story/years');

      // The newest month film is called after its month and lends the
      // year's photo while it has none of its own.
      const newest = page.locator('.story-film-card');
      await expect(newest.locator('strong')).toHaveText('Dezember 2026');
      await expect(newest).toContainText(de.storyYears.growing);
      await expect(newest.locator('.place-photo img')).toBeVisible();
      await expect(newest.locator('.eimir-icon')).toHaveCount(0);

      // One wide card per year with its size; "Film" only with a year film.
      const years = page.locator('.story-year-link');
      await expect(years).toHaveCount(3);
      await expect(years.nth(0)).toContainText('48 Momente');
      await expect(years.nth(0)).toContainText(de.storyYears.film);
      await expect(years.nth(1)).toContainText('4 Momente');
      await expect(years.nth(2)).toContainText('1 Moment');
      await expect(years.nth(2)).not.toContainText(de.storyYears.film);
      await expect(years.nth(2)).toHaveClass(/story-year-link-plain/);
      await expect(years.nth(2).locator('img, .eimir-icon')).toHaveCount(0);
      await expect(years.nth(1).locator('img')).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await captureScreenshot(
        page,
        testInfo,
        `07-years-films-index-${width}-${scheme}.png`,
        { fullPage: true },
      );
      expect(
        (await new AxeBuilder({ page }).include('.story-years-page').analyze())
          .violations,
      ).toEqual([]);

      await page
        .getByRole('link', {
          name: de.storyYears.openYearWithFilm.replace('{{year}}', '2025'),
        })
        .click();
      await expect(page.locator('.story-year-months')).toBeVisible();

      // Every month film in one row, oldest first; a month without a photo
      // keeps its tinted card with the album glyph.
      const strip = page.locator('.story-month-films');
      await expect(
        strip.getByRole('heading', { name: de.storyYears.months }),
      ).toBeVisible();
      const cards = strip.locator('.story-month-film');
      await expect(cards).toHaveText(['Januar', 'März', 'Juni', 'Dezember']);
      await expect(cards.first()).toHaveAttribute(
        'href',
        '/story/recaps/film-2025-01',
      );
      await expect(cards.nth(2).locator('img')).toHaveCount(0);
      await expect(cards.nth(2).locator('.eimir-icon')).toBeVisible();
      await expect(cards.first().locator('img').first()).toBeVisible();
      await expect(
        page.locator('.story-year-month-header .story-month-film'),
      ).toHaveCount(0);

      // Chapters as in the diary: begun once, ended once, nothing between.
      await expect(page.locator('.diary-chapter-periods')).toHaveCount(0);
      await expect(page.locator('.diary-chapter-end')).toHaveText([
        `${WINTER_CHAPTER.title} endet`,
      ]);
      await expect(
        page
          .locator('.story-year-month')
          .filter({ hasText: 'März 2025' })
          .getByText(WINTER_CHAPTER.title),
      ).toHaveCount(0);
      await expect(
        page
          .locator('.story-year-month')
          .filter({ hasText: 'Juni 2025' })
          .locator('.diary-chapter-end'),
      ).toHaveCount(1);
      await expectNoHorizontalOverflow(page);
      await captureScreenshot(
        page,
        testInfo,
        `08-year-2025-films-${width}-${scheme}.png`,
        { fullPage: true },
      );
      expect(
        (
          await new AxeBuilder({ page })
            .include('.story-year-page')
            // As the annual archive check above: the diary list's own
            // best-practice findings are not this page's.
            .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
            .analyze()
        ).violations,
      ).toEqual([]);

      // A growing year film without its own photo shows the year's photo.
      await page.goto('/story/years/2026');
      const yearFilm = page.locator('.story-film-card');
      await expect(yearFilm).toContainText('Euer Jahr 2026');
      await expect(yearFilm.locator('.place-photo img')).toBeVisible();
      await expect(page.locator('.story-month-film')).toHaveText(['Dezember']);
    });
  }
});
