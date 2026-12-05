import { expect, type Page, test } from '@playwright/test';
import de from '../../src/i18n/locales/de';
import copy from '../../src/i18n/locales/partnerLocation';
import AxeBuilder from '../support/axe';
import {
  captureScreenshot,
  installMocks,
  SPACE_ID,
  signIn,
} from '../support/storyTimelineFixture';

/**
 * #1792 partner distance: one-time start sheet, Settings › Relationship ›
 * Location & distance with the sentence of what the partner can see, Stop
 * without Pro and the Android background disclosure. Positions travel only in request bodies.
 */

type Settings = {
  available: boolean;
  level: 'OFF' | 'DISTANCE' | 'DISTANCE_AND_MAP';
  precision: 'APPROXIMATE' | 'PRECISE';
  state: 'OFF' | 'ACTIVE' | 'EXPIRED' | 'SUSPENDED' | 'PARTNER_CHANGED';
  indefinite: boolean;
  expiresAt: string | null;
  generation: number;
  lastPublishedAt: string | null;
};

type Server = {
  settings: Settings;
  writes: Record<string, unknown>[];
  snapshots: Record<string, unknown>[];
  urls: string[];
};

const escapeRegExp = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Matches localized copy that starts a longer accessible name. */
const startsWith = (value: string) => new RegExp(`^${escapeRegExp(value)}`);
const forPartner = (value: string) => value.replaceAll('{{partner}}', 'Alex');
/** The card on top: what the partner can see right now, and Stop. */
const nowCard = (page: Page, kind?: string) =>
  page.locator(kind ? `[data-own-sharing="${kind}"]` : '[data-own-sharing]');
const row = (page: Page, label: string) =>
  page.getByRole('button', { name: startsWith(forPartner(label)) });
async function choose(page: Page, label: string, option: string) {
  await row(page, label).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: startsWith(option) })
    .click();
}

const settingsPath = `/api/v1/spaces/${SPACE_ID}/partner-location/settings`;
const snapshotPath = `/api/v1/spaces/${SPACE_ID}/partner-location/snapshot`;

async function partnerLocationMocks(
  page: Page,
  { pro = true, initial = {} as Partial<Settings> } = {},
): Promise<Server> {
  await installMocks(page);
  const server: Server = {
    settings: {
      available: pro,
      level: 'OFF',
      precision: 'APPROXIMATE',
      state: 'OFF',
      indefinite: false,
      expiresAt: null,
      generation: 0,
      lastPublishedAt: null,
      ...initial,
    },
    writes: [],
    snapshots: [],
    urls: [],
  };
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    if (url.pathname.includes('partner-location')) server.urls.push(url.href);
    if (method === 'GET' && url.pathname.endsWith('/entitlements')) {
      return route.fulfill({
        json: {
          spaceId: SPACE_ID,
          tier: pro ? 'PREMIUM' : 'FREE',
          status: 'ACTIVE',
          effectiveUntil: null,
          isInGracePeriod: false,
          capabilities: pro ? ['core', 'presence.location'] : ['core'],
        },
      });
    }
    if (url.pathname === settingsPath && method === 'GET') {
      return route.fulfill({ json: server.settings });
    }
    if (url.pathname === settingsPath && method === 'PUT') {
      const body = request.postDataJSON() as {
        level: Settings['level'];
        indefinite?: boolean;
        expiresAt?: string | null;
        precision?: Settings['precision'];
      };
      server.writes.push(body);
      server.settings = {
        ...server.settings,
        level: body.level,
        precision: body.precision ?? server.settings.precision,
        state: body.level === 'OFF' ? 'OFF' : 'ACTIVE',
        indefinite: Boolean(body.indefinite),
        expiresAt: body.level === 'OFF' ? null : (body.expiresAt ?? null),
        generation: server.settings.generation + 1,
        lastPublishedAt: null,
      };
      return route.fulfill({ json: server.settings });
    }
    if (url.pathname === snapshotPath && method === 'PUT') {
      const body = request.postDataJSON() as Record<string, unknown>;
      server.snapshots.push(body);
      server.settings = {
        ...server.settings,
        lastPublishedAt: body.capturedAt as string,
      };
      return route.fulfill({ json: server.settings });
    }
    if (url.pathname.includes('partner-location')) {
      return route.fulfill({ status: 204 });
    }
    return route.fallback();
  });
  return server;
}

