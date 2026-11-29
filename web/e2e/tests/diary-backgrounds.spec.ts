import { expect, type Page, type TestInfo, test } from '@playwright/test';
import appearance from '../../src/i18n/locales/appearancePages';
import copy from '../../src/i18n/locales/diaryBackgroundSettings';
import {
  appearanceOption,
  applyAppearance,
  chooseAppearance,
  openAppearance,
} from '../support/appearance';
import AxeBuilder from '../support/axe';
import { pinDiaryLayout } from '../support/diaryLayout';
import {
  captureScreenshot,
  installMocks,
  signIn,
} from '../support/storyTimelineFixture';

/**
 * The personal page behind the Album diary: Büttenpapier by default, Schlicht
 * and six Pro backgrounds. Fixture data is synthetic; screenshots go to
 * SCREENSHOT_EXPORT_DIR when set.
 */

type Scheme = 'light' | 'dark';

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

interface Server {
  background: string;
  version: number;
  pro: boolean;
  writes: number;
}

async function openDiary(
  page: Page,
  {
    background = 'paper',
    pro = true,
    width = 390,
    scheme = 'light',
  }: {
    background?: string;
    pro?: boolean;
    width?: number;
    scheme?: Scheme;
  } = {},
): Promise<Server> {
  const server: Server = { background, version: 1, pro, writes: 0 };
  await page.emulateMedia({ colorScheme: scheme });
  await page.setViewportSize({ width, height: width < 800 ? 844 : 900 });
  await page.addInitScript(() =>
    window.localStorage.setItem('eimir.theme', 'system'),
  );
  await installMocks(page, {
    chapterPeriods: [
      {
        id: 'chapter-weekend',
        title: 'Weekends away',
        startOn: '2026-04-19',
        endOn: '2026-11-06',
      },
    ],
  });
  // Registered last, so these answer before the shared fixture.
  await page.route(/\/appearance\/diary-background$/, (route) => {
    const request = route.request();
    if (request.method() === 'PATCH') {
      const body = request.postDataJSON() as { backgroundId: string };
      server.background = body.backgroundId;
      server.version += 1;
      server.writes += 1;
    }
    return route.fulfill({
      json: { backgroundId: server.background, version: server.version },
      headers: { ETag: `"page:${server.version}"` },
    });
  });
  await page.route(/\/api\/v1\/spaces\/[^/]+\/entitlements$/, (route) =>
    route.fulfill({
      json: {
        spaceId: route.request().url().split('/').at(-2),
        tier: server.pro ? 'PREMIUM' : 'FREE',
        capabilities: server.pro ? ['theme.bespoke_packs'] : [],
      },
    }),
  );
  await signIn(page);
  await page.goto('/story?tab=timeline');
  await page.waitForSelector('.story-timeline .story-card');
  await page.evaluate(() => document.fonts.ready);
  return server;
}

const diary = (page: Page) => page.locator('#momente-diary');

async function expectNoOverflow(page: Page) {
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
}

/** Where the page really ends: its box, cut by the section that clips it. */
async function visibleEdges(page: Page) {
  return diary(page).evaluate((section) => {
    const layer = section.querySelector('.diary-page');
    if (!layer) throw new Error('No diary page is drawn');
    const box = layer.getBoundingClientRect();
    const clip = section.getBoundingClientRect();
    return {
      start: Math.round(Math.max(box.left, clip.left)),
      end: Math.round(Math.min(box.right, clip.right)),
    };
  });
}

async function capture(page: Page, testInfo: TestInfo, name: string) {
  await captureScreenshot(page, testInfo, `diary-background-${name}.png`, {
    fullPage: true,
  });
}

const CHOICE = appearance.moments.background;

const DRAWN: Record<string, RegExp | null> = {
  plain: null,
  seasons: /diary-page-seasons/,
};

for (const background of BACKGROUNDS) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`${background} at 390 ${scheme} is drawn and readable`, async ({
      page,
    }, testInfo) => {
      await openDiary(page, { background, scheme });
      await expect(diary(page)).toHaveAttribute(
        'data-diary-background',
        background,
      );
      const drawn =
        background in DRAWN
          ? DRAWN[background]
          : new RegExp(`diary-page-${background}`);
      const layers = diary(page).locator('.diary-page');
      if (drawn === null) await expect(layers).toHaveCount(0);
      else {
        await expect(layers.first()).toHaveClass(drawn);
        await expect(layers.first()).toBeVisible();
      }
      if (drawn !== null)
        expect(await visibleEdges(page)).toEqual({ start: 0, end: 390 });
      // The layer lies under the entries: it never takes a tap.
      await diary(page).locator('.story-card-link').first().click({
        trial: true,
      });
      await expectNoOverflow(page);
      const axe = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(axe.violations).toEqual([]);
      await capture(page, testInfo, `${background}-390-${scheme}`);
    });
  }
}

