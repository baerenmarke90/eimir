import { expect, type Page, test } from '@playwright/test';
import diaryMonths from '../../src/i18n/locales/diaryMonths';
import AxeBuilder from '../support/axe';
import {
  CAPABILITIES,
  captureScreenshot,
  installMocks,
  ME,
  SPACE_ID,
  signIn,
} from '../support/storyTimelineFixture';

/**
 * The diary names a chapter once where it starts and marks where it ends; the
 * month title opens "Jump to month" with every month and every chapter, and a
 * jump loads older pages until the month is there. Fictional data only;
 * screenshots go to SCREENSHOT_EXPORT_DIR when set.
 */

type Scheme = 'light' | 'dark';

const memory = (id: string, title: string, on: string) => ({
  kind: 'MEMORY',
  effectiveDate: `${on}T10:00:00Z`,
  memory: {
    id,
    title,
    happenedOn: on,
    createdAt: `${on}T10:00:00Z`,
    author: ME,
    capabilities: CAPABILITIES,
    visibility: 'SHARED',
    attachments: [],
  },
});

const SUMMER = {
  id: 'chapter-summer',
  title: 'Our summer',
  startOn: '2026-05-05',
  endOn: '2026-10-03',
};
const COOKING = {
  id: 'chapter-cooking',
  title: 'Cooking evenings',
  startOn: '2026-06-05',
  endOn: null,
};
const WEEKEND = {
  id: 'chapter-weekend',
  title: 'A weekend by the sea',
  startOn: '2026-08-07',
  endOn: '2026-08-09',
};
const MOVE = {
  id: 'chapter-move',
  title: 'The move',
  startOn: '2025-11-20',
  endOn: '2026-02-10',
};

// Newest first, as the diary reads. The first page ends in July.
const FIRST_PAGE = [
  memory('m-dec', 'Breakfast on the balcony', '2026-12-01'),
  memory('m-nov-a', 'First snow at the lake', '2026-11-28'),
  memory('m-nov-b', 'Lantern walk', '2026-11-11'),
  memory('m-oct-a', 'Pumpkin soup for everyone', '2026-10-19'),
  memory('m-oct-b', 'Autumn market', '2026-10-04'),
  memory('m-sep', 'Camping by the river', '2026-09-14'),
  memory('m-aug-a', 'Film night on the sofa', '2026-08-14'),
  memory('m-aug-b', 'Dunes at sunset', '2026-08-08'),
  memory('m-jul', 'Old town at night', '2026-07-22'),
];
const SECOND_PAGE = [
  memory('m-jun', 'Our first cooking evening', '2026-06-05'),
  memory('m-may', 'Picnic in the park', '2026-05-16'),
  memory('m-mar', 'Spring walk', '2026-03-08'),
  memory('m-feb', 'Keys handed back', '2026-02-12'),
  memory('m-jan', 'Boxes everywhere', '2026-01-03'),
  memory('m-dec25', 'Christmas in the new flat', '2025-12-24'),
  memory('m-nov25', 'Signing the lease', '2025-11-22'),
];

const MONTH_INDEX = {
  months: [
    ...[...FIRST_PAGE, ...SECOND_PAGE]
      .reduce((counts, item) => {
        const month = item.effectiveDate.slice(0, 7);
        counts.set(month, (counts.get(month) ?? 0) + 1);
        return counts;
      }, new Map<string, number>())
      .entries(),
  ].map(([month, count]) => ({ month, count })),
  chapters: [WEEKEND, COOKING, SUMMER, MOVE],
};

async function installDiary(page: Page) {
  const requests: Array<string | null> = [];
  await installMocks(page);
  // Registered later, so it answers the timeline before the shared fixture.
  await page.route(`**/api/v1/spaces/${SPACE_ID}/timeline**`, async (route) => {
    const cursor = new URL(route.request().url()).searchParams.get('cursor');
    requests.push(cursor);
    const body =
      cursor === 'page-2'
        ? {
            items: SECOND_PAGE,
            hasMore: false,
            nextCursor: null,
            // Cooking and summer start after the June and May entries.
            chapterMarkers: [
              { ...COOKING, position: 1 },
              { ...SUMMER, position: 3 },
              { ...MOVE, position: 9 },
            ],
            chapterPeriods: [SUMMER, COOKING, MOVE],
          }
        : {
            items: FIRST_PAGE,
            hasMore: true,
            nextCursor: 'page-2',
            chapterMarkers: [{ ...WEEKEND, position: 8 }],
            chapterPeriods: [WEEKEND, COOKING, SUMMER],
            monthIndex: MONTH_INDEX,
          };
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });
  });
  return requests;
}

