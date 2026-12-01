import { expect, type Page, test } from '@playwright/test';
import de from '../../src/i18n/locales/de';
import copy from '../../src/i18n/locales/partnerLocation';
import AxeBuilder from '../support/axe';
import {
  captureScreenshot,
  installMocks,
  PARTNER,
  SPACE_ID,
  signIn,
} from '../support/storyTimelineFixture';

/**
 * #1792, Product Owner 2026-11-30: one device per person leads. The phone
 * leads and the browser displays, without one geolocation call; taking over is
 * a deliberate, confirmed step and leaves the lead when the device refuses.
 */

type Settings = {
  available: boolean;
  level: 'OFF' | 'DISTANCE' | 'DISTANCE_AND_MAP';
  precision: 'APPROXIMATE' | 'PRECISE';
  state: 'OFF' | 'ACTIVE';
  indefinite: boolean;
  expiresAt: string | null;
  generation: number;
  lastPublishedAt: string | null;
  positionSource: 'THIS_DEVICE' | 'OTHER_DEVICE' | 'NONE';
  positionDeviceName: string | null;
};

type Server = {
  settings: Settings;
  /** Bodies of every publishing request, take-overs included. */
  positions: { path: string; body: Record<string, unknown> }[];
  distances: (string | null)[];
  urls: string[];
};

const PHONE = 'eimir. Android';
const LOCATION_ROUTE = '/more/settings/relationship/location';
const base = `/api/v1/spaces/${SPACE_ID}/partner-location`;
const minutesAgo = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString();

async function leadMocks(
  page: Page,
  initial: Partial<Settings> = {},
): Promise<Server> {
  await installMocks(page);
  // Every way a page could ask this browser for its position.
  await page.addInitScript(() => {
    const calls: string[] = [];
    (window as unknown as { geolocationCalls: string[] }).geolocationCalls =
      calls;
    for (const name of ['getCurrentPosition', 'watchPosition'] as const) {
      const original = Geolocation.prototype[name] as (
        ...args: unknown[]
      ) => unknown;
      Geolocation.prototype[name] = function (
        this: Geolocation,
        ...args: unknown[]
      ) {
        calls.push(name);
        return original.apply(this, args);
      } as never;
    }
  });
  const server: Server = {
    settings: {
      available: true,
      level: 'DISTANCE',
      precision: 'APPROXIMATE',
      state: 'ACTIVE',
      indefinite: true,
      expiresAt: null,
      generation: 3,
      lastPublishedAt: minutesAgo(5),
      positionSource: 'OTHER_DEVICE',
      positionDeviceName: PHONE,
      ...initial,
    },
    positions: [],
    distances: [],
    urls: [],
  };
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    if (method === 'GET' && url.pathname.endsWith('/entitlements')) {
      return route.fulfill({
        json: {
          spaceId: SPACE_ID,
          tier: 'PREMIUM',
          status: 'ACTIVE',
          effectiveUntil: null,
          isInGracePeriod: false,
          capabilities: ['core', 'presence.location'],
        },
      });
    }
    if (
      method === 'GET' &&
      url.pathname === `/api/v1/spaces/${SPACE_ID}/dashboard`
    ) {
      return route.fulfill({
        json: {
          recentShared: [],
          relationshipDuration: {
            startedOn: '2023-08-23',
            daysTogether: 1178,
            displayMode: 'DAYS',
          },
          retrospective: null,
          space: { partner: PARTNER, spaceId: SPACE_ID },
          upcoming: [],
          viewerLocalDate: '2026-11-13',
        },
      });
    }
    // Neutral Wir neighbours, so the distance is reviewed without error noise.
    if (method === 'GET' && url.pathname.endsWith('/dashboard/preferences')) {
      return route.fulfill({ json: { items: [] } });
    }
    if (method === 'GET' && url.pathname.endsWith('/recaps')) {
      return route.fulfill({
        json: { canCompose: false, editions: [], periods: [], hasMore: false },
      });
    }
    if (method === 'GET' && url.pathname.endsWith('/activity')) {
      return route.fulfill({
        json: { items: [], hasMore: false, nextCursor: null },
      });
    }
    if (!url.pathname.includes('partner-location')) return route.fallback();
    server.urls.push(url.href);
    if (url.pathname === `${base}/settings` && method === 'PUT') {
      const body = request.postDataJSON() as Partial<Settings>;
      server.settings = {
        ...server.settings,
        ...body,
        state: body.level === 'OFF' ? 'OFF' : 'ACTIVE',
        generation: server.settings.generation + 1,
        lastPublishedAt: null,
      };
    } else if (url.pathname === `${base}/lead`) {
      const body = request.postDataJSON() as Record<string, unknown>;
      server.positions.push({ path: url.pathname, body });
      server.settings = {
        ...server.settings,
        generation: server.settings.generation + 1,
        lastPublishedAt: body.capturedAt as string,
        positionSource: 'THIS_DEVICE',
        positionDeviceName: null,
      };
    } else if (url.pathname === `${base}/snapshot`) {
      server.positions.push({
        path: url.pathname,
        body: request.postDataJSON() as Record<string, unknown>,
      });
    } else if (url.pathname === `${base}/distance`) {
      server.distances.push(request.postData());
      return route.fulfill({
        json: {
          available: true,
          band: { kind: 'APPROXIMATE', approximateKm: 350 },
          asOf: minutesAgo(5),
        },
      });
    } else if (url.pathname === `${base}/map`) {
      return route.fulfill({ json: { available: false } });
    }
    return route.fulfill({ json: server.settings });
  });
  return server;
}

