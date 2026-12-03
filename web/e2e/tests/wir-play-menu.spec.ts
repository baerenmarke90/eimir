import { expect, type Locator, type Page, test } from '@playwright/test';
import de from '../../src/i18n/locales/de';
import games from '../../src/i18n/locales/games';
import navigation from '../../src/i18n/locales/navigation';
import AxeBuilder from '../support/axe';
import {
  captureScreenshot,
  installMocks,
  SPACE_ID,
  signIn,
} from '../support/storyTimelineFixture';

/*
 * Starting a game from the Wir plus menu (Product Owner mock-up 2026-12-03):
 * a "Spielen" section below the four create rows swaps the same sheet to the
 * round-based games; Back, Escape and System Back return to the create view
 * first; a game opens at its own start. Fictional couple Lea and Alex.
 */

const SPACE_PATH = `/api/v1/spaces/${SPACE_ID}`;
const GAME_TITLES = [
  games.entries.moments.title,
  games.entries.wishes.title,
  games.entries.perspective.title,
  games.entries.pingPong.title,
  games.entries.heartHunt.title,
];

async function openWir(page: Page, { pro = true } = {}) {
  await installMocks(page);
  await page.route('**/api/v1/**', async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === `${SPACE_PATH}/entitlements`)
      return route.fulfill({
        json: {
          spaceId: SPACE_ID,
          tier: pro ? 'PREMIUM' : 'FREE',
          status: 'ACTIVE',
          effectiveUntil: null,
          isInGracePeriod: false,
          capabilities: pro ? ['core', 'games.couple'] : ['core'],
        },
      });
    // Wir's other reads, so the sheet opens over a settled Wir.
    if (pathname === `${SPACE_PATH}/activity`)
      return route.fulfill({
        json: { hasMore: false, items: [], nextCursor: null },
      });
    if (pathname === `${SPACE_PATH}/dashboard/preferences`)
      return route.fulfill({ json: { items: [] } });
    if (pathname === `${SPACE_PATH}/shared-notes`)
      return route.fulfill({
        json: { items: [], nextCursor: null, hasMore: false },
      });
    if (pathname === `${SPACE_PATH}/games/waiting`)
      return route.fulfill({ json: { items: [] } });
    if (pathname === `${SPACE_PATH}/games/who-of-us`)
      return route.fulfill({ json: { game: null } });
    return route.fallback();
  });
  await signIn(page);
  await page.goto('/today');
  // Wir places its own plus once its content is ready; click only then.
  await expect(page.locator('.today-content')).toBeVisible();
}

async function openMenu(page: Page): Promise<Locator> {
  await page
    .getByRole('button', { name: navigation.quickCreateTitle })
    .filter({ visible: true })
    .first()
    .click();
  const sheet = page.getByRole('dialog');
  await expect(
    sheet.getByRole('heading', { name: navigation.quickCreateTitle }),
  ).toBeVisible();
  return sheet;
}

const startRow = (sheet: Locator) =>
  sheet.getByRole('button', { name: navigation.quickCreateGame });

async function expectCreateView(sheet: Locator) {
  await expect(
    sheet.getByRole('heading', { name: navigation.quickCreateTitle }),
  ).toBeVisible();
  await expect(startRow(sheet)).toBeFocused();
}

async function expectGameView(sheet: Locator) {
  await expect(
    sheet.getByRole('heading', { name: navigation.quickCreateGameTitle }),
  ).toBeVisible();
  await expect(
    sheet.getByRole('button', { name: de.common.back }),
  ).toBeFocused();
  const choices = sheet.locator('.contextual-create-game');
  await expect(choices).toHaveCount(GAME_TITLES.length);
  for (const [index, title] of GAME_TITLES.entries())
    await expect(choices.nth(index)).toContainText(title);
  await expect(sheet).not.toContainText(games.entries.garden.title);
}

