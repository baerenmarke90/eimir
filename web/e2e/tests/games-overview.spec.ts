import { expect, type Page, test } from '@playwright/test';
import games from '../../src/i18n/locales/games';
import AxeBuilder from '../support/axe';
import { fulfillGameNoticesRead } from '../support/gameNotices';
import {
  ACCOUNT_ID,
  captureScreenshot,
  installMocks,
  ME,
  PARTNER,
  SPACE_ID,
  signIn,
} from '../support/storyTimelineFixture';

/** The corrected Games overview (Product Owner 2026-11-30). */
const SPACE_PATH = `/api/v1/spaces/${SPACE_ID}`;

async function openGames(
  page: Page,
  { pro = true, alone = false, waiting = true, hidden = false } = {},
) {
  const notices: string[] = [];
  await installMocks(page);
  await page.route('**/api/v1/**', async (route) => {
    if (await fulfillGameNoticesRead(route, notices)) return;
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
    if (pathname === SPACE_PATH)
      return route.fulfill({
        json: {
          id: SPACE_ID,
          createdAt: '2026-01-01T10:00:00Z',
          currentAccountId: ACCOUNT_ID,
          partners: alone ? [ME] : [ME, PARTNER],
        },
      });
    if (pathname === `${SPACE_PATH}/games/waiting`)
      return hidden
        ? undefined
        : route.fulfill({
            json: {
              items: waiting
                ? [
                    ['PICTURE_PING_PONG', 'DRAW'],
                    ['GARDEN_SEED', 'PLANT'],
                    ['WHO_OF_US', 'ANSWER'],
                  ].map(([game, reason]) => ({
                    game,
                    reason,
                    since: '2026-11-30T09:00:00Z',
                  }))
                : [],
            },
          });
    if (pathname === `${SPACE_PATH}/games/who-of-us`)
      return route.fulfill({ json: { game: null } });
    return route.fallback();
  });
  await signIn(page);
  await page.goto('/games');
  await expect(page.locator('.games-entry')).toHaveCount(6);
  return notices;
}

async function expectInside(page: Page) {
  const outside = await page.evaluate(() => {
    const found = [
      ...document.querySelectorAll('.games-entry h2, .games-entry p'),
    ].filter((text) => {
      const range = document.createRange();
      range.selectNodeContents(text);
      const entry = text.closest('.games-entry') as Element;
      return (
        range.getBoundingClientRect().right >
        entry.getBoundingClientRect().right
      );
    });
    return (
      found.length +
      (document.documentElement.scrollWidth > window.innerWidth ? 1 : 0)
    );
  });
  expect(outside).toBe(0);
}

for (const [width, theme] of [
  [390, 'light'],
  [390, 'dark'],
  [430, 'light'],
  [900, 'light'],
  [1280, 'dark'],
] as const) {
  test(`shows where it is the reader's turn at ${width}px ${theme}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await openGames(page);
    await expect(page.locator('.games-entry').nth(1)).toContainText(
      games.waiting.reasons.PICTURE_PING_PONG,
    );
    await expectInside(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await captureScreenshot(page, info, `games-${width}-${theme}.png`, {
      fullPage: true,
    });
  });
}

test('keeps long names inside the tile with large text', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await openGames(page);
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  await expectInside(page);
  await captureScreenshot(page, info, 'games-360-large.png', {
    fullPage: true,
  });
});

test('opens Who of us on its own address, reads its notices and returns to the same place', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 640 });
  const notices = await openGames(page, { waiting: false });
  const game = page.getByRole('link', {
    name: new RegExp(games.entries.perspective.title),
  });
  for (const back of ['system', 'visible'] as const) {
    await page.evaluate(() => window.scrollTo(0, 250));
    await page.waitForTimeout(300);
    await game.click();
    await expect(page).toHaveURL(/\/games\/who-of-us$/);
    await expect.poll(() => notices).toContain('WHO_OF_US');
    const leave = page.getByRole('button', { name: games.whoOfUs.back });
    await expect(leave).toBeVisible();
    if (back === 'system') await page.goBack();
    else await leave.click();
    await expect(page).toHaveURL(/\/games$/);
    await expect
      .poll(() => page.evaluate(() => Math.abs(window.scrollY - 250)))
      .toBeLessThan(3);
  }
  await game.click();
  await page.reload();
  await expect(page).toHaveURL(/\/games\/who-of-us$/);
});

test('leads a Free Space to the paywall from every tile', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openGames(page, { pro: false });
  await captureScreenshot(page, info, 'games-free-390-light.png', {
    fullPage: true,
  });
  await page.locator('.games-entry').nth(1).click();
  await expect(page).not.toHaveURL(/\/games/);
  await page.goBack();
  await expect(page).toHaveURL(/\/games$/);
});

test('invites while nobody has joined', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openGames(page, { alone: true, waiting: false });
  await expect(page.locator('.games-entry-link')).toHaveCount(0);
  await captureScreenshot(page, info, 'games-alone-390-light.png', {
    fullPage: true,
  });
  await page.getByRole('link', { name: games.alone.action }).click();
  await expect(page).toHaveURL(/\/more\/profile/);
});

test('appears in time when the waiting read does not answer', async ({
  page,
}) => {
  await openGames(page, { hidden: true });
  await expect(page.locator('[data-waiting]')).toHaveCount(0);
});
