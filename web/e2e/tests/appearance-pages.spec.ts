import { expect, type Page, test } from '@playwright/test';
import appearance from '../../src/i18n/locales/appearancePages';
import de from '../../src/i18n/locales/de';
import diaryCopy from '../../src/i18n/locales/diaryBackgroundSettings';
import followCopy from '../../src/i18n/locales/followDesign';
import wirDesign from '../../src/i18n/locales/wirDesign';
import {
  appearanceOption,
  applyAppearance,
  applyButton,
  chooseAppearance,
  openAppearance,
} from '../support/appearance';
import {
  type AppearanceServer,
  serveAppearance,
} from '../support/appearanceServer';
import AxeBuilder from '../support/axe';
import {
  captureScreenshot,
  installMocks,
  signIn,
} from '../support/storyTimelineFixture';

/** The appearance pages: docs/superpowers/specs/2026-11-29-appearance-settings-design.md */

const DESIGN = appearance.design.title;
const BACKGROUND = appearance.moments.background;

async function start(page: Page, server: Partial<AppearanceServer> = {}) {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await installMocks(page);
  const state = await serveAppearance(page, server);
  await signIn(page);
  return state;
}

const row = (page: Page, id: 'colours' | 'wir' | 'moments' | 'icon') =>
  page.locator(`.appearance-rows a[href$="/appearance/${id}"]`);

const back = (page: Page) =>
  page.getByRole('button', { name: de.common.back, exact: true });

const leaveSheet = (page: Page) =>
  page.getByRole('alertdialog', { name: appearance.leaveTitle });

async function expectNoSidewaysScroll(page: Page) {
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
}

test('a design brings everything along in one step and keeps own choices', async ({
  page,
}, info) => {
  const server = await start(page, { backgroundId: 'flowers' });
  await openAppearance(page);
  await expect(row(page, 'moments')).toContainText(
    diaryCopy.backgrounds.flowers.name,
  );
  await chooseAppearance(page, DESIGN, wirDesign.names.home_rooms);
  await expect(page.locator('.appearance-footer')).toContainText(
    appearance.keptOwn.replace('{{names}}', diaryCopy.backgrounds.flowers.name),
  );
  // Tried, not applied: the app itself keeps its design.
  await expect(page.locator('html')).toHaveAttribute(
    'data-app-design',
    'connected',
  );
  await captureScreenshot(
    page,
    info,
    'appearance-overview-draft-390-light.png',
  );
  await applyAppearance(page);
  expect(server.writes).toEqual([{ designId: 'home_rooms' }]);
  await expect(page.locator('html')).toHaveAttribute(
    'data-app-design',
    'home_rooms',
  );
});

test('everything back to the design in one tap, with undo', async ({
  page,
}) => {
  const server = await start(page, {
    backgroundId: 'flowers',
    paletteId: 'warm',
  });
  await openAppearance(page);
  await page.getByRole('button', { name: appearance.reset }).click();
  await expect(row(page, 'moments')).toContainText(followCopy.name);
  await expect(row(page, 'colours')).toContainText(followCopy.name);
  expect(server.backgroundId).toBeNull();
  await page.getByRole('button', { name: appearance.undo }).click();
  await expect(row(page, 'moments')).toContainText(
    diaryCopy.backgrounds.flowers.name,
  );
  expect(server.backgroundId).toBe('flowers');
  expect(server.paletteId).toBe('warm');
});

test('Free: giving up Pro choices asks first and names them', async ({
  page,
}) => {
  const server = await start(page, { backgroundId: 'flowers', pro: false });
  await openAppearance(page);
  await page.getByRole('button', { name: appearance.reset }).click();
  const sheet = page.getByRole('alertdialog', { name: appearance.resetTitle });
  await expect(sheet).toContainText(diaryCopy.backgrounds.flowers.name);
  await sheet.getByRole('button', { name: appearance.resetKeep }).click();
  await expect(sheet).toBeHidden();
  expect(server.writes).toEqual([]);
});

