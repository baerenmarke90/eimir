import AxeBuilder from '../support/axe';
import { expect, type Page, test } from '@playwright/test';
import de from '../../src/i18n/locales/de';
import m5s3 from '../../src/i18n/locales/m5s3';
import navigation from '../../src/i18n/locales/navigation';
import deFixture from '../fixtures/locales/de';
import {
  expectFloatingAddAction,
  expectInlineAddLayout,
  expectRoundAddAction,
  expectLabeledAddAction,
  expectOverviewActionPlacement,
} from '../support/addAction';
import { editViaMenu } from '../support/itemMenu';
import { placesOverviewPage } from '../support/placesOverview';
import { fulfillDefaultProductContext } from '../support/productContext';
import {
  ACCOUNT_ID,
  CAPABILITIES,
  captureScreenshot,
  installMocks,
  ME,
  SPACE_ID,
  signIn,
} from '../support/storyTimelineFixture';

test.setTimeout(60_000);

const PHOTOS = Object.fromEntries(
  ['Berlin 1', 'Seeweg 1', 'Seeweg 3', 'Volkspark'].map((name) => [
    name,
    {
      kind: 'MEMORY' as const,
      momentId: 'mem-canal',
      attachmentId: 'att-canal',
      hasThumbnail: true,
      title: 'Breakfast by the canal, then a long walk home',
      occurredOn: '2025-08-01',
    },
  ]),
);

const PLANS = [
  {
    id: 'brunch',
    spaceId: SPACE_ID,
    createdBy: ACCOUNT_ID,
    creator: ME,
    createdAt: '2026-10-27T10:00:00Z',
    updatedAt: '2026-10-27T10:00:00Z',
    version: 1,
    capabilities: CAPABILITIES,
    title: 'A very secret surprise',
    discreet: true,
    discreetTitleMode: 'PREVIEW',
    previewTitle: 'Brunch with a view',
    status: 'PLANNED',
    plannedOn: '2026-12-06',
    placeId: 'park',
    photos: [],
    tags: [],
  },
];

async function chooseScope(page: Page, scope: keyof typeof m5s3.place) {
  await page
    .getByRole('button', { name: m5s3.place.overviewMenu, exact: true })
    .click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: m5s3.place[scope], exact: true })
    .click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

