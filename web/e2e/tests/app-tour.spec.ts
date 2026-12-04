import { expect, type Page, type TestInfo, test } from '@playwright/test';
import appTour from '../../src/i18n/locales/appTour';
import de from '../../src/i18n/locales/de';
import demo from '../../src/i18n/locales/demo';
import firstVisitTips from '../../src/i18n/locales/firstVisitTips';
import profileIdentity from '../../src/i18n/locales/profileIdentity';
import quietHints from '../../src/i18n/locales/quietHints';
import { fulfillDefaultAppIcon } from '../support/appIcon';
import AxeBuilder from '../support/axe';
import { fulfillFreeEntitlements } from '../support/freeEntitlements';
import { captureScreenshot } from '../support/storyTimelineFixture';

/*
 * The app tour and the first-visit tips (Product Owner 2026-12-03):
 * the tour opens from Mehr, walks five stations above the page with the
 * station's tab marked in the navigation below, leaves out switched-off
 * modules, closes with ×, Escape and Back, ends when a feature opens and
 * closes with a look at Pro. The opened feature then shows its tip once;
 * "Got it" saves it for the Account. Fictional couple Lea and Alex.
 */

const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111';
const SPACE_ID = '22222222-2222-4222-8222-222222222222';
const PROFILE_ID = '33333333-3333-4333-8333-333333333333';
const TEST_NOW = '2026-11-16T10:00:00Z';

type Scenario = {
  /** The Account's acknowledged tips on the server. */
  seenTips: string | null;
  /** Bodies of the Account settings writes. */
  writes: Record<string, unknown>[];
};

