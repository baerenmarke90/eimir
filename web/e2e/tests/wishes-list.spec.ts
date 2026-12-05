import { readFileSync } from 'node:fs';
import { expect, type Page, type TestInfo, test } from '@playwright/test';
import de from '../../src/i18n/locales/de';
import m5s3 from '../../src/i18n/locales/m5s3';
import wishConcealment from '../../src/i18n/locales/wishConcealment';
import wishFacts from '../../src/i18n/locales/wishFacts';
import wishJourney from '../../src/i18n/locales/wishJourney';
import wishSelection from '../../src/i18n/locales/wishSelection';
import AxeBuilder from '../support/axe';
import {
  captureScreenshot,
  installMocks,
  ME,
  PARTNER,
  SPACE_ID,
  signIn,
} from '../support/storyTimelineFixture';

/** The wishes as one calm list: what, from whom and when; tags, dates, years. */

const copy = m5s3.overview;
const base = `/api/v1/spaces/${SPACE_ID}`;
const PHOTO = readFileSync(
  new URL('../fixtures/plan-cover-fit/landscape.png', import.meta.url),
);
const NOW = '2026-11-30T10:00:00Z';

type Overrides = Record<string, unknown>;

function wish(
  id: string,
  title: string,
  who: typeof ME,
  createdAt: string,
  over: Overrides = {},
) {
  return {
    id,
    title,
    capabilities: { canComment: false, canDelete: true, canEdit: true },
    createdAt,
    updatedAt: createdAt,
    createdBy: who.id,
    creator: who,
    spaceId: SPACE_ID,
    status: 'OPEN',
    version: 1,
    tags: [] as string[],
    followedFromWishId: null,
    seriesId: id,
    seriesPosition: 1,
    plan: null,
    hasMemory: false,
    memoryPhoto: null,
    ...over,
  };
}

const plan = (id: string, over: Overrides = {}) => ({
  id: `plan-${id}`,
  status: 'PLANNED',
  plannedOn: null,
  plannedUntil: null,
  plannedStart: null,
  experiencedOn: null,
  ...over,
});

const OPEN = [
  wish('stars', 'Stargazing in the garden', PARTNER, '2026-11-28T09:00:00Z', {
    tags: ['Home'],
  }),
  wish('train', 'Take the night train to the sea', ME, '2026-11-09T09:00:00Z', {
    tags: ['Travel'],
  }),
  wish('lake', 'Breakfast by the lake', PARTNER, '2026-10-09T09:00:00Z', {
    tags: ['Outdoors', 'Food'],
  }),
  wish('pottery', 'Try a pottery class', ME, '2026-09-09T09:00:00Z', {
    tags: ['Learning something new'],
  }),
  wish('lights', 'See the northern lights', PARTNER, '2025-08-09T09:00:00Z', {
    tags: ['Travel'],
    seriesPosition: 2,
  }),
  wish('pasta', 'Make pasta by hand', ME, '2025-06-09T09:00:00Z', {
    tags: ['Home', 'Food'],
  }),
];

const planned = (id: string, title: string, over: Overrides) =>
  wish(id, title, ME, '2026-10-01T09:00:00Z', {
    status: 'PLANNED',
    plan: plan(id, over),
  });
const PLANNED = [
  planned('course', 'Cooking class for two', { status: 'IDEA' }),
  planned('hills', 'A weekend in the hills', {
    plannedOn: '2026-12-18',
    plannedUntil: '2026-12-20',
  }),
  planned('concert', 'Concert in the park', {
    plannedStart: '2026-12-05T18:30:00Z',
  }),
];

const done = (
  id: string,
  title: string,
  experiencedOn: string,
  over: Overrides = {},
) =>
  wish(id, title, ME, '2025-01-01T09:00:00Z', {
    status: 'COMPLETED',
    plan: plan(id, { status: 'COMPLETED', experiencedOn }),
    ...over,
  });
const COMPLETED = [
  done('harbour', 'Ice cream at the harbour', '2026-10-12', {
    hasMemory: true,
    memoryPhoto: {
      momentId: 'mem-harbour',
      attachmentId: 'photo-1',
      hasThumbnail: false,
    },
  }),
  done('tower', 'Sunrise on the tower', '2026-09-03'),
  done('dance-1', 'Dancing', '2025-06-04', {
    hasMemory: true,
    seriesId: 'dance',
  }),
  done('dance-2', 'Dancing', '2025-11-04', {
    hasMemory: true,
    seriesId: 'dance',
    seriesPosition: 2,
  }),
];

const HIDDEN = {
  ...wish('hidden', '', PARTNER, '2026-11-29T09:00:00Z'),
  hiddenDuringGame: true,
};