async function installContent(page: Page, dense = false, many = false) {
  const unexpected = await installMocks(page, { strict: true });
  const date = '2026-10-27T10:00:00Z';
  const base = {
    spaceId: SPACE_ID,
    createdBy: ACCOUNT_ID,
    creator: ME,
    createdAt: date,
    updatedAt: date,
    version: 1,
    capabilities: CAPABILITIES,
  };
  const places = [
    {
      ...base,
      archived: false,
      id: 'park',
      name: 'Volkspark',
      description: deFixture.placesAndLists.placeDescription,
      address: 'Parkstraße, Berlin',
      latitude: 52.51,
      longitude: 13.35,
      street: 'Parkstraße',
      postalCode: null as string | null,
      city: 'Berlin',
      geocodingSource: 'openstreetmap' as string | null,
    },
  ];
  if (many)
    places.push({
      ...places[0],
      id: 'nowhere',
      name: 'Nowhere',
      description: '',
      address: '',
      street: '',
      city: '',
      geocodingSource: null,
    });
  if (many)
    for (const [city, count] of [
      ['Berlin', 4],
      ['Seeweg', 5],
      ['Sankt Wendel with a very long city name', 1],
    ] as const)
      for (let index = 1; index <= count; index += 1)
        places.push({
          ...places[0],
          id: `${city}-${index}`,
          name: `${city} ${index}`,
          description: '',
          address: `Lane ${index}, 1234${index} ${city}`,
          street: `Lane ${index}`,
          postalCode: `1234${index}`,
          city,
          geocodingSource: null,
        });
  const makeItem = (id: string, title: string, position: number) => ({
    ...base,
    id,
    collectionId: 'tv',
    title,
    position,
    completed: false,
  });
  const collections = [
    {
      ...base,
      id: 'tv',
      title: 'Trash-TV',
      items: dense
        ? Array.from({ length: 24 }, (_, index) =>
            makeItem(
              `item-${index}`,
              index === 1
                ? deFixture.placesAndLists.longListEntry
                : `Unsere Serie ${index + 1}`,
              index,
            ),
          )
        : [makeItem('jungle', 'Dschungelcamp', 0)],
    },
  ];
  let failTitle = true;
  const linked = new Set(['mem-canal']);
  const writes: string[] = [];
  await page.route('**/api/v1/**', async (route) => {
    if (await fulfillDefaultProductContext(route)) return;
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const root = `/api/v1/spaces/${SPACE_ID}`;
    const method = request.method();
    if (!path.startsWith(root)) return route.fallback();
    const sub = path.slice(root.length);
    if (sub === '/dashboard/preferences')
      return route.fulfill({
        json: {
          items: [
            {
              moduleKey: 'pinned_collection',
              visible: true,
              selectedCollectionId: null,
            },
          ],
        },
      });
    if (sub === '/places/overview')
      return route.fulfill({
        json: placesOverviewPage(
          places,
          new URL(request.url()),
          {
            'Seeweg 1': 'Birthday at the water',
          },
          many ? PHOTOS : {},
        ),
      });
    if (sub === '/plans' && method === 'GET') {
      const params = new URL(request.url()).searchParams;
      if (params.get('placeId')) {
        expect(params.get('overviewScope')).toBe('OPEN');
        return route.fulfill({
          json: {
            items: many && params.get('placeId') === 'park' ? PLANS : [],
            nextCursor: null,
            hasMore: false,
          },
        });
      }
    }
    if (sub === '/places') {
      if (method === 'GET') {
        const params = new URL(request.url()).searchParams;
        const scope = params.get('scope') ?? 'ALL';
        const items = places.filter(
          (place) =>
            scope === 'ALL' || place.archived === (scope === 'ARCHIVED'),
        );
        return route.fulfill({ json: { items, nextCursor: null } });
      }
      if (method === 'POST') {
        const created = {
          ...base,
          archived: false,
          ...request.postDataJSON(),
          id: 'new-place',
        };
        places.push(created);
        writes.push('create-place');
        return route.fulfill({ status: 201, json: created });
      }
    }
    if (/^\/places\/[^/]+\/similar$/.test(sub))
      return route.fulfill({
        json: { items: places.filter((value) => value.id === 'Berlin-1') },
      });
    const mergeInto = sub.match(/^\/places\/([^/]+)\/merge$/)?.[1];
    if (mergeInto && method === 'POST') {
      const { otherPlaceId, expectedOtherVersion } = request.postDataJSON();
      const kept = places.find((value) => value.id === mergeInto);
      const other = places.findIndex((value) => value.id === otherPlaceId);
      if (!kept || other < 0) throw new Error('Missing merge fixture');
      expect(request.headers()['if-match']).toBe(String(kept.version));
      expect(expectedOtherVersion).toBe(places[other].version);
      places.splice(other, 1);
      kept.version += 1;
      writes.push(`merge:${otherPlaceId}->${mergeInto}`);
      return route.fulfill({
        json: { ...kept, momentCount: 4, preview: PHOTOS[kept.name] ?? null },
      });
    }
    const placeId = sub.match(/^\/places\/([^/]+)$/)?.[1];
    if (placeId) {
      const place = places.find((value) => value.id === placeId);
      if (!place) throw new Error('Missing Place fixture');
      if (method === 'PATCH') {
        Object.assign(place, request.postDataJSON(), {
          version: place.version + 1,
        });
        writes.push('edit-place');
      }
      return route.fulfill({
        json: many
          ? {
              ...place,
              momentCount: 3,
              preview: PHOTOS[place.name] ?? null,
            }
          : place,
      });
    }
    if (sub === '/places/park/memories/mem-canal' && method === 'DELETE') {
      linked.delete('mem-canal');
      writes.push('unlink-moment');
      return route.fulfill({ status: 204 });
    }
    if (
      /^\/places\/[^/]+\/(memories|heart-moments|milestones|content)$/.test(sub)
    )
      return route.fulfill({
        json: { items: sub === '/places/park/memories' ? [...linked] : [] },
      });
    if (sub === '/collections') {
      if (method === 'GET')
        return route.fulfill({
          json: { items: collections, nextCursor: null },
        });
      if (method === 'POST') {
        const created = {
          ...base,
          ...request.postDataJSON(),
          id: 'new-list',
          items: [],
        };
        collections.push(created);
        writes.push('create-list');
        return route.fulfill({ status: 201, json: created });
      }
    }
    const collectionId = sub.match(/^\/collections\/([^/]+)$/)?.[1];
    if (collectionId)
      return route.fulfill({
        json: collections.find((value) => value.id === collectionId),
      });
    if (sub === '/collections/tv/items' && method === 'POST') {
      collections[0].items.push(
        makeItem(
          'summer',
          request.postDataJSON().title,
          collections[0].items.length,
        ),
      );
      writes.push('add-item');
      return route.fulfill({ status: 201, json: collections[0].items.at(-1) });
    }
    const itemId = sub.match(/^\/collections\/tv\/items\/([^/]+)$/)?.[1];
    if (itemId) {
      if (method === 'DELETE') {
        collections[0].items = collections[0].items.filter(
          (item) => item.id !== itemId,
        );
        writes.push('delete-item');
        return route.fulfill({ status: 204 });
      }
      const item = collections[0].items.find((item) => item.id === itemId);
      if (!item) throw new Error('Missing item fixture');
      const update = request.postDataJSON();
      if (update.title && failTitle) {
        failTitle = false;
        return route.fulfill({
          status: 503,
          json: {
            type: 'about:blank',
            title: 'Temporarily unavailable',
            status: 503,
          },
        });
      }
      Object.assign(item, update, { version: item.version + 1 });
      writes.push(update.title ? 'edit-item' : 'check-item');
      return route.fulfill({ json: item });
    }
    if (sub === '/collections/tv/order') {
      const ids: string[] = request.postDataJSON().itemIds;
      collections[0].items.forEach((item) => {
        item.position = ids.indexOf(item.id);
      });
      collections[0].version += 1;
      writes.push('sort');
      return route.fulfill({ json: collections[0] });
    }
    return route.fallback();
  });
  return { unexpected, writes };
}

