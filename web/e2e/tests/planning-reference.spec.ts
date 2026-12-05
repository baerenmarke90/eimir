import fs from 'node:fs';
import path from 'node:path';
import { expect, type Page, type TestInfo, test } from '@playwright/test';
import de from '../../src/i18n/locales/de';
import importantDates from '../../src/i18n/locales/importantDates';
import m5s3 from '../../src/i18n/locales/m5s3';
import memoryMap from '../../src/i18n/locales/memoryMap';
import navigationCopy from '../../src/i18n/locales/navigation';
import wishJourney from '../../src/i18n/locales/wishJourney';
import { expectLabeledAddAction } from '../support/addAction';
import { fulfillDefaultAppIcon } from '../support/appIcon';
import AxeBuilder from '../support/axe';
import { editViaMenu } from '../support/itemMenu';
import { closePlanSchedule, showPlanSchedule } from '../support/memoryDiary';
import { fulfillUnconfiguredPhotoSources } from '../support/photoSources';
import { fulfillEmptyPlanComments } from '../support/planComments';
import { fulfillDefaultProductContext } from '../support/productContext';
import { captureScreenshot } from '../support/storyTimelineFixture';

const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111';
const SPACE_ID = '22222222-2222-4222-8222-222222222222';
const PROFILE_ID = '33333333-3333-4333-8333-333333333333';
const PLAN_ID = '44444444-4444-4444-8444-444444444444';
const WISH_ID = '55555555-5555-4555-8555-555555555555';
const TEST_NOW = '2026-09-01T10:00:00Z';

const PLAN_TITLE = 'Picnic in the park';
const WISH_TITLE = 'Weekend trip to Lisbon';
const PLAN_START = '2099-09-14T14:00:00Z';

