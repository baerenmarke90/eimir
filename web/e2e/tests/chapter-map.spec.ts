import { expect, type Page, test } from '@playwright/test';
import mapCopy from '../../src/i18n/locales/memoryMap';
import de from '../../src/i18n/locales/de';
import AxeBuilder from '../support/axe';
import {
  EVERYDAY,
  installChapterMap,
  JOURNEY,
  LIGHTHOUSE,
} from '../support/chapterMap';
import { MAP_TILE_ORIGIN, mockMapTiles } from '../support/mapTiles';
import { captureScreenshot, signIn } from '../support/storyTimelineFixture';

const preview = (page: Page) => page.locator('.chapter-map-preview');
const openLarge = (page: Page) =>
  page
    .getByRole('link', { name: /\D6 / })
    .and(page.locator('.chapter-map-preview-link'));
const cards = (page: Page) => page.locator('.chapter-map-rail > li');
const pins = (page: Page) =>
  page.locator('.memory-map-marker[data-chapter-tone]');
const station = (position: number, count: number) =>
  mapCopy.station
    .replace('{{position}}', String(position))
    .replace('{{count}}', String(count));
const tool = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });

/** Records every request to the tile provider. */
async function watchTiles(page: Page, fail = false) {
  const tiles = await mockMapTiles(page, { fail });
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.url().startsWith(MAP_TILE_ORIGIN)) requests.push(request.url());
  });
  return { tiles, requests };
}

async function settled(page: Page) {
  await expect(
    page.locator('.memory-map-surface .place-map-canvas'),
  ).toHaveAttribute('data-map-moving', 'false');
}

async function expectNoOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
}

