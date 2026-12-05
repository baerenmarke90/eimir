import { expect, type Page, test } from '@playwright/test';
import type { CollectionSearchRequest } from '../../src/api/generated/models/CollectionSearchRequest';
import { APP_DESIGNS } from '../../src/design/appDesigns.generated';
import m5s3 from '../../src/i18n/locales/m5s3';
import navigation from '../../src/i18n/locales/navigation';
import deDE from '../fixtures/locales/de';
import AxeBuilder from '../support/axe';
import { waitForSettledMotion } from '../support/settledMotion';
import {
  ACCOUNT_ID,
  CAPABILITIES,
  captureScreenshot,
  installMocks,
  ME,
  SPACE_ID,
  signIn,
} from '../support/storyTimelineFixture';

/*
 * The search of the lists overview: it rests as an icon on the status row,
 * finds titles and entries on the server, ticks a hit in place and survives
 * opening a list. The query never reaches a URL.
 */

const copy = m5s3.collection.search;
const base = `/api/v1/spaces/${SPACE_ID}`;
const stamp = '2026-11-09T10:00:00Z';
const authored = {
  spaceId: SPACE_ID,
  createdBy: ACCOUNT_ID,
  creator: ME,
  createdAt: stamp,
  updatedAt: stamp,
  capabilities: CAPABILITIES,
};
const text = (template: string, values: Record<string, unknown>) =>
  template.replace(/\{\{(\w+)\}\}/g, (_, name) => String(values[name]));

type Entry = [title: string, completed?: boolean];

function makeList(id: string, title: string, kind: string, entries: Entry[]) {
  return {
    ...authored,
    id,
    title,
    kind,
    version: 1,
    items: entries.map(([name, completed = false], position) => ({
      ...authored,
      id: `${id}-${position}`,
      collectionId: id,
      title: name,
      position,
      completed,
      version: 1,
    })),
  };
}
type List = ReturnType<typeof makeList>;
const isDone = (list: List) =>
  list.items.length > 0 && list.items.every((item) => item.completed);

async function fixture(page: Page) {
  await installMocks(page, { strict: true });
  const lists = [
    makeList('shop', deDE.listSearch.shop, 'SHOPPING', [
      [deDE.listSearch.coffee],
      [deDE.listSearch.apples],
      [deDE.listSearch.bread, true],
    ]),
    makeList('camping', deDE.listSearch.camping, 'PACKING', [
      [deDE.listSearch.tent],
      [deDE.listSearch.bags],
      [deDE.listSearch.stove],
      [deDE.listSearch.torch, true],
      [deDE.listSearch.pegs],
    ]),
    makeList('home', deDE.listSearch.home, 'TODO', [[deDE.listSearch.lamp]]),
    makeList('festival', 'Festival', 'PACKING', [
      [deDE.listSearch.tent, true],
      [deDE.listSearch.coats, true],
    ]),
  ];
  const searches: CollectionSearchRequest[] = [];
  const urls: string[] = [];
  page.on('request', (request) => urls.push(request.url()));
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const method = request.method();
    const url = new URL(request.url());
    const inScope = (list: List, scope: string | null) =>
      !scope || scope === 'ALL' || isDone(list) === (scope === 'COMPLETED');
    if (method === 'GET' && url.pathname === `${base}/collections`) {
      return route.fulfill({
        json: {
          items: lists.filter((list) =>
            inScope(list, url.searchParams.get('scope')),
          ),
          nextCursor: null,
          hasMore: false,
        },
      });
    }
    if (method === 'POST' && url.pathname === `${base}/collections/search`) {
      const body = request.postDataJSON() as CollectionSearchRequest;
      searches.push(body);
      const needle = body.query.toLowerCase();
      const all = lists
        .map((collection) => ({
          collection,
          matchedItemIds: collection.items
            .filter((item) => item.title.toLowerCase().includes(needle))
            .map((item) => item.id),
        }))
        .filter(
          ({ collection, matchedItemIds }) =>
            matchedItemIds.length > 0 ||
            collection.title.toLowerCase().includes(needle),
        );
      const items = all.filter(({ collection }) =>
        inScope(collection, body.scope ?? null),
      );
      return route.fulfill({
        json: {
          items,
          nextCursor: null,
          matchedCollectionCount: items.length,
          matchedItemCount: items.reduce(
            (sum, result) => sum + result.matchedItemIds.length,
            0,
          ),
          elsewhereCollectionCount: all.length - items.length,
        },
        headers: { 'Cache-Control': 'private, no-store' },
      });
    }
    const item = url.pathname.match(
      new RegExp(`^${base}/collections/([^/]+)/items/([^/]+)$`),
    );
    const list = lists.find(
      (entry) =>
        entry.id === (item?.[1] ?? url.pathname.split('/collections/')[1]),
    );
    if (list && method === 'PATCH' && item) {
      const row = list.items.find((entry) => entry.id === item[2]);
      if (!row) return route.fulfill({ status: 404, json: {} });
      row.completed = request.postDataJSON().completed === true;
      row.version += 1;
      return route.fulfill({ json: row });
    }
    if (list && method === 'GET') return route.fulfill({ json: list });
    if (method === 'POST' && url.pathname === `${base}/collections`) {
      const created = makeList(
        'created',
        request.postDataJSON().title,
        'GENERIC',
        [],
      );
      lists.unshift(created);
      return route.fulfill({ status: 201, json: created });
    }
    return route.fallback();
  });
  await signIn(page);
  await page
    .getByRole('link', { name: navigation.shared, exact: true })
    .first()
    .click();
  await expect(page).toHaveURL(/\/more\/collections$/);
  await expect(
    page.getByRole('heading', { name: deDE.listSearch.camping }),
  ).toBeVisible();
  return { lists, searches, urls };
}