async function expectInside(page: Page) {
  const overflow = await page.evaluate(() => {
    const sheet = document.querySelector('dialog[open]') as HTMLElement;
    const right = sheet.getBoundingClientRect().right + 0.5;
    return [...sheet.querySelectorAll('.contextual-create-choice')].filter(
      (row) =>
        row.scrollWidth > row.clientWidth + 1 ||
        row.getBoundingClientRect().right > right,
    ).length;
  });
  expect(overflow).toBe(0);
}

for (const [width, theme] of [
  [360, 'light'],
  [390, 'light'],
  [390, 'dark'],
  [430, 'light'],
  [1280, 'dark'],
] as const) {
  test(`opens the game choice in the same sheet at ${width}px ${theme}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await openWir(page);
    const sheet = await openMenu(page);
    for (const label of [
      navigation.quickCreateMoment,
      navigation.quickCreatePlan,
      navigation.quickCreateWish,
      navigation.quickCreateList,
    ])
      await expect(sheet.getByRole('link', { name: label })).toBeVisible();
    await expect(
      sheet
        .getByRole('region', { name: games.title })
        .getByRole('button', { name: navigation.quickCreateGame }),
    ).toBeVisible();
    await expectInside(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await captureScreenshot(page, info, `wir-play-menu-${width}-${theme}.png`);

    await startRow(sheet).click();
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expectGameView(sheet);
    const back = sheet.getByRole('button', { name: de.common.back });
    const box = await back.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
    await expectInside(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    // No pointer rests on a game row in the evidence.
    await page.mouse.move(0, 0);
    await captureScreenshot(
      page,
      info,
      `wir-play-menu-games-${width}-${theme}.png`,
    );

    await back.click();
    await expectCreateView(sheet);
  });
}

test('returns to the create view on Escape and System Back, then starts a game', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWir(page);
  const sheet = await openMenu(page);

  await startRow(sheet).click();
  await expectGameView(sheet);
  await page.keyboard.press('Escape');
  await expectCreateView(sheet);

  await startRow(sheet).click();
  await expectGameView(sheet);
  await page.goBack();
  await expectCreateView(sheet);
  await expect(page).toHaveURL(/\/today$/);

  await startRow(sheet).click();
  await sheet
    .getByRole('link', { name: new RegExp(games.entries.perspective.title) })
    .click();
  await expect(page).toHaveURL(/\/games\/who-of-us$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('lets the sheet follow its new height with motion and swaps at once with reduced motion', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWir(page);
  const sheet = await openMenu(page);
  const views = sheet.locator('.contextual-create-views');
  const before = (await views.boundingBox())?.height ?? 0;
  await startRow(sheet).click();
  await expect(views).toHaveAttribute('data-resizing', '');
  await captureScreenshot(page, info, 'wir-play-menu-motion-frame.png');
  await expect(views).not.toHaveAttribute('data-resizing');
  expect((await views.boundingBox())?.height ?? 0).toBeGreaterThan(before);
  await expectGameView(sheet);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await sheet.getByRole('button', { name: de.common.back }).click();
  await expect(views).not.toHaveAttribute('data-resizing');
  await expectCreateView(sheet);
});

test('leads a Free Space to the Games page with its Pro hint', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWir(page, { pro: false });
  const sheet = await openMenu(page);
  const start = sheet.getByRole('link', { name: navigation.quickCreateGame });
  await expect(start).toHaveAttribute('href', '/games');
  await start.click();
  await expect(page).toHaveURL(/\/games$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.games-pro-hint')).toBeVisible();
  await captureScreenshot(page, info, 'wir-play-menu-free-390-light.png');
});

test('offers no games when the plus opens outside Wir', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  await openWir(page);
  // The Games overview has no create action of its own, so the top bar
  // shows the shared everything menu there.
  await page.goto('/games');
  const sheet = await openMenu(page);
  await expect(sheet.getByText(navigation.quickCreateGame)).toHaveCount(0);
});