async function grantBrowserLocation(page: Page, accuracy = 1500) {
  await page
    .context()
    .grantPermissions(['geolocation'], { origin: 'http://127.0.0.1' });
  await page.context().grantPermissions(['geolocation']);
  await page.context().setGeolocation({
    latitude: 53.5511,
    longitude: 9.9937,
    accuracy,
  });
}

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

test('start sheet, settings share, duration change and Stop (browser)', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await grantBrowserLocation(page);
  const server = await partnerLocationMocks(page);
  await signIn(page);

  const sheet = page.getByRole('dialog', { name: copy.onboardingTitle });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText(forPartner(copy.onboardingIntro))).toBeVisible();
  await expect(
    sheet.getByRole('radio', { name: copy.durationEvening }),
  ).toBeChecked();
  await expectAxeClean(page, '.short-task-sheet');
  await captureScreenshot(page, info, 'partner-location-start-sheet-390.png');

  await sheet.getByRole('button', { name: copy.onboardingLater }).click();
  await expect(sheet).toBeHidden();
  expect(server.writes).toEqual([]);
  await page.reload();
  await expect(page.getByLabel(de.login.email)).toHaveCount(0);
  await page.waitForTimeout(500);
  await expect(
    page.getByRole('dialog', { name: copy.onboardingTitle }),
  ).toHaveCount(0);

  await page.goto('/more/settings');
  await page
    .getByRole('link', { name: new RegExp(copy.settingsTitle) })
    .click();
  await expect(page).toHaveURL(/\/more\/settings\/relationship\/location$/);
  await expect(
    page.getByRole('heading', { name: copy.settingsTitle, level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: startsWith(copy.distanceOpenMap) }),
  ).toHaveAttribute('href', '/today/where-we-are');
  await expect(
    nowCard(page, 'off').getByRole('heading', { name: copy.nothingShared }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: copy.stop })).toHaveCount(0);
  await expectAxeClean(page);
  await captureScreenshot(page, info, 'partner-location-settings-off-390.png', {
    fullPage: true,
  });

  // Starts with the distance only, by keyboard.
  await page.getByRole('button', { name: copy.confirmShare }).focus();
  await page.keyboard.press('Enter');
  const confirm = page.getByRole('dialog', {
    name: copy.confirmDistanceTitle,
  });
  await expect(confirm).toBeVisible();
  await expect(
    confirm.getByRole('button', { name: copy.confirmShare }),
  ).toBeFocused();
  expect(server.writes).toEqual([]);
  await page.keyboard.press('Enter');
  await expect(confirm).toBeHidden();
  await expect(
    nowCard(page, 'sharing').getByRole('heading', { name: copy.seesDistance }),
  ).toBeVisible();
  await expect(page.getByText(forPartner(copy.seesNow))).toBeVisible();
  expect(server.writes.at(-1)).toMatchObject({
    level: 'DISTANCE',
    indefinite: false,
  });
  expect(server.writes.at(-1)?.expiresAt).toEqual(expect.any(String));
  await expect.poll(() => server.snapshots.length).toBe(1);
  expect(server.snapshots[0]).toMatchObject({ consentGeneration: 1 });
  // Coordinates never appear in a URL.
  expect(server.urls.join(' ')).not.toMatch(/53\.55|9\.99/);
  await expectAxeClean(page);
  await captureScreenshot(
    page,
    info,
    'partner-location-settings-active-390.png',
    {
      fullPage: true,
    },
  );

  await row(page, copy.durationLegend).click();
  const duration = page.getByRole('dialog', { name: copy.durationTitle });
  await duration.getByText(copy.durationIndefinite).click();
  await expect(duration.getByText(copy.durationIndefiniteHint)).toBeVisible();
  await duration.getByRole('button', { name: copy.durationSave }).click();
  await expect(page.getByText(copy.untilStop)).toBeVisible();
  expect(server.writes.at(-1)).toMatchObject({
    level: 'DISTANCE',
    indefinite: true,
    expiresAt: null,
  });

  // One tap, no question, and the keyboard focus stays on the answer.
  await page.getByRole('button', { name: copy.stop }).focus();
  await page.keyboard.press('Enter');
  await expect(nowCard(page, 'off')).toBeVisible();
  expect(server.writes.at(-1)).toEqual({ level: 'OFF' });
  await expect(page.getByText(copy.untilStop)).toHaveCount(0);
  await expect(page.getByText(copy.stopped)).toBeVisible();
  // Sharing again always means confirming again: there is no Undo.
  await expect(page.locator('.snackbar-action')).toHaveCount(0);
});

