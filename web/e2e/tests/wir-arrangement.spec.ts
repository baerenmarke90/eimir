import { expect, type Page, test } from '@playwright/test';
import {
  DASHBOARD_MODULE_KEYS,
  type DashboardModuleKey,
} from '../../src/client/dashboardModules';
import appearance from '../../src/i18n/locales/appearancePages';
import quoteCopy from '../../src/i18n/locales/dailyQuote';
import de from '../../src/i18n/locales/de';
import reelCopy from '../../src/i18n/locales/wirReelStyleSettings';
import {
  appearancePath,
  applyAppearance,
  chooseAppearance,
} from '../support/appearance';
import { serveAppearance } from '../support/appearanceServer';
import AxeBuilder from '../support/axe';
import {
  captureScreenshot,
  installMocks,
  SPACE_ID,
  signIn,
} from '../support/storyTimelineFixture';
import {
  closeWirArea,
  openWirArea,
  openWirArrangement,
  setWirArea,
  WIR_ARRANGEMENT,
  wirArea,
  wirGrip,
  wirPreview,
} from '../support/wirArrangement';

/** Appearance › Wir: the one page for one's own Wir page. */

const copy = appearance.wir;
const CAPABILITIES = [
  'daily.quote',
  'games.couple',
  'relationship.passport',
  'theme.bespoke_packs',
];

interface Item {
  moduleKey: DashboardModuleKey;
  visible: boolean;
  itemLimit?: number;
}

async function start(
  page: Page,
  {
    pro = true,
    design = 'connected',
    theme = 'light' as 'light' | 'dark',
    off = ['monthly_highlights', 'recent_shared', 'shared_garden'],
  }: {
    pro?: boolean;
    design?: string;
    theme?: 'light' | 'dark';
    off?: string[];
  } = {},
) {
  await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await installMocks(page);
  const look = await serveAppearance(page, { designId: design, pro: null });
  const server = {
    look,
    fail: 200,
    quote: { enabled: true, selectedCategoryIds: ['love', 'nature'] },
    quoteVersion: 1,
    items: DASHBOARD_MODULE_KEYS.map(
      (moduleKey): Item => ({ moduleKey, visible: !off.includes(moduleKey) }),
    ),
  };
  const visible = () =>
    server.items.filter((item) => item.visible).map((item) => item.moduleKey);
  await page.route(`**/api/v1/spaces/${SPACE_ID}/entitlements`, (route) =>
    route.fulfill({
      json: {
        spaceId: SPACE_ID,
        tier: pro ? 'PREMIUM' : 'FREE',
        status: 'ACTIVE',
        effectiveUntil: null,
        isInGracePeriod: false,
        capabilities: pro ? CAPABILITIES : [],
      },
    }),
  );
  await page.route('**/daily-quote/preferences', (route) => {
    if (route.request().method() === 'PATCH') {
      Object.assign(server.quote, route.request().postDataJSON());
      server.quoteVersion += 1;
    }
    return route.fulfill({
      json: {
        ...server.quote,
        locale: null,
        selectedSourceIds: [],
        version: server.quoteVersion,
      },
      headers: { ETag: `"quote-pref:${server.quoteVersion}"` },
    });
  });
  await page.route('**/daily-quote/catalog', (route) =>
    route.fulfill({
      json: {
        categories: Object.entries(quoteCopy.catalog.categories).map(
          ([id, name]) => ({ id, name }),
        ),
        sources: [],
        locales: ['de'],
      },
    }),
  );
  await page.route(
    /\/dashboard\/preferences(?:\/[a-z_]+)?(?:\?.*)?$/,
    async (route) => {
      const request = route.request();
      if (request.method() === 'GET')
        return route.fulfill({ json: { items: server.items } });
      if (server.fail !== 200)
        return route.fulfill({ status: server.fail, json: {} });
      const body = request.postDataJSON() as Partial<Item> & {
        moduleKeys?: DashboardModuleKey[];
      };
      if (body.moduleKeys) {
        server.items = body.moduleKeys.map(
          (key) => server.items.find((item) => item.moduleKey === key) as Item,
        );
        return route.fulfill({ json: { items: server.items } });
      }
      const key = new URL(request.url()).pathname.split('/').at(-1);
      const item = server.items.find(
        ({ moduleKey }) => moduleKey === key,
      ) as Item;
      Object.assign(item, body);
      return route.fulfill({ json: item });
    },
  );
  await signIn(page);
  return { server, visible };
}

