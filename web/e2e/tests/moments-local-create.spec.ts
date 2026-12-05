import AxeBuilder from '../support/axe';
import { expect, type Page, test } from '@playwright/test';
import de from '../../src/i18n/locales/de';
import en from '../../src/i18n/locales/en.json' with { type: 'json' };
import mapCopy from '../../src/i18n/locales/memoryMap';
import momentEditor from '../../src/i18n/locales/momentEditor';
import storyCopy from '../../src/i18n/locales/storyProducts';
import taskCopy from '../../src/i18n/locales/taskBoundary';
import {
  expectFloatingAddAction,
  expectLabeledAddAction,
  expectOverviewActionPlacement,
} from '../support/addAction';
import { storyDetailBack } from '../support/memoryDiary';
import {
  ACCOUNT_ID,
  CAPABILITIES,
  captureScreenshot,
  installMocks,
  ME,
  SPACE_ID,
  signIn,
} from '../support/storyTimelineFixture';

const ORIGIN = '/story?tab=timeline&type=MILESTONE&year=2024&order=asc';

async function setup(page: Page) {
  const created: string[] = [];
  const records = new Map<string, object>();
  await installMocks(page);
  await page.route('**/api/v1/spaces/*/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const resource = path.split('/').at(-1) ?? '';
    if (
      request.method() === 'POST' &&
      ['memories', 'heart-moments', 'milestones'].includes(resource)
    ) {
      const body = request.postDataJSON();
      const id = `created-${resource}`;
      const record = {
        ...body,
        id,
        spaceId: SPACE_ID,
        author: ME,
        authorId: ACCOUNT_ID,
        capabilities: CAPABILITIES,
        attachment: null,
        attachments: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        version: 1,
      };
      created.push(resource);
      records.set(id, record);
      return route.fulfill({ status: 201, json: record });
    }
    if (request.method() === 'GET' && records.has(resource))
      return route.fulfill({ json: records.get(resource) });
    if (path.endsWith('/comments'))
      return route.fulfill({ json: { items: [], hasMore: false } });
    if (path.endsWith('/memory-map'))
      return route.fulfill({
        json: {
          items: [
            {
              memoryId: 'mem-canal',
              title: 'By the lake',
              happenedOn: '2026-10-30',
              placeId: 'lake',
              placeName: 'Lake',
              latitude: 49,
              longitude: 7,
            },
          ],
          nextCursor: null,
        },
      });
    return route.fallback();
  });
  await signIn(page);
  return created;
}

const NEW = '/story/memories/new';

/** The plus on Momente is one direct link into the one moment editor. */
function addMoment(page: Page) {
  return page.getByRole('link', { name: de.story.addMoment, exact: true });
}

async function openEditor(page: Page) {
  await addMoment(page).click();
  await expect(page).toHaveURL(NEW);
  await expect(
    page.getByRole('heading', { name: momentEditor.heading }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => document.activeElement?.tagName),
  ).not.toMatch(/INPUT|TEXTAREA/);
}

// A Heart Moment's reading page leads with its words, the others with the title.
for (const target of [
  { resource: 'memories', chip: null, shown: 'Our new moment' },
  {
    resource: 'heart-moments',
    chip: storyCopy.heartEmotion.LOVED,
    shown: 'A few words about it',
  },
  {
    resource: 'milestones',
    chip: momentEditor.milestone,
    shown: 'Our new moment',
  },
]) {
  test(`${target.resource}: local capture shows the saved result and restores the filtered diary`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const created = await setup(page);
    await page.goto(ORIGIN);
    await openEditor(page);
    await page
      .getByLabel(de.memory.titleLabelOptional, { exact: true })
      .fill('Our new moment');
    await page
      .getByLabel(momentEditor.bodyLabel, { exact: true })
      .fill('A few words about it');
    if (target.chip) {
      await page
        .getByRole('button', { name: momentEditor.more, exact: true })
        .click();
      await page
        .getByRole('button', { name: target.chip, exact: true })
        .click();
    }
    await page
      .getByRole('button', { name: de.common.save, exact: true })
      .click();
    await expect(page).toHaveURL(
      `/story/${target.resource}/created-${target.resource}`,
    );
    await expect(
      page.getByText(target.shown, { exact: true }).first(),
    ).toBeVisible();
    expect(created).toEqual([target.resource]);
    await storyDetailBack(page).click();
    await expect(page).toHaveURL(ORIGIN);
    await expect(
      page.getByRole('tab', { name: de.story.tabTimeline }),
    ).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.story-task-active-scope')).toContainText(
      '2024',
    );
    await expect(addMoment(page)).toBeFocused();
  });
}

test('leaving the untouched editor with Back restores the plus focus', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const created = await setup(page);
  await expect(addMoment(page)).toHaveAttribute('href', NEW);
  await openEditor(page);
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL('/story?tab=timeline');
  await expect(addMoment(page)).toBeFocused();
  expect(created).toEqual([]);
  await expect(page.locator('.mobile-bottom-shell button')).toHaveCount(0);
});