async function openDiary(
  page: Page,
  viewport: { width: number; height: number },
  scheme: Scheme = 'light',
) {
  await page.emulateMedia({ colorScheme: scheme });
  await page.setViewportSize(viewport);
  await page.addInitScript(() =>
    window.localStorage.setItem('eimir.theme', 'system'),
  );
  const requests = await installDiary(page);
  await signIn(page);
  await page.goto('/story?tab=timeline');
  await page.waitForSelector('[data-diary-month="2026-12"]');
  await page.evaluate(() => document.fonts.ready);
  return requests;
}

const month = (page: Page, key: string) =>
  page.locator(`[data-diary-month="${key}"]`);
const entries = (count: number) =>
  (count === 1 ? diaryMonths.entries_one : diaryMonths.entries_other).replace(
    '{{count}}',
    String(count),
  );
// Month names come from the platform's locale data, as in the app.
const monthName = (key: string, withYear = true) =>
  new Intl.DateTimeFormat('de-DE', {
    month: 'long',
    year: withYear ? 'numeric' : undefined,
    timeZone: 'UTC',
  }).format(new Date(`${key}-01T00:00:00Z`));
const monthButton = (key: string, count: number) =>
  diaryMonths.monthButton
    .replace('{{month}}', monthName(key))
    .replace('{{entries}}', count ? entries(count) : diaryMonths.noEntries);
const range = (start: string, end: string) =>
  diaryMonths.chapterRange.replace('{{start}}', start).replace('{{end}}', end);
const ends = (title: string) =>
  diaryMonths.chapterEnds.replace('{{title}}', title);

async function openSheet(page: Page, key = '2026-12') {
  await month(page, key).locator('.story-month-jump').click();
  const sheet = page.getByRole('dialog', { name: diaryMonths.jumpTitle });
  await expect(sheet).toBeVisible();
  return sheet;
}