test('Free tries a Pro choice, sees Pro and finds the draft again', async ({
  page,
}) => {
  const server = await start(page, { pro: false });
  await openAppearance(page, '/moments');
  await chooseAppearance(page, BACKGROUND, diaryCopy.backgrounds.evening.name);
  await expect(
    page.locator('.appearance-stage .diary-background-art .diary-page-evening'),
  ).toHaveCount(1);
  await page
    .locator('.appearance-footer')
    .getByRole('button', { name: appearance.discover })
    .click();
  await expect(page).toHaveURL(/\/pro/);
  await page.goBack();
  await expect(
    appearanceOption(
      page,
      BACKGROUND,
      diaryCopy.backgrounds.evening.name,
    ).getByRole('radio'),
  ).toBeChecked();
  expect(server.writes).toEqual([]);
});

test('leaving with a tried choice asks: Back, device Back and the tab bar', async ({
  page,
}) => {
  const server = await start(page);
  await openAppearance(page);
  await row(page, 'moments').click();
  await expect(page).toHaveURL(/\/appearance\/moments$/);
  const choose = () =>
    chooseAppearance(page, BACKGROUND, diaryCopy.backgrounds.linen.name);

  await choose();
  await back(page).click();
  await expect(leaveSheet(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(leaveSheet(page)).toBeHidden();
  await expect(back(page)).toBeFocused();

  await page.goBack();
  await expect(leaveSheet(page)).toBeVisible();
  await leaveSheet(page)
    .getByRole('button', { name: appearance.discard })
    .click();
  await expect(page).toHaveURL(/\/more\/settings\/appearance$/);
  expect(server.writes).toEqual([]);

  await row(page, 'moments').click();
  await choose();
  await page.locator('nav a[href^="/story"]:visible').first().click();
  await expect(leaveSheet(page)).toBeVisible();
  await leaveSheet(page)
    .getByRole('button', { name: appearance.apply })
    .click();
  await expect(page).toHaveURL(/\/story/);
  expect(server.writes).toEqual([{ backgroundId: 'linen' }]);
});

test('a saved Pro choice says that it stays without Pro', async ({
  page,
}, info) => {
  await start(page, {
    pro: false,
    designId: 'home_rooms',
    backgroundId: 'flowers',
  });
  for (const [path, name] of [
    ['', wirDesign.names.home_rooms],
    ['/moments', diaryCopy.backgrounds.flowers.name],
  ] as const) {
    await openAppearance(page, path);
    const note = page.getByText(appearance.keptPro.replace('{{names}}', name));
    await expect(note).toBeVisible();
    await note.scrollIntoViewIfNeeded();
    await captureScreenshot(
      page,
      info,
      `appearance-kept-pro${path.replace('/', '-')}-390-light.png`,
    );
    const axe = await new AxeBuilder({ page })
      .include('.appearance-page')
      .analyze();
    expect(axe.violations).toEqual([]);
  }
});

test('a failed save keeps the choice and says so', async ({ page }) => {
  const server = await start(page, { fail: 503 });
  await openAppearance(page);
  await chooseAppearance(page, DESIGN, wirDesign.names.warm);
  await applyButton(page).click();
  await expect(page.getByRole('alert')).toHaveText(appearance.saveError);
  server.fail = 200;
  await applyAppearance(page);
  expect(server.designId).toBe('warm');
});

for (const [designId, bar] of [
  ['home_rooms', '.home-top'],
  ['shared_rhythm', '.rhythm-rail'],
] as const)
  test(`${designId}: the preview stays below the bar, the row starts at the design`, async ({
    page,
  }) => {
    await start(page, { designId });
    await openAppearance(page);
    const selected = page.locator('.appearance-choice-row .is-selected');
    await expect(selected).toBeInViewport({ ratio: 0.9 });
    await openAppearance(page, '/moments');
    await page
      .locator('.appearance-options')
      .last()
      .locator('.appearance-option')
      .last()
      .scrollIntoViewIfNeeded();
    const box = (selector: string) =>
      page
        .locator(selector)
        .evaluate((node) => node.getBoundingClientRect().toJSON());
    await expect
      .poll(
        async () =>
          (await box('.appearance-stage')).top - (await box(bar)).bottom,
      )
      .toBeGreaterThanOrEqual(0);
  });

for (const { width, large } of [
  { width: 390, large: false },
  { width: 360, large: true },
])
  test.describe(`keyboard at ${width}${large ? ' with 200 % text' : ''}`, () => {
    const enlarge = (page: Page) =>
      large
        ? page.evaluate(() => {
            document.documentElement.style.fontSize = '200%';
          })
        : Promise.resolve();

    test('reaches every design and only the row scrolls', async ({ page }) => {
      await start(page);
      await page.setViewportSize({ width, height: 844 });
      await openAppearance(page);
      const current = appearanceOption(
        page,
        DESIGN,
        wirDesign.names.connected,
      ).getByRole('radio');
      await expect(current).toBeChecked();
      await enlarge(page);
      await current.focus();
      const names = Object.entries(wirDesign.names);
      for (let i = 0; i < names.length; i += 1) {
        await page.keyboard.press('ArrowRight');
        const card = page.locator('.appearance-option:has(input:focus)');
        await expect(card).toBeInViewport({ ratio: large ? 0.4 : 0.9 });
        await expectNoSidewaysScroll(page);
      }
      const row = page.locator('.appearance-choice-row .appearance-options');
      expect(
        await row.evaluate((node) => node.scrollWidth > node.clientWidth),
      ).toBe(true);
    });

    test('a focused card never hides behind the preview or the action', async ({
      page,
    }) => {
      await start(page);
      await page.setViewportSize({ width, height: 844 });
      await openAppearance(page, '/moments');
      const follow = appearanceOption(
        page,
        BACKGROUND,
        followCopy.name,
      ).getByRole('radio');
      await expect(follow).toBeChecked();
      await enlarge(page);
      await follow.focus();
      for (let i = 0; i < 8; i += 1) {
        await page.keyboard.press('ArrowDown');
        await expect(applyButton(page)).toBeVisible();
        await expect
          .poll(() =>
            page.evaluate(() => {
              const box = (selector: string) =>
                document
                  .querySelector(selector)
                  ?.getBoundingClientRect() as DOMRect;
              const card = box('.appearance-option:has(input:focus)');
              const stage = box('.appearance-stage');
              const footer = box('.appearance-footer');
              // Scrolled out of the way or beside, never on top of the card.
              return (
                (card.top >= stage.bottom || stage.bottom <= 0) &&
                card.bottom <= footer.top &&
                card.bottom > 0 &&
                card.top < window.innerHeight
              );
            }),
          )
          .toBe(true);
      }
    });
  });

for (const { width, scheme, large } of [
  { width: 360, scheme: 'light', large: true },
  { width: 390, scheme: 'dark', large: false },
  { width: 430, scheme: 'light', large: false },
  { width: 1280, scheme: 'dark', large: false },
] as const)
  test(`every page fits at ${width} ${scheme}${large ? ' with 200 % text' : ''}`, async ({
    page,
  }, info) => {
    // Five pages, each with its own accessibility check.
    test.slow();
    await start(page);
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    for (const [name, path] of [
      ['overview', ''],
      ['colours', '/colours'],
      ['reel', '/reel'],
      ['diary', '/moments'],
      ['memories', '/moments?view=memories'],
    ] as const) {
      await openAppearance(page, path);
      await page.locator('.appearance-option').first().waitFor();
      if (large)
        await page.evaluate(() => {
          document.documentElement.style.fontSize = '200%';
        });
      await expectNoSidewaysScroll(page);
      await captureScreenshot(
        page,
        info,
        `appearance-${name}-${width}-${scheme}.png`,
      );
      const axe = await new AxeBuilder({ page })
        .include('.appearance-page')
        .analyze();
      expect(axe.violations).toEqual([]);
    }
  });