test('without Pro: calm explanation, no start sheet, Stop for a stored share', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const server = await partnerLocationMocks(page, {
    pro: false,
    initial: { level: 'DISTANCE', state: 'SUSPENDED', generation: 4 },
  });
  await signIn(page);
  await page.waitForTimeout(500);
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.goto('/more/settings/relationship/location');
  await expect(page.getByText(copy.proTitle)).toBeVisible();
  await expect(page.getByText(copy.proBody)).toBeVisible();
  await expect(row(page, copy.levelTitle)).toHaveCount(0);
  await expect(page.getByRole('button', { name: copy.shareAgain })).toHaveCount(
    0,
  );
  await expect(page.getByText(copy.statusSuspended)).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectAxeClean(page);
  await captureScreenshot(
    page,
    info,
    'partner-location-settings-no-pro-360.png',
    {
      fullPage: true,
    },
  );

  await page.getByRole('button', { name: copy.stop }).click();
  await expect(page.getByText(copy.statusSuspended)).toHaveCount(0);
  expect(server.writes).toEqual([{ level: 'OFF' }]);
});

async function nativeLocation(
  page: Page,
  options: { preciseLocation?: 'granted' | 'denied' } = {},
) {
  await page.addInitScript((deviceOptions) => {
    const host = window as unknown as {
      CapacitorCustomPlatform: unknown;
      Capacitor: unknown;
      locationCalls: string[];
    };
    let background = { permission: 'prompt', enabled: false };
    host.CapacitorCustomPlatform = { name: 'android' };
    host.locationCalls = [];
    host.Capacitor = {
      PluginHeaders: [
        {
          name: 'App',
          methods: [
            { name: 'addListener', rtype: 'callback' },
            ...['removeListener', 'getLaunchUrl', 'minimizeApp'].map(
              (name) => ({ name, rtype: 'promise' }),
            ),
          ],
        },
        {
          name: 'NativeSessionStorage',
          methods: ['read', 'write', 'clear'].map((name) => ({
            name,
            rtype: 'promise',
          })),
        },
        {
          name: 'ApproximateLocation',
          methods: [
            'checkPermissions',
            'requestPermissions',
            'current',
            'deviceId',
            'backgroundStatus',
            'requestBackgroundPermission',
            'enableBackground',
            'disableBackground',
            'openAppSettings',
          ].map((name) => ({ name, rtype: 'promise' })),
        },
      ],
      nativeCallback: () => '1',
      nativePromise: async (
        plugin: string,
        method: string,
        options: Record<string, string> = {},
      ) => {
        if (plugin === 'NativeSessionStorage') {
          if (method === 'write')
            sessionStorage.setItem('native-test-session', options.value);
          if (method === 'clear')
            sessionStorage.removeItem('native-test-session');
          return {
            value: sessionStorage.getItem('native-test-session') ?? undefined,
          };
        }
        if (plugin === 'App') return undefined;
        if (plugin !== 'ApproximateLocation') return {};
        host.locationCalls.push(method);
        if (method === 'checkPermissions' || method === 'requestPermissions')
          return {
            location: 'granted',
            preciseLocation: deviceOptions.preciseLocation,
          };
        if (method === 'current')
          return {
            latitude: 53.5511,
            longitude: 9.9937,
            accuracyMeters: 1500,
            capturedAt: Date.now(),
          };
        if (method === 'deviceId') return { deviceId: 'synthetic-device' };
        if (method === 'backgroundStatus') return background;
        if (method === 'requestBackgroundPermission') {
          background = { ...background, permission: 'granted' };
          return { permission: 'granted' };
        }
        if (method === 'enableBackground')
          background = { ...background, enabled: true };
        if (method === 'disableBackground')
          background = { ...background, enabled: false };
        return {};
      },
    };
  }, options);
}

