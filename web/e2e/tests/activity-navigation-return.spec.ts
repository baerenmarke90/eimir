import { expect, type Page, type Route, test } from '@playwright/test';
import germanUi from '../../src/i18n/locales/de';
import m5s3 from '../../src/i18n/locales/m5s3';
import navigation from '../../src/i18n/locales/navigation';
import {
  ACCOUNT_ID,
  captureScreenshot,
  installMocks,
  PARTNER,
  PARTNER_ID,
  SPACE_ID,
  signIn,
} from '../support/storyTimelineFixture';

/**
 * #1907 A2: the activity is a More destination, now part of Neues. Opening
 * Neues and opening an item from it keeps the shell Back and system Back on
 * the place the couple came from.
 */
const base = `/api/v1/spaces/${SPACE_ID}`;
const ACTIVITY_ITEMS = [
  {
    id: 'activity-canal',
    sourceEventId: 'source-canal',
    kind: 'MEMORY_CREATED',
    actorId: PARTNER_ID,
    actor: PARTNER,
    occurredAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    targetId: 'mem-canal',
    targetType: 'MEMORY',
    target: {
      targetId: 'mem-canal',
      targetType: 'MEMORY',
      title: 'Breakfast by the canal',
    },
  },
];

async function open(page: Page, width = 390) {
  await page.setViewportSize({ width, height: 900 });
  await installMocks(page);
  await page.addInitScript(
    ({ accountId, spaceId }) => {
      localStorage.setItem(
        `eimir:product-tour:v1:${accountId}:${spaceId}`,
        'seen',
      );
    },
    { accountId: ACCOUNT_ID, spaceId: SPACE_ID },
  );
  await page.route(`**${base}/activity*`, (route) =>
    route.fulfill({
      json: { items: ACTIVITY_ITEMS, hasMore: false, nextCursor: null },
    }),
  );
  await page.route(`**${base}/notifications?**`, (route) =>
    route.fulfill({ json: { items: [], hasMore: false, nextCursor: null } }),
  );
  await page.route(`**${base}/places/overview?**`, (route) =>
    route.fulfill({
      json: {
        items: [],
        grouped: false,
        total: 0,
        cities: [],
        hasMore: false,
        nextCursor: null,
      },
    }),
  );
  await signIn(page);
}

const shellBack = (page: Page) =>
  page.getByRole('button', { name: germanUi.common.back, exact: true });
const primary = (page: Page, name: string) =>
  page.getByRole('link', { name, exact: true });
const activityRow = (page: Page) =>
  page.locator('.activity-group a.activity-open').first();

async function openActivityFromMore(page: Page) {
  await primary(page, navigation.more).click();
  await expect(page).toHaveURL(/\/more$/);
  await page.getByRole('link', { name: navigation.news, exact: true }).click();
  await expect(page).toHaveURL(/\/more\/notifications$/);
  await expect(activityRow(page)).toBeVisible();
}

for (const width of [390, 1280]) {
  test(`Neues opened from More keeps More active and returns to More at ${width}px`, async ({
    page,
  }, testInfo) => {
    await open(page, width);
    await openActivityFromMore(page);
    await expect(primary(page, navigation.more)).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(primary(page, navigation.today)).not.toHaveAttribute(
      'aria-current',
      'page',
    );
    await captureScreenshot(
      page,
      testInfo,
      `1907-a2-activity-more-active-${width}.png`,
      { animations: 'disabled' },
    );
    await shellBack(page).click();
    await expect(page).toHaveURL(/\/more$/);
  });
}

test('an item opened from Neues returns to Neues, then to More', async ({
  page,
}) => {
  await open(page);
  await openActivityFromMore(page);

  // Back must use the opened item's origin even while its route code is in flight.
  const scripts = '**/assets/*.js';
  const gate = Promise.withResolvers<void>();
  const holdScript = async (route: Route) => {
    await gate.promise;
    await route.fallback();
  };
  await page.route(scripts, holdScript);
  try {
    await activityRow(page).click();
    await expect(page).toHaveURL(/\/story\/memories\/mem-canal$/);
    await shellBack(page).click();
    await expect(page).toHaveURL(/\/more\/notifications$/);
  } finally {
    gate.resolve();
    await page.unroute(scripts, holdScript);
  }
  await expect(activityRow(page)).toBeVisible();
  await shellBack(page).click();
  await expect(page).toHaveURL(/\/more$/);

  // System Back leaves Neues in one step.
  await page.getByRole('link', { name: navigation.news, exact: true }).click();
  await expect(page).toHaveURL(/\/more\/notifications$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/more$/);
});

test('the former Activity address opens Neues and returns to More', async ({
  page,
}) => {
  await open(page);
  await page.goto('/today/activity');
  await expect(page).toHaveURL(/\/more\/notifications$/);
  await expect(activityRow(page)).toBeVisible();
  await expect(primary(page, navigation.more)).toHaveAttribute(
    'aria-current',
    'page',
  );
  await shellBack(page).click();
  await expect(page).toHaveURL(/\/more$/);
});

test('Places scope switches add no Back steps', async ({ page }) => {
  await open(page);
  await primary(page, navigation.more).click();
  await expect(page).toHaveURL(/\/more$/);
  await page.locator('a[href="/more/places"]').first().click();
  await expect(page).toHaveURL(/\/more\/places$/);
  const choose = async (name: string) => {
    await page
      .getByRole('button', { name: m5s3.place.overviewMenu, exact: true })
      .click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name, exact: true })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  };
  await choose(m5s3.place.scopeARCHIVED);
  await expect(page).toHaveURL(/\/more\/places\?scope=ARCHIVED$/);
  await choose(m5s3.place.scopeALL);
  await expect(page).toHaveURL(/\/more\/places\?scope=ALL$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/more$/);
});