const snackbar = (page: Page) => page.locator('.snackbar');
const undo = (page: Page) =>
  snackbar(page).getByRole('button', { name: appearance.undo }).click();
const previewed = (page: Page) =>
  page
    .locator('[data-wir-preview]')
    .evaluateAll((bars) =>
      bars.map((bar) => bar.getAttribute('data-wir-preview')),
    );

async function expectClean(page: Page, include = '.wir-arrangement') {
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
  const result = await new AxeBuilder({ page }).include(include).analyze();
  expect(result.violations).toEqual([]);
}

test('Appearance leads to the one Wir page, old addresses end there and Back leads out', async ({
  page,
}, info) => {
  await start(page);
  await page.goto(appearancePath());
  const row = page.locator(`.appearance-rows a[href="${WIR_ARRANGEMENT}"]`);
  // Every area except partner distance and the three that are off; the story
  // in numbers is off until it is asked for.
  await expect(row).toContainText(
    copy.areas_other.replace(
      '{{count}}',
      String(DASHBOARD_MODULE_KEYS.length - 6),
    ),
  );
  await captureScreenshot(page, info, 'appearance-overview-wir-390-light.png', {
    fullPage: true,
  });
  await page.goto('/more/settings');
  await expect(page.locator('.settings-index')).toBeVisible();
  await captureScreenshot(page, info, 'settings-overview-390-light.png', {
    fullPage: true,
  });
  await expect(page.locator('a[href="/more/settings/today"]')).toHaveCount(0);
  for (const old of [
    '/more/settings/today',
    '/more/settings#settings-dashboard',
  ]) {
    await page.goto(old);
    await expect(page).toHaveURL(new RegExp(`${WIR_ARRANGEMENT}$`));
    await expect(
      page.getByRole('heading', { level: 1, name: copy.title }),
    ).toBeVisible();
  }
  await page.getByRole('button', { name: de.common.back, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`${appearancePath()}$`));
});

test('areas change at once, the preview follows and every change can be taken back', async ({
  page,
}, info) => {
  const { server, visible } = await start(page);
  await openWirArrangement(page);
  await expectClean(page);
  await captureScreenshot(page, info, 'wir-arrangement-390-light.png', {
    fullPage: true,
  });

  await setWirArea(page, 'keepsake', false);
  await expect(snackbar(page)).toBeVisible();
  await expect(
    wirArea(page, 'keepsake').locator('.wir-area-open'),
  ).toBeFocused();
  expect(visible()).not.toContain('keepsake');
  await captureScreenshot(page, info, 'wir-arrangement-hidden-390-light.png');
  await undo(page);
  await expect(wirPreview(page, 'keepsake')).toBeVisible();
  expect(visible()).toContain('keepsake');

  const before = await previewed(page);
  await wirGrip(page, 'keepsake').press('ArrowUp');
  await expect.poll(() => previewed(page)).not.toEqual(before);
  await expect(wirGrip(page, 'keepsake')).toBeFocused();
  await expect(snackbar(page)).toContainText(copy.reordered);
  await undo(page);
  await expect.poll(() => previewed(page)).toEqual(before);

  await openWirArea(page, 'upcoming');
  const sheet = page.getByRole('dialog');
  await expectClean(page, 'dialog');
  await sheet.getByText('3', { exact: true }).click();
  await expect
    .poll(
      () =>
        server.items.find(({ moduleKey }) => moduleKey === 'upcoming')
          ?.itemLimit,
    )
    .toBe(3);
  await captureScreenshot(page, info, 'wir-arrangement-sheet-390-light.png');
  await sheet.getByRole('button', { name: copy.up }).click();
  await expect(sheet.getByRole('button', { name: copy.up })).toBeFocused();
  await closeWirArea(page);
  await expect(snackbar(page)).toContainText(copy.reordered);
  await expect(wirArea(page, 'upcoming')).toContainText(
    copy.entries_other.replace('{{count}}', '3'),
  );

  // Arranged as in the beginning, and back again.
  const mine = await previewed(page);
  await page.getByRole('button', { name: copy.menu }).click();
  await page.getByRole('button', { name: copy.arrange }).click();
  await expect(snackbar(page)).toContainText(copy.arranged);
  await expect(wirPreview(page, 'monthly_highlights')).toBeVisible();
  expect(server.items.map(({ moduleKey }) => moduleKey)).toEqual(
    expect.arrayContaining([...DASHBOARD_MODULE_KEYS]),
  );
  await undo(page);
  await expect.poll(() => previewed(page)).toEqual(mine);
});

