import fs from 'node:fs';
import path from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { MEADOW_CAPACITY } from '../../src/garden-world/layout';
import {
  ACCOUNT_ID,
  capture,
  copy,
  expectReflow,
  fill,
  gardenView,
  installMocks,
  openGarden,
  PARTNER_ID,
} from '../support/gardenFixture';

/*
 * The garden's meadow (Product Owner report 2026-12-04): everything stands on
 * the painted island, the meadow shows only as many plants as it has room
 * for so each stays recognisable, and a visitor's name hangs above the
 * visitor and follows it instead of floating where it was tapped.
 */

const growth = copy.growth;
const ambience = copy.ambience;

const ALL_UNLOCKS = [
  'PATH',
  'POND',
  'SUNFLOWER',
  'TULIP',
  'WATER_LILY',
  'BENCH',
  'TREE',
  'MORE_ROOM',
  'STRAWBERRY',
  'BIRDHOUSE',
  'ROSE_ARCH',
  'SWING',
  'STREAM',
  'EVEN_MORE_ROOM',
];

const SPECIES = [
  'POPPY',
  'BELLFLOWER',
  'STARFLOWER',
  'SUNFLOWER',
  'TULIP',
  'STRAWBERRY',
  'MOONFLOWER',
];

/** More plants than the meadow holds: the newest ones are shown. */
const PLANTED = MEADOW_CAPACITY + 15;

function meadow(overrides: Record<string, unknown> = {}) {
  return gardenView({
    localDate: '2026-12-04',
    plants: Array.from({ length: PLANTED }, (_, index) => ({
      id: `cccccccc-cccc-4ccc-8ccc-${String(index).padStart(12, '0')}`,
      species: SPECIES[(index * 3) % SPECIES.length],
      words: null,
      senderId: index % 2 ? ACCOUNT_ID : PARTNER_ID,
      sentOn: '2026-11-01',
      stage: [3, 2, 3, 1, 3, 3][index % 6],
      slot: index,
      inPond: false,
    })),
    incoming: null,
    sentToday: null,
    // Both sent today: the two of them sit on the bench.
    sharedToday: true,
    sharedDays: 60,
    form: 'PARADISE',
    unlocks: ALL_UNLOCKS,
    news: [],
    discovered: SPECIES,
    visitorNames: [{ animal: 'RABBIT', name: 'Frieda' }],
    gaveBouquetToday: false,
    ...overrides,
  });
}

const scenarios = [
  { width: 360, theme: 'light', reduce: false },
  { width: 390, theme: 'light', reduce: false },
  { width: 390, theme: 'dark', reduce: false },
  { width: 430, theme: 'dark', reduce: false },
  { width: 390, theme: 'dark', reduce: true },
  { width: 1280, theme: 'light', reduce: false },
  { width: 1280, theme: 'dark', reduce: false },
] as const;

async function prepare(
  page: Page,
  scenario: { width: number; theme: 'light' | 'dark'; reduce: boolean },
): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: scenario.width, height: 844 });
  await page.emulateMedia({
    colorScheme: scenario.theme,
    reducedMotion: scenario.reduce ? 'reduce' : 'no-preference',
  });
  // Midday on the device (the fixture's session stays valid); the garden's
  // own calendar day (`localDate`) is in winter, as in the report.
  await page.clock.setFixedTime(new Date('2026-11-16T12:00:00'));
  return errors;
}

async function worldReady(page: Page) {
  await expect(page.locator('.garden-world.is-live canvas')).toBeVisible({
    timeout: 15_000,
  });
  // Let the camera settle and the entrance finish.
  await page.waitForTimeout(1600);
}

