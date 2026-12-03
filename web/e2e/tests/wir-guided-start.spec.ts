import { expect, type Page, type TestInfo, test } from '@playwright/test';
import de from '../../src/i18n/locales/de';
import appTour from '../../src/i18n/locales/appTour';
import m5s5 from '../../src/i18n/locales/m5s5';
import profiles from '../../src/i18n/locales/profiles';
import { expectLabeledAddAction } from '../support/addAction';
import { fulfillDefaultAppIcon } from '../support/appIcon';
import AxeBuilder from '../support/axe';
import { fulfillFreeEntitlements } from '../support/freeEntitlements';
import { captureScreenshot } from '../support/storyTimelineFixture';

/*
 * The guided start on Wir ("Euer Start", Product Owner 2026-12-03): four
 * shared steps derived from the Wir read, the start date set in place, the
 * motion of a finished step and the closing card, and the start leaving once
 * the couple shares more. Fictional couple Lea and Alex.
 */

const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111';
const SPACE_ID = '22222222-2222-4222-8222-222222222222';
const PROFILE_ID = '33333333-3333-4333-8333-333333333333';
const TEST_NOW = '2026-11-16T10:00:00Z';
const START = '2023-09-12';
const copy = m5s5.dashboard.guidedStart;
const progress = (done: number) =>
  copy.progress.replace('{{done}}', String(done)).replace('{{total}}', '4');

type Scenario = {
  partner: boolean;
  startedOn: string | null;
  moment: boolean;
  wish: boolean;
  plan: boolean;
  profileVersion: number;
  profileWrites: number;
};

const scenarioOf = (overrides: Partial<Scenario> = {}): Scenario => ({
  partner: false,
  startedOn: null,
  moment: false,
  wish: false,
  plan: false,
  profileVersion: 1,
  profileWrites: 0,
  ...overrides,
});

function dashboardOf(scenario: Scenario) {
  const recentShared = [
    ...(scenario.moment
      ? [
          {
            type: 'MEMORY',
            id: 'memory-lake',
            titleOrText: 'Evening by the lake',
            occurredOn: '2026-11-14',
            createdAt: '2026-11-14T18:00:00Z',
            previewAttachmentId: null,
            previewIsSensitive: false,
          },
        ]
      : []),
    ...(scenario.wish
      ? [
          {
            type: 'WISH',
            id: 'wish-lisbon',
            titleOrText: 'Lisbon together',
            createdAt: '2026-11-15T09:00:00Z',
          },
        ]
      : []),
  ];
  const upcoming = [
    ...(scenario.startedOn
      ? [{ type: 'ANNIVERSARY', id: 'profile-1', occurredOn: '2027-09-12' }]
      : []),
    ...(scenario.plan
      ? [
          {
            type: 'PLAN',
            id: 'plan-market',
            titleOrText: 'Farmers market',
            scheduledOn: '2026-11-21',
          },
        ]
      : []),
  ];
  return {
    recentShared,
    relationshipDuration: scenario.startedOn
      ? { startedOn: START, daysTogether: 1161, displayMode: 'YEARS_MONTHS' }
      : null,
    retrospective: null,
    keepsake: null,
    space: {
      partner: scenario.partner
        ? { id: 'partner-alex', displayName: 'Alex' }
        : null,
      spaceId: SPACE_ID,
    },
    upcoming,
    thinkingOfYouAvailableAt: null,
  };
}

function profileOf(scenario: Scenario) {
  return {
    spaceId: SPACE_ID,
    version: scenario.profileVersion,
    relationshipStartedOn: scenario.startedOn,
    showRelationshipDuration: true,
    durationDisplayMode: 'YEARS_MONTHS',
  };
}

async function installMocks(page: Page, scenario: Scenario): Promise<void> {
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const method = request.method();
    const url = new URL(request.url());
    const pathname = url.pathname;
    const base = `/api/v1/spaces/${SPACE_ID}`;
    const json = (body: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify(body),
      });
    // The default Wir design of a new Account.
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
          accessToken: 'guided-start-access-token',
          refreshExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
          refreshToken: 'guided-start-refresh-token',
        },
      });
    }
    if (method === 'POST' && pathname === `${base}/presence`) {
      return json({ state: null });
    }
    if (method === 'PUT' && pathname === `${base}/profile`) {
      const body = request.postDataJSON() as {
        relationshipStartedOn: string | null;
      };
      scenario.startedOn = body.relationshipStartedOn
        ? body.relationshipStartedOn.slice(0, 10)
        : null;
      scenario.profileVersion += 1;
      scenario.profileWrites += 1;
      return json(profileOf(scenario));
    }
    if (method !== 'GET') {
      return json({ status: 405, title: 'Unexpected write' }, 405);
    }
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
      case `${base}/profile`:
        return json(profileOf(scenario));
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
        return json(dashboardOf(scenario));
      case `${base}/discover`:
        return json({
          selectionDate: '2026-11-16',
          lead: null,
          items: [],
          leadContext: null,
        });
      case `${base}/timeline`:
      case `${base}/story/timeline`:
        return json({ ...empty, availableYears: [] });
      case `${base}/recaps`:
        return json({
          canCompose: false,
          editions: [],
          periods: [],
          hasMore: false,
        });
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