function localTime(value: string): string {
  return new Intl.DateTimeFormat('de-DE', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

type MockOptions = {
  plansFail?: boolean;
  plansDelayMs?: number;
  plannedEnd?: string | null;
  onSchedule?: (body: Record<string, unknown>) => void;
};

async function installMocks(
  page: Page,
  options: MockOptions = {},
): Promise<void> {
  await page.route('**/api/v1/**', async (route) => {
    if (await fulfillDefaultAppIcon(route)) return;
    if (await fulfillUnconfiguredPhotoSources(route)) return;
    if (await fulfillEmptyPlanComments(route)) return;
    const request = route.request();
    const method = request.method();
    const pathname = new URL(request.url()).pathname;
    const fulfillJson = async (body: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify(body),
      });

    if (method === 'GET' && pathname === '/api/v1/instance/status') {
      await fulfillJson({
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
      return;
    }
    if (method === 'POST' && pathname === '/api/v1/auth/sign-in') {
      await fulfillJson({
        account: { displayName: 'Anna', id: ACCOUNT_ID },
        tokens: {
          accessExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
          accessToken: 'planning-reference-access-token',
          refreshExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
          refreshToken: 'planning-reference-refresh-token',
        },
      });
      return;
    }
    if (method === 'GET' && pathname === '/api/v1/auth/me') {
      await fulfillJson({ displayName: 'Anna', id: ACCOUNT_ID });
      return;
    }
    if (method === 'GET' && pathname === '/api/v1/auth/capabilities') {
      await fulfillJson({ serverAdmin: false });
      return;
    }
    if (method === 'GET' && pathname === '/api/v1/auth/memberships') {
      await fulfillJson([
        { role: 'MEMBER', spaceId: SPACE_ID, status: 'ACTIVE' },
      ]);
      return;
    }
    if (method === 'GET' && pathname === `/api/v1/spaces/${SPACE_ID}`) {
      await fulfillJson({ id: SPACE_ID, createdAt: TEST_NOW, partners: [] });
      return;
    }
    if (method === 'GET' && pathname === `/api/v1/spaces/${SPACE_ID}/profile`) {
      await fulfillJson({
        spaceId: SPACE_ID,
        version: 1,
        relationshipStartedOn: null,
        showRelationshipDuration: false,
      });
      return;
    }
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/profile-preferences`
    ) {
      await fulfillJson({ items: [] });
      return;
    }
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/dashboard/preferences`
    ) {
      await fulfillJson({ items: [] });
      return;
    }
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/dashboard`
    ) {
      await fulfillJson({
        recentShared: [],
        relationshipDuration: null,
        retrospective: null,
        space: { partner: null, spaceId: SPACE_ID },
        upcoming: [],
      });
      return;
    }
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/profiles/${ACCOUNT_ID}`
    ) {
      await fulfillJson({
        accountId: ACCOUNT_ID,
        createdAt: TEST_NOW,
        displayName: 'Anna',
        id: PROFILE_ID,
        preferences: [],
        profileAttachmentId: null,
        updatedAt: TEST_NOW,
        version: 1,
      });
      return;
    }
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/notifications/unread-count`
    ) {
      await fulfillJson({ unreadCount: 0 });
      return;
    }

    if (method === 'GET' && pathname === `/api/v1/spaces/${SPACE_ID}/wishes`) {
      await fulfillJson({
        hasMore: false,
        nextCursor: null,
        items: [
          {
            capabilities: { canComment: true, canDelete: true, canEdit: true },
            createdAt: TEST_NOW,
            createdBy: ACCOUNT_ID,
            creator: { id: ACCOUNT_ID, displayName: 'Lea' },
            id: WISH_ID,
            spaceId: SPACE_ID,
            status: 'OPEN',
            title: WISH_TITLE,
            updatedAt: TEST_NOW,
            version: 1,
          },
        ],
      });
      return;
    }

    if (method === 'GET' && pathname === `/api/v1/spaces/${SPACE_ID}/plans`) {
      if (options.plansDelayMs) {
        await new Promise((resolve) =>
          setTimeout(resolve, options.plansDelayMs),
        );
      }
      if (options.plansFail) {
        await fulfillJson(
          {
            code: 'E2E_FORCED_FAILURE',
            detail: 'Forced Plan listing failure for the loading/error test.',
            status: 500,
            title: 'Forced failure',
          },
          500,
        );
        return;
      }
      const requestedStatus = new URL(request.url()).searchParams.get('status');
      const items =
        requestedStatus === 'PLANNED' ||
        new URL(request.url()).searchParams.get('overviewScope') === 'OPEN'
          ? [
              {
                capabilities: {
                  canComment: true,
                  canDelete: true,
                  canEdit: true,
                },
                createdAt: TEST_NOW,
                createdBy: ACCOUNT_ID,
                creator: { id: ACCOUNT_ID, displayName: 'Ben' },
                description: 'Nice weather, remember the sunscreen.',
                experiencedOn: null,
                id: PLAN_ID,
                placeId: null,
                plannedEnd: options.plannedEnd ?? null,
                plannedStart: PLAN_START,
                sourceWishId: null,
                spaceId: SPACE_ID,
                status: 'PLANNED',
                title: PLAN_TITLE,
                updatedAt: TEST_NOW,
                version: 1,
              },
            ]
          : [];
      await fulfillJson({ hasMore: false, nextCursor: null, items });
      return;
    }

    if (method === 'GET' && pathname === `/api/v1/spaces/${SPACE_ID}/places`) {
      await fulfillJson({ hasMore: false, nextCursor: null, items: [] });
      return;
    }

    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/plans/${PLAN_ID}`
    ) {
      await fulfillJson({
        capabilities: { canComment: true, canDelete: true, canEdit: true },
        createdAt: TEST_NOW,
        createdBy: ACCOUNT_ID,
        creator: { id: ACCOUNT_ID, displayName: 'Ben' },
        description: 'Nice weather, remember the sunscreen.',
        experiencedOn: null,
        id: PLAN_ID,
        placeId: null,
        plannedEnd: options.plannedEnd ?? null,
        plannedStart: PLAN_START,
        sourceWishId: null,
        spaceId: SPACE_ID,
        status: 'PLANNED',
        title: PLAN_TITLE,
        updatedAt: TEST_NOW,
        version: 1,
      });
      return;
    }

    if (
      method === 'PATCH' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/plans/${PLAN_ID}`
    ) {
      const body = request.postDataJSON().schedule as Record<string, unknown>;
      options.onSchedule?.(body);
      await fulfillJson({
        capabilities: { canComment: true, canDelete: true, canEdit: true },
        createdAt: TEST_NOW,
        createdBy: ACCOUNT_ID,
        creator: { id: ACCOUNT_ID, displayName: 'Ben' },
        description: 'Nice weather, remember the sunscreen.',
        experiencedOn: null,
        id: PLAN_ID,
        placeId: null,
        plannedEnd: body.plannedEnd ?? null,
        plannedStart: body.plannedStart ?? null,
        sourceWishId: null,
        spaceId: SPACE_ID,
        status: 'PLANNED',
        title: PLAN_TITLE,
        updatedAt: TEST_NOW,
        version: 2,
      });
      return;
    }

    if (
      method === 'POST' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/presence`
    ) {
      await fulfillJson({ state: null });
      return;
    }

    await fulfillJson(
      {
        code: 'E2E_UNEXPECTED_REQUEST',
        detail: `planning-reference test does not define ${method} ${pathname}.`,
        status: 500,
        title: 'Unexpected browser test request',
      },
      500,
    );
  });
}