test('a failed or offline change stays what it was and says so', async ({
  page,
  context,
}) => {
  const { server } = await start(page);
  await openWirArrangement(page);
  for (const [fail, offline] of [
    [409, false],
    [503, false],
    [200, true],
  ] as const) {
    server.fail = fail;
    await context.setOffline(offline);
    await openWirArea(page, 'keepsake');
    await page
      .getByRole('dialog')
      .getByRole('button', { name: copy.hide })
      .click();
    await expect(
      page.locator('.wir-arrangement-lists > .ui-state'),
    ).toBeVisible();
    await expect(wirPreview(page, 'keepsake')).toBeVisible();
    await expect(snackbar(page)).toHaveCount(0);
  }
});

test('the quote categories are saved in the sheet of their area', async ({
  page,
}, info) => {
  const { server } = await start(page);
  await openWirArrangement(page);
  await openWirArea(page, 'daily_quote');
  const sheet = page.getByRole('dialog');
  await sheet
    .getByText(quoteCopy.catalog.categories.humor, { exact: true })
    .click();
  await expect
    .poll(() => server.quote.selectedCategoryIds)
    .toEqual(['love', 'nature', 'humor']);
  await expectClean(page, 'dialog');
  await captureScreenshot(page, info, 'wir-arrangement-quote-390-light.png');
  await closeWirArea(page);
  await expect(wirArea(page, 'daily_quote')).toContainText(
    copy.categories_other.replace('{{count}}', '3'),
  );
});

test('the style is reached from its area, applied there and leads back', async ({
  page,
}) => {
  const { server } = await start(page);
  await openWirArrangement(page);
  await openWirArea(page, 'new_for_you');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: copy.styleAction })
    .click();
  await expect(page).toHaveURL(/\/appearance\/reel$/);
  await chooseAppearance(page, copy.reel, reelCopy.styles.tiles.name);
  expect(server.look.writes).toEqual([]);
  await applyAppearance(page);
  await page.getByRole('button', { name: de.common.back, exact: true }).click();
  await expect(wirArea(page, 'new_for_you')).toContainText(
    copy.style.replace('{{name}}', reelCopy.styles.tiles.name),
  );
});

test('without Pro the kept choices stay, also when arranged as in the beginning', async ({
  page,
}, info) => {
  const { server } = await start(page, {
    pro: false,
    off: ['games_waiting', 'keepsake'],
  });
  await openWirArrangement(page);
  await expect(wirArea(page, 'shared_garden')).toHaveAttribute(
    'data-locked',
    'true',
  );
  await captureScreenshot(page, info, 'wir-arrangement-free-390-light.png', {
    fullPage: true,
  });
  await page.getByRole('button', { name: copy.menu }).click();
  await page.getByRole('button', { name: copy.arrange }).click();
  await expect(wirPreview(page, 'keepsake')).toBeVisible();
  const saved = (key: DashboardModuleKey) =>
    server.items.find(({ moduleKey }) => moduleKey === key)?.visible;
  expect(saved('shared_garden')).toBe(true);
  expect(saved('games_waiting')).toBe(false);
});

for (const [design, theme, width, scale] of [
  ['connected', 'dark', 390, 1],
  ['home_rooms', 'light', 390, 1],
  ['shared_rhythm', 'dark', 390, 1],
  ['warm', 'light', 360, 2],
  ['connected', 'light', 1280, 1],
  ['modern', 'dark', 1280, 1],
] as const)
  test(`fits ${design} ${theme} at ${width}px and ${scale * 100} percent text`, async ({
    page,
  }, info) => {
    await start(page, { design, theme });
    await openWirArrangement(page);
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate((value) => {
      document.documentElement.style.fontSize = `${value * 100}%`;
    }, scale);
    await expectClean(page);
    await captureScreenshot(
      page,
      info,
      `wir-arrangement-${design}-${theme}-${width}-${scale}x.png`,
      { fullPage: true },
    );
    await openWirArea(page, 'upcoming');
    await expectClean(page, 'dialog');
  });