async function signIn(page: Page): Promise<void> {
  await page.goto('/today');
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
  await page.evaluate(() => window.scrollTo(0, 0));
  await captureScreenshot(page, testInfo, `guided-start-${name}.png`, {
    animations: 'disabled',
  });
}

/** Records which motion the start and the hero showed after this call. */
async function recordMotion(page: Page): Promise<void> {
  await page.evaluate(() => {
    const seen = new Set<string>();
    (window as unknown as { guidedMotion: Set<string> }).guidedMotion = seen;
    const note = (element: Element) => {
      if (element.closest('.wir-guided-start')) {
        const enter = element.getAttribute('data-motion-enter');
        if (enter) seen.add(`enter:${enter}`);
      }
      if (element.classList.contains('wir-count-arrival')) seen.add('count');
    };
    new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === 'attributes') note(record.target as Element);
        for (const node of record.addedNodes)
          if (node instanceof Element) {
            note(node);
            for (const inner of node.querySelectorAll('*')) note(inner);
          }
      }
    }).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-motion-enter', 'class'],
    });
  });
}

const recordedMotion = (page: Page) =>
  page.evaluate(() =>
    [
      ...(window as unknown as { guidedMotion: Set<string> }).guidedMotion,
    ].sort(),
  );

async function saveStartDate(page: Page): Promise<void> {
  await page.getByRole('button', { name: copy.date.action }).click();
  const sheet = page.getByRole('dialog', {
    name: profiles.relationshipStartLabel,
  });
  await expect(sheet).toBeVisible();
  await sheet.getByLabel(profiles.startDate).fill(START);
  await sheet.getByRole('button', { name: de.common.done }).click();
  await expect(sheet).toHaveCount(0);
}

const start = (page: Page) => page.locator('.wir-guided-start');

test('alone: the start invites first, the other steps wait quietly', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await installMocks(page, scenarioOf());
  await signIn(page);

  await expect(
    page.getByRole('heading', {
      name: copy.welcomeSolo.replace('{{name}}', 'Lea'),
      level: 2,
    }),
  ).toBeVisible();
  const panel = page.getByRole('region', { name: copy.title });
  await expect(panel).toContainText(progress(0));
  // The next step is the only filled action.
  const invite = panel.getByRole('link', { name: copy.invite.action });
  await expect(invite).toHaveAttribute('href', /\/more\/profile\?task=invite$/);
  await expectLabeledAddAction(invite, 'profil');
  await expect(panel.locator('.add-action')).toHaveCount(1);
  await expect(panel).toContainText(copy.invite.body);
  // The other steps are quiet rows that can be taken in any order.
  await expect(
    panel.getByRole('button', { name: copy.date.title }),
  ).toBeVisible();
  await expect(
    panel.getByRole('link', { name: copy.moment.title }),
  ).toHaveAttribute('href', '/story/memories/new');
  await expect(
    panel.getByRole('link', { name: copy.wish.title }),
  ).toHaveAttribute('href', '/plan/wishes/new');
  await expectAccessible(page);

  for (const width of [360, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await shot(page, testInfo, `alone-${width}-light`);
  }
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await expectAccessible(page);
  await shot(page, testInfo, 'alone-390-dark');
  await page.setViewportSize({ width: 1280, height: 900 });
  await shot(page, testInfo, 'alone-1280-dark');
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await shot(page, testInfo, 'alone-1280-light');

  // 320 CSS px with doubled text still reflows without sideways scrolling.
  await page.setViewportSize({ width: 320, height: 700 });
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  await expect(invite).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});