async function openOverview(page: Page, kind: 'places' | 'collections') {
  await page.goto(`/more/${kind}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    kind === 'places' ? m5s3.place.heading : navigation.sharedHeading,
  );
  await expect(page.locator('.content-overview-row').first()).toBeVisible();
  const action = page.getByRole('button', {
    name: kind === 'places' ? m5s3.place.create : m5s3.collection.create,
    exact: true,
  });
  const dock = page.locator('.mobile-bottom-shell');
  const icon = kind === 'places' ? 'orte' : 'listen';
  if (await dock.isVisible()) {
    await expectFloatingAddAction(action, dock);
    await expect(action.locator(`.eimir-icon-${icon}`)).toBeHidden();
  } else {
    await expectLabeledAddAction(action, icon);
    await expectOverviewActionPlacement(action);
    const [control, scope] = await Promise.all([
      action.boundingBox(),
      page
        .locator('.content-overview-row, .planen-status-scope')
        .first()
        .boundingBox(),
    ]);
    if (!control || !scope) throw new Error('Missing overview controls');
    expect(control.y + control.height).toBeLessThanOrEqual(scope.y);
  }
}

for (const scenario of [
  { width: 360, theme: 'light', dense: false, large: false },
  { width: 390, theme: 'dark', dense: false, large: false },
  { width: 430, theme: 'light', dense: false, large: false },
  { width: 1280, theme: 'dark', dense: false, large: false },
  { width: 390, theme: 'light', dense: false, large: true },
  { width: 390, theme: 'dark', dense: true, large: false },
] as const) {
  test(`compact content at ${scenario.width} ${scenario.theme} dense=${scenario.dense} large=${scenario.large}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: scenario.width, height: 844 });
    await page.emulateMedia({
      colorScheme: scenario.theme,
      reducedMotion: 'reduce',
    });
    if (scenario.large)
      await page.addInitScript(() => {
        document.addEventListener('DOMContentLoaded', () => {
          document.documentElement.style.fontSize = '200%';
        });
      });
    const state = await installContent(page, scenario.dense);
    await signIn(page);
    for (const kind of ['places', 'collections'] as const) {
      await openOverview(page, kind);
      const suffix = `${scenario.width}-${scenario.theme}${scenario.large ? '-large' : ''}${scenario.dense ? '-dense' : ''}`;
      await captureScreenshot(
        page,
        testInfo,
        `planning-${kind}-overview-${suffix}.png`,
      );
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      expect(
        (
          await new AxeBuilder({ page })
            .include('.shared-content-page')
            .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
            .analyze()
        ).violations,
      ).toEqual([]);
      await page.locator('.content-overview-row').first().click();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(
        kind === 'places' ? 'Volkspark' : 'Trash-TV',
      );
      if (!scenario.large && scenario.width < 840)
        expect(
          (await page.getByRole('heading', { level: 1 }).boundingBox())?.y,
        ).toBeLessThan(180);
      if (scenario.width < 840)
        await expect(page.locator('.mobile-bottom-shell')).toBeInViewport();
      await captureScreenshot(page, testInfo, `${kind}-detail-${suffix}.png`);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      if (kind === 'places')
        await page.locator('.relation-moment-link').first().hover();
      const axe = await new AxeBuilder({ page })
        .include('.shared-content-page')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
        .analyze();
      expect(axe.violations).toEqual([]);
      if (kind === 'collections') {
        const field = page.getByRole('textbox', {
          name: m5s3.collection.newItem,
        });
        const add = page.getByRole('button', {
          name: m5s3.collection.addItem,
          exact: true,
        });
        await expectRoundAddAction(add, m5s3.collection.addItem);
        await expectInlineAddLayout(field, add);
        expect(await page.getByRole('textbox').count()).toBe(1);
      } else {
        if (!scenario.large) {
          const preview = await page
            .locator('.relation-moment-link')
            .first()
            .boundingBox();
          const actions = await page
            .getByRole('button', {
              name: m5s3.relations.actions.replace(
                '{{title}}',
                'Breakfast by the canal',
              ),
            })
            .boundingBox();
          if (!preview || !actions) throw new Error('Missing moment controls');
          expect(actions.x).toBeGreaterThan(preview.x);
          expect(actions.y).toBeLessThan(preview.y + preview.height);
        }

        await expect(
          page.getByText(deFixture.retiredCopy.placeNoDescription),
        ).toHaveCount(0);
        await expect(
          page.getByRole('link', { name: '© OpenStreetMap' }),
        ).toBeVisible();
      }
    }
    expect(state.unexpected).toEqual([]);
  });
}