test('precise choice: start sheet, rounding on the device and Settings change (browser)', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await grantBrowserLocation(page, 20);
  const server = await partnerLocationMocks(page);
  await signIn(page);

  const sheet = page.getByRole('dialog', { name: copy.onboardingTitle });
  await expect(sheet).toBeVisible();
  await expect(
    sheet.getByRole('radio', { name: copy.precisionApproximate }),
  ).toBeChecked();
  await expect(sheet.getByText(copy.onboardingCoarse)).toBeVisible();
  await sheet.getByText(copy.precisionPrecise, { exact: true }).click();
  await expect(sheet.getByText(copy.onboardingPrecise)).toBeVisible();
  await expect(sheet.getByText(copy.precisionPreciseHint)).toBeVisible();
  await expectAxeClean(page, '.short-task-sheet');
  await captureScreenshot(
    page,
    info,
    'partner-location-start-sheet-precise-390.png',
  );

  await sheet.getByRole('button', { name: copy.onboardingShare }).click();
  await expect(sheet).toBeHidden();
  expect(server.writes.at(-1)).toMatchObject({
    level: 'DISTANCE',
    precision: 'PRECISE',
  });
  await expect.poll(() => server.snapshots.length).toBe(1);
  // The device rounds a precise fix to 0.001 degrees before it is sent.
  expect(server.snapshots[0]).toMatchObject({
    latitude: 53.551,
    longitude: 9.994,
    accuracyMeters: 20,
  });
  expect(server.urls.join(' ')).not.toMatch(/53.55|9.99/);

  await page.goto('/more/settings/relationship/location');
  await expect(
    nowCard(page, 'sharing').getByRole('heading', {
      name: copy.seesDistancePrecise,
    }),
  ).toBeVisible();
  await expect(row(page, copy.precisionTitle)).toContainText(
    copy.precisionPrecise,
  );
  await expectNoHorizontalOverflow(page);
  await expectAxeClean(page);
  await captureScreenshot(
    page,
    info,
    'partner-location-settings-precise-390.png',
    { fullPage: true },
  );

  // Opening Settings reloads the app, which publishes once more (precise).
  await expect.poll(() => server.snapshots.length).toBe(2);
  // Lowering takes effect at once.
  await choose(page, copy.precisionTitle, copy.precisionApproximate);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(row(page, copy.precisionTitle)).toContainText(
    copy.precisionApproximate,
  );
  expect(server.writes.at(-1)).toMatchObject({
    level: 'DISTANCE',
    precision: 'APPROXIMATE',
  });
  // A new generation: the next measurement is published on the coarse grid.
  await expect.poll(() => server.snapshots.length).toBe(3);
  expect(server.snapshots[2]).toMatchObject({
    latitude: 53.55,
    longitude: 9.99,
    consentGeneration: server.settings.generation,
  });
});

test('Android: a precise choice that Android only partly granted says so to its owner', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await nativeLocation(page, { preciseLocation: 'denied' });
  await partnerLocationMocks(page, {
    initial: {
      level: 'DISTANCE',
      precision: 'PRECISE',
      state: 'ACTIVE',
      indefinite: true,
    },
  });
  await signIn(page);
  await page.goto('/more/settings/relationship/location');
  await expect(
    nowCard(page).getByRole('heading', { name: copy.seesDistanceDevice }),
  ).toBeVisible();
  await expect(page.getByText(copy.precisionApproximateOnly)).toBeVisible();
  await expect(
    page.getByRole('button', { name: copy.permissionChangeApp, exact: true }),
  ).toBeVisible();
  await expectAxeClean(page);
  await captureScreenshot(
    page,
    info,
    'partner-location-precision-approximate-only-390.png',
    { fullPage: true },
  );
});