async function grantBrowserLocation(page: Page) {
  await page.context().grantPermissions(['geolocation']);
  await page
    .context()
    .setGeolocation({ latitude: 1.23456, longitude: 2.34567, accuracy: 1500 });
}

const geolocationCalls = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { geolocationCalls: string[] }).geolocationCalls,
  );

async function openLocation(page: Page) {
  await signIn(page);
  await expect(page.getByLabel(de.login.email)).toHaveCount(0);
  await page.goto(LOCATION_ROUTE);
  await expect(page.locator('[data-own-sharing="sharing"]')).toBeVisible();
}

const source = (page: Page) => page.locator('[data-position-source]');
const useHere = (page: Page) =>
  source(page).getByRole('button', { name: copy.sourceUse });
const confirm = (page: Page) =>
  page.getByRole('dialog', { name: copy.sourceConfirmTitle });

async function expectAxeClean(page: Page, include?: string) {
  const builder = new AxeBuilder({ page }).withTags([
    'wcag2a',
    'wcag2aa',
    'wcag21a',
    'wcag21aa',
  ]);
  if (include) builder.include(include);
  const result = await builder.analyze();
  expect(result.violations.map((violation) => violation.id)).toEqual([]);
}

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

test('the phone leads: the browser shows the distance without one geolocation call', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  // Allowed, so only the app's own restraint keeps the browser from measuring.
  await grantBrowserLocation(page);
  const server = await leadMocks(page);
  await signIn(page);
  await page.goto('/today');
  await expect.poll(() => server.distances.length).toBeGreaterThan(0);
  await expect(page.locator('.today-hero')).toBeVisible();
  await expect(
    page
      .getByText(/350\s?km/)
      .or(page.locator('.wir-distance-heart'))
      .first(),
  ).toBeAttached();
  await captureScreenshot(page, info, 'lead-wir-browser-1280.png');
  // No body at all: this browser cannot claim a position.
  expect(server.distances.every((body) => !body)).toBe(true);

  await page.goto('/today/where-we-are');
  await expect(
    page.getByRole('heading', { name: copy.mapTitle }),
  ).toBeVisible();
  await page.goto(LOCATION_ROUTE);
  await expect(source(page).getByText(PHONE)).toBeVisible();
  expect(await geolocationCalls(page)).toEqual([]);
  expect(server.positions).toEqual([]);
  expect(server.urls.join(' ')).not.toMatch(/1\.23|2\.3[45]/);
});