async function open(
  page: Page,
  {
    items = OPEN as unknown[],
    hash = '#wishes',
  }: { items?: unknown[]; hash?: string } = {},
) {
  const photoReads: string[] = [];
  await page.clock.setFixedTime(new Date(NOW));
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await installMocks(page);
  await page.route(
    /\/attachments\/photo-1\/(content|thumbnail|original)/,
    (route) => route.fulfill({ contentType: 'image/png', body: PHOTO }),
  );
  await page.route(
    /\/attachments\/photo-1\/(read-access|thumbnail-access)/,
    (route) => {
      photoReads.push(route.request().postData() ?? '');
      return route.fallback();
    },
  );
  await page.route(`**${base}/wishes?**`, (route) => {
    const status = new URL(route.request().url()).searchParams.get('status');
    const page_ =
      status === 'PLANNED'
        ? PLANNED
        : status === 'COMPLETED'
          ? COMPLETED
          : items;
    return route.fulfill({
      json: { items: page_, nextCursor: null, hasMore: false },
    });
  });
  await page.route(`**${base}/wishes/*`, (route) => {
    const id = new URL(route.request().url()).pathname.split('/').at(-1);
    const found = [...OPEN, ...PLANNED, ...COMPLETED].find(
      (item) => item.id === id,
    );
    return found
      ? route.fulfill({ json: found, headers: { ETag: '"1"' } })
      : route.fallback();
  });
  await signIn(page);
  await page.goto(`/plan${hash}`);
  await expect(page.locator('.planen-panel:visible')).toBeVisible();
  return photoReads;
}

const titles = (page: Page) =>
  page.locator('.planen-wish-link .planen-wish-copy > strong');
const lines = (page: Page) =>
  page.locator('.planen-wish-link .planen-wish-copy > small');
const tagRow = (page: Page) =>
  page.getByRole('group', { name: copy.wishTags, exact: true });
const tag = (page: Page, name: string) =>
  tagRow(page).getByRole('button', { name, exact: true });
const entry = (page: Page) => page.locator('.wish-selection-entry');

async function sound(page: Page, width: number) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(width);
}

test('open wishes are one list: what, from whom and when', async ({ page }) => {
  await open(page);
  await expect(titles(page)).toHaveText(OPEN.map(({ title }) => title));
  await expect(page.locator('.planen-wish-list')).toHaveCount(1);
  await expect(lines(page).first()).toContainText(
    copy.wishFrom.replace('{{name}}', 'Alex'),
  );
  await expect(lines(page).nth(1)).toContainText(copy.wishFromYou);
  await expect(page.locator('.planen-wish-link .person-identity')).toHaveCount(
    0,
  );
  // One slim entry, entirely the target and lower than a wish.
  const box = await entry(page).boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);
  // The three scopes and both controls share one line on a small phone.
  await page.setViewportSize({ width: 360, height: 800 });
  const scopes = page.locator('.planen-panel-wishes .planen-status-scope');
  expect((await scopes.boundingBox())?.height).toBeLessThanOrEqual(50);
  await expect(entry(page)).toContainText(wishSelection.entryTitle);
  await expect(entry(page).getByRole('button')).toHaveCount(0);
});

test('tags, search and order narrow the list and come back after reading', async ({
  page,
}) => {
  await open(page);
  await tag(page, 'Travel').click();
  await expect(titles(page)).toHaveText([OPEN[1].title, OPEN[4].title]);
  await expect(entry(page)).toHaveCount(0);

  await page.getByRole('button', { name: wishFacts.filter.open }).click();
  await page
    .getByRole('dialog', { name: wishFacts.filter.title })
    .getByRole('button', { name: copy.wishSortTitle })
    .click();
  await page.getByRole('button', { name: de.common.done }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(titles(page)).toHaveText([OPEN[4].title, OPEN[1].title]);

  const read = page.getByRole('link', { name: /night train/ });
  await read.click();
  await expect(page).toHaveURL(/\/plan\/wishes\/train$/);
  await page.getByRole('button', { name: de.common.back, exact: true }).click();
  await expect(tag(page, 'Travel')).toHaveAttribute('aria-pressed', 'true');
  await expect(titles(page)).toHaveText([OPEN[4].title, OPEN[1].title]);
  await expect(read).toBeFocused();

  await page
    .getByRole('button', { name: copy.searchWishes, exact: true })
    .click();
  await page.getByRole('searchbox', { name: copy.searchWishes }).fill('pasta');
  await expect(
    page.getByRole('heading', { name: copy.wishNoMatch }),
  ).toBeVisible();
  await page.getByRole('button', { name: copy.wishShowAll }).click();
  await expect(titles(page)).toHaveCount(OPEN.length);
  await expect(tag(page, copy.wishTagsAll)).toBeFocused();
});

test('the filter and the order work from the keyboard', async ({ page }) => {
  await open(page);
  await tag(page, copy.wishTagsAll).focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(tagRow(page).locator('[aria-pressed="true"]')).toHaveCount(1);
  await expect(titles(page)).not.toHaveCount(OPEN.length);
  const menu = page.getByRole('button', { name: wishFacts.filter.open });
  await menu.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(menu).toBeFocused();
});

test('planned wishes lead with their date, undated ones last', async ({
  page,
}) => {
  await open(page, { hash: '#planned-wishes' });
  await expect(titles(page)).toHaveText([
    'Concert in the park',
    'A weekend in the hills',
    'Cooking class for two',
  ]);
  await expect(page.locator('.wish-date > b')).toHaveText(['5', '18', '?']);
  await expect(lines(page).last()).toHaveText(wishJourney.plannedUndated);
  await expect(tagRow(page)).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: wishFacts.filter.open }),
  ).toHaveCount(0);
});