test('read, check, edit with failure recovery, sort, delete, create and return', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const state = await installContent(page);
  await signIn(page);
  await openOverview(page, 'places');
  await page.getByRole('link', { name: /Volkspark/ }).click();
  await page
    .getByRole('button', {
      name: m5s3.relations.actions.replace(
        '{{title}}',
        'Breakfast by the canal',
      ),
    })
    .click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: m5s3.relations.unlinkPlace, exact: true })
    .click();
  await expect(
    page.getByRole('link', { name: /Breakfast by the canal/ }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: m5s3.place.menu }),
  ).toBeFocused();
  await editViaMenu(page, de.common.edit);
  let dialog = page.getByRole('dialog');
  await dialog
    .getByLabel(m5s3.place.name, { exact: true })
    .fill('Unser Volkspark');
  await captureScreenshot(page, testInfo, 'place-editor-390-light.png');
  await page.keyboard.press('Escape');
  await expect(dialog.getByRole('alertdialog')).toBeVisible();
  await dialog.getByRole('button', { name: m5s3.common.keepEditing }).click();
  await dialog.getByRole('button', { name: m5s3.common.saveChanges }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Unser Volkspark',
  );
  await page.getByRole('button', { name: de.common.back }).click();
  await chooseScope(page, 'scopeALL');
  const createPlace = page.getByRole('button', {
    name: m5s3.place.create,
    exact: true,
  });
  await createPlace.press('Enter');
  dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(createPlace).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(createPlace).toBeFocused();
  await createPlace.click();
  await dialog.getByLabel(m5s3.place.name, { exact: true }).fill('Unser Café');
  await captureScreenshot(page, testInfo, 'place-create-390-light.png');
  await dialog
    .getByRole('button', { name: de.common.save, exact: true })
    .click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Unser Café',
  );
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: de.common.back }).click();
  await expect(page).toHaveURL(/\/more\/places\?scope=ALL$/);
  await expect(page.getByRole('link', { name: /Unser Café/ })).toBeVisible();

  await openOverview(page, 'collections');
  await page.getByRole('link', { name: /Trash-TV/ }).click();
  await expect(page.getByRole('textbox')).toHaveCount(1);
  await page
    .getByRole('textbox', { name: m5s3.collection.newItem })
    .fill('Sommerhaus');
  await page
    .getByRole('button', { name: m5s3.collection.addItem, exact: true })
    .click();
  await expect(page.getByText('Sommerhaus', { exact: true })).toBeVisible();
  await page
    .getByRole('button', {
      name: m5s3.collection.markDone.replace('{{title}}', 'Dschungelcamp'),
    })
    .click();
  await expect(
    page.getByRole('button', {
      name: m5s3.collection.markOpen.replace('{{title}}', 'Dschungelcamp'),
    }),
  ).toHaveAttribute('aria-pressed', 'true');
  // A finished entry moves into the tray under the open ones.
  await expect(
    page
      .getByRole('region', { name: m5s3.collection.trayGeneric })
      .getByText('Dschungelcamp'),
  ).toBeVisible();
  await expect(page.locator('.shared-list-items > li').first()).toContainText(
    'Sommerhaus',
  );
  await page
    .getByRole('button', {
      name: m5s3.collection.openItem.replace('{{title}}', 'Sommerhaus'),
    })
    .click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill('Sommerhaus gemeinsam');
  await dialog.getByRole('button', { name: m5s3.common.saveChanges }).click();
  await expect(dialog.getByRole('textbox')).toHaveValue('Sommerhaus gemeinsam');
  await expect(dialog.locator('.problem-state, [role="alert"]')).toBeVisible();
  await captureScreenshot(page, testInfo, 'list-entry-error-390-light.png');
  await dialog.getByRole('button', { name: m5s3.common.saveChanges }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(
    page.getByText('Sommerhaus gemeinsam', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: m5s3.collection.menu.open }).click();
  await page
    .getByRole('button', { name: m5s3.collection.sort, exact: true })
    .click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page
    .getByRole('button', {
      name: m5s3.collection.reorderItem.replace(
        '{{title}}',
        'Sommerhaus gemeinsam',
      ),
    })
    .press('ArrowUp');
  await expect(page.locator('.shared-list-items > li').first()).toContainText(
    'Sommerhaus gemeinsam',
  );
  await page.getByRole('button', { name: de.common.done, exact: true }).click();
  await page
    .getByRole('button', {
      name: m5s3.collection.openItem.replace('{{title}}', 'Dschungelcamp'),
    })
    .click();
  dialog = page.getByRole('dialog');
  await dialog
    .getByRole('button', { name: de.common.delete, exact: true })
    .click();
  await expect(
    dialog.getByText(
      m5s3.collection.deleteItemConsequence.replace(
        '{{title}}',
        'Dschungelcamp',
      ),
    ),
  ).toBeVisible();
  await dialog.getByRole('button', { name: m5s3.common.confirmDelete }).click();
  await expect(page.getByText('Dschungelcamp', { exact: true })).toHaveCount(0);
  await expect(
    page.getByRole('button', {
      name: m5s3.collection.markDone.replace(
        '{{title}}',
        'Sommerhaus gemeinsam',
      ),
    }),
  ).toBeFocused();
  await page
    .getByRole('link', { name: navigation.more, exact: true })
    .last()
    .click();
  await page
    .getByRole('link', { name: navigation.shared, exact: true })
    .click();
  await page.getByRole('button', { name: m5s3.collection.scope.ALL }).click();
  const createList = page.getByRole('button', {
    name: m5s3.collection.create,
    exact: true,
  });
  await createList.click();
  dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(createList).toBeHidden();
  const ownTemplate = dialog.getByRole('button', {
    name: new RegExp(m5s3.collection.templates.own.title),
  });
  const ownName = dialog.getByLabel(m5s3.collection.templates.ownName);
  await ownTemplate.click();
  await ownName.fill('Draft');
  await dialog
    .getByRole('button', { name: de.common.cancel, exact: true })
    .click();
  await page
    .getByRole('button', { name: m5s3.common.keepEditing, exact: true })
    .click();
  await expect(ownName).toHaveValue('Draft');
  await dialog
    .getByRole('button', { name: de.common.cancel, exact: true })
    .click();
  await page
    .getByRole('button', { name: m5s3.common.discardConfirm, exact: true })
    .click();
  await expect(page).toHaveURL(/\/more\/collections\?scope=ALL$/);
  await expect(createList).toBeFocused();
  await createList.click();
  dialog = page.getByRole('dialog');
  await ownTemplate.click();
  await ownName.fill('Unser Wochenende');
  await dialog
    .getByRole('button', {
      name: m5s3.collection.templates.ownAction,
      exact: true,
    })
    .click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Unser Wochenende',
  );
  await captureScreenshot(page, testInfo, 'list-created-390-light.png');
  await page.getByRole('button', { name: de.common.back }).click();
  await expect(page).toHaveURL(/\/more\/collections\?scope=ALL$/);
  await expect(
    page.getByRole('link', { name: /Unser Wochenende/ }),
  ).toBeVisible();
  expect(state.writes).toEqual([
    'unlink-moment',
    'edit-place',
    'create-place',
    'add-item',
    'check-item',
    'edit-item',
    'sort',
    'delete-item',
    'create-list',
  ]);
  expect(state.unexpected).toEqual([]);
});