test('discovery survives opening and cancelling capture', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page);
  const origin = '/story?tab=discover';
  await page.goto(origin);
  await openEditor(page);
  await page.locator('.task-back-control').click();
  await expect(page).toHaveURL(origin);
  await expect(addMoment(page)).toBeFocused();
});

test('a dirty local capture keeps its draft before deliberate discard and return', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const created = await setup(page);
  await page.goto(ORIGIN);
  await openEditor(page);
  const narrative = page.getByLabel(momentEditor.bodyLabel, { exact: true });
  await narrative.fill('A draft worth keeping');
  await page.locator('.task-back-control').click();
  const confirm = page.getByRole('alertdialog', {
    name: taskCopy.discardTitle,
  });
  await confirm.getByRole('button', { name: taskCopy.keepEditing }).click();
  await expect(narrative).toHaveValue('A draft worth keeping');
  await page.locator('.task-back-control').click();
  await confirm
    .getByRole('button', { name: taskCopy.discardConfirm, exact: true })
    .click();
  await expect(page).toHaveURL(ORIGIN);
  expect(created).toEqual([]);
});

test('the Core entry remains available with empty history, load errors and offline, and stays off the map', async ({
  page,
  context,
}) => {
  await setup(page);
  await page.route('**/discover', (route) =>
    route.fulfill({
      json: {
        lead: null,
        items: [],
        leadContext: null,
        selectionDate: '2026-11-06',
      },
    }),
  );
  await page.route('**/timeline?*', (route) =>
    route.fulfill({ status: 503, json: { code: 'SERVICE_UNAVAILABLE' } }),
  );
  await page.route('**/memory-map?*', (route) =>
    route.fulfill({
      status: 403,
      json: { code: 'PREMIUM_ENTITLEMENT_REQUIRED' },
    }),
  );
  for (const origin of ['/story?tab=discover', '/story?tab=timeline']) {
    await page.goto(origin);
    await expect(addMoment(page)).toHaveAttribute('href', NEW);
    await openEditor(page);
  }
  // The map is a view, not a place to add: no capture entry beside its title.
  await page.goto('/story/map');
  await expect(page.getByRole('tab', { name: mapCopy.entry })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(addMoment(page)).toHaveCount(0);
  await page.goto('/story?tab=timeline');
  await expect(addMoment(page)).toBeVisible();
  await context.setOffline(true);
  // Offline the entry stays in place; the editor itself loads with the app.
  await expect(addMoment(page)).toBeVisible();
  await expect(addMoment(page)).toHaveAttribute('href', NEW);
});

test('local creation reflows accessibly in Compact and Expanded, Light/Dark and large text', async ({
  page,
}, info) => {
  await setup(page);
  for (const [width, theme] of [
    [360, 'light'],
    [390, 'dark'],
    [430, 'light'],
    [1280, 'dark'],
  ] as const) {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.goto('/story?tab=timeline');
    await expect(page.locator('.story-timeline').first()).toBeVisible();
    await captureScreenshot(page, info, `moments-local-${width}-${theme}.png`);
    const trigger = addMoment(page);
    if (width < 840) {
      await expectFloatingAddAction(
        trigger,
        page.locator('.mobile-bottom-shell'),
      );
    } else {
      await expectLabeledAddAction(trigger);
      await expectOverviewActionPlacement(trigger, true);
    }
    await openEditor(page);
    expect(
      (
        await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
          .analyze()
      ).violations,
    ).toEqual([]);
    await captureScreenshot(page, info, `moments-editor-${width}-${theme}.png`);
  }
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/story?tab=timeline');
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  await openEditor(page);
  const save = page.getByRole('button', { name: de.common.save, exact: true });
  await save.focus();
  await expect(save).toBeInViewport({ ratio: 1 });
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  ).toBe(true);
  await captureScreenshot(page, info, 'moments-editor-320-dark-large.png');
});

test('the local label and the editor follow the active English locale', async ({
  page,
}) => {
  await page.setExtraHTTPHeaders({ 'Accept-Language': 'en' });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'languages', { get: () => ['en'] });
    Object.defineProperty(navigator, 'language', { get: () => 'en' });
  });
  await installMocks(page);
  await page.goto('/story');
  await page.getByLabel(en.login.email).fill('lea@example.org');
  await page.getByLabel(en.login.password).fill('a-long-enough-test-password');
  await page.getByRole('button', { name: en.login.submit }).click();
  await page
    .getByRole('link', { name: en.story.addMoment, exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: en.momentEditor.heading }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: en.momentEditor.more, exact: true })
    .click();
  for (const label of [en.momentEditor.milestone, en.heartEmotion.LOVED])
    await expect(
      page.getByRole('button', { name: label, exact: true }),
    ).toBeVisible();
});