async function installMocks(page: Page, scenario: Scenario): Promise<void> {
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const method = request.method();
    const pathname = new URL(request.url()).pathname;
    const base = `/api/v1/spaces/${SPACE_ID}`;
    const json = (body: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify(body),
      });

    // The tip journey answers the Account's settings itself.
    if (pathname === '/api/v1/account/personal-settings') {
      if (method === 'PATCH') {
        const body = request.postDataJSON() as Record<string, unknown>;
        scenario.writes.push(body);
        if (typeof body.seenTips === 'string')
          scenario.seenTips = body.seenTips;
      }
      return route.fulfill({
        json: {
          theme: null,
          diaryLayout: null,
          gardenSound: null,
          gardenVibration: null,
          seenTips: scenario.seenTips,
          schemaVersion: 1,
          version: scenario.writes.length,
        },
        headers: {
          ETag: `"tour-settings:${scenario.writes.length}"`,
          'Cache-Control': 'private, no-store',
        },
      });
    }
    if (method === 'GET' && pathname === `${base}/appearance/wir-design`)
      return route.fulfill({
        json: { designId: 'connected', version: 0 },
        headers: {
          ETag: '"fixture-connected"',
          'Cache-Control': 'private, no-store',
        },
      });
    if (await fulfillDefaultAppIcon(route)) return;
    if (await fulfillFreeEntitlements(route, SPACE_ID)) return;
    const empty = { hasMore: false, items: [], nextCursor: null };

    if (method === 'POST' && pathname === '/api/v1/auth/sign-in') {
      return json({
        account: { displayName: 'Lea', id: ACCOUNT_ID },
        tokens: {
          accessExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
          accessToken: 'tour-access-token',
          refreshExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
          refreshToken: 'tour-refresh-token',
        },
      });
    }
    if (method === 'POST' && pathname === `${base}/presence`)
      return json({ state: null });
    if (method !== 'GET')
      return json({ status: 405, title: 'Unexpected write' }, 405);
    switch (pathname) {
      case '/api/v1/instance/status':
        return json({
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
      case '/api/v1/auth/me':
        return json({ displayName: 'Lea', id: ACCOUNT_ID });
      case '/api/v1/auth/capabilities':
        return json({ serverAdmin: false });
      case '/api/v1/auth/memberships':
        return json([{ role: 'MEMBER', spaceId: SPACE_ID, status: 'ACTIVE' }]);
      case base:
        return json({ id: SPACE_ID, createdAt: TEST_NOW, partners: [] });
      // The couple shares the vibe check; the thinking-of-you gesture is off.
      case `${base}/configuration`:
        return route.fulfill({
          headers: { ETag: '"tour-configuration"' },
          json: {
            canManageSpaceConfiguration: true,
            dailyContextTimezone: null,
            dailyQuestionsEnabled: false,
            energyCheckInEnabled: false,
            energyVisibilityMode: 'IMMEDIATE',
            loveNotesEnabled: false,
            sharedAchievementsEnabled: false,
            spaceId: SPACE_ID,
            supportGesturesEnabled: false,
            version: 1,
            vibeCheckEnabled: true,
            vibeVisibilityMode: 'IMMEDIATE',
          },
        });
      case `${base}/profile`:
        return json({
          spaceId: SPACE_ID,
          version: 2,
          relationshipStartedOn: '2023-09-12',
          showRelationshipDuration: true,
          durationDisplayMode: 'YEARS_MONTHS',
        });
      case `${base}/profile-preferences`:
      case `${base}/dashboard/preferences`:
        return json({ items: [] });
      case `${base}/profiles/${ACCOUNT_ID}`:
        return json({
          accountId: ACCOUNT_ID,
          createdAt: TEST_NOW,
          displayName: 'Lea',
          id: PROFILE_ID,
          preferences: [],
          profileAttachmentId: null,
          updatedAt: TEST_NOW,
          version: 1,
        });
      case `${base}/notifications/unread-count`:
        return json({ unreadCount: 0 });
      case `${base}/dashboard`:
        return json({
          recentShared: [],
          relationshipDuration: {
            startedOn: '2023-09-12',
            daysTogether: 1161,
            displayMode: 'YEARS_MONTHS',
          },
          retrospective: null,
          keepsake: null,
          space: {
            partner: { id: 'partner-alex', displayName: 'Alex' },
            spaceId: SPACE_ID,
          },
          upcoming: [
            {
              type: 'PLAN',
              id: 'plan-market',
              titleOrText: 'Farmers market',
              scheduledOn: '2026-11-21',
            },
          ],
          thinkingOfYouAvailableAt: null,
        });
      // Menschen starts empty, as for a new couple.
      case `${base}/related-persons`:
        return json([]);
      case `${base}/related-persons/overview`:
        return json({ items: [] });
      case `${base}/plans`:
      case `${base}/places`:
      case `${base}/activity`:
      case `${base}/wishes`:
        return json(empty);
      default:
        return json(
          { status: 404, title: 'Not part of this browser test' },
          404,
        );
    }
  });
}

async function signIn(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await page.getByLabel(de.login.email).fill('lea@example.org');
  await page.getByLabel(de.login.password).fill('a-long-enough-test-password');
  await page.getByRole('button', { name: de.login.submit }).click();
  await expect(page.getByLabel(de.login.email)).toHaveCount(0);
}

async function expectAccessible(page: Page): Promise<void> {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    result.violations.map((violation) => violation.id),
    'No axe violations',
  ).toEqual([]);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

async function shot(page: Page, testInfo: TestInfo, name: string) {
  await page.mouse.move(0, 0);
  // A station that is still travelling in is not the result.
  await page.evaluate(() =>
    Promise.all(
      document.getAnimations().map((animation) => animation.finished),
    ),
  );
  await captureScreenshot(page, testInfo, `app-tour-${name}.png`, {
    animations: 'disabled',
  });
}

/** The spoken progress up to the station's name, e.g. station 2 of 5. */
const stationOf = (current: number) =>
  appTour.progress
    .split('{{station}}')[0]
    .replace('{{current}}', String(current))
    .replace('{{total}}', '5');
const tourRow = (page: Page) =>
  page.getByRole('button', { name: new RegExp(`^${appTour.title}`) });
const tour = (page: Page) => page.getByRole('dialog', { name: appTour.title });
const markedTab = (page: Page) =>
  page.locator('.shell-nav-link[data-tour-station]:visible');