const toggle = (page: Page) =>
  page.getByRole('button', { name: copy.label, exact: true });
const field = (page: Page) => page.getByRole('searchbox', { name: copy.label });
const results = (page: Page) =>
  page.getByRole('region', { name: copy.results });

async function search(page: Page, query: string) {
  if (await toggle(page).isVisible()) await toggle(page).click();
  await field(page).fill(query);
  await expect(results(page)).toHaveAttribute('aria-busy', 'false');
}

async function expectNoSidewaysScroll(page: Page) {
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
}

test.use({ viewport: { width: 390, height: 844 } });

test('finds entries of every list, ticks a hit in place and keeps the query over a visit', async ({
  page,
}) => {
  const { searches, urls } = await fixture(page);
  await search(page, deDE.listSearch.tentQuery);
  const card = results(page).locator('.planning-card-item');
  await expect(card).toHaveCount(1);
  await expect(card.getByRole('checkbox')).toHaveCount(2);
  await expect(card.locator('mark')).toHaveCount(2);
  await expect(
    results(page).getByText(
      `${text(copy.lists_one, { count: 1 })} · ${text(copy.entries_other, { count: 2 })}`,
    ),
  ).toBeVisible();

  // The hit stays where it is, ticked; the search is not asked again.
  const asked = searches.length;
  const hit = card.getByRole('checkbox', {
    name: deDE.listSearch.tent,
    exact: true,
  });
  await hit.click();
  await expect(hit).toBeChecked();
  await expect(card.getByRole('checkbox').first()).toBeChecked();
  expect(searches).toHaveLength(asked);

  await card
    .getByRole('link', {
      name: new RegExp(text(copy.moreEntries_other, { count: 3 })),
    })
    .click();
  await expect(page).toHaveURL(/\/plan\/collections\/camping$/);
  await page.goBack();
  await expect(field(page)).toHaveValue(deDE.listSearch.tentQuery);
  await expect(
    results(page).getByRole('heading', { name: deDE.listSearch.camping }),
  ).toBeVisible();

  // The status filter stays; the button shows what it hides.
  await results(page)
    .getByRole('button', {
      name: text(copy.elsewhere.COMPLETED_one, { count: 1 }),
    })
    .click();
  await expect(results(page)).toBeFocused();
  await expect(results(page).locator('.planning-card-item')).toHaveCount(2);

  // Returning after the switch of the status still finds the query.
  await results(page).getByRole('heading', { name: 'Festival' }).click();
  await page.goBack();
  await expect(field(page)).toHaveValue(deDE.listSearch.tentQuery);
  await expect(results(page).locator('.planning-card-item')).toHaveCount(2);

  const spoken = encodeURIComponent(deDE.listSearch.tentQuery);
  expect(urls.filter((url) => url.includes(spoken))).toEqual([]);
  expect(
    await page.evaluate(
      (query) => JSON.stringify(window.history.state).includes(query),
      deDE.listSearch.tentQuery,
    ),
  ).toBe(false);
  expect(
    await page.evaluate(
      (query) =>
        [window.localStorage, window.sessionStorage].some((storage) =>
          Object.entries(storage).some(([key, value]) =>
            `${key}${value}`.includes(query),
          ),
        ),
      `"${deDE.listSearch.tentQuery}"`,
    ),
  ).toBe(false);
});

test('folds back when it is left empty and works by keyboard', async ({
  page,
}) => {
  await fixture(page);
  const status = page.locator('.planen-status-scope');
  await waitForSettledMotion(page);
  const resting = await status.boundingBox();
  await toggle(page).focus();
  await page.keyboard.press('Enter');
  await expect(field(page)).toBeFocused();
  await expect
    .poll(async () => (await status.boundingBox())?.y ?? 0)
    .toBeGreaterThan((resting?.y ?? 0) + 40);
  await page.keyboard.press('Tab');
  await expect(toggle(page)).toBeVisible();
  await expect
    .poll(async () => (await status.boundingBox())?.y)
    .toBe(resting?.y);
});