async function signIn(page: Page): Promise<void> {
  await page.goto('/today');
  await page.getByLabel(de.login.email).fill('anna@example.org');
  await page.getByLabel(de.login.password).fill('a-long-enough-test-password');
  await page.getByRole('button', { name: de.login.submit }).click();
  await expect(page.getByLabel(de.login.email)).toHaveCount(0);
}

async function capture(
  page: Page,
  testInfo: TestInfo,
  name: string,
): Promise<void> {
  await page.evaluate(() => window.scrollTo(0, 0));
  await captureScreenshot(page, testInfo, `r3-plan-detail-range-${name}.png`, {
    fullPage: true,
  });
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

test('ArrowLeft/ArrowRight moves focus and selection between the Plans and Wishes tabs', async ({
  page,
}) => {
  await installMocks(page);
  await signIn(page);
  await page.goto('/plan');

  const plansTab = page.getByRole('tab', { name: m5s3.overview.segmentPlans });
  const wishesTab = page.getByRole('tab', {
    name: m5s3.overview.segmentWishes,
  });
  await plansTab.focus();
  await expect(plansTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText(PLAN_TITLE)).toBeVisible();
  await expectLabeledAddAction(
    page.getByRole('link', { name: m5s3.overview.addPlan, exact: true }),
  );

  await page.keyboard.press('ArrowRight');
  await expect(wishesTab).toHaveAttribute('aria-selected', 'true');
  await expect(wishesTab).toBeFocused();
  await expect(page.getByText(WISH_TITLE)).toBeVisible();
  await expectLabeledAddAction(
    page.getByRole('link', { name: m5s3.overview.addWish, exact: true }),
  );

  await page.keyboard.press('ArrowLeft');
  await expect(plansTab).toHaveAttribute('aria-selected', 'true');
  await expect(plansTab).toBeFocused();
  await expect(page.getByText(PLAN_TITLE)).toBeVisible();
});

for (const view of [
  { width: 360, theme: 'light', reduce: false },
  { width: 390, theme: 'dark', reduce: false },
  { width: 430, theme: 'light', reduce: false },
  { width: 390, theme: 'light', reduce: true },
  { width: 1280, theme: 'dark', reduce: false },
] as const) {
  test(`the segmented mark slides onto the chosen tab at ${view.width}px ${view.theme}${view.reduce ? ' with reduced motion' : ''}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: view.width, height: 844 });
    await page.emulateMedia({
      colorScheme: view.theme,
      reducedMotion: view.reduce ? 'reduce' : 'no-preference',
    });
    await installMocks(page);
    await signIn(page);
    await page.goto('/plan');

    // The mark moves with `translate` by whole segments (Motion Contract M6,
    // #2080); it never transitions `left` or `width`.
    const mark = () =>
      page.evaluate((reduce) => {
        const control = document.querySelector<HTMLElement>(
          '.planen-segmented:not(.story-view-tabs)',
        );
        const active = control?.querySelector(':scope > .is-active');
        if (!control || !active) return null;
        const style = getComputedStyle(control, '::before');
        // The computed translate keeps its percentage, e.g. `calc(100% + 2px)`;
        // a percentage is of the mark's own width.
        const width = Number.parseFloat(style.width);
        const [x = '0px'] = style.translate.match(/^(calc\([^)]*\)|\S+)/) ?? [];
        const percent = Number.parseFloat(x.match(/(-?[\d.]+)%/)?.[1] ?? '0');
        const pixels = Number.parseFloat(x.match(/(-?[\d.]+)px/)?.[1] ?? '0');
        const shift = (percent / 100) * width + pixels;
        const box = control.getBoundingClientRect();
        const target = active.getBoundingClientRect();
        return {
          offset:
            Math.round(
              box.left +
                control.clientLeft +
                Number.parseFloat(style.left) +
                shift -
                target.left,
            ) + 0,
          // `+ 0` turns a rounded -0 into 0.
          width: Math.round(width - target.width) + 0,
          transition: reduce ? 'none' : style.transitionProperty,
        };
      }, view.reduce);
    const plansTab = page.getByRole('tab', {
      name: m5s3.overview.segmentPlans,
    });
    const wishesTab = page.getByRole('tab', {
      name: m5s3.overview.segmentWishes,
    });
    await plansTab.click();
    await expect.poll(mark).toEqual({
      offset: 0,
      width: 0,
      transition: view.reduce ? 'none' : 'translate',
    });

    await wishesTab.click();
    await expect(wishesTab).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText(WISH_TITLE)).toBeVisible();
    await expect.poll(mark).toEqual({
      offset: 0,
      width: 0,
      transition: view.reduce ? 'none' : 'translate',
    });
    // The chosen segment is a neutral capsule, never the filled action
    // colour (Product Owner decision 2026-12-03).
    const selection = () =>
      page.evaluate(() => {
        const control = document.querySelector<HTMLElement>(
          '.planen-segmented:not(.story-view-tabs)',
        );
        const active = control?.querySelector<HTMLElement>(
          ':scope > .is-active',
        );
        if (!control || !active) return null;
        const probe = document.createElement('span');
        probe.style.backgroundColor = 'var(--color-segment-selected)';
        probe.style.color = 'var(--color-segment-selected-text)';
        probe.style.borderColor = 'var(--color-action-primary)';
        control.append(probe);
        const expected = getComputedStyle(probe);
        const result = {
          mark: getComputedStyle(control, '::before').backgroundColor,
          fill: getComputedStyle(active).backgroundColor,
          label: getComputedStyle(active).color,
          markMatches: false,
          labelMatches: false,
          avoidsAction: false,
        };
        result.markMatches =
          result.mark === expected.backgroundColor &&
          result.fill === expected.backgroundColor;
        result.labelMatches = result.label === expected.color;
        result.avoidsAction = result.mark !== expected.borderTopColor;
        probe.remove();
        return result;
      });
    await expect.poll(selection).toMatchObject({
      markMatches: true,
      labelMatches: true,
      avoidsAction: true,
    });
    await captureScreenshot(
      page,
      testInfo,
      `2080-planen-segmented-${view.width}-${view.theme}${view.reduce ? '-reduce' : ''}.png`,
    );

    // Return: away to Today and back keeps the mark on the chosen tab.
    await page.goto('/today');
    await page.goto('/plan');
    await expect.poll(mark).toMatchObject({ offset: 0, width: 0 });
  });
}

test('clicking the focal Plan navigates from the Planning overview to the read-first detail page', async ({
  page,
}) => {
  await installMocks(page);
  await signIn(page);
  await page.goto('/plan');

  await page.getByRole('tab', { name: m5s3.overview.segmentPlans }).click();
  await page.locator('.planen-next-link').click();

  await expect(page).toHaveURL(new RegExp(`/plan/plans/${PLAN_ID}$`));
  await expect(
    page.getByRole('heading', { name: PLAN_TITLE, level: 2, exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: de.common.back }),
  ).toBeVisible();
});

test('shows the loading state while Plans are in flight, then the error state on failure, with a working retry', async ({
  page,
}) => {
  let plansCallCount = 0;
  await installMocks(page, { plansFail: true, plansDelayMs: 2000 });
  // Registered after installMocks, so this handler runs first (Playwright
  // checks the most-recently-registered route handler first) and can count
  // the request before falling back to the mock above for the actual response.
  await page.route('**/api/v1/**', async (route, request) => {
    const pathname = new URL(request.url()).pathname;
    if (
      request.method() === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/plans`
    ) {
      plansCallCount += 1;
    }
    await route.fallback();
  });
  await signIn(page);
  await page.goto('/plan');
  await page.getByRole('tab', { name: m5s3.overview.segmentPlans }).click();

  await expect(page.getByText(de.states.loading.title)).toBeVisible();
  await expect(page.getByRole('button', { name: /erneut/i })).toBeVisible({
    timeout: 10_000,
  });
  expect(plansCallCount).toBeGreaterThan(0);
});

