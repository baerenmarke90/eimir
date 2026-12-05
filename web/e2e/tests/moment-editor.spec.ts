import { expect, type Page, test } from '@playwright/test';
import composer from '../../src/i18n/locales/composer';
import de from '../../src/i18n/locales/de';
import m5s3 from '../../src/i18n/locales/m5s3';
import memoryProduct from '../../src/i18n/locales/memoryProduct';
import momentEditor from '../../src/i18n/locales/momentEditor';
import navigation from '../../src/i18n/locales/navigation';
import people from '../../src/i18n/locales/people';
import storyProducts from '../../src/i18n/locales/storyProducts';
import { serveAppearance } from '../support/appearanceServer';
import AxeBuilder from '../support/axe';
import { pinDiaryLayout } from '../support/diaryLayout';
import { itemMenuRow, openItemMenu } from '../support/itemMenu';
import {
  captureScreenshot,
  installMocks,
  PARTNER,
  SPACE_ID,
  signIn,
} from '../support/storyTimelineFixture';

/**
 * "Neuer Moment": one editor for every moment. The saved kind follows a chosen
 * feeling or milestone. Fixture data is synthetic (Lea and Alex); screenshots
 * go to SCREENSHOT_EXPORT_DIR when set.
 */

const ROOT = `/api/v1/spaces/${SPACE_ID}`;
const feeling = storyProducts.heartEmotion;
const NEW = '/story/memories/new';

type Posted = { kind: string; body: Record<string, unknown> };

async function open(
  page: Page,
  path: string,
  {
    scheme = 'light',
    width = 390,
    album = true,
  }: { scheme?: 'light' | 'dark'; width?: number; album?: boolean } = {},
): Promise<Posted[]> {
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
  await page.setViewportSize({ width, height: width < 800 ? 844 : 900 });
  await page.addInitScript(() =>
    window.localStorage.setItem('eimir.theme', 'system'),
  );
  if (!album) await pinDiaryLayout(page, 'compact');
  await installMocks(page);
  await serveAppearance(page, { designId: 'connected', backgroundId: 'paper' });
  const posted: Posted[] = [];
  // The created moment opens the fixture's existing detail of its kind.
  const created = {
    memories: 'mem-canal',
    'heart-moments': 'hm-love',
    milestones: 'ms-2years',
  } as const;
  for (const [kind, id] of Object.entries(created))
    await page.route(`**${ROOT}/${kind}`, async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      const body = route.request().postDataJSON() as Record<string, unknown>;
      posted.push({ kind, body });
      await route.fulfill({
        status: 201,
        json: {
          ...body,
          id,
          spaceId: SPACE_ID,
          author: { id: 'lea', displayName: 'Lea' },
          authorId: 'lea',
          attachments: [],
          capabilities: { canEdit: true, canDelete: true, canComment: true },
          createdAt: '2026-12-01T18:00:00Z',
          updatedAt: '2026-12-01T18:00:00Z',
          version: 1,
        },
      });
    });
  await signIn(page);
  await page.goto(path);
  await page.evaluate(() => document.fonts.ready);
  return posted;
}

const heading = (page: Page) =>
  page.getByRole('heading', { name: momentEditor.heading });
const save = (page: Page) =>
  page.getByRole('button', { name: de.common.save, exact: true });
const more = (page: Page) =>
  page.getByRole('button', { name: momentEditor.more });
const chip = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });

async function write(page: Page, title: string, words: string) {
  await page.getByLabel(de.memory.titleLabelOptional).fill(title);
  await page.getByLabel(momentEditor.bodyLabel).fill(words);
}

test('plus on Momente opens the editor and saves a memory without asking', async ({
  page,
}, testInfo) => {
  const posted = await open(page, '/story?tab=timeline');
  await expect(
    page.getByRole('link', { name: de.story.addMoment }),
  ).toBeVisible();
  await captureScreenshot(page, testInfo, 'moment-editor-entry-momente.png');
  await page.getByRole('link', { name: de.story.addMoment }).click();
  await expect(page).toHaveURL(NEW);
  await expect(heading(page)).toBeVisible();
  // Compact first: photo, voice and "add more" only.
  await expect(
    page.getByRole('button', { name: composer.photo, exact: true }),
  ).toBeVisible();
  await expect(chip(page, momentEditor.feeling)).toHaveCount(0);
  await page.getByLabel(momentEditor.bodyLabel).fill('Fog on the lake.');
  await save(page).click();
  await expect(page).toHaveURL(/\/story\/memories\/mem-canal$/);
  expect(posted).toHaveLength(1);
  expect(posted[0].kind).toBe('memories');
  // An untitled moment stays untitled; no made-up title is sent.
  expect(posted[0].body.title).toBe('');
  expect(posted[0].body.body).toBe('Fog on the lake.');
});

