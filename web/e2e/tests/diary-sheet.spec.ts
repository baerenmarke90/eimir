import { expect, type Page, test } from '@playwright/test';
import people from '../../src/i18n/locales/people';
import photoPlaces from '../../src/i18n/locales/photoPlaces';
import { serveAppearance } from '../support/appearanceServer';
import AxeBuilder from '../support/axe';
import { pinDiaryLayout } from '../support/diaryLayout';
import {
  captureScreenshot,
  installMocks,
  signIn,
} from '../support/storyTimelineFixture';

/**
 * The page an entry is written and read on follows Appearance > Momente. Fixture
 * data is synthetic; screenshots go to SCREENSHOT_EXPORT_DIR when set.
 */

const BACKGROUNDS = [
  'paper',
  'plain',
  'flowers',
  'linen',
  'kraft',
  'pair',
  'evening',
  'seasons',
] as const;

const MEMORY = '/story/memories/mem-canal';
const HEART = '/story/heart-moments/hm-love';
const PAGES: Record<string, string> = {
  memory: MEMORY,
  heart: HEART,
  milestone: '/story/milestones/ms-2years',
  'memory-new': '/story/memories/new',
  // The one moment editor, opened as a feeling or a milestone.
  'heart-new': '/story/memories/new?kind=feeling',
  'milestone-new': '/story/memories/new?kind=milestone',
};

const PERSON_IDS = ['person-1', 'person-2', 'person-3'];
const NAMES = ['Ada', 'Ben', 'Cleo'];
const AUTHOR = { id: 'author-1', displayName: 'Alex', isFormerMember: false };
const CAPABILITIES = { canEdit: true, canDelete: true, canComment: true };

function place(index: number) {
  return {
    id: `place-${index}`,
    name: `Place ${index}`,
    address: 'Lakeside 1',
    city: null,
    description: null,
    latitude: 53.5,
    longitude: 9.9,
    geocodingSource: null,
    version: 1,
    createdAt: '2026-05-12T08:30:00Z',
    updatedAt: '2026-05-12T08:30:00Z',
    createdBy: AUTHOR.id,
    creator: AUTHOR,
    capabilities: CAPABILITIES,
  };
}

async function open(
  page: Page,
  path: string,
  {
    background = 'paper',
    scheme = 'light',
    width = 390,
    places = 0,
    persons = 0,
  }: {
    background?: string;
    scheme?: 'light' | 'dark';
    width?: number;
    places?: number;
    persons?: number;
  } = {},
): Promise<void> {
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
  await page.setViewportSize({ width, height: width < 800 ? 844 : 900 });
  await page.addInitScript(() =>
    window.localStorage.setItem('eimir.theme', 'system'),
  );
  await installMocks(page);
  await serveAppearance(page, {
    designId: 'connected',
    backgroundId: background,
  });
  await page.route('**/moments/*/*/places**', (route) => {
    // Two pages, so the short line has to read on to know how many there are.
    const cursor = new URL(route.request().url()).searchParams.get('cursor');
    const all = Array.from({ length: places }, (_, index) => place(index + 1));
    const items = cursor ? all.slice(2) : all.slice(0, 2);
    const more = !cursor && all.length > 2;
    return route.fulfill({
      json: { items, nextCursor: more ? 'next' : null, hasMore: more },
    });
  });
  await page.route('**/related-persons**', (route) =>
    route.fulfill({
      json: PERSON_IDS.slice(0, persons).map((id, index) => ({
        id,
        displayName: NAMES[index],
        avatarAttachmentId: null,
        birthday: null,
        birthdayYearKnown: false,
        relationship: 'FRIEND',
        showBirthdayOnDashboard: false,
        visibility: 'SHARED',
        version: 1,
        createdAt: '2026-05-12T08:30:00Z',
        updatedAt: '2026-05-12T08:30:00Z',
      })),
    }),
  );
  await page.route('**/memories/mem-canal', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({
          json: {
            id: 'mem-canal',
            spaceId: 'space',
            title: 'Breakfast by the canal',
            body: 'A wonderful morning by the water.',
            tags: ['Morning'],
            happenedOn: '2026-05-12',
            author: AUTHOR,
            authorId: AUTHOR.id,
            attachments: [],
            capabilities: CAPABILITIES,
            personIds: PERSON_IDS.slice(0, persons),
            createdAt: '2026-05-12T08:30:00Z',
            updatedAt: '2026-05-12T08:30:00Z',
            version: 1,
          },
        })
      : route.fallback(),
  );
  await signIn(page);
  await page.evaluate((to) => {
    window.history.pushState({}, '', to);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
  await page.locator('.page-composer, .page-composer-detail').first().waitFor();
  await page.evaluate(() => document.fonts.ready);
}

const ground = (page: Page) => page.locator('.diary-sheet-ground');

async function expectNoOverflow(page: Page) {
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
}

for (const [name, path] of Object.entries(PAGES)) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`${name} lies on the chosen page in ${scheme}`, async ({
      page,
    }, testInfo) => {
      await open(page, path, { scheme });
      await expect(ground(page)).toHaveCount(1);
      await expect(ground(page).locator('.diary-page-paper')).toBeVisible();
      await expectNoOverflow(page);
      const axe = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(axe.violations).toEqual([]);
      await captureScreenshot(
        page,
        testInfo,
        `diary-sheet-${name}-${scheme}.png`,
      );
    });
  }
  test(`${name} keeps the list layout as it was`, async ({ page }) => {
    await pinDiaryLayout(page, 'compact');
    await open(page, path);
    await expect(ground(page)).toHaveCount(0);
    await expect(page.locator('.diary-sheet')).toHaveCount(0);
  });
}

