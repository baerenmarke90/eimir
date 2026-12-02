import fs from 'node:fs';
import path from 'node:path';
import { expect, type Page, type TestInfo, test } from '@playwright/test';
import memoryConcealment from '../../src/i18n/locales/memoryConcealment';
import AxeBuilder from '../support/axe';
import {
  getTimelineItems,
  installMocks,
  SPACE_ID,
  signIn,
} from '../support/storyTimelineFixture';

/*
 * #2483: while a two-phone "Was war zuerst?" game is open, its Moments leave
 * Momente for both partners. The server leaves them out of the Timeline and
 * reports only how many are in play; opening one (a direct link or an older
 * notice) is refused with MEMORY_HIDDEN_DURING_GAME and shows a warm state
 * that names the game, never the Moment, and leads to it.
 */
const HIDDEN_MEMORY_ID = '60000000-0000-4000-8000-000000000001';
const HIDDEN_COUNT = 3;

async function installConcealment(page: Page): Promise<void> {
  // Registered after the shared mocks, so these handlers answer first.
  await page.route(`**/api/v1/spaces/${SPACE_ID}/timeline*`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        items: getTimelineItems(),
        hasMore: false,
        nextCursor: null,
        hiddenDuringGame: HIDDEN_COUNT,
      }),
    }),
  );
  await page.route(
    `**/api/v1/spaces/${SPACE_ID}/memories/${HIDDEN_MEMORY_ID}`,
    (route) =>
      route.fulfill({
        status: 409,
        contentType: 'application/problem+json',
        body: JSON.stringify({
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          detail:
            'This Memory is part of an open game and returns when the game is revealed.',
          code: 'MEMORY_HIDDEN_DURING_GAME',
        }),
      }),
  );
}

async function evidence(
  page: Page,
  testInfo: TestInfo,
  name: string,
  fullPage = true,
) {
  const output = testInfo.outputPath(name);
  await page.screenshot({ path: output, fullPage });
  if (process.env.VISUAL_EVIDENCE_DIR) {
    fs.mkdirSync(process.env.VISUAL_EVIDENCE_DIR, { recursive: true });
    fs.copyFileSync(output, path.join(process.env.VISUAL_EVIDENCE_DIR, name));
  }
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const dimensions = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(
    dimensions.clientWidth + 1,
  );
}

test.describe('Unsere Momente concealment (#2483)', () => {
  test('a Moment in an open game stays hidden and leads to the game', async ({
    page,
  }, testInfo) => {
    await installMocks(page);
    await installConcealment(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page);

    // The Timeline names only how many Moments are in play, and links to it.
    const note = page.getByRole('link', {
      name: memoryConcealment.timelineNote_other.replace(
        '{{count}}',
        String(HIDDEN_COUNT),
      ),
    });
    await expect(note).toBeVisible();
    await expect(note).toHaveAttribute('href', '/games/our-moments');
    await expectNoHorizontalOverflow(page);

    // A direct link opens the warm state instead of the Moment.
    await page.goto(`/story/memories/${HIDDEN_MEMORY_ID}`);
    const heading = page.getByRole('heading', {
      name: memoryConcealment.detailTitle,
    });
    await expect(heading).toBeVisible();
    await expect(page.getByText(memoryConcealment.detailBody)).toBeVisible();
    const toGame = page.getByRole('link', { name: memoryConcealment.toGame });
    await expect(toGame).toHaveAttribute('href', '/games/our-moments');

    const axe = await new AxeBuilder({ page }).analyze();
    expect(axe.violations).toEqual([]);

    for (const width of [360, 390, 430]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(heading).toBeVisible();
      await expectNoHorizontalOverflow(page);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await expect(heading).toBeVisible();
      await evidence(page, testInfo, `concealed-moment-390-${scheme}.png`);
    }

    await page.goto('/story?tab=timeline');
    await expect(note).toBeVisible();
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await evidence(page, testInfo, `timeline-note-390-${scheme}.png`, false);
    }

    // Expanded keeps the same single column; nothing becomes a desktop layout.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await expect(note).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await evidence(page, testInfo, 'timeline-note-1280-light.png', false);
    await page.goto(`/story/memories/${HIDDEN_MEMORY_ID}`);
    await expect(heading).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await evidence(page, testInfo, 'concealed-moment-1280-light.png', false);
  });
});