test('offers a list with that name when nothing matches anywhere', async ({
  page,
}) => {
  await fixture(page);
  await search(page, 'ski');
  await expect(
    results(page).getByRole('heading', {
      name: text(copy.none, { query: 'ski' }),
    }),
  ).toBeVisible();
  await results(page)
    .getByRole('button', { name: text(copy.create, { query: 'ski' }) })
    .click();
  await expect(page).toHaveURL(/\/plan\/collections\/created$/);
});

for (const scheme of ['light', 'dark'] as const)
  for (const width of [360, 390, 430, 1280])
    test(`reads well at ${width}px in ${scheme}`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme: scheme });
      await fixture(page);
      await captureScreenshot(page, testInfo, `rest-${width}-${scheme}.png`, {
        animations: 'disabled',
      });
      await toggle(page).click();
      await expect(field(page)).toBeFocused();
      await captureScreenshot(page, testInfo, `open-${width}-${scheme}.png`, {
        animations: 'disabled',
      });
      await search(page, deDE.listSearch.tentQuery);
      await expect(results(page).locator('mark')).toHaveCount(2);
      await expectNoSidewaysScroll(page);
      expect(
        (await new AxeBuilder({ page }).include('main').analyze()).violations,
      ).toEqual([]);
      await captureScreenshot(page, testInfo, `hits-${width}-${scheme}.png`, {
        animations: 'disabled',
      });
      await page
        .getByRole('button', { name: m5s3.collection.scope.ALL, exact: true })
        .click();
      await expect(results(page).locator('mark')).toHaveCount(3);
      await captureScreenshot(page, testInfo, `all-${width}-${scheme}.png`, {
        animations: 'disabled',
      });
      await search(page, 'ski');
      await expect(
        results(page).getByRole('button', {
          name: text(copy.create, { query: 'ski' }),
        }),
      ).toBeVisible();
      await expectNoSidewaysScroll(page);
      expect(
        (await new AxeBuilder({ page }).include('main').analyze()).violations,
      ).toEqual([]);
      await captureScreenshot(page, testInfo, `none-${width}-${scheme}.png`, {
        animations: 'disabled',
      });
    });

test('reflows at 320px with text enlarged to 200%, without motion', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await fixture(page);
  await page.addStyleTag({ content: 'html { font-size: 200%; }' });
  await search(page, deDE.listSearch.tentQuery);
  await expect(results(page).locator('mark')).toHaveCount(2);
  await expectNoSidewaysScroll(page);
  const searchBox = await page.locator('.planen-search').boundingBox();
  const status = await page.locator('.planen-status-scope').boundingBox();
  expect(status?.y ?? 0).toBeGreaterThanOrEqual(
    (searchBox?.y ?? 0) + (searchBox?.height ?? 0),
  );
  await captureScreenshot(page, testInfo, 'large-text.png', { fullPage: true });
  await search(page, 'a-long-name-without-any-space-to-break-at');
  await expect(results(page).getByRole('heading')).toBeVisible();
  await expectNoSidewaysScroll(page);
  await captureScreenshot(page, testInfo, 'large-text-none.png', {
    fullPage: true,
  });
  await field(page).fill('');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  // Without motion there is no fold-away to wait for.
  await expect(toggle(page)).toBeVisible();
});

test('marks a hit and offers a list in every design', async ({
  page,
}, testInfo) => {
  await fixture(page);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const design of Object.keys(APP_DESIGNS)) {
      await page.evaluate((id) => {
        document.documentElement.setAttribute('data-app-design', id);
        document.documentElement.setAttribute('data-app-palette', id);
      }, design);
      await search(page, deDE.listSearch.tentQuery);
      await page
        .getByRole('button', { name: m5s3.collection.scope.ALL, exact: true })
        .click();
      await expect(results(page).locator('mark')).toHaveCount(3);
      await waitForSettledMotion(page);
      // The mark is visible on its card, not only told by its colour name.
      const mark = results(page).locator('mark').first();
      const [background, weight] = await mark.evaluate((element) => {
        const style = getComputedStyle(element);
        return [style.backgroundColor, Number(style.fontWeight)];
      });
      expect(background).not.toBe('rgba(0, 0, 0, 0)');
      expect(weight).toBeGreaterThanOrEqual(700);
      expect(
        (
          await new AxeBuilder({ page })
            .include('.collection-search-results')
            .analyze()
        ).violations,
      ).toEqual([]);
      await captureScreenshot(page, testInfo, `design-${design}-${scheme}.png`);
    }
  }
});