test('end time is progressive, blocks an invalid range, and submits the same-day end without a second date', async ({
  page,
}) => {
  let scheduleBody: Record<string, unknown> | null = null;
  await page.setViewportSize({ width: 390, height: 844 });
  await installMocks(page, {
    onSchedule: (body) => {
      scheduleBody = body;
    },
  });
  await signIn(page);
  await page.goto(`/plan/plans/${PLAN_ID}`);
  await editViaMenu(page, de.common.edit);
  const scheduleTask = await showPlanSchedule(page);
  const disclosure = page.getByRole('button', { name: m5s3.plan.addEndTime });
  await expect(disclosure).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByLabel(m5s3.plan.endTime)).toBeHidden();

  await disclosure.click();
  const endTime = page.getByLabel(m5s3.plan.endTime);
  await expect(endTime).toBeVisible();
  await endTime.fill('13:30');
  await expect(page.getByText(m5s3.plan.endMustFollowStart)).toBeVisible();
  await scheduleTask
    .getByRole('button', { name: de.common.done, exact: true })
    .click();
  expect(scheduleBody).toBeNull();

  await endTime.fill('16:30');
  await closePlanSchedule(page);
  await page.getByRole('button', { name: m5s3.common.saveChanges }).click();
  await expect.poll(() => scheduleBody).not.toBeNull();
  expect(scheduleBody).toMatchObject({
    plannedStart: '2099-09-14T14:00:00.000Z',
    plannedEnd: new Date('2099-09-14T16:30').toISOString(),
  });
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`timed Plan range is readable at 390x844 in ${colorScheme} mode`, async ({
    page,
  }, testInfo) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.addInitScript(() =>
      window.localStorage.setItem('eimir.theme', 'system'),
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await installMocks(page, { plannedEnd: '2099-09-14T16:30:00Z' });
    await signIn(page);
    await page.goto(`/plan/plans/${PLAN_ID}`);

    await expect(page.locator('html')).toHaveAttribute(
      'data-theme',
      colorScheme,
    );
    const range = new RegExp(
      `${escapeRegex(localTime(PLAN_START))}–${escapeRegex(
        localTime('2099-09-14T16:30:00Z'),
      )}`,
    );
    await expect(page.getByText(range)).toBeVisible();
    await expect(page.getByLabel(m5s3.plan.endTime)).toBeHidden();
    await expectNoHorizontalOverflow(page);

    const result = await new AxeBuilder({ page })
      .withTags([
        'wcag2a',
        'wcag2aa',
        'wcag21a',
        'wcag21aa',
        'wcag22a',
        'wcag22aa',
      ])
      .analyze();
    expect(result.violations).toEqual([]);
    await capture(page, testInfo, `390-${colorScheme}`);
  });
}

