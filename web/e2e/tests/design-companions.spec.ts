import { expect, type Page, test } from '@playwright/test';
import appearance from '../../src/i18n/locales/appearancePages';
import diaryCopy from '../../src/i18n/locales/diaryBackgroundSettings';
import followCopy from '../../src/i18n/locales/followDesign';
import wirDesign from '../../src/i18n/locales/wirDesign';
import {
  appearanceOption,
  applyAppearance,
  chooseAppearance,
} from '../support/appearance';
import {
  type AppearanceServer,
  serveAppearance,
} from '../support/appearanceServer';
import { installMocks, signIn } from '../support/storyTimelineFixture';

/**
 * Complete designs (Product Owner 2026-11-29): a choice either follows the app
 * design or is the person's own.
 */
async function open(page: Page, start: Partial<AppearanceServer> = {}) {
  await page.setViewportSize({ width: 390, height: 844 });
  await installMocks(page);
  const server = await serveAppearance(page, start);
  await signIn(page);
  return server;
}

async function inApp(page: Page, to: string) {
  await page.evaluate((target) => {
    window.history.pushState({}, '', target);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, to);
}

async function chooseDesign(page: Page, name: string) {
  await inApp(page, '/more/settings/appearance');
  await chooseAppearance(page, appearance.design.title, name);
  await applyAppearance(page);
}

const diary = (page: Page) => page.locator('#momente-diary');

test('changing the design takes the diary along at once, without a reload', async ({
  page,
}) => {
  await open(page);
  await page.goto('/story?tab=timeline');
  await expect(diary(page)).toHaveAttribute('data-diary-background', 'paper');
  // The diary's own read is held back: the saved design must be enough.
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await inApp(page, '/more/settings/appearance');
  await expect(
    page.getByRole('group', { name: appearance.design.title, exact: true }),
  ).toBeVisible();
  await page.route(/\/appearance\/diary-background$/, async (route) => {
    await held;
    await route.fallback();
  });
  await chooseDesign(page, wirDesign.names.shared_album);
  await inApp(page, '/story?tab=timeline');
  await expect(diary(page)).toHaveAttribute('data-diary-background', 'linen');
  release();
});

test('an own choice survives a design change and returns to the design on request', async ({
  page,
}) => {
  const server = await open(page, { backgroundId: 'flowers' });
  await page.goto('/story?tab=timeline');
  await chooseDesign(page, wirDesign.names.home_rooms);
  await inApp(page, '/story?tab=timeline');
  await expect(diary(page)).toHaveAttribute('data-diary-background', 'flowers');
  await inApp(page, '/more/settings/appearance/moments');
  const choice = appearance.moments.background;
  await expect(
    appearanceOption(
      page,
      choice,
      diaryCopy.backgrounds.flowers.name,
    ).getByRole('radio'),
  ).toBeChecked();
  await chooseAppearance(page, choice, followCopy.name);
  await applyAppearance(page);
  expect(server.backgroundId).toBeNull();
  await inApp(page, '/story?tab=timeline');
  await expect(diary(page)).toHaveAttribute('data-diary-background', 'kraft');
});