for (const background of BACKGROUNDS) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`words stay readable on ${background} in ${scheme}`, async ({
      page,
    }, testInfo) => {
      await open(page, MEMORY, { background, scheme, places: 1, persons: 1 });
      await expect(
        page.locator(`.diary-sheet-${background}`).first(),
      ).toBeVisible();
      const axe = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(axe.violations).toEqual([]);
      await captureScreenshot(
        page,
        testInfo,
        `diary-sheet-${background}-${scheme}.png`,
      );
    });
  }
}

test('seasons follow the day of the entry', async ({ page }) => {
  await open(page, MEMORY, { background: 'seasons' });
  await expect(ground(page).locator('.diary-page-seasons')).toHaveAttribute(
    'data-season',
    'spring',
  );
});

test('the feeling colours the slip and not the page', async ({ page }) => {
  await open(page, HEART);
  const colour = (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((element) => getComputedStyle(element).backgroundColor);
  expect(await colour('.heart-moment-slip')).not.toBe('rgba(0, 0, 0, 0)');
  expect(await colour('.heart-emotion-page')).toBe('rgba(0, 0, 0, 0)');
});

test('several places share one line that counts all of them', async ({
  page,
}, testInfo) => {
  await open(page, MEMORY, { places: 3, persons: 3 });
  const places = page.getByRole('button', {
    name: photoPlaces.showAll.replace('{{names}}', 'Place 1, Place 2, Place 3'),
  });
  await expect(places).toHaveText('Place 1 +2');
  await places.click();
  const sheet = page.getByRole('dialog', { name: photoPlaces.title });
  await expect(sheet.getByRole('link')).toHaveCount(3);
  await captureScreenshot(page, testInfo, 'diary-sheet-places.png');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(places).toBeFocused();
});

test('a place in the sheet opens the map and Back returns to the line', async ({
  page,
}) => {
  await open(page, MEMORY, { places: 2 });
  const places = page.locator('.moment-summary').first();
  await places.click();
  await page
    .getByRole('dialog', { name: photoPlaces.title })
    .getByRole('link', { name: 'Place 2' })
    .click();
  await expect(page).not.toHaveURL(/mem-canal/);
  await page.goBack();
  await expect(page).toHaveURL(/mem-canal/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(places).toBeVisible();
});

test('several people share one line that opens their profiles', async ({
  page,
}, testInfo) => {
  await open(page, MEMORY, { persons: 3 });
  const line = page.getByRole('button', {
    name: people.with.showAll.replace('{{names}}', NAMES.join(', ')),
  });
  await expect(line).toHaveText('Ada +2');
  await line.click();
  const sheet = page.getByRole('dialog', { name: people.with.tool });
  await captureScreenshot(page, testInfo, 'diary-sheet-people.png');
  await sheet.getByRole('link', { name: 'Ben' }).click();
  await expect(page).toHaveURL(/\/more\/people\/person-2/);
});

test('one place and one person keep their direct links', async ({ page }) => {
  await open(page, MEMORY, { places: 1, persons: 1 });
  await expect(page.getByRole('link', { name: 'Place 1' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ada' })).toBeVisible();
  await expect(page.locator('.moment-summary')).toHaveCount(0);
});

test('the list layout shows every place and person', async ({ page }) => {
  await pinDiaryLayout(page, 'compact');
  await open(page, MEMORY, { places: 2, persons: 3 });
  await expect(page.getByRole('link', { name: 'Place 2' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Cleo' })).toBeVisible();
  await expect(page.locator('.moment-summary')).toHaveCount(0);
});

test('more contrast shows the flat page', async ({ page }) => {
  await page.emulateMedia({ contrast: 'more' });
  await open(page, MEMORY, { background: 'kraft' });
  await expect(ground(page).locator('.diary-page')).toBeHidden();
  await expect(ground(page).locator('.diary-sheet-book')).toBeHidden();
});

for (const [name, path] of Object.entries(PAGES)) {
  test(`${name} fits 360 with large text and 1280`, async ({
    page,
  }, testInfo) => {
    await open(page, path, { width: 1280, places: 2, persons: 3 });
    await expectNoOverflow(page);
    await captureScreenshot(page, testInfo, `diary-sheet-${name}-1280.png`);
    await page.setViewportSize({ width: 360, height: 844 });
    await page.addStyleTag({ content: ':root { font-size: 200%; }' });
    await expectNoOverflow(page);
    await captureScreenshot(page, testInfo, `diary-sheet-${name}-360-200.png`);
  });
}