test('Android: prominent disclosure precedes the background permission', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await nativeLocation(page);
  await partnerLocationMocks(page, {
    initial: { level: 'DISTANCE', state: 'ACTIVE', indefinite: true },
  });
  await page.route(
    `**/api/v1/spaces/${SPACE_ID}/partner-location/device-credential`,
    (route) =>
      route.fulfill({
        json: {
          credential: 'synthetic-credential',
          expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
        },
      }),
  );
  await signIn(page);
  await page.goto('/more/settings/relationship/location');

  await expect(
    page.getByRole('heading', { name: copy.deviceTitleApp }),
  ).toBeVisible();
  await expect(page.getByText(copy.permissionChangeBrowser)).toHaveCount(0);
  await expect(row(page, copy.permissionGranted)).toBeVisible();
  const toggle = page.getByRole('switch', { name: copy.backgroundLabel });
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await captureScreenshot(
    page,
    info,
    'partner-location-settings-android-390.png',
    {
      fullPage: true,
    },
  );

  await toggle.click();
  const disclosure = page.getByRole('dialog', { name: copy.disclosureTitle });
  await expect(disclosure).toBeVisible();
  await expect(
    disclosure.getByText(forPartner(copy.disclosureBody)),
  ).toBeVisible();
  await expect(
    disclosure.getByText(forPartner(copy.disclosurePurpose)),
  ).toBeVisible();
  const before = await page.evaluate(
    () => (window as unknown as { locationCalls: string[] }).locationCalls,
  );
  expect(before).not.toContain('requestBackgroundPermission');
  await expectAxeClean(page, '.short-task-sheet');
  await captureScreenshot(page, info, 'partner-location-disclosure-390.png');

  await disclosure
    .getByRole('button', { name: copy.disclosureContinue })
    .click();
  await expect(disclosure).toBeHidden();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  const calls = await page.evaluate(
    () => (window as unknown as { locationCalls: string[] }).locationCalls,
  );
  expect(calls.indexOf('requestBackgroundPermission')).toBeLessThan(
    calls.indexOf('enableBackground'),
  );
});

test('more precise is confirmed before the device or the server is asked', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await nativeLocation(page, { preciseLocation: 'granted' });
  const server = await partnerLocationMocks(page, {
    initial: {
      level: 'DISTANCE_AND_MAP',
      state: 'ACTIVE',
      indefinite: true,
    },
  });
  await signIn(page);
  await page.goto('/more/settings/relationship/location');
  await expect(
    nowCard(page, 'sharing').getByRole('heading', { name: copy.seesMap }),
  ).toBeVisible();

  await row(page, copy.levelTitle).click();
  await expect(page.getByText(copy.levelMapHint)).toBeVisible();
  await expectAxeClean(page, '.short-task-sheet');
  await captureScreenshot(page, info, 'partner-location-level-sheet-390.png');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await choose(page, copy.precisionTitle, copy.precisionPrecise);
  const confirm = page.getByRole('dialog', {
    name: copy.confirmPrecisionTitle,
  });
  await expect(
    confirm.getByText(forPartner(copy.confirmPrecisionBodyMap)),
  ).toBeVisible();
  await expect(
    confirm.getByRole('button', { name: copy.confirmPrecision }),
  ).toBeFocused();
  await expectAxeClean(page, '.short-task-sheet');
  await captureScreenshot(
    page,
    info,
    'partner-location-confirm-precise-390.png',
  );
  const requests = () =>
    page.evaluate(
      () =>
        (window as unknown as { locationCalls: string[] }).locationCalls.filter(
          (call) => call === 'requestPermissions',
        ).length,
    );
  expect(await requests()).toBe(0);
  expect(server.writes).toEqual([]);

  // Back closes the whole task, not only its last step.
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(/\/relationship\/location$/);
  expect(await requests()).toBe(0);
  expect(server.writes).toEqual([]);

  await choose(page, copy.precisionTitle, copy.precisionPrecise);
  await confirm.getByRole('button', { name: copy.confirmPrecision }).click();
  await expect(confirm).toHaveCount(0);
  await expect(
    nowCard(page, 'sharing').getByRole('heading', {
      name: copy.seesMapPrecise,
    }),
  ).toBeVisible();
  expect(await requests()).toBe(1);
  expect(server.writes).toEqual([
    {
      level: 'DISTANCE_AND_MAP',
      expectedGeneration: 0,
      indefinite: true,
      expiresAt: null,
      precision: 'PRECISE',
    },
  ]);
});