test('cross-day Plan range reflows at 320px and keeps the same hierarchy when expanded', async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 320, height: 568 });
  await installMocks(page, { plannedEnd: '2099-09-15T01:15:00Z' });
  await signIn(page);
  await page.goto(`/plan/plans/${PLAN_ID}`);

  const crossDayRange = new RegExp(
    `${escapeRegex(localTime(PLAN_START))}.*${escapeRegex(
      localTime('2099-09-15T01:15:00Z'),
    )}`,
  );
  await expect(page.getByText(crossDayRange)).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await capture(page, testInfo, '320-cross-day-light');

  await editViaMenu(page, de.common.edit);
  await showPlanSchedule(page);
  await expect(page.getByLabel(m5s3.plan.endsAnotherDay)).toBeChecked();
  await closePlanSchedule(page);

  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.getByText(crossDayRange)).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await capture(page, testInfo, '1280-cross-day-light');
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`Plan detail is axe-clean at 390x844 in ${colorScheme} mode`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    await page.addInitScript(() =>
      window.localStorage.setItem('eimir.theme', 'system'),
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await installMocks(page);
    await signIn(page);
    await page.goto(`/plan/plans/${PLAN_ID}`);

    await expect(page.locator('html')).toHaveAttribute(
      'data-theme',
      colorScheme,
    );
    await expect(
      page.getByRole('heading', { name: PLAN_TITLE, level: 2, exact: true }),
    ).toBeVisible();

    const result = await new AxeBuilder({ page })
      .withTags([
        'wcag2a',
        'wcag2aa',
        'wcag21a',
        'wcag21aa',
        'wcag22a',
        'wcag22aa',
      ])
      .analyze();
    expect(result.violations).toEqual([]);
  });
}