test('a feeling saves a Heart Moment and a milestone replaces it', async ({
  page,
}) => {
  const posted = await open(page, NEW);
  await write(page, 'Fog on the lake', 'Up early with a thermos.');
  await more(page).click();
  await chip(page, feeling.LOVED).click();
  await expect(chip(page, feeling.LOVED)).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('[data-heart-emotion="LOVED"]')).toHaveCount(1);
  await chip(page, momentEditor.milestone).click();
  await expect(chip(page, feeling.LOVED)).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(page.locator('.milestone-create-page')).toHaveCount(1);
  await chip(page, feeling.GRATEFUL).click();
  await expect(chip(page, momentEditor.milestone)).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await save(page).click();
  await expect(page).toHaveURL(/\/story\/heart-moments\/hm-love$/);
  expect(posted.map((item) => item.kind)).toEqual(['heart-moments']);
  expect(posted[0].body).toMatchObject({
    title: 'Fog on the lake',
    text: 'Up early with a thermos.',
    emotion: 'GRATEFUL',
    visibility: 'SHARED',
  });
});

test('a milestone saves a Milestone', async ({ page }) => {
  const posted = await open(page, NEW);
  await write(page, 'Our first key', 'A flat of our own at last.');
  await more(page).click();
  await chip(page, momentEditor.milestone).click();
  await save(page).click();
  await expect(page).toHaveURL(/\/story\/milestones\/ms-2years$/);
  expect(posted.map((item) => item.kind)).toEqual(['milestones']);
  expect(posted[0].body).toMatchObject({
    title: 'Our first key',
    body: 'A flat of our own at last.',
  });
});

test('a private feeling hides people and links and is never shared silently', async ({
  page,
}) => {
  const posted = await open(page, NEW);
  await write(page, '', 'You waited for me.');
  await more(page).click();
  await expect(
    page.getByRole('button', { name: people.with.tool }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: memoryProduct.planning.add }),
  ).toBeVisible();
  await chip(page, feeling.SEEN).click();
  await page
    .getByRole('button', {
      name: `${storyProducts.heartMomentProduct.visibilityLabel}: ${storyProducts.heartMomentProduct.visibilityShared}`,
    })
    .click();
  await page
    .getByRole('radio', {
      name: storyProducts.heartMomentProduct.visibilityPrivate,
    })
    .click();
  await expect(
    page.getByRole('button', { name: people.with.tool }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: memoryProduct.planning.add }),
  ).toHaveCount(0);
  // Leaving the feeling would share the moment: that always asks first.
  await chip(page, momentEditor.milestone).click();
  const ask = page.getByRole('alertdialog');
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: de.common.cancel }).click();
  await expect(ask).toHaveCount(0);
  await expect(chip(page, feeling.SEEN)).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await save(page).click();
  await expect(page).toHaveURL(/\/story\/heart-moments\/hm-love$/);
  expect(posted[0].body).toMatchObject({
    emotion: 'SEEN',
    visibility: 'PRIVATE',
  });
  expect(posted[0].body.personIds).toBeUndefined();
  expect(posted[0].body.placeIds).toBeUndefined();
});