test('Places archive and restore keep linked moments and the selected scope on return', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  const state = await installContent(page);
  await signIn(page);
  await openOverview(page, 'places');
  await page
    .getByRole('button', { name: m5s3.place.overviewMenu, exact: true })
    .click();
  const filters = page.getByRole('dialog').locator('.item-menu-option');
  await expect(filters).toHaveCount(3);
  await expect(filters.first()).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: /Volkspark/ }).click();
  await page.getByRole('button', { name: m5s3.place.menu }).click();
  await page
    .getByRole('button', { name: m5s3.place.archive, exact: true })
    .click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: /Breakfast by the canal/ }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: de.common.back, exact: true })
    .first()
    .click();
  await expect(page.locator('.content-overview-row')).toHaveCount(0);
  await chooseScope(page, 'scopeARCHIVED');
  await expect(page.getByRole('link', { name: /Volkspark/ })).toBeVisible();
  await captureScreenshot(page, info, 'places-archived-390-dark.png');
  await page.getByRole('link', { name: /Volkspark/ }).click();
  await page.getByRole('button', { name: m5s3.place.menu }).click();
  await page
    .getByRole('button', { name: m5s3.place.restore, exact: true })
    .click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page
    .getByRole('button', { name: de.common.back, exact: true })
    .first()
    .click();
  await expect(page).toHaveURL(/scope=ARCHIVED/);
  await expect(page.locator('.content-overview-row')).toHaveCount(0);
  await chooseScope(page, 'scopeACTIVE');
  await expect(page.getByRole('link', { name: /Volkspark/ })).toBeVisible();
  expect(state.writes).toEqual(['edit-place', 'edit-place']);
  expect(state.unexpected).toEqual([]);
});