for (const width of [360, 430, 1280]) {
  for (const background of ['paper', 'flowers', 'seasons']) {
    test(`${background} at ${width} fits the page`, async ({
      page,
    }, testInfo) => {
      await openDiary(page, { background, width });
      await expect(diary(page).locator('.diary-page').first()).toBeVisible();
      await expectNoOverflow(page);
      await capture(page, testInfo, `${background}-${width}-light`);
    });
  }
}

for (const background of ['flowers', 'seasons']) {
  test(`large text at 360 never scrolls ${background} sideways`, async ({
    page,
  }) => {
    await openDiary(page, { background, width: 360 });
    await page.addStyleTag({ content: ':root { font-size: 200%; }' });
    await expectNoOverflow(page);
  });
}

test('the gutter is part of the diary only once', async ({ page }) => {
  await openDiary(page, { background: 'paper' });
  expect(
    await diary(page).evaluate(
      (element) => getComputedStyle(element).overflowClipMargin,
    ),
  ).toBe('0px');
});

test('the seasons lie under the thread', async ({ page }) => {
  await openDiary(page, { background: 'seasons' });
  // A month with its own stacking context would lift its page over the thread.
  const months = diary(page).locator('.story-year-month');
  expect(
    await months.evaluateAll((all) =>
      all.map((month) => getComputedStyle(month).zIndex),
    ),
  ).toEqual(Array(await months.count()).fill('auto'));
});

test('the list layout keeps the flat page', async ({ page }) => {
  await pinDiaryLayout(page, 'compact');
  await openDiary(page, { background: 'flowers' });
  await expect(diary(page)).toHaveAttribute('data-diary-background', 'plain');
  await expect(diary(page).locator('.diary-page')).toHaveCount(0);
});

test('more contrast shows the flat page', async ({ page }) => {
  await page.emulateMedia({ contrast: 'more' });
  await openDiary(page, { background: 'kraft' });
  await expect(diary(page).locator('.diary-page').first()).toBeHidden();
});

test('reduced motion shows the page without a fade', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openDiary(page, { background: 'evening' });
  expect(
    await diary(page)
      .locator('.diary-page')
      .evaluate((element) => element.getAnimations().length),
  ).toBe(0);
});

test('saving a background shows it in the diary without a reload', async ({
  page,
}, testInfo) => {
  const server = await openDiary(page);
  await openAppearance(page, '/moments');
  const choice = page.getByRole('group', { name: CHOICE, exact: true });
  await expect(choice.getByRole('radio')).toHaveCount(BACKGROUNDS.length);
  await captureScreenshot(page, testInfo, 'diary-background-choice.png', {
    fullPage: true,
  });
  // Each picture shows what it sells: both people's colours, the whole sky.
  for (const background of ['pair', 'evening']) {
    const sizes = await choice
      .locator(`.diary-page-${background}`)
      .evaluate((element) => getComputedStyle(element).backgroundSize);
    expect(sizes).not.toContain('px');
  }
  const axe = await new AxeBuilder({ page })
    .include('.appearance-page')
    .analyze();
  expect(axe.violations).toEqual([]);
  await chooseAppearance(page, CHOICE, copy.backgrounds.flowers.name);
  await applyAppearance(page);
  expect(server.background).toBe('flowers');
  await page.evaluate(() => {
    window.history.pushState({}, '', '/story?tab=timeline');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(diary(page)).toHaveAttribute('data-diary-background', 'flowers');
});

test('a Free account keeps its page and is led to Pro', async ({ page }) => {
  const server = await openDiary(page, { pro: false });
  await openAppearance(page, '/moments');
  const pro = (name: string) =>
    appearanceOption(page, CHOICE, name).locator('.pro-mark');
  await expect(pro(copy.backgrounds.plain.name)).toHaveCount(0);
  await expect(pro(copy.backgrounds.seasons.name)).toBeVisible();
  await chooseAppearance(page, CHOICE, copy.backgrounds.seasons.name);
  await page
    .locator('.appearance-footer')
    .getByRole('button', { name: appearance.discover })
    .click();
  await expect(page).toHaveURL(/\/pro/);
  expect(server.writes).toBe(0);
});