test('old create links open the editor with the kind already chosen', async ({
  page,
}) => {
  await open(page, '/story/heart-moments/new');
  await expect(page).toHaveURL(`${NEW}?kind=feeling`);
  await expect(chip(page, feeling.LOVED)).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.goto('/story/milestones/new');
  await expect(page).toHaveURL(`${NEW}?kind=milestone`);
  await expect(chip(page, momentEditor.milestone)).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('plus on Wir offers moment, plan, wish and list', async ({
  page,
}, testInfo) => {
  await open(page, '/today');
  await page
    .getByRole('button', { name: navigation.quickCreateTitle })
    .first()
    .click();
  const sheet = page.getByRole('dialog');
  for (const name of [
    navigation.quickCreateMoment,
    navigation.quickCreatePlan,
    navigation.quickCreateWish,
    navigation.quickCreateList,
  ])
    await expect(sheet.getByRole('link', { name })).toBeVisible();
  await captureScreenshot(page, testInfo, 'moment-editor-entry-wir.png');
  await sheet.getByRole('link', { name: navigation.quickCreateMoment }).click();
  await expect(page).toHaveURL(NEW);
});

// Visual evidence: every state at the Compact widths and Expanded, light and dark.
const STATES = [
  'empty',
  'unfolded',
  'feeling',
  'milestone',
  'private',
] as const;
async function reach(page: Page, state: (typeof STATES)[number]) {
  // The editor is a deferred chunk; a cold load may take longer than 5 s.
  await expect(heading(page)).toBeVisible({ timeout: 15_000 });
  if (state === 'empty') return;
  await write(
    page,
    'Fog on the lake',
    'Up early with a thermos. We barely spoke and it was just right.',
  );
  await more(page).click();
  if (state === 'feeling' || state === 'private')
    await chip(page, feeling.LOVED).click();
  if (state === 'milestone') await chip(page, momentEditor.milestone).click();
  if (state === 'private') {
    await page
      .getByRole('button', {
        name: `${storyProducts.heartMomentProduct.visibilityLabel}: ${storyProducts.heartMomentProduct.visibilityShared}`,
      })
      .click();
    await page
      .getByRole('radio', {
        name: storyProducts.heartMomentProduct.visibilityPrivate,
      })
      .click();
  }
  await page.getByLabel(momentEditor.bodyLabel).blur();
}

for (const state of STATES)
  for (const scheme of ['light', 'dark'] as const)
    test(`${state} reads well in ${scheme}`, async ({ page }, testInfo) => {
      await open(page, NEW, { scheme });
      await reach(page, state);
      const axe = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(axe.violations).toEqual([]);
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
      ).toBeLessThanOrEqual(0);
      await captureScreenshot(
        page,
        testInfo,
        `moment-editor-${state}-${scheme}.png`,
      );
    });

for (const width of [360, 430, 1280])
  test(`the unfolded editor fits at ${width}`, async ({ page }, testInfo) => {
    await open(page, NEW, { width });
    await reach(page, 'feeling');
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
    await captureScreenshot(
      page,
      testInfo,
      `moment-editor-feeling-${width}.png`,
    );
  });

test('the list layout keeps a plain editor', async ({ page }, testInfo) => {
  await open(page, NEW, { album: false });
  await reach(page, 'milestone');
  await expect(page.locator('.diary-sheet')).toHaveCount(0);
  await captureScreenshot(page, testInfo, 'moment-editor-milestone-list.png');
});

// A wish: "Plan" opens the plan editor with the wish linked, "We did it" marks
// it experienced and opens the moment editor with the wish linked.
const WISH = {
  id: 'wish-lake',
  title: 'Breakfast by the lake',
  description: 'With a thermos and fresh rolls at the forest lake.',
  capabilities: { canComment: false, canDelete: true, canEdit: true },
  createdAt: '2026-11-20T09:00:00Z',
  updatedAt: '2026-11-20T09:00:00Z',
  createdBy: PARTNER.id,
  creator: PARTNER,
  spaceId: SPACE_ID,
  status: 'OPEN',
  version: 3,
  tags: [],
  followedFromWishId: null,
  seriesId: 'wish-lake',
  seriesPosition: 1,
  plan: null,
  hasMemory: false,
  memoryPhoto: null,
};

async function openWish(page: Page) {
  await open(page, '/story?tab=timeline');
  const completed: unknown[] = [];
  await page.route(`**${ROOT}/wishes/${WISH.id}`, (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: WISH })
      : route.fallback(),
  );
  await page.route(`**${ROOT}/wishes/${WISH.id}/complete**`, (route) => {
    completed.push(route.request().method());
    return route.fulfill({
      json: { ...WISH, status: 'COMPLETED', version: 4 },
    });
  });
  await page.goto(`/plan/wishes/${WISH.id}`);
  await expect(
    page.getByRole('heading', { name: WISH.title }).first(),
  ).toBeVisible({ timeout: 15_000 });
  return completed;
}

test('a wish offers Plan and We did it first in its menu', async ({
  page,
}, testInfo) => {
  await openWish(page);
  await openItemMenu(page);
  const rows = page.locator('.item-menu-option');
  await expect(rows.nth(0)).toContainText(m5s3.wish.planAction);
  await expect(rows.nth(1)).toContainText(m5s3.wish.experiencedAction);
  await expect(rows.nth(2)).toContainText(de.common.edit);
  // Plan, We did it, Edit, Remind, Delete: nothing else.
  await expect(rows).toHaveCount(5);
  await captureScreenshot(page, testInfo, 'moment-editor-entry-wish-menu.png');
});

