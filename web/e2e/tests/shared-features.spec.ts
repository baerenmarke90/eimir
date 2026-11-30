import { expect, type Page, test } from '@playwright/test';
import de from '../../src/i18n/locales/de';
import profileIdentity from '../../src/i18n/locales/profileIdentity';
import profiles from '../../src/i18n/locales/profiles';
import AxeBuilder from '../support/axe';
import {
  captureScreenshot,
  installMocks,
  ME,
  PARTNER,
  signIn,
} from '../support/storyTimelineFixture';

/** Settings > Shared features: one person sets what both use, and can undo it. */

const INITIAL = {
  canManageSpaceConfiguration: true,
  configurationManagerAccountId: ME.id as string | null,
  dailyContextTimezone: 'Europe/Berlin',
  dailyQuestionsEnabled: false,
  energyCheckInEnabled: true,
  energyVisibilityMode: 'IMMEDIATE',
  loveNotesEnabled: false,
  sharedAchievementsEnabled: true,
  supportGesturesEnabled: true,
  version: 7,
  vibeCheckEnabled: true,
  vibeVisibilityMode: 'IMMEDIATE',
};

async function open(
  page: Page,
  over: Partial<typeof INITIAL> = {},
  { alone = false } = {},
) {
  const server = {
    state: { ...INITIAL, ...over },
    writes: [] as object[],
    offline: false,
    elsewhere(change: Partial<typeof INITIAL>) {
      server.state = {
        ...server.state,
        ...change,
        version: server.state.version + 1,
      };
    },
  };
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await installMocks(page);
  await page.route(/\/api\/v1\/spaces\/[^/]+$/, (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({
          json: {
            id: route.request().url().split('/').pop(),
            createdAt: '2026-01-01T00:00:00Z',
            partners: alone
              ? [ME]
              : [
                  { ...ME, displayName: 'Lea' },
                  { ...PARTNER, displayName: 'Alex' },
                ],
          },
        })
      : route.fallback(),
  );
  await page.route(/\/api\/v1\/spaces\/[^/]+\/configuration$/, (route) => {
    const request = route.request();
    const spaceId = request.url().split('/').at(-2);
    if (request.method() === 'PATCH') {
      if (server.offline) return route.abort('internetdisconnected');
      const body = request.postDataJSON() as Partial<typeof INITIAL>;
      server.writes.push(body);
      if (request.headers()['if-match'] !== `"${server.state.version}"`)
        return route.fulfill({
          status: 409,
          contentType: 'application/problem+json',
          json: { status: 409, code: 'RESOURCE_VERSION_CONFLICT' },
        });
      server.elsewhere(body);
    }
    return route.fulfill({
      headers: { ETag: `"${server.state.version}"` },
      json: { ...server.state, spaceId },
    });
  });
  await signIn(page);
  await page.goto('/more/settings/shared');
  await expect(page.locator('.shared-features-intro')).toBeVisible();
  return server;
}

const toggle = (page: Page, name: string) =>
  page.getByRole('switch', { name, exact: true });
const visibility = (page: Page) =>
  page.getByRole('button', {
    name: new RegExp(profileIdentity.visibilityTitle),
  });
const undo = (page: Page) =>
  page.getByRole('button', { name: profiles.startUndo });

async function expectFits(page: Page) {
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
}

async function expectAccessible(page: Page, scope: string) {
  const axe = await new AxeBuilder({ page }).include(scope).analyze();
  expect(axe.violations).toEqual([]);
}

test('a tap anywhere on the row changes it for both, and Undo takes it back', async ({
  page,
}, info) => {
  const server = await open(page);
  await captureScreenshot(page, info, 'shared-390-light.png');
  await expectAccessible(page, '.settings-page');
  const signal = toggle(page, profileIdentity.supportGesturesTitle);
  const row = page.locator('.shared-feature').filter({ has: signal });
  const box = await row.boundingBox();
  await row.click({ position: { x: 24, y: (box?.height ?? 0) / 2 } });
  await expect(signal).toHaveAttribute('aria-checked', 'false');
  await expect(
    page.getByText(profileIdentity.spaceConfigurationSaved),
  ).toBeVisible();
  await captureScreenshot(page, info, 'shared-saved-390-light.png');
  await undo(page).click();
  await expect(signal).toHaveAttribute('aria-checked', 'true');
  expect(server.writes).toEqual([
    { supportGesturesEnabled: false },
    { supportGesturesEnabled: true },
  ]);
});

test('Undo leaves a later change alone and shows it', async ({ page }) => {
  const server = await open(page);
  const signal = toggle(page, profileIdentity.supportGesturesTitle);
  await signal.click();
  await expect(undo(page)).toBeVisible();
  server.elsewhere({ sharedAchievementsEnabled: false });
  await undo(page).click();
  await expect(
    page.getByText(profileIdentity.spaceConfigurationUndoConflict),
  ).toBeVisible();
  await expect(signal).toHaveAttribute('aria-checked', 'false');
  await expect(
    toggle(page, profileIdentity.sharedAchievementsTitle),
  ).toHaveAttribute('aria-checked', 'false');
  expect(server.writes).toHaveLength(2);
});

test('one sheet sets who sees entries when, also by keyboard, and Back stays clean', async ({
  page,
}, info) => {
  const server = await open(page, { energyVisibilityMode: 'MUTUAL_REVEAL' });
  await expect(visibility(page)).toContainText(
    profileIdentity.visibilityDiffers,
  );
  await captureScreenshot(page, info, 'shared-differs-390-light.png');
  await visibility(page).focus();
  await page.keyboard.press('Enter');
  const sheet = page.getByRole('dialog');
  await expect(sheet.locator('[aria-pressed="true"]')).toHaveCount(0);
  await captureScreenshot(page, info, 'shared-sheet-differs-390-light.png');
  await expectAccessible(page, 'dialog[open]');
  const reveal = sheet.getByRole('button', {
    name: new RegExp(profileIdentity.visibilityMutualReveal),
  });
  await reveal.focus();
  await page.keyboard.press('Space');
  await expect(sheet).toBeHidden();
  await expect(visibility(page)).toBeFocused();
  await expect(visibility(page)).toContainText(
    profileIdentity.visibilityMutualReveal,
  );
  expect(server.writes).toEqual([
    {
      vibeVisibilityMode: 'MUTUAL_REVEAL',
      energyVisibilityMode: 'MUTUAL_REVEAL',
    },
  ]);
  await visibility(page).click();
  await captureScreenshot(page, info, 'shared-sheet-390-light.png');
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await captureScreenshot(page, info, 'shared-sheet-390-dark.png');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await page.goBack();
  await expect(page).not.toHaveURL(/\/more\/settings\/shared/);
});

test('an unreachable or outdated write shows why and what is stored', async ({
  page,
}, info) => {
  const server = await open(page);
  const signal = toggle(page, profileIdentity.supportGesturesTitle);
  server.offline = true;
  await signal.click();
  await expect(page.getByText(de.states.offline.title)).toBeVisible();
  await expect(signal).toHaveAttribute('aria-checked', 'true');
  await captureScreenshot(page, info, 'shared-offline-390-light.png');
  await expectFits(page);
  await expectAccessible(page, '.settings-page');
  server.offline = false;
  server.elsewhere({ vibeCheckEnabled: false, energyCheckInEnabled: false });
  await signal.click();
  await expect(
    page.getByText(profileIdentity.spaceConfigurationConflict),
  ).toBeVisible();
  await expect(visibility(page)).toHaveCount(0);
  await captureScreenshot(page, info, 'shared-conflict-390-light.png');
  await expectAccessible(page, '.settings-page');
});

for (const [name, manager, sentence] of [
  [
    'names who sets it',
    PARTNER.id,
    profileIdentity.spaceConfigurationManagedBy.replace('{{name}}', 'Alex'),
  ],
  [
    'stays neutral without one',
    null,
    profileIdentity.spaceConfigurationReadOnlyIntro,
  ],
] as const)
  test(`whoever may not change it sees states: ${name}`, async ({
    page,
  }, info) => {
    await open(page, {
      canManageSpaceConfiguration: false,
      configurationManagerAccountId: manager,
    });
    await expect(page.getByText(sentence)).toBeVisible();
    await expect(
      page.locator('.shared-features').getByRole('button'),
    ).toHaveCount(0);
    await expect(page.getByRole('switch')).toHaveCount(0);
    await captureScreenshot(
      page,
      info,
      `shared-readonly-${manager ? 'named' : 'neutral'}-390-light.png`,
    );
    await expectAccessible(page, '.settings-page');
  });

test('alone the page says so', async ({ page }, info) => {
  await open(page, {}, { alone: true });
  await expect(
    page.getByText(profileIdentity.spaceConfigurationAlone),
  ).toBeVisible();
  await captureScreenshot(page, info, 'shared-alone-390-light.png');
});

for (const { width, scheme, large, readOnly } of [
  { width: 360, scheme: 'light', large: true, readOnly: false },
  { width: 360, scheme: 'dark', large: true, readOnly: true },
  { width: 390, scheme: 'dark', large: false, readOnly: false },
  { width: 1280, scheme: 'light', large: false, readOnly: false },
] as const)
  test(`fits at ${width} ${scheme}${large ? ' with 200 % text' : ''}${readOnly ? ' read-only' : ''}`, async ({
    page,
  }, info) => {
    await open(
      page,
      readOnly
        ? {
            canManageSpaceConfiguration: false,
            configurationManagerAccountId: PARTNER.id,
            energyVisibilityMode: 'MUTUAL_REVEAL',
          }
        : {},
    );
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    if (large)
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '200%';
      });
    await expectFits(page);
    await captureScreenshot(
      page,
      info,
      `shared-${width}-${scheme}${large ? '-large' : ''}${readOnly ? '-readonly' : ''}.png`,
      { fullPage: true },
    );
    await expectAccessible(page, '.settings-page');
    if (readOnly) return;
    await visibility(page).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expectFits(page);
    await captureScreenshot(
      page,
      info,
      `shared-sheet-${width}-${scheme}${large ? '-large' : ''}.png`,
    );
  });