for (const [width, colorScheme] of [
  [360, 'dark'],
  [390, 'light'],
  [430, 'light'],
  [1280, 'dark'],
] as const) {
  test(`an existing Plan adopts an open Wish without duplication (${width})`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await installMocks(page);
    let reads = 0;
    const writes: unknown[] = [];
    let plan = {
      id: PLAN_ID,
      spaceId: SPACE_ID,
      title: PLAN_TITLE,
      description: 'Keep the existing arrangement.',
      status: 'PLANNED',
      version: 3,
      createdAt: TEST_NOW,
      updatedAt: TEST_NOW,
      createdBy: ACCOUNT_ID,
      creator: { id: ACCOUNT_ID, displayName: 'Anna' },
      capabilities: { canEdit: true, canDelete: true, canComment: false },
      sourceWishId: null as string | null,
      placeId: null,
      plannedStart: PLAN_START,
      plannedEnd: null,
      plannedOn: null,
      experiencedOn: null,
    };
    let wish = {
      id: WISH_ID,
      spaceId: SPACE_ID,
      title: WISH_TITLE,
      description: null,
      status: 'OPEN',
      version: 1,
      createdAt: TEST_NOW,
      updatedAt: TEST_NOW,
      createdBy: ACCOUNT_ID,
      creator: { id: ACCOUNT_ID, displayName: 'Anna' },
      capabilities: { canEdit: true, canDelete: true, canComment: false },
    };
    await page.route('**/api/v1/**', async (route) => {
      if (await fulfillDefaultProductContext(route)) return;
      const request = route.request();
      const url = new URL(request.url());
      const base = `/api/v1/spaces/${SPACE_ID}`;
      const json = (value: unknown) =>
        route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify(value),
        });
      if (
        url.pathname === `${base}/plans/${PLAN_ID}` &&
        request.method() === 'GET'
      )
        return json(plan);
      if (url.pathname === `${base}/wishes` && request.method() === 'GET') {
        reads++;
        expect(url.searchParams.get('status')).toBe('OPEN');
        return json({
          items: wish.status === 'OPEN' ? [wish] : [],
          hasMore: false,
          nextCursor: null,
        });
      }
      if (
        url.pathname === `${base}/plans/${PLAN_ID}/wish` &&
        request.method() === 'POST'
      ) {
        writes.push(request.postDataJSON());
        expect(request.headers()['if-match']).toBe('3');
        expect(request.postDataJSON()).toEqual({
          wishId: WISH_ID,
          wishVersion: 1,
        });
        plan = {
          ...plan,
          sourceWishId: WISH_ID,
          version: 4,
          capabilities: { ...plan.capabilities, canDelete: false },
        };
        wish = { ...wish, status: 'PLANNED', version: 2 };
        return json({ plan, wish });
      }
      if (
        url.pathname === `${base}/wishes/${WISH_ID}` &&
        request.method() === 'GET'
      )
        return json(wish);
      return route.fallback();
    });
    await signIn(page);
    await page.goto(`/plan/plans/${PLAN_ID}`);
    await expect(
      page.getByRole('heading', { name: PLAN_TITLE, exact: true }),
    ).toBeVisible();
    expect(reads).toBe(0);
    const trigger = page.locator('.plan-wish-link').getByRole('button', {
      name: m5s3.plan.linkWish,
      exact: true,
    });
    await expect(trigger).toHaveCount(0);
    await editViaMenu(page, de.common.edit);
    await trigger.click();
    const sheet = page.getByRole('dialog', { name: m5s3.plan.linkWish });
    await sheet.getByRole('radio', { name: WISH_TITLE }).check();
    expect(writes).toHaveLength(0);
    await page.screenshot({
      path: testInfo.outputPath(`wish-link-${width}.png`),
      fullPage: true,
      animations: 'disabled',
    });
    expect(
      (
        await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
          .analyze()
      ).violations,
    ).toEqual([]);
    await expectNoHorizontalOverflow(page);
    await page.keyboard.press('Escape');
    await expect(sheet).not.toBeVisible();
    await expect(trigger).toBeFocused();
    expect(writes).toHaveLength(0);
    await trigger.click();
    await sheet.getByRole('radio', { name: WISH_TITLE }).check();
    await sheet
      .getByRole('button', { name: m5s3.plan.confirmWishLink })
      .click();
    const source = page.getByRole('link', { name: m5s3.plan.openWish });
    await expect(source).toBeVisible();
    await expect(sheet).not.toBeVisible();
    await expect(source).toBeFocused();
    expect(writes).toHaveLength(1);
    await expect(
      page.getByRole('textbox', { name: m5s3.common.description, exact: true }),
    ).toHaveValue(plan.description);
    await page.reload();
    // #1790 F2: the read view presents the source wish above the Plan title.
    const origin = page.getByRole('link', { name: wishJourney.fromWish });
    await expect(origin).toBeVisible();
    await origin.click();
    await expect(
      page.getByRole('heading', { name: WISH_TITLE, exact: true }),
    ).toBeVisible();
    await page.goBack();
    await expect(
      page.getByRole('heading', { name: PLAN_TITLE, exact: true }),
    ).toBeVisible();
    expect(writes).toHaveLength(1);
  });
}