test('Plan on a wish opens the plan editor with the wish linked', async ({
  page,
}, testInfo) => {
  await openWish(page);
  await openItemMenu(page);
  await itemMenuRow(page, m5s3.wish.planAction).click();
  await expect(page).toHaveURL('/plan/plans/new');
  await expect(page.getByRole('button', { name: WISH.title })).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        (title) =>
          [...document.querySelectorAll('input, textarea')].some(
            (field) => (field as HTMLInputElement).value === title,
          ),
        WISH.title,
      ),
    )
    .toBe(true);
  await captureScreenshot(page, testInfo, 'moment-editor-entry-wish-plan.png');
  // At most five places; every label stays on one line on Compact.
  const tools = page.locator('.composer-tool-row button.composer-tool');
  await expect(tools).toHaveCount(5);
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const lines = await page
      .locator('.composer-tool-row button.composer-tool > span')
      .evaluateAll((labels) =>
        labels.map((label) => label.getClientRects().length),
      );
    expect(lines.every((count) => count === 1)).toBe(true);
    await captureScreenshot(
      page,
      testInfo,
      `moment-editor-plan-tools-${width}.png`,
    );
  }
  // The rarer tools wait behind "Add more".
  await page.getByRole('button', { name: composer.more }).click();
  const more = page.getByRole('dialog', { name: composer.more });
  await expect(more.locator('button.composer-tool')).toHaveCount(2);
  await captureScreenshot(page, testInfo, 'moment-editor-plan-more.png');
});

test('We did it opens the editor with the wish linked and marks it after saving', async ({
  page,
}, testInfo) => {
  const completed = await openWish(page);
  await openItemMenu(page);
  await itemMenuRow(page, m5s3.wish.experiencedAction).click();
  await expect(page).toHaveURL(NEW);
  // Opening the editor changes nothing yet.
  expect(completed).toHaveLength(0);
  await expect(page.getByRole('button', { name: WISH.title })).toBeVisible();
  await captureScreenshot(
    page,
    testInfo,
    'moment-editor-entry-wish-moment.png',
  );
  await page.getByLabel(momentEditor.bodyLabel).fill('It was just right.');
  await save(page).click();
  await expect(page).toHaveURL(/\/story\/memories\/mem-canal$/);
  expect(completed).toEqual(['POST']);
});

// Editing: ⋮ → Edit opens the same editor with the kind fixed.
type Written = { method: string; path: string; body: Record<string, unknown> };
async function openSaved(
  page: Page,
  path: string,
  options: { scheme?: 'light' | 'dark'; width?: number } = {},
) {
  await open(page, '/story?tab=timeline', options);
  const written: Written[] = [];
  const fixtures: Record<string, Record<string, unknown>> = {
    'memories/mem-canal': {
      id: 'mem-canal',
      title: 'Breakfast by the canal',
      body: 'A wonderful morning by the water.',
      happenedOn: '2026-05-12',
      attachments: [],
      placeIds: [],
      personIds: [],
      tags: ['Morning'],
    },
    'heart-moments/hm-love': {
      id: 'hm-love',
      title: 'You waited',
      text: 'Thinking of you',
      emotion: 'LOVED',
      visibility: 'PRIVATE',
      happenedOn: '2026-01-20',
      attachments: [],
      tags: [],
    },
    'milestones/ms-2years': {
      id: 'ms-2years',
      title: 'Two years together',
      body: 'Celebrating our anniversary.',
      happenedOn: '2026-02-14',
      attachments: [],
      placeIds: [],
      personIds: [],
      tags: [],
    },
  };
  const base = {
    spaceId: SPACE_ID,
    author: { id: '11111111-1111-4111-8111-111111111111', displayName: 'Lea' },
    authorId: '11111111-1111-4111-8111-111111111111',
    capabilities: { canEdit: true, canDelete: true, canComment: true },
    createdAt: '2026-01-20T19:00:00Z',
    updatedAt: '2026-01-20T19:00:00Z',
    version: 1,
  };
  for (const [resource, value] of Object.entries(fixtures)) {
    let current = { ...base, ...value };
    await page.route(`**${ROOT}/${resource}`, async (route) => {
      const method = route.request().method();
      if (method === 'GET') return route.fulfill({ json: current });
      if (method !== 'PATCH') return route.fallback();
      const body = route.request().postDataJSON() as Record<string, unknown>;
      written.push({ method, path: resource, body });
      current = { ...current, ...body, version: current.version + 1 };
      return route.fulfill({ json: current });
    });
    await page.route(`**${ROOT}/${resource}/visibility`, async (route) => {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      written.push({ method: 'PATCH', path: `${resource}/visibility`, body });
      current = { ...current, ...body, version: current.version + 1 };
      return route.fulfill({ json: current });
    });
  }
  // A saved moment without places.
  await page.route('**/moments/*/*/places**', (route) =>
    route.fulfill({ json: { items: [], nextCursor: null, hasMore: false } }),
  );
  await page.goto(path);
  await openItemMenu(page);
  await itemMenuRow(page, de.common.edit).click();
  await expect(
    page.getByRole('heading', { name: momentEditor.editHeading, exact: true }),
  ).toBeVisible({ timeout: 15_000 });
  return written;
}