test('the settings name the other device and take nothing from this one', async ({
  page,
}, info) => {
  await leadMocks(page);
  await page.setViewportSize({ width: 390, height: 1100 });
  await openLocation(page);
  await expect(source(page).getByText(PHONE)).toBeVisible();
  await expect(page.getByText(copy.deviceBlocked)).toHaveCount(0);
  await expect(page.getByText(copy.permissionPrompt)).toHaveCount(0);
  await expectAxeClean(page);
  for (const width of [360, 390, 430, 1280]) {
    await page.setViewportSize({ width, height: 1100 });
    await expectNoHorizontalOverflow(page);
    await captureScreenshot(page, info, `lead-other-device-${width}.png`, {
      fullPage: true,
    });
  }
  await page.setViewportSize({ width: 390, height: 1100 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await expectAxeClean(page);
  await captureScreenshot(page, info, 'lead-other-device-390-dark.png', {
    fullPage: true,
  });
  await page.setViewportSize({ width: 320, height: 844 });
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  await expectNoHorizontalOverflow(page);
  await captureScreenshot(page, info, 'lead-other-device-320-large.png', {
    fullPage: true,
  });
  expect(await geolocationCalls(page)).toEqual([]);
});

test('taking over asks first, moves the lead with a rounded position and says so', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 1100 });
  await grantBrowserLocation(page);
  const server = await leadMocks(page);
  await openLocation(page);
  await useHere(page).click();
  await expect(confirm(page)).toContainText(PHONE);
  await expectAxeClean(page, '.short-task-sheet');
  await captureScreenshot(page, info, 'lead-take-over-390.png');
  // Cancelling changes nothing, and nothing was asked yet.
  await confirm(page).getByRole('button', { name: de.common.cancel }).click();
  await expect(confirm(page)).toBeHidden();
  expect(await geolocationCalls(page)).toEqual([]);
  expect(server.positions).toEqual([]);

  await useHere(page).focus();
  await page.keyboard.press('Enter');
  await expect(
    confirm(page).getByRole('button', { name: copy.sourceUse }),
  ).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(confirm(page)).toBeHidden();
  await expect(page.getByText(copy.sourceThis)).toBeVisible();
  await expect(source(page)).toHaveCount(0);
  expect(server.positions).toHaveLength(1);
  expect(server.positions[0]).toMatchObject({
    path: `${base}/lead`,
    body: { latitude: 1.23, longitude: 2.35, consentGeneration: 3 },
  });
  expect(server.urls.join(' ')).not.toMatch(/1\.23|2\.3[45]/);
  await captureScreenshot(page, info, 'lead-this-device-390.png', {
    fullPage: true,
  });
});

test('a refused permission leaves the phone in the lead', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 1100 });
  const server = await leadMocks(page);
  await page.addInitScript(() => {
    Geolocation.prototype.getCurrentPosition = (_success, error) =>
      error?.({
        code: 1,
        message: '',
        PERMISSION_DENIED: 1,
        POSITION_UNAVAILABLE: 2,
        TIMEOUT: 3,
      });
  });
  await openLocation(page);
  await useHere(page).click();
  await confirm(page).getByRole('button', { name: copy.sourceUse }).click();
  await expect(confirm(page).getByRole('alert')).toHaveText(copy.sourceDenied);
  await expectAxeClean(page, '.short-task-sheet');
  await captureScreenshot(page, info, 'lead-refused-390.png');
  await confirm(page).getByRole('button', { name: de.common.cancel }).click();
  await expect(source(page).getByText(PHONE)).toBeVisible();
  expect(server.positions).toEqual([]);
});

test('without a leading device the page says so and offers this one', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 1100 });
  await leadMocks(page, {
    positionSource: 'NONE',
    positionDeviceName: null,
    lastPublishedAt: null,
  });
  await openLocation(page);
  await expect(source(page).getByText(copy.sourceNone)).toBeVisible();
  await expect(useHere(page)).toBeVisible();
  await expectAxeClean(page);
  await captureScreenshot(page, info, 'lead-none-390.png', { fullPage: true });
});

test('a leading device that has not reported for a while is named as earlier', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 1100 });
  const server = await leadMocks(page, { lastPublishedAt: minutesAgo(300) });
  await openLocation(page);
  await expect(
    source(page).getByText(copy.sourceOld.split('{{time}}')[0]),
  ).toBeVisible();
  await captureScreenshot(page, info, 'lead-earlier-390.png', {
    fullPage: true,
  });
  server.settings = { ...server.settings, lastPublishedAt: null };
  await page.reload();
  await expect(source(page).getByText(copy.sourceMissing)).toBeVisible();
  await captureScreenshot(page, info, 'lead-missing-390.png', {
    fullPage: true,
  });
});

test('Stop works from the browser and starting again keeps the phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 1100 });
  await grantBrowserLocation(page);
  const server = await leadMocks(page);
  await openLocation(page);
  await page.getByRole('button', { name: copy.stop }).click();
  await expect(page.locator('[data-own-sharing="off"]')).toBeVisible();
  expect(server.settings.state).toBe('OFF');
  await page.getByRole('button', { name: copy.confirmShare }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: copy.confirmShare })
    .click();
  await expect(source(page).getByText(PHONE)).toBeVisible();
  await expect(source(page).getByText(copy.sourceMissing)).toBeVisible();
  expect(await geolocationCalls(page)).toEqual([]);
  expect(server.positions).toEqual([]);
});