test('Expanded: Wir, Planen, Momente and the text pages are centered', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1920, height: 1000 });
  await installMocks(page);
  await signIn(page);

  // expect.poll aborts on the first thrown error instead of retrying, so a view
  // that re-renders between resolving the element and measuring it (the map
  // tab settling into its error state) must count as "not centered yet".
  const offCenter = async (selector: string) => {
    const box = await page.locator(`${selector}:visible`).first().boundingBox();
    if (!box) return Number.POSITIVE_INFINITY;
    return Math.abs(box.x + box.width / 2 - 960);
  };
  const expectCentered = async (selector: string) => {
    await expect
      .poll(() => offCenter(selector), {
        message: `${selector} is laid out and centered in the window`,
      })
      .toBeLessThanOrEqual(1);
  };
  const shot = (name: string) =>
    captureScreenshot(page, testInfo, `expanded-centered-${name}.png`);

  await page.goto('/plan');
  for (const name of [
    null,
    m5s3.overview.segmentWishes,
    importantDates.heading,
  ]) {
    if (name) await page.getByRole('tab', { name }).click();
    await expectCentered('.planen-segmented');
    await expectCentered('.page.planen-overview');
    const column = await page.locator('.page.planen-overview').boundingBox();
    expect(column?.width).toBeLessThanOrEqual(720);
  }
  await shot('plan');

  await page.goto('/story');
  await expectCentered('.story-view-tabs');
  await shot('story');
  await page.getByRole('tab', { name: de.story.tabTimeline }).click();
  await expectCentered('.story-view-tabs');
  await page.getByRole('tab', { name: memoryMap.entry }).click();
  await expectCentered('.story-view-tabs');

  for (const [path, selector] of [
    ['/today', '.new-space-experience'],
    ['/story/our-story', '.page.relationship-story-page'],
    ['/search', '.page.m4-product-page'],
  ] as const) {
    await page.goto(path);
    await expectCentered(selector);
  }

  // The bar carries exactly one control: the create entry at its end.
  const barButtons = page.getByRole('banner').getByRole('button');
  await expect(barButtons).toHaveCount(1);
  await expect(barButtons).toHaveAccessibleName(
    navigationCopy.quickCreateTitle,
  );
  await expectNoHorizontalOverflow(page);
});

/*
 * Content areas on the motion layer (#2077): the Planen search unfolds with
 * the catalogue's surface keyframes (opacity and a translate, no clip-path),
 * folds back before its icon returns, and a kept-tab return replays nothing.
 */