test('a chapter shows its small map without the tile provider and leads to its stations and back', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { requests } = await watchTiles(page);
  await installChapterMap(page);
  await signIn(page);
  await page.goto(`/plan/chapters/${JOURNEY.id}`);
  await expect(preview(page)).toBeVisible();
  await expect(preview(page).locator('.chapter-map-pin')).toHaveCount(6);
  await expect(preview(page).locator('.chapter-arcs-dots')).toHaveCount(1);
  // Several moments at one place are one pin with a number.
  await expect(preview(page).locator('.chapter-map-pin-count')).toHaveText([
    '2',
  ]);
  await expect(preview(page).locator('img')).toHaveCount(4);
  await captureScreenshot(page, testInfo, 'chapter-map-preview-390.png', {
    animations: 'disabled',
  });
  expect(requests).toEqual([]);

  await openLarge(page).click();
  await expect(page).toHaveURL(
    new RegExp(`/story/map\\?chapter=${JOURNEY.id}$`),
  );
  await expect(
    page.getByRole('heading', { level: 1, name: JOURNEY.title }),
  ).toBeVisible();
  await expect(cards(page)).toHaveCount(6);
  await expect(cards(page).first()).toContainText(station(1, 6));
  await expect(cards(page).first()).toContainText('Here we go');
  await expect(cards(page).first()).toContainText('Ferry pier');
  await expect(pins(page)).toHaveCount(6);
  await expect(page.locator('.memory-map-marker.is-dimmed')).toHaveCount(3);
  await expect(page.locator('.chapter-arcs-dots')).toHaveCount(1);
  expect(requests.length).toBeGreaterThan(0);

  await captureScreenshot(page, testInfo, 'chapter-map-large-390.png', {
    animations: 'disabled',
  });

  // A pin brings its card, the camera follows.
  await pins(page)
    .and(page.getByLabel(/Lighthouse in the wind/))
    .click();
  await settled(page);
  await expect(cards(page).nth(3).locator('[aria-current="step"]')).toHaveCount(
    1,
  );
  await expect(page.locator('.memory-map-marker.is-selected')).toHaveCount(1);
  await expect(page).toHaveURL(
    new RegExp(`station=${encodeURIComponent(LIGHTHOUSE)}`),
  );

  await captureScreenshot(page, testInfo, 'chapter-map-station-390.png');
  // Several moments: a short list, then the moment, then back to the station.
  await cards(page).nth(3).getByRole('button').click();
  const list = page.getByRole('dialog', { name: 'North point' });
  await expect(list.getByRole('link')).toHaveCount(2);
  await list.getByRole('link', { name: /Up all the steps/ }).click();
  await expect(page).toHaveURL(new RegExp(`/story/memories/${JOURNEY.id}-4`));
  await page.goBack();
  await expect(page).toHaveURL(
    new RegExp(`station=${encodeURIComponent(LIGHTHOUSE)}`),
  );
  await expect(cards(page).nth(3).locator('[aria-current="step"]')).toHaveCount(
    1,
  );

  // A swipe selects the next station.
  await cards(page).nth(2).scrollIntoViewIfNeeded();
  await page.locator('.chapter-map-rail').evaluate((rail) =>
    rail.scrollTo({
      left:
        rail.children[1].getBoundingClientRect().left -
        rail.getBoundingClientRect().left +
        rail.scrollLeft -
        (rail.clientWidth - rail.children[1].clientWidth) / 2,
    }),
  );
  await expect(cards(page).nth(1).locator('[aria-current="step"]')).toHaveCount(
    1,
  );
  // Show all frames the whole chapter again.
  await tool(page, mapCopy.showAll).click();
  await settled(page);
  await expect(page).not.toHaveURL(/station=/);
  await expect(page.locator('.memory-map-marker.is-selected')).toHaveCount(0);
  // The head steps aside for the map and is back on the next page.
  await expect(page.locator('.product-topbar')).not.toBeVisible();

  // The way back leads to the chapter; now its small map shows the map.
  await page
    .locator('.chapter-map-bar')
    .getByRole('button', { name: de.common.back })
    .click();
  await expect(page).toHaveURL(new RegExp(`/plan/chapters/${JOURNEY.id}$`));
  await expect(preview(page)).toHaveAttribute('data-map', 'shown');
  await expect(page.locator(':root[data-chapter-map]')).toHaveCount(0);
  await expect(preview(page).locator('.memory-map-marker')).toHaveCount(6);
  await expect(preview(page).locator('.maplibregl-ctrl-attrib')).toBeVisible();
  await expect(preview(page).getByRole('button')).toHaveCount(0);
  // The connections draw in once; a return finds them drawn.
  await expect(preview(page).locator('.is-entering')).toHaveCount(0);
});

test('the filter chooses a chapter, places without a journey show only pins and the choice is remembered', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await watchTiles(page);
  await installChapterMap(page);
  await signIn(page);
  await page.goto('/story/map');
  await tool(page, mapCopy.filter).click();
  const filter = page.getByRole('dialog', { name: mapCopy.filter });
  await expect(
    filter.getByRole('radio', { name: mapCopy.allMoments }),
  ).toBeChecked();
  await captureScreenshot(page, testInfo, 'chapter-map-filter-360.png');
  await filter.getByText(EVERYDAY.title).click();
  await expect(page).toHaveURL(new RegExp(`chapter=${EVERYDAY.id}`));
  await expect(cards(page)).toHaveCount(3);
  await expect(cards(page).first()).toContainText(
    mapCopy.chapterPlace.replace('{{position}}', '1').replace('{{count}}', '3'),
  );
  await expect(cards(page).first()).toContainText('Corner café');
  await expect(page.locator('.chapter-arcs')).toHaveCount(0);
  const connections = tool(page, mapCopy.connections);
  await expect(connections).toHaveAttribute('aria-pressed', 'false');
  await captureScreenshot(page, testInfo, 'chapter-map-places-360.png');
  await connections.click();
  await expect(connections).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.chapter-arcs-dots')).toHaveCount(1);
  await page.reload();
  await expect(tool(page, mapCopy.connections)).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // Back from a chapter that was chosen here leads to all moments.
  await page
    .locator('.chapter-map-bar')
    .getByRole('button', { name: de.common.back })
    .click();
  await expect(page).toHaveURL(/\/story\/map$/);
  await expect(page.locator('.memory-map-marker.is-dimmed')).toHaveCount(0);
  await expect(page.getByRole('tablist')).toBeVisible();
});