async function openTour(page: Page) {
  await tourRow(page).click();
  await expect(tour(page)).toBeVisible();
}

test('the tour walks five stations with the tab marked below and modules left out', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({
    colorScheme: 'light',
    reducedMotion: 'no-preference',
  });
  await installMocks(page, { seenTips: null, writes: [] });
  await signIn(page, '/more');
  await expect(tourRow(page)).toContainText(appTour.moreSubtitle);
  await openTour(page);
  const dialog = tour(page);

  // Station 1: Wir, the heading has focus, the Wir tab is marked below.
  await expect(
    dialog.getByRole('heading', { name: appTour.headings.today }),
  ).toBeFocused();
  await expect(dialog).toContainText(stationOf(1));
  await expect(markedTab(page)).toHaveCount(1);
  await expect(markedTab(page)).toHaveAttribute('href', /\/today$/);
  await expect(markedTab(page)).toBeVisible();
  // The switched-on vibe check is shown, the switched-off gesture is not.
  await expect(
    dialog.getByRole('link', {
      name: new RegExp(profileIdentity.vibeCheckTitle),
    }),
  ).toBeVisible();
  await expect(dialog).not.toContainText(profileIdentity.supportGesturesTitle);
  await expect(
    dialog.getByRole('button', { name: de.common.back }),
  ).toHaveCount(0);
  await expectAccessible(page);
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  for (const width of [360, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await shot(page, testInfo, `wir-${width}-light`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await expectAccessible(page);
  await shot(page, testInfo, 'wir-390-dark');
  await page.emulateMedia({
    colorScheme: 'light',
    reducedMotion: 'no-preference',
  });

  // Continue and Back move between the stations and the marked tab follows.
  const next = dialog.getByRole('button', { name: de.common.continue });
  await next.click();
  await expect(dialog).toContainText(stationOf(2));
  await expect(markedTab(page)).toHaveAttribute('href', /\/story$/);
  await dialog.getByRole('button', { name: de.common.back }).click();
  await expect(dialog).toContainText(stationOf(1));
  for (const [station, path] of [
    [2, /\/story$/],
    [3, /\/plan$/],
    [4, /\/more\/collections$/],
    [5, /\/more$/],
  ] as const) {
    await next.click();
    await expect(dialog).toContainText(stationOf(station));
    await expect(markedTab(page)).toHaveAttribute('href', path);
    if (station === 3) {
      await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
      await shot(page, testInfo, 'planen-390-dark');
      await page.emulateMedia({
        colorScheme: 'light',
        reducedMotion: 'no-preference',
      });
    }
  }

  // The last station ends with "Done" and a quiet look at Pro.
  await expect(
    dialog.getByRole('link', { name: appTour.proLink }),
  ).toHaveAttribute('href', '/more/pro');
  await expectAccessible(page);
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await dialog
    .getByRole('link', { name: appTour.proLink })
    .scrollIntoViewIfNeeded();
  await shot(page, testInfo, 'mehr-390-light');
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await shot(page, testInfo, 'mehr-390-dark');

  // Expanded: a centered dialog above a scrim.
  await page.setViewportSize({ width: 1280, height: 900 });
  await dialog
    .getByRole('link', { name: appTour.proLink })
    .scrollIntoViewIfNeeded();
  await shot(page, testInfo, 'mehr-1280-dark');
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await shot(page, testInfo, 'mehr-1280-light');
  const box = await dialog.boundingBox();
  expect(box && Math.abs(box.x + box.width / 2 - 640)).toBeLessThanOrEqual(2);

  await dialog.getByRole('button', { name: de.common.done }).click();
  await expect(tour(page)).toHaveCount(0);
  await expect(markedTab(page)).toHaveCount(0);
  await expect(tourRow(page)).toBeFocused();
  await expect(page).toHaveURL(/\/more$/);
});

test('×, Escape and Back close the tour where it was opened', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await installMocks(page, { seenTips: null, writes: [] });
  await signIn(page, '/more');

  await openTour(page);
  await tour(page).getByRole('button', { name: appTour.close }).click();
  await expect(tour(page)).toHaveCount(0);
  await expect(tourRow(page)).toBeFocused();

  await openTour(page);
  await page.keyboard.press('Escape');
  await expect(tour(page)).toHaveCount(0);
  await expect(tourRow(page)).toBeFocused();

  await openTour(page);
  await page.goBack();
  await expect(tour(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/more$/);
  await expect(markedTab(page)).toHaveCount(0);
});

test('a feature opens from the tour and shows its tip once', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  const scenario: Scenario = { seenTips: null, writes: [] };
  await installMocks(page, scenario);
  await signIn(page, '/more');
  // Mehr itself has no tip of its own.
  await expect(page.locator('[data-first-visit-tip]')).toHaveCount(0);

  await openTour(page);
  const next = tour(page).getByRole('button', { name: de.common.continue });
  for (const station of [2, 3, 4, 5]) {
    await next.click();
    await expect(tour(page)).toContainText(stationOf(station));
  }
  // No tip ever shows under the tour.
  await expect(page.locator('[data-first-visit-tip]')).toHaveCount(0);
  await tour(page)
    .getByRole('link', { name: new RegExp(`^${de.more.people.title}`) })
    .click();
  await expect(tour(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/more\/people$/);

  const tip = page.locator('[data-first-visit-tip="people"]');
  await expect(tip).toContainText(firstVisitTips.people);
  await expect(page.locator('.quiet-hint')).toHaveCount(1);
  await shot(page, testInfo, 'tip-people-390-light');
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await shot(page, testInfo, 'tip-people-390-dark');

  await tip.getByRole('button', { name: quietHints.gotIt }).click();
  await expect(tip).toHaveCount(0);
  await expect.poll(() => scenario.seenTips).toBe('people');

  // Acknowledged for the Account: it stays away after a reload.
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  await expect(page.locator('[data-first-visit-tip]')).toHaveCount(0);
});

test('the Pro look ends the tour on the Pro page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await installMocks(page, { seenTips: null, writes: [] });
  await signIn(page, '/more');
  await openTour(page);
  const next = tour(page).getByRole('button', { name: de.common.continue });
  for (const station of [2, 3, 4, 5]) {
    await next.click();
    await expect(tour(page)).toContainText(stationOf(station));
  }
  await tour(page).getByRole('link', { name: appTour.proLink }).click();
  await expect(tour(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/more\/pro$/);
});

test('the demo offers the tour on Wir, opened only on request and retired for the session', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await installMocks(page, { seenTips: null, writes: [] });
  await signIn(page, '/today');
  const offer = page.getByText(demo.tourOfferTitle);
  // A real couple's full Wir never offers the tour on its own.
  await expect(page.getByRole('button', { name: appTour.start })).toHaveCount(
    0,
  );

  // The demo entry marks the browser session as the demo.
  await page.evaluate(() =>
    window.sessionStorage.setItem('eimir-demo-mode', 'true'),
  );
  await page.reload();
  await expect(offer).toBeVisible();
  await expect(tour(page)).toHaveCount(0);
  await expectAccessible(page);
  await shot(page, testInfo, 'demo-offer-390-light');

  await page.getByRole('button', { name: appTour.start }).click();
  await expect(tour(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tour(page)).toHaveCount(0);
  await expect(offer).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('navigation').first()).toBeVisible();
  await expect(offer).toHaveCount(0);
  // The tour stays where the app always offers it.
  await page.goto('/more');
  await openTour(page);
  await page.keyboard.press('Escape');

  // "Later" retires the offer too, also across a reload.
  await page.evaluate(() =>
    window.sessionStorage.removeItem('eimir-demo-tour-offer-dismissed'),
  );
  await page.goto('/today');
  await expect(offer).toBeVisible();
  await page.getByRole('button', { name: appTour.later }).click();
  await expect(offer).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('navigation').first()).toBeVisible();
  await expect(offer).toHaveCount(0);
});