test.describe('Diary chapter bands and month picker', () => {
  test('a chapter has one band where it starts and a quiet marker where it ends', async ({
    page,
  }) => {
    await openDiary(page, { width: 390, height: 844 });
    // The weekend starts and ends in August: band and end marker.
    const august = month(page, '2026-08');
    await expect(august.locator('.chapter-diary-marker')).toHaveCount(1);
    await expect(august.locator('.chapter-diary-marker')).toContainText(
      diaryMonths.chapterBegins,
    );
    await expect(august.locator('.diary-chapter-end')).toHaveText(
      ends(WEEKEND.title),
    );
    // The summer runs through September without any band there.
    await expect(
      month(page, '2026-09').locator('.chapter-diary-marker'),
    ).toHaveCount(0);
    await expect(
      month(page, '2026-09').locator('.diary-chapter-end'),
    ).toHaveCount(0);
    await expect(
      month(page, '2026-10').locator('.diary-chapter-end'),
    ).toHaveText(ends(SUMMER.title));
    // No month repeats the chapters that are merely running.
    await expect(
      page.locator('.story-timeline-months .diary-chapter-periods'),
    ).toHaveCount(0);
    // The end marker follows the month's entries.
    const lastChild = await month(page, '2026-10').evaluate(
      (section) => section.lastElementChild?.className,
    );
    expect(lastChild).toBe('diary-chapter-end');
  });

  test('the month title opens the picker with counts, the current month and every chapter', async ({
    page,
  }) => {
    await openDiary(page, { width: 390, height: 844 });
    const trigger = month(page, '2026-12').locator('.story-month-jump');
    await expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
    const box = await trigger.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(24);
    const sheet = await openSheet(page);
    await expect(sheet.getByRole('heading', { level: 3 })).toHaveText([
      '2026',
      '2025',
      diaryMonths.chapters,
    ]);
    const december = sheet.getByRole('button', {
      name: monthButton('2026-12', 1),
    });
    await expect(december).toHaveAttribute('aria-current', 'date');
    await expect(december).toBeFocused();
    await expect(
      sheet.getByRole('button', { name: monthButton('2026-11', 2) }),
    ).toBeEnabled();
    await expect(
      sheet.getByRole('button', {
        name: monthButton('2026-04', 0),
      }),
    ).toBeDisabled();
    for (const button of await sheet.locator('button:not([disabled])').all()) {
      const size = await button.boundingBox();
      expect(size?.height ?? 0).toBeGreaterThanOrEqual(43.5);
    }
    await expect(sheet.locator('.diary-month-chapters button')).toHaveText([
      `${WEEKEND.title}${monthName('2026-08', false)}`,
      `${COOKING.title}${diaryMonths.chapterRunning.replace('{{month}}', monthName('2026-06', false))}`,
      `${SUMMER.title}${range(monthName('2026-05', false), monthName('2026-10', false))}`,
      `${MOVE.title}${range(monthName('2025-11'), monthName('2026-02', false))}`,
    ]);
    const result = await new AxeBuilder({ page })
      .include('.diary-month-sheet')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(result.violations).toEqual([]);

    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test('a chapter on a page not loaded yet loads it, scrolls there and moves focus', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const requests = await openDiary(page, { width: 390, height: 844 });
    await expect(month(page, '2025-11')).toHaveCount(0);
    const sheet = await openSheet(page);
    await sheet.getByRole('button', { name: new RegExp(MOVE.title) }).click();
    await expect(sheet).toBeHidden();
    const target = month(page, '2025-11');
    await expect(target.locator('.story-month-jump')).toBeFocused();
    expect(requests).toContain('page-2');
    // Reduced motion: the month is already in place, not on its way. The
    // oldest month sits at the end of the page, so it can stop below the top.
    await expect(target.locator('.story-month-jump')).toBeInViewport();
    const settled = await page.evaluate(() => window.scrollY);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.scrollY)).toBe(settled);
    await expect(target.locator('.chapter-diary-marker')).toContainText(
      MOVE.title,
    );
    await expect(
      month(page, '2026-02').locator('.diary-chapter-end'),
    ).toHaveText(ends(MOVE.title));
    // Across the year boundary no month between start and end has a band.
    for (const key of ['2026-01', '2025-12'])
      await expect(
        month(page, key).locator('.chapter-diary-marker'),
      ).toHaveCount(0);

    // The picker now starts at the month in view.
    const again = await openSheet(page, '2025-11');
    await expect(
      again.getByRole('button', { name: monthButton('2025-11', 1) }),
    ).toHaveAttribute('aria-current', 'date');
    await again
      .getByRole('button', { name: monthButton('2026-09', 1) })
      .click();
    const september = month(page, '2026-09');
    await expect(september.locator('.story-month-jump')).toBeFocused();
    await expect(september.locator('.story-month-jump')).toBeInViewport();
    const top = await september.evaluate(
      (node) => node.getBoundingClientRect().top,
    );
    expect(Math.abs(top)).toBeLessThan(80);
  });

  const SHOTS = [
    { name: '360', width: 360, height: 780 },
    { name: '390', width: 390, height: 844 },
    { name: '430', width: 430, height: 932 },
    { name: '1280', width: 1280, height: 900 },
  ];
  for (const shot of SHOTS)
    for (const scheme of ['light', 'dark'] as const)
      test(`evidence at ${shot.name} ${scheme}`, async ({ page }, testInfo) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await openDiary(page, shot, scheme);
        expect(
          await page.evaluate(
            () =>
              document.documentElement.scrollWidth -
              document.documentElement.clientWidth,
          ),
        ).toBeLessThanOrEqual(0);
        await month(page, '2026-12').scrollIntoViewIfNeeded();
        await captureScreenshot(
          page,
          testInfo,
          `diary-months-${shot.name}-${scheme}-top.png`,
        );
        await month(page, '2026-10')
          .locator('.diary-chapter-end')
          .scrollIntoViewIfNeeded();
        await captureScreenshot(
          page,
          testInfo,
          `diary-months-${shot.name}-${scheme}-chapter-end.png`,
        );
        await month(page, '2026-08').scrollIntoViewIfNeeded();
        await captureScreenshot(
          page,
          testInfo,
          `diary-months-${shot.name}-${scheme}-chapter-start.png`,
        );
        const sheet = await openSheet(page, '2026-08');
        await expect(
          sheet.getByRole('button', { name: monthButton('2026-08', 2) }),
        ).toHaveAttribute('aria-current', 'date');
        await captureScreenshot(
          page,
          testInfo,
          `diary-months-${shot.name}-${scheme}-sheet.png`,
        );
        await sheet
          .getByRole('button', { name: new RegExp(SUMMER.title) })
          .click();
        await expect(
          month(page, '2026-05').locator('.story-month-jump'),
        ).toBeFocused();
        await captureScreenshot(
          page,
          testInfo,
          `diary-months-${shot.name}-${scheme}-after-jump.png`,
        );
      });
});