test('choosing a chapter in full screen ends full screen and shows its stations', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await watchTiles(page);
  await installChapterMap(page);
  await signIn(page);
  await page.goto('/story/map');
  await tool(page, mapCopy.fullscreen).click();
  const fullscreen = page.locator('.memory-map-fullscreen');
  await expect(fullscreen).toBeVisible();
  await fullscreen.getByRole('button', { name: mapCopy.filter }).click();
  await page
    .getByRole('dialog', { name: mapCopy.filter })
    .getByText(JOURNEY.title)
    .click();
  await expect(page).toHaveURL(new RegExp(`chapter=${JOURNEY.id}`));
  await expect(fullscreen).not.toBeVisible();
  await expect(cards(page)).toHaveCount(6);
});

test('without Pro a chapter has no map, no frame and no hint', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { requests } = await watchTiles(page);
  await installChapterMap(page, { pro: false });
  await signIn(page);
  await page.goto(`/plan/chapters/${JOURNEY.id}`);
  await expect(
    page.getByRole('heading', { name: JOURNEY.title }),
  ).toBeVisible();
  await expect(page.getByText(JOURNEY.description)).toBeVisible();
  await expect(preview(page)).toHaveCount(0);
  await page.goto(`/story/map?chapter=${JOURNEY.id}`);
  await expect(page.getByText(mapCopy.proTitle)).toBeVisible();
  await expect(cards(page)).toHaveCount(0);
  expect(requests).toEqual([]);
});

test('deep links open at the station and unknown chapters lead to all moments', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await watchTiles(page);
  await installChapterMap(page);
  await signIn(page);
  await page.goto(
    `/story/map?chapter=${JOURNEY.id}&station=${encodeURIComponent(LIGHTHOUSE)}`,
  );
  await expect(cards(page).nth(3).locator('[aria-current="step"]')).toHaveCount(
    1,
  );
  await expect(cards(page).nth(3)).toBeInViewport();
  await page.goto('/story/map?chapter=unknown');
  await expect(page.getByText(mapCopy.chapterEmptyTitle)).toBeVisible();
  await page
    .locator('.chapter-map-notice')
    .getByRole('button', { name: mapCopy.allMoments })
    .click();
  await expect(page).toHaveURL(/\/story\/map$/);
});