test('⋮ → Edit opens a memory in the moment editor and saves it', async ({
  page,
}, testInfo) => {
  const written = await openSaved(page, '/story/memories/mem-canal');
  await expect(page).toHaveURL(/\/story\/memories\/mem-canal\/edit$/);
  // The kind stays a memory: no feeling or milestone to choose.
  await expect(chip(page, feeling.LOVED)).toHaveCount(0);
  await expect(chip(page, momentEditor.milestone)).toHaveCount(0);
  await captureScreenshot(page, testInfo, 'moment-editor-edit-memory.png');
  await page.getByLabel(de.memory.titleLabelOptional).fill('Fog on the canal');
  await save(page).click();
  await expect(page).toHaveURL(/\/story\/memories\/mem-canal$/);
  expect(written).toHaveLength(1);
  expect(written[0].body).toMatchObject({
    title: 'Fog on the canal',
    body: 'A wonderful morning by the water.',
    tags: ['Morning'],
  });
});

test('editing a private feeling may change the feeling but asks before sharing', async ({
  page,
}, testInfo) => {
  const written = await openSaved(page, '/story/heart-moments/hm-love', {
    scheme: 'dark',
  });
  await expect(chip(page, feeling.LOVED)).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // A saved feeling keeps its kind: it is neither removed nor a milestone.
  await chip(page, feeling.LOVED).click();
  await expect(chip(page, feeling.LOVED)).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(chip(page, momentEditor.milestone)).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: people.with.tool }),
  ).toHaveCount(0);
  await chip(page, feeling.GRATEFUL).click();
  await captureScreenshot(
    page,
    testInfo,
    'moment-editor-edit-feeling-dark.png',
  );
  await page
    .getByRole('button', {
      name: `${storyProducts.heartMomentProduct.visibilityLabel}: ${storyProducts.heartMomentProduct.visibilityPrivate}`,
    })
    .click();
  await page
    .getByRole('radio', {
      name: storyProducts.heartMomentProduct.visibilityShared,
    })
    .click();
  const ask = page.getByRole('alertdialog');
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: de.common.cancel }).click();
  await save(page).click();
  await expect(page).toHaveURL(/\/story\/heart-moments\/hm-love$/);
  expect(written.map((item) => item.path)).toEqual(['heart-moments/hm-love']);
  expect(written[0].body).toMatchObject({
    title: 'You waited',
    text: 'Thinking of you',
    emotion: 'GRATEFUL',
  });
  expect(written[0].body.personIds).toBeUndefined();
});

test('editing a milestone keeps it a milestone and saves its period', async ({
  page,
}, testInfo) => {
  const written = await openSaved(page, '/story/milestones/ms-2years');
  await expect(page.locator('.milestone-create-page')).toHaveCount(1);
  await expect(chip(page, feeling.LOVED)).toHaveCount(0);
  await captureScreenshot(page, testInfo, 'moment-editor-edit-milestone.png');
  await page.getByLabel(momentEditor.bodyLabel).fill('Two years, one home.');
  await save(page).click();
  await expect(page).toHaveURL(/\/story\/milestones\/ms-2years$/);
  expect(written[0].body).toMatchObject({
    title: 'Two years together',
    body: 'Two years, one home.',
  });
});

for (const width of [360, 1280])
  test(`the edit view of a feeling fits at ${width}`, async ({
    page,
  }, testInfo) => {
    await openSaved(page, '/story/heart-moments/hm-love', { width });
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(axe.violations).toEqual([]);
    await captureScreenshot(
      page,
      testInfo,
      `moment-editor-edit-feeling-${width}.png`,
    );
  });