for (const scenario of [
  { width: 360, theme: 'light', large: false },
  { width: 390, theme: 'dark', large: false },
  { width: 390, theme: 'light', large: true },
  { width: 430, theme: 'light', large: false },
  { width: 1280, theme: 'light', large: false },
  { width: 1280, theme: 'dark', large: false },
] as const) {
  test(`Places group by city and search at ${scenario.width} ${scenario.theme} large=${scenario.large}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: scenario.width, height: 844 });
    await page.emulateMedia({
      colorScheme: scenario.theme,
      reducedMotion: 'reduce',
    });
    if (scenario.large)
      await page.addInitScript(() => {
        document.addEventListener('DOMContentLoaded', () => {
          document.documentElement.style.fontSize = '200%';
        });
      });
    const state = await installContent(page, false, true);
    await signIn(page);
    await page.goto('/more/places');
    await expect(page.getByRole('heading', { level: 2 })).toHaveText([
      m5s3.place.recent,
      'Berlin',
      'Sankt Wendel with a very long city name',
      'Seeweg',
      m5s3.place.otherPlaces,
    ]);
    const suffix = `${scenario.width}-${scenario.theme}${scenario.large ? '-large' : ''}`;
    await captureScreenshot(page, info, `places-groups-${suffix}.png`);
    const check = async () => {
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      expect(
        (
          await new AxeBuilder({ page })
            .include('.shared-content-page')
            .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
            .analyze()
        ).violations,
      ).toEqual([]);
    };
    await check();
    const search = page.getByRole('searchbox', { name: m5s3.place.search });
    await search.fill('birthday');
    const hit = page.getByRole('link', { name: /Seeweg 1/ });
    await expect(hit).toContainText(
      m5s3.place.matchedMoment.replace('{{title}}', 'Birthday at the water'),
    );
    await expect(page.locator('.content-overview-row')).toHaveCount(1);
    await captureScreenshot(page, info, `places-search-${suffix}.png`);
    await check();
    // Open and return: the search is still there.
    await hit.click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Seeweg 1',
    );
    await page
      .getByRole('button', { name: de.common.back, exact: true })
      .first()
      .click();
    await expect(search).toHaveValue('birthday');
    await expect(hit).toBeFocused();
    await search.fill('zzz');
    await expect(page.getByText(m5s3.place.searchEmpty)).toBeVisible();
    await page
      .getByRole('button', { name: m5s3.place.searchClear, exact: true })
      .click();
    await expect(page.getByRole('heading', { level: 2 })).toHaveCount(5);
    // A photo opens its Place too.
    await page.locator('.places-recent-item').first().click();
    await expect(page.getByRole('heading', { level: 1 })).not.toHaveText(
      m5s3.place.heading,
    );
    await page.goBack();
    await expect(page.locator('.places-recent-item')).toHaveCount(4);
    expect(state.unexpected).toEqual([]);
  });
}

test('the address is edited in parts and the saved position is explained', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 360, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const state = await installContent(page);
  await signIn(page);
  await page.goto('/plan/places/park');
  await editViaMenu(page, de.common.edit);
  const dialog = page.getByRole('dialog');
  const city = dialog.getByLabel(m5s3.place.city, { exact: true });
  await expect(
    dialog.getByLabel(m5s3.place.street, { exact: true }),
  ).toHaveValue('Parkstraße');
  await expect(city).toHaveValue('Berlin');
  await city.fill('Potsdam');
  await expect(dialog.getByText(m5s3.place.positionStays)).toBeVisible();
  await city.scrollIntoViewIfNeeded();
  await captureScreenshot(page, info, 'place-address-360-light.png');
  const saved = page.waitForRequest((request) => request.method() === 'PATCH');
  await dialog.getByRole('button', { name: m5s3.common.saveChanges }).click();
  const body = (await saved).postDataJSON();
  expect(body).toMatchObject({
    street: 'Parkstraße',
    postalCode: null,
    city: 'Potsdam',
  });
  expect(body).not.toHaveProperty('address');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(state.unexpected).toEqual([]);
});

for (const scenario of [
  { width: 360, theme: 'light', large: false },
  { width: 390, theme: 'dark', large: false },
  { width: 390, theme: 'light', large: true },
  { width: 430, theme: 'light', large: false },
  { width: 1280, theme: 'dark', large: false },
] as const) {
  test(`Place detail keeps its actions in the menu at ${scenario.width} ${scenario.theme} large=${scenario.large}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: scenario.width, height: 844 });
    await page.emulateMedia({
      colorScheme: scenario.theme,
      reducedMotion: 'reduce',
    });
    if (scenario.large)
      await page.addInitScript(() => {
        document.addEventListener('DOMContentLoaded', () => {
          document.documentElement.style.fontSize = '200%';
        });
      });
    const state = await installContent(page, false, true);
    await signIn(page);
    await page.goto('/plan/places/park');
    await expect(page.locator('.place-detail-cover img')).toBeVisible();
    await expect(
      page.getByRole('heading', { name: m5s3.place.plannedHere }),
    ).toBeVisible();
    // A discreet Plan shows its list title only.
    await expect(
      page.getByRole('link', { name: /Brunch with a view/ }),
    ).toBeVisible();
    await expect(page.getByText('A very secret surprise')).toHaveCount(0);
    const map = page.getByRole('link', { name: /Parkstraße/ });
    await expect(map).toHaveAttribute('href', /place=52\.51%3A13\.35/);
    for (const name of [
      m5s3.relations.addLabel,
      m5s3.place.addNote,
      m5s3.place.editNote,
    ])
      await expect(page.getByRole('button', { name })).toHaveCount(0);
    const suffix = `${scenario.width}-${scenario.theme}${scenario.large ? '-large' : ''}`;
    await captureScreenshot(page, info, `place-detail-${suffix}.png`, {
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.mouse.move(0, 0);
    expect(
      (
        await new AxeBuilder({ page })
          .include('.shared-content-page')
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
          .analyze()
      ).violations,
    ).toEqual([]);
    await page.getByRole('button', { name: m5s3.place.menu }).click();
    await expect(page.locator('.item-menu-option strong')).toHaveText([
      de.common.edit,
      m5s3.relations.addLabel,
      m5s3.place.editNote,
      m5s3.place.merge,
      m5s3.place.archive,
      de.common.delete,
    ]);
    await captureScreenshot(page, info, `place-menu-${suffix}.png`);
    await page.getByRole('button', { name: m5s3.place.editNote }).click();
    const note = page.getByRole('textbox', { name: m5s3.place.goodToKnow });
    await expect(note).toBeFocused();
    await note.fill('Reserve the window table');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: m5s3.common.keepEditing }).click();
    await expect(note).toHaveValue('Reserve the window table');
    await page
      .getByRole('button', { name: de.common.save, exact: true })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('Reserve the window table')).toBeVisible();
    await expect(
      page.getByRole('button', { name: m5s3.place.menu }),
    ).toBeFocused();
    expect(state.writes).toEqual(['edit-place']);
    expect(state.unexpected).toEqual([]);
  });
}