test('a Stop without a connection says so until the server has it', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await grantBrowserLocation(page);
  const server = await partnerLocationMocks(page, {
    initial: {
      level: 'DISTANCE',
      state: 'ACTIVE',
      indefinite: true,
      // Known from the start, so the cut cannot race with a first publication.
      lastPublishedAt: new Date().toISOString(),
    },
  });
  await signIn(page);
  await page.goto('/more/settings/relationship/location');
  await expect(nowCard(page, 'sharing')).toBeVisible();
  // Intercepted requests ignore the offline switch, so they are cut here.
  const cut = (route: import('@playwright/test').Route) =>
    route.abort('internetdisconnected');
  await page.route('**/api/v1/**', cut);
  await page.context().setOffline(true);
  await expect(page.getByText(forPartner(copy.seesLast))).toBeVisible();
  await page.getByRole('button', { name: copy.stop }).click();
  await expect(
    nowCard(page, 'stopping').getByText(forPartner(copy.stoppingBody)),
  ).toBeVisible();
  await expectAxeClean(page, '.partner-location-page');
  await captureScreenshot(page, info, 'partner-location-stopping-390.png', {
    fullPage: true,
  });
  expect(server.writes).toEqual([]);
  await page.unroute('**/api/v1/**', cut);
  await page.context().setOffline(false);
  await expect(nowCard(page, 'off')).toBeVisible();
  expect(server.writes).toEqual([{ level: 'OFF' }]);
});

test('without a current position nothing is claimed to be visible', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.context().clearPermissions();
  await partnerLocationMocks(page, {
    initial: {
      level: 'DISTANCE_AND_MAP',
      precision: 'PRECISE',
      state: 'ACTIVE',
      indefinite: true,
    },
  });
  await signIn(page);
  await page.goto('/more/settings/relationship/location');
  await expect(page.getByText(forPartner(copy.seesMissing))).toBeVisible();
  await expect(page.getByText(forPartner(copy.positionMissing))).toBeVisible();
  await expect(page.getByText(forPartner(copy.seesNow))).toHaveCount(0);
  await expectAxeClean(page, '.partner-location-page');
  await captureScreenshot(page, info, 'partner-location-missing-390.png', {
    fullPage: true,
  });
});

const evidence = [
  { width: 360, height: 800, theme: 'light' as const, large: false },
  { width: 390, height: 844, theme: 'light' as const, large: false },
  { width: 430, height: 932, theme: 'light' as const, large: false },
  { width: 390, height: 844, theme: 'dark' as const, large: false },
  { width: 360, height: 800, theme: 'light' as const, large: true },
  { width: 1280, height: 900, theme: 'light' as const, large: false },
  { width: 1280, height: 900, theme: 'dark' as const, large: false },
];