for (const scenario of scenarios) {
  test(`the meadow holds as many plants as stay recognisable at ${scenario.width}px ${scenario.theme}${scenario.reduce ? ' reduced motion' : ''}`, async ({
    page,
  }, info) => {
    const network = await installMocks(page, meadow());
    const errors = await prepare(page, scenario);
    await openGarden(page);
    await worldReady(page);

    // The newest plants that fit, each one its own button; never more.
    await expect(page.locator('.garden-plant-target')).toHaveCount(
      MEADOW_CAPACITY,
    );
    // In the snow the two of them stand close in their own place in the
    // front of the meadow, looking into their garden (painted from behind).
    await expect(page.locator('[data-couple]')).toHaveAttribute(
      'data-couple',
      'stand',
    );

    await expectReflow(page);
    await capture(
      page,
      info,
      `garden-meadow-${scenario.width}-${scenario.theme}${scenario.reduce ? '-reduced' : ''}.png`,
    );
    expect(network.writes).toEqual([]);
    expect(network.unexpected).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test('the garden book keeps the plants the meadow made room for', async ({
  page,
}, info) => {
  const network = await installMocks(page, meadow());
  const errors = await prepare(page, {
    width: 390,
    theme: 'light',
    reduce: false,
  });
  await openGarden(page);
  await worldReady(page);
  await page.getByRole('button', { name: growth.book }).click();

  // The 15 oldest plants are pressed: the newest dozen first, then more.
  const chapter = page.getByTestId('garden-pressed');
  await expect(
    chapter.getByRole('heading', { name: growth.bookPressed }),
  ).toBeVisible();
  const cards = chapter.getByRole('listitem');
  await expect(cards).toHaveCount(12);
  await chapter.scrollIntoViewIfNeeded();
  const shot = 'garden-meadow-pressed-390-light.png';
  await chapter.screenshot({ path: info.outputPath(shot) });
  const evidence = process.env.VISUAL_EVIDENCE_DIR;
  if (evidence)
    fs.copyFileSync(info.outputPath(shot), path.join(evidence, shot));
  await chapter
    .getByRole('button', {
      name: fill(growth.pressedMore_other, { count: 3 }),
    })
    .click();
  await expect(cards).toHaveCount(PLANTED - MEADOW_CAPACITY);
  await expect(chapter.getByRole('button')).toHaveCount(0);
  // The bench is no find any more.
  await expect(page.getByTestId('garden-book')).not.toContainText('Bank');
  expect(network.writes).toEqual([]);
  expect(network.unexpected).toEqual([]);
  expect(errors).toEqual([]);
});

test('a visitor name hangs above the visitor and follows it', async ({
  page,
}, info) => {
  // A call, the walk over, a tap and the leap: longer than one journey.
  test.setTimeout(60_000);
  const network = await installMocks(page, meadow());
  const errors = await prepare(page, {
    width: 390,
    theme: 'light',
    reduce: false,
  });
  await openGarden(page);
  await worldReady(page);

  // Called from the garden book, Frieda hops over to the two of them.
  await page.getByRole('button', { name: growth.book }).click();
  await page
    .getByRole('button', {
      name: fill(ambience.call.label, { name: 'Frieda' }),
    })
    .click();
  const tag = page.getByTestId('garden-name-tag');
  await expect(tag).toHaveText('Frieda', { timeout: 4_000 });
  const rabbit = page.getByTestId('garden-animal-rabbit');

  /** Where the name and the visitor are, while the name is shown. */
  async function follow(every: number, shot?: string) {
    const samples: number[] = [];
    for (let i = 0; i < 14; i++) {
      if (i) await page.waitForTimeout(every);
      // Both boxes from one rendered frame: read apart, a leaping visitor
      // moves between the two reads on a slow machine.
      const boxes = await page.evaluate(() => {
        const box = (id: string) => {
          const node = document.querySelector(`[data-testid="${id}"]`);
          if (!node) return null;
          const { x, y, width, height } = node.getBoundingClientRect();
          return { x, y, width, height };
        };
        return {
          tag: box('garden-name-tag'),
          animal: box('garden-animal-rabbit'),
        };
      });
      const tagBox = boxes.tag;
      const animalBox = boxes.animal;
      // The name has gone: the sampling ends.
      if (!tagBox || !animalBox) break;
      const tagX = tagBox.x + tagBox.width / 2;
      const animalX = animalBox.x + animalBox.width / 2;
      // Centred over the visitor, its bottom edge above the visitor's feet.
      expect(Math.abs(tagX - animalX)).toBeLessThan(10);
      expect(tagBox.y + tagBox.height).toBeLessThan(
        animalBox.y + animalBox.height,
      );
      samples.push(animalX);
      if (shot && samples.length === 3) {
        // The viewport only: a full-page capture would stall the sampling.
        const output = info.outputPath(shot);
        await page.screenshot({ path: output });
        const evidence = process.env.VISUAL_EVIDENCE_DIR;
        if (evidence) fs.copyFileSync(output, path.join(evidence, shot));
      }
    }
    return samples;
  }

  // On her way to the two of them, the name hangs above her.
  expect(
    (await follow(200, 'garden-meadow-name-follows-390-light.png')).length,
  ).toBeGreaterThanOrEqual(3);
  await expect(tag).toHaveCount(0, { timeout: 4_000 });

  // A tap (here Enter): she hops away to open lawn, her name goes with her.
  // She may still be hopping about: activate her button from the keyboard,
  // which needs no still target, instead of waiting for her to hold still.
  await rabbit.press('Enter');
  await expect(tag).toHaveText('Frieda');
  const leap = await follow(90);
  expect(leap.length).toBeGreaterThanOrEqual(4);
  expect(Math.max(...leap) - Math.min(...leap)).toBeGreaterThan(2);
  expect(network.writes).toEqual([]);
  expect(network.unexpected).toEqual([]);
  expect(errors).toEqual([]);
});