for (const scenario of [
  { width: 360, theme: 'light', large: false, keepOther: false },
  { width: 390, theme: 'dark', large: false, keepOther: true },
  { width: 390, theme: 'light', large: true, keepOther: false },
  { width: 430, theme: 'light', large: false, keepOther: false },
  { width: 1280, theme: 'dark', large: false, keepOther: true },
] as const) {
  test(`two Places merge into one at ${scenario.width} ${scenario.theme} large=${scenario.large} keepOther=${scenario.keepOther}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: scenario.width, height: 844 });
    await page.emulateMedia({
      colorScheme: scenario.theme,
      reducedMotion: 'reduce',
    });
    if (scenario.large)
      await page.addInitScript(() => {
        document.addEventListener('DOMContentLoaded', () => {
          document.documentElement.style.fontSize = '200%';
        });
      });
    const state = await installContent(page, false, true);
    await signIn(page);
    await page.goto('/more/places');
    await page
      .locator('.content-overview-row', { hasText: 'Volkspark' })
      .click();
    await page.getByRole('button', { name: m5s3.place.menu }).click();
    await page.getByRole('button', { name: m5s3.place.merge }).click();
    const suffix = `${scenario.width}-${scenario.theme}${scenario.large ? '-large' : ''}`;
    const sheet = page.locator('.place-merge-sheet');
    await expect(
      sheet.getByRole('heading', { name: m5s3.place.mergeSimilar }),
    ).toBeVisible();
    await expect(
      sheet.getByRole('button', { name: /^Seeweg 1/ }),
    ).toBeVisible();
    const check = async () => {
      expect(
        await sheet.evaluate(
          (node) => node.scrollWidth <= node.clientWidth + 1,
        ),
      ).toBe(true);
      expect(
        (
          await new AxeBuilder({ page })
            .include('.place-merge-sheet')
            .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
            .analyze()
        ).violations,
      ).toEqual([]);
    };
    await captureScreenshot(page, info, `place-merge-choose-${suffix}.png`);
    await check();
    await sheet.getByRole('button', { name: /^Berlin 1/ }).click();
    const confirm = sheet.getByRole('button', {
      name: m5s3.place.mergeConfirm,
      exact: true,
    });
    await expect(confirm).toBeEnabled();
    if (scenario.keepOther)
      await sheet.getByRole('radio', { name: /Berlin 1/ }).check();
    const gone = scenario.keepOther ? 'Volkspark' : 'Berlin 1';
    await expect(
      sheet.getByText(m5s3.place.mergeGone.replace('{{gone}}', gone)),
    ).toBeVisible();
    await captureScreenshot(page, info, `place-merge-review-${suffix}.png`);
    await check();
    expect(state.writes).toEqual([]);
    await confirm.click();
    await expect(sheet).toHaveCount(0);
    const kept = scenario.keepOther ? 'Berlin 1' : 'Volkspark';
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(kept);
    await expect(
      page.getByText(m5s3.place.merged.replace('{{name}}', kept)),
    ).toBeVisible();
    expect(state.writes).toEqual([
      scenario.keepOther ? 'merge:park->Berlin-1' : 'merge:Berlin-1->park',
    ]);
    // Return to the overview: one Place fewer, and Back never meets the old one.
    await page
      .getByRole('button', { name: de.common.back, exact: true })
      .first()
      .click();
    await expect(page).toHaveURL(/\/more\/places$/);
    await expect(
      page.locator('.content-overview-row', { hasText: gone }),
    ).toHaveCount(0);
    await expect(
      page.locator('.content-overview-row', { hasText: kept }),
    ).toBeVisible();
    expect(state.unexpected).toEqual([]);
  });
}