test('completed wishes stand by year with the photo of their memory', async ({
  page,
}) => {
  await open(page, { hash: '#fulfilled-wishes' });
  await expect(page.locator('.planen-wish-year > h2')).toHaveText([
    '2026',
    '2025',
  ]);
  await expect(titles(page)).toHaveText([
    'Ice cream at the harbour',
    'Sunrise on the tower',
    'Dancing',
  ]);
  const pictures = page.locator('.wish-picture');
  await expect(pictures.nth(0).locator('img')).toBeVisible();
  await expect(pictures.nth(1).locator('img')).toHaveCount(0);
  await expect(pictures.nth(1).locator('svg')).toBeVisible();
  // Only the wish without a memory still offers to capture it.
  await expect(page.locator('.planen-wish-journey-link')).toHaveText([
    wishJourney.captureMoment,
  ]);
  await expect(page.locator('details.planen-wish-series')).toHaveCount(1);
});

test('a wish an open game hides stands apart and adds nothing', async ({
  page,
}) => {
  await open(page, { items: [HIDDEN, ...OPEN] });
  const row = page.locator('.wish-game-hidden-row');
  await expect(row).toHaveText(
    `${wishConcealment.rowTitle.replace('{{name}}', 'Alex')}${wishConcealment.rowHint}`,
  );
  await expect(titles(page)).toHaveText(OPEN.map(({ title }) => title));
  const last = await titles(page).last().boundingBox();
  expect((await row.boundingBox())?.y).toBeGreaterThan(last?.y ?? 0);
  await tag(page, 'Home').click();
  await expect(row).toHaveCount(0);
});

test('without tags there is no filter, without wishes an invitation', async ({
  page,
}) => {
  await open(page, { items: OPEN.map((item) => ({ ...item, tags: [] })) });
  await expect(titles(page)).toHaveCount(OPEN.length);
  await expect(tagRow(page)).toHaveCount(0);
});

test('an empty list invites and offers nothing to sort', async ({ page }) => {
  await open(page, { items: [] });
  await expect(
    page.getByRole('heading', { name: copy.wishesEmpty }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: wishFacts.filter.open }),
  ).toHaveCount(0);
});

async function shoot(page: Page, info: TestInfo, name: string) {
  // The floating navigation would cover rows of a full-page picture.
  await page.evaluate(() => window.scrollTo(0, 0));
  await captureScreenshot(page, info, `wishes-${name}.png`, {
    fullPage: true,
  });
}

for (const view of [
  { name: 'open', hash: '#wishes', items: OPEN as unknown[] },
  { name: 'game', hash: '#wishes', items: [HIDDEN, ...OPEN] as unknown[] },
  { name: 'planned', hash: '#planned-wishes', items: OPEN as unknown[] },
  { name: 'completed', hash: '#fulfilled-wishes', items: OPEN as unknown[] },
]) {
  test(`reflow and accessibility: ${view.name}`, async ({ page }, info) => {
    test.setTimeout(90_000);
    await open(page, view);
    await expect(titles(page).first()).toBeVisible();
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      for (const width of [360, 390, 430, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        await sound(page, width);
        await shoot(page, info, `${view.name}-${width}-${colorScheme}`);
      }
      await page.setViewportSize({ width: 390, height: 844 });
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    }
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 360, height: 800 });
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    await sound(page, 360);
    await shoot(page, info, `${view.name}-360-large`);
  });
}

test('in English the line under a wish reads naturally', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const name = 'eimir-session-v1';
    const session = JSON.parse(sessionStorage.getItem(name) ?? '{}');
    session.account.languagePreference = 'en';
    sessionStorage.setItem(name, JSON.stringify(session));
  });
  await page.reload();
  await expect(lines(page)).toHaveText([
    'From Alex · 2 days ago',
    'From you · 3 weeks ago',
    'From Alex · in October',
    'From you · in September',
    'From Alex · in August 2025',
    'From you · in June 2025',
  ]);
});