test('reduced motion, keyboard and failed tiles keep every station usable', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 430, height: 932 });
  await watchTiles(page, true);
  await installChapterMap(page);
  await signIn(page);
  await page.goto(`/plan/chapters/${JOURNEY.id}`);
  await expect(preview(page)).toBeVisible();
  await expect(page.locator('.chapter-arcs-reveal')).toHaveCount(0);
  await openLarge(page).focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('status').filter({ hasText: /./ }),
  ).not.toHaveCount(0);
  await expect(page.locator('.chapter-arcs.is-entering')).toHaveCount(0);
  await cards(page).first().getByRole('link').focus();
  await page.keyboard.press('Tab');
  await expect(cards(page).nth(1).locator('[aria-current="step"]')).toHaveCount(
    1,
  );
  await expect(
    page.locator('.chapter-map-steps').getByRole('status'),
  ).toHaveText(station(2, 6));
  const next = tool(page, mapCopy.nextStation);
  await next.focus();
  await page.keyboard.press('Enter');
  await expect(cards(page).nth(2).locator('[aria-current="step"]')).toHaveCount(
    1,
  );
  await cards(page).nth(2).getByRole('link').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/story/memories/${JOURNEY.id}-2`));
});

for (const { width, height, dark, large } of [
  { width: 360, height: 780, dark: true, large: false },
  { width: 390, height: 844, dark: false, large: true },
  { width: 1280, height: 900, dark: true, large: false },
]) {
  test(`stays readable at ${width}${dark ? ' dark' : ''}${large ? ' with large text' : ''}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height });
    await watchTiles(page);
    await installChapterMap(page);
    await signIn(page);
    if (dark) await page.emulateMedia({ colorScheme: 'dark' });
    if (large)
      await page.addInitScript(() =>
        document.addEventListener('DOMContentLoaded', () => {
          document.documentElement.style.fontSize = '200%';
        }),
      );
    const name = `${width}-${dark ? 'dark' : 'light'}${large ? '-large' : ''}`;
    await page.goto(`/plan/chapters/${JOURNEY.id}`);
    await expect(preview(page)).toBeVisible();
    await expectNoOverflow(page);
    await preview(page).scrollIntoViewIfNeeded();
    await expect(preview(page).locator('img')).toHaveCount(4);
    await captureScreenshot(page, testInfo, `chapter-map-chapter-${name}.png`, {
      animations: 'disabled',
    });
    expect(
      (await new AxeBuilder({ page }).include('.chapter-map-preview').analyze())
        .violations,
    ).toEqual([]);
    await page.goto(`/story/map?chapter=${JOURNEY.id}`);
    await expect(cards(page)).toHaveCount(6);
    await expectNoOverflow(page);
    // Title, tools and cards never cover one another.
    const boxes = await page.evaluate(() =>
      ['.chapter-map-bar', '.memory-map-tools', '.chapter-map-rail'].map(
        (selector) => {
          const { left, top, right, bottom } = (
            document.querySelector(selector) as Element
          ).getBoundingClientRect();
          return { left, top, right, bottom };
        },
      ),
    );
    expect(boxes[0].right).toBeLessThanOrEqual(boxes[1].left + 1);
    expect(boxes[0].bottom).toBeLessThanOrEqual(boxes[2].top + 1);
    expect(boxes[1].bottom).toBeLessThanOrEqual(boxes[2].top + 1);
    expect(boxes[2].bottom).toBeLessThanOrEqual(height + 1);
    for (const control of await page
      .locator(
        '.chapter-map-bar button, .memory-map-tools button, .chapter-map-card',
      )
      .all()) {
      const box = await control.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    }
    await settled(page);
    await captureScreenshot(page, testInfo, `chapter-map-large-${name}.png`);
    expect(
      (
        await new AxeBuilder({ page })
          .include('.memory-map-page')
          .exclude('.maplibregl-canvas')
          .analyze()
      ).violations,
    ).toEqual([]);
  });
}

test('panning the map never redraws the connections', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await watchTiles(page);
  await installChapterMap(page);
  await signIn(page);
  await page.goto(`/story/map?chapter=${JOURNEY.id}`);
  const dots = page.locator('.memory-map-surface .chapter-arcs-dots');
  await expect(dots).toHaveCount(1);
  await settled(page);
  await page.evaluate(() => {
    const path = document.querySelector(
      '.memory-map-surface .chapter-arcs-dots',
    );
    const counter = window as unknown as { redraws: number };
    counter.redraws = 0;
    new MutationObserver(() => {
      counter.redraws++;
    }).observe(path as Element, { attributeFilter: ['d'] });
  });
  const before = await page
    .locator('.memory-map-surface .chapter-arcs')
    .evaluate((element) => element.style.translate);
  await page.mouse.move(195, 400);
  await page.mouse.down();
  await page.mouse.move(255, 440, { steps: 20 });
  await page.mouse.up();
  await expect
    .poll(() =>
      page
        .locator('.memory-map-surface .chapter-arcs')
        .evaluate((element) => element.style.translate),
    )
    .not.toBe(before);
  expect(
    await page.evaluate(
      () => (window as unknown as { redraws: number }).redraws,
    ),
  ).toBe(0);
});