test.describe('content areas on the motion layer (#2077)', () => {
  const evidenceShot = async (page: Page, name: string) => {
    const dir = process.env.VISUAL_EVIDENCE_DIR;
    if (!dir) return;
    fs.mkdirSync(dir, { recursive: true });
    await page.screenshot({ path: path.join(dir, `2077-${name}.png`) });
  };

  /** Names of the CSS animations still running in the visible Planen panel. */
  const runningInPlanen = (page: Page) =>
    page.evaluate(() => {
      const panel = document.querySelector(
        'main > .primary-tab-panel:not([hidden])',
      );
      return (panel?.getAnimations({ subtree: true }) ?? [])
        .filter(
          (animation) =>
            animation instanceof CSSAnimation &&
            animation.playState === 'running' &&
            animation.effect?.getComputedTiming().iterations === 1,
        )
        .map((animation) => (animation as CSSAnimation).animationName);
    });

  const views = [
    { width: 360, scheme: 'light' },
    { width: 360, scheme: 'dark' },
    { width: 390, scheme: 'light' },
    { width: 390, scheme: 'dark' },
    { width: 430, scheme: 'light' },
    { width: 430, scheme: 'dark' },
    { width: 390, scheme: 'light', large: true },
    { width: 390, scheme: 'light', reduced: true },
    { width: 1280, scheme: 'light' },
    { width: 1280, scheme: 'dark' },
  ] as const;

  for (const view of views) {
    const label = `${view.width}-${view.scheme}${
      'large' in view ? '-200-text' : ''
    }${'reduced' in view ? '-reduced-motion' : ''}`;
    test(`Planen search: open, search, close and return (${label})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: view.width, height: 844 });
      await page.emulateMedia({
        colorScheme: view.scheme,
        reducedMotion: 'reduced' in view ? 'reduce' : 'no-preference',
      });
      await page.addInitScript(
        (theme) => localStorage.setItem('eimir.theme', theme),
        view.scheme,
      );
      await installMocks(page);
      await signIn(page);
      await page.goto('/plan');
      if ('large' in view)
        await page.addStyleTag({
          content: 'html { font-size: 200% !important; }',
        });
      await expect(page.getByText(PLAN_TITLE)).toBeVisible();

      // Open: the field settles onto its row on the catalogue keyframes.
      await page
        .getByRole('button', { name: m5s3.overview.searchPlans, exact: true })
        .click();
      const field = page.getByRole('searchbox', {
        name: m5s3.overview.searchPlans,
      });
      await expect(field).toBeFocused();
      const search = page.locator('.planen-panel:visible .planen-search');
      const opening = await search.evaluate((element) => {
        const style = getComputedStyle(element);
        return { name: style.animationName, clip: style.clipPath };
      });
      expect(opening.clip).toBe('none');
      expect(opening.name).toBe(
        'reduced' in view ? 'none' : 'eimir-motion-surface-in',
      );

      // Interact and observe the result.
      await field.fill('Picnic');
      await expect(page.locator('.planen-next-link')).toContainText(PLAN_TITLE);
      await expectNoHorizontalOverflow(page);
      await evidenceShot(page, `planen-search-${label}`);

      // Close: clearing and leaving the field folds it back to its icon.
      await page
        .getByRole('button', { name: m5s3.overview.clearSearch })
        .click();
      await expect(field).toHaveValue('');
      await field.blur();
      const toggle = page.getByRole('button', {
        name: m5s3.overview.searchPlans,
        exact: true,
      });
      await expect(toggle).toBeVisible();
      await expect(page.getByText(PLAN_TITLE)).toBeVisible();

      // Return: Wir and back to the kept Planen tab replays no entrance.
      const nav = page.locator(
        view.width >= 840 ? '.shell-nav' : '.mobile-bottom-nav',
      );
      await nav.locator('a[href="/today"]').first().click();
      await expect(page).toHaveURL(/\/today$/);
      await nav.locator('a[href="/plan"]').first().click();
      await expect(page).toHaveURL(/\/plan$/);
      await expect(page.getByText(PLAN_TITLE)).toBeVisible();
      expect(await runningInPlanen(page)).toEqual([]);
      await expect(toggle).toBeVisible();
      await evidenceShot(page, `planen-return-${label}`);
    });
  }
});