for (const variant of evidence) {
  const name = `${variant.width}-${variant.theme}${variant.large ? '-large' : ''}`;
  test(`evidence: settings and start sheet ${name}`, async ({ page }, info) => {
    await page.setViewportSize({
      width: variant.width,
      height: variant.height,
    });
    await page.emulateMedia({
      colorScheme: variant.theme,
      reducedMotion: 'reduce',
    });
    await grantBrowserLocation(page);
    const server = await partnerLocationMocks(page);
    await signIn(page);
    if (variant.large) {
      await page.addStyleTag({ content: 'html { font-size: 200%; }' });
    }
    const sheet = page.getByRole('dialog', { name: copy.onboardingTitle });
    await expect(sheet).toBeVisible();
    await captureScreenshot(
      page,
      info,
      `partner-location-start-sheet-${name}.png`,
    );
    await sheet.getByRole('button', { name: copy.onboardingShare }).click();
    await expect(sheet).toBeHidden();
    await expect.poll(() => server.snapshots.length).toBeGreaterThan(0);
    server.settings = { ...server.settings, level: 'DISTANCE_AND_MAP' };

    await page.goto('/more/settings/relationship/location');
    if (variant.large) {
      await page.addStyleTag({ content: 'html { font-size: 200%; }' });
    }
    await expect(
      nowCard(page, 'sharing').getByText(forPartner(copy.seesNow)),
    ).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await expectAxeClean(page, '.partner-location-page');
    await captureScreenshot(
      page,
      info,
      `partner-location-settings-${name}.png`,
      { fullPage: true },
    );
    await row(page, copy.precisionTitle).click();
    await expectNoHorizontalOverflow(page);
    await expectAxeClean(page, '.short-task-sheet');
    await captureScreenshot(
      page,
      info,
      `partner-location-precision-sheet-${name}.png`,
    );
  });
}

/** The where-we-are entry in More, right after Places (PO 2026-12-05). */
const moreRow = (page: Page) =>
  page.getByRole('link', { name: copy.mapTitle, exact: true });

for (const variant of [
  { width: 360, height: 800, theme: 'light' as const },
  { width: 430, height: 932, theme: 'dark' as const },
  { width: 1280, height: 900, theme: 'light' as const },
]) {
  const name = `${variant.width}-${variant.theme}`;
  test(`More: where-we-are leads to the setup, then to the map ${name}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({
      width: variant.width,
      height: variant.height,
    });
    await page.emulateMedia({
      colorScheme: variant.theme,
      reducedMotion: 'reduce',
    });
    await grantBrowserLocation(page);
    const server = await partnerLocationMocks(page);
    await signIn(page);
    const sheet = page.getByRole('dialog', { name: copy.onboardingTitle });
    await sheet.getByRole('button', { name: copy.onboardingLater }).click();
    await expect(sheet).toBeHidden();

    await page.goto('/more');
    const places = page.getByRole('link', { name: de.more.places.title });
    await expect(moreRow(page)).toHaveAttribute(
      'href',
      '/more/settings/relationship/location',
    );
    await expect(moreRow(page)).toHaveAccessibleDescription(
      de.more.subtitles.whereWeAreSetUp,
    );
    // Directly below Places, in the same list.
    await expect(
      page.locator('.more-destinations li', { has: places }).locator('+ li'),
    ).toContainText(copy.mapTitle);
    await moreRow(page).scrollIntoViewIfNeeded();
    await expectNoHorizontalOverflow(page);
    await expectAxeClean(page, '.more-page');
    await captureScreenshot(page, info, `more-where-we-are-setup-${name}.png`);

    await moreRow(page).click();
    await expect(page).toHaveURL(/\/more\/settings\/relationship\/location$/);
    expect(server.writes).toEqual([]);

    server.settings = {
      ...server.settings,
      level: 'DISTANCE_AND_MAP',
      state: 'ACTIVE',
      indefinite: true,
      generation: server.settings.generation + 1,
    };
    await page.goto('/more');
    await expect(moreRow(page)).toHaveAttribute('href', '/today/where-we-are');
    await expect(moreRow(page)).toHaveAccessibleDescription(
      de.more.subtitles.whereWeAre,
    );
    await moreRow(page).scrollIntoViewIfNeeded();
    await captureScreenshot(page, info, `more-where-we-are-map-${name}.png`);
    await moreRow(page).click();
    await expect(page).toHaveURL(/\/today\/where-we-are$/);
  });
}