test('together: the date is set in place, the step settles and the counter arrives', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({
    colorScheme: 'light',
    reducedMotion: 'no-preference',
  });
  const scenario = scenarioOf({ partner: true });
  await installMocks(page, scenario);
  await signIn(page);

  await expect(
    page.getByRole('heading', { name: copy.welcomePair, level: 2 }),
  ).toBeVisible();
  const panel = page.getByRole('region', { name: copy.title });
  await expect(panel).toContainText(progress(1));
  await expect(panel).toContainText(
    copy.invite.done.replace('{{name}}', 'Alex'),
  );
  await expect(
    panel.getByRole('link', { name: copy.invite.action }),
  ).toHaveCount(0);
  await expectLabeledAddAction(
    panel.getByRole('button', { name: copy.date.action }),
    'kalender',
  );
  await expectAccessible(page);
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await shot(page, testInfo, 'together-no-date-390-light');
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await shot(page, testInfo, 'together-no-date-390-dark');
  await page.setViewportSize({ width: 1280, height: 900 });
  await shot(page, testInfo, 'together-no-date-1280-dark');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({
    colorScheme: 'light',
    reducedMotion: 'no-preference',
  });

  await recordMotion(page);
  await saveStartDate(page);
  expect(scenario.profileWrites).toBe(1);

  // Motion frames for the evidence: the step collapses to its check, the
  // next step opens and the counter counts up.
  await expect(panel).toContainText(copy.date.done);
  await page.mouse.move(0, 0);
  await captureScreenshot(page, testInfo, 'guided-start-motion-1.png');
  await page.waitForTimeout(250);
  await captureScreenshot(page, testInfo, 'guided-start-motion-2.png');
  await page.waitForTimeout(900);
  await captureScreenshot(page, testInfo, 'guided-start-motion-3.png');

  await expect(panel).toContainText(progress(2));
  const moment = panel.getByRole('link', { name: copy.moment.action });
  await expect(moment).toHaveAttribute('href', '/story/memories/new');
  await expectLabeledAddAction(moment, 'foto');
  await expect(page.locator('.wir-bridge-lead')).toBeVisible();
  expect(await recordedMotion(page)).toEqual(
    expect.arrayContaining([
      'count',
      'enter:draw',
      'enter:fade',
      'enter:stagger',
    ]),
  );
  // Every one-shot motion leaves nothing behind once it ended (M4).
  await expect(start(page).locator('[data-motion-enter]')).toHaveCount(0);
  await expect(page.locator('.wir-count-arrival')).toHaveCount(0);
  await expect
    .poll(() =>
      start(page)
        .locator('.wir-guided-start-bar > span')
        .evaluate((element) => getComputedStyle(element).scale),
    )
    .toBe('0.5 1');
  await expectAccessible(page);
  await shot(page, testInfo, 'together-dated-390-light');
});

test('reduced motion: the steps change at once without movement', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  const scenario = scenarioOf({ partner: true });
  await installMocks(page, scenario);
  await signIn(page);
  const panel = page.getByRole('region', { name: copy.title });
  await expect(panel).toContainText(progress(1));
  const bar = start(page).locator('.wir-guided-start-bar > span');
  expect(
    await bar.evaluate(
      (element) => getComputedStyle(element).transitionDuration,
    ),
  ).toBe('0s');

  await recordMotion(page);
  await saveStartDate(page);
  await expect(panel).toContainText(progress(2));
  await expect(panel).toContainText(copy.date.done);
  expect(await recordedMotion(page)).toEqual([]);
});

test('the last step ends in one closing card, then the start is gone', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({
    colorScheme: 'light',
    reducedMotion: 'no-preference',
  });
  // Steps can be taken in any order: only the date is still open.
  const scenario = scenarioOf({ partner: true, moment: true, wish: true });
  await installMocks(page, scenario);
  await signIn(page);
  const panel = page.getByRole('region', { name: copy.title });
  await expect(panel).toContainText(progress(3));
  await expect(panel).toContainText(copy.moment.done);
  await expect(panel).toContainText(copy.wish.done);

  await recordMotion(page);
  await saveStartDate(page);
  const finish = start(page).getByRole('status');
  await expect(finish).toContainText(copy.finishedTitle);
  await expect(finish).toContainText(appTour.offer);
  await expect(page.getByRole('region', { name: copy.title })).toHaveCount(0);
  expect(await recordedMotion(page)).toEqual(
    expect.arrayContaining(['enter:rise', 'enter:fade']),
  );
  await expect(start(page).locator('[data-motion-enter]')).toHaveCount(0);
  await expectAccessible(page);
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await shot(page, testInfo, 'finished-390-light');
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await shot(page, testInfo, 'finished-390-dark');

  // The closing card offers the tour; closing the tour keeps the card.
  await start(page).getByRole('button', { name: appTour.start }).click();
  const tour = page.getByRole('dialog', { name: appTour.title });
  await expect(tour).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tour).toHaveCount(0);
  await expect(finish).toContainText(appTour.offer);

  // Leaving Wir ends the start for good, also after a reload.
  await page
    .getByRole('link', { name: de.navigation.story, exact: true })
    .first()
    .click();
  await expect(page).toHaveURL(/\/story/);
  // The URL changes before the tab switch commits; Wir is only left once its
  // kept panel is parked. Going back earlier never leaves Wir at all.
  await expect(page.locator('[data-primary-tab="/today"]')).toHaveAttribute(
    'hidden',
    '',
  );
  await page.goBack();
  await expect(page).toHaveURL(/\/today/);
  await expect(page.locator('.today-hero')).toBeVisible();
  await expect(start(page)).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.today-hero')).toBeVisible();
  await expect(start(page)).toHaveCount(0);
});

test('the steps never end the start; anything else the couple shares does', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  const scenario = scenarioOf({
    startedOn: START,
    moment: true,
    wish: true,
  });
  await installMocks(page, scenario);
  await signIn(page);
  // Alone with a date, a first moment and a first wish: the invitation
  // still waits, and the first moment shows on Wir above it.
  const panel = page.getByRole('region', { name: copy.title });
  await expect(panel).toContainText(progress(3));
  await expect(
    panel.getByRole('link', { name: copy.invite.action }),
  ).toBeVisible();

  scenario.plan = true;
  await page.reload();
  await expect(page.locator('.today-hero')).toBeVisible();
  await expect(page.locator('.today-section-upcoming')).toBeVisible();
  await expect(start(page)).toHaveCount(0);
});
