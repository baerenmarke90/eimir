import { expect, type Page, test } from '@playwright/test';
import {
  bloom,
  capture,
  copy,
  expectReflow,
  fill,
  gardenView,
  installMocks,
  openGarden,
} from '../support/gardenFixture';

/**
 * The painted garden world (cozy rework): the PixiJS world renders, the
 * accessible layer exposes plants and visitors, planting and watering play
 * through the world, and the page stays within its frame at phone sizes.
 */

const grown = Array.from({ length: 14 }, (_, index) => ({
  ...bloom,
  id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(index).padStart(12, '0')}`,
  species: [
    'POPPY',
    'BELLFLOWER',
    'STARFLOWER',
    'SUNFLOWER',
    'TULIP',
    'STRAWBERRY',
    'MOONFLOWER',
  ][index % 7],
  senderId: index % 2 ? bloom.senderId : '11111111-1111-4111-8111-111111111111',
  stage: [3, 3, 2, 3, 1, 3, 2][index % 7],
  slot: index,
}));

const lush = gardenView({
  plants: [
    ...grown,
    {
      ...bloom,
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-000000000001',
      species: 'WATER_LILY',
      stage: 3,
      slot: 0,
      inPond: true,
    },
  ],
  sharedDays: 30,
  form: 'GARDEN',
  unlocks: [
    'PATH',
    'POND',
    'SUNFLOWER',
    'TULIP',
    'WATER_LILY',
    'BENCH',
    'TREE',
    'MORE_ROOM',
    'STRAWBERRY',
  ],
  news: [],
  discovered: [],
  visitorNames: [],
  gaveBouquetToday: false,
});

async function worldReady(page: Page) {
  await expect(page.locator('.garden-world.is-live canvas')).toBeVisible({
    timeout: 15_000,
  });
  // Let the camera settle and the first one-shot moments finish.
  await page.waitForTimeout(1600);
}

for (const scenario of [
  { width: 390, height: 844, theme: 'light' },
  { width: 390, height: 844, theme: 'dark' },
  { width: 360, height: 760, theme: 'light' },
  { width: 844, height: 390, theme: 'light' },
] as const) {
  test(`cozy garden world at ${scenario.width}x${scenario.height} ${scenario.theme}`, async ({
    page,
  }, info) => {
    await page.clock.setFixedTime(new Date('2026-07-16T11:00:00'));
    await installMocks(page, lush);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await page.setViewportSize({
      width: scenario.width,
      height: scenario.height,
    });
    await page.emulateMedia({ colorScheme: scenario.theme });
    await openGarden(page);
    await worldReady(page);
    await expectReflow(page);
    await capture(
      page,
      info,
      `cozy-world-${scenario.width}x${scenario.height}-${scenario.theme}.png`,
    );
    // Every plant is a named button over the painted world.
    await expect(
      page.locator('.garden-world-hit.garden-plant-target'),
    ).toHaveCount(15);
    // The day's visitors are named buttons too.
    expect(
      await page.locator('.garden-world-hit.garden-animal').count(),
    ).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });
}

test('cozy garden plants and waters through the world', async ({
  page,
}, info) => {
  await page.clock.setFixedTime(new Date('2026-11-16T10:30:00'));
  const network = await installMocks(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await openGarden(page);
  await worldReady(page);
  await capture(page, info, 'cozy-arrived-390.png');
  await page.getByRole('button', { name: copy.plant }).click();
  await expect(page.getByText(copy.plantedStatus)).toBeVisible();
  await page.waitForTimeout(250);
  await capture(page, info, 'cozy-planting-390-mid.png');
  await page.waitForTimeout(900);
  await capture(page, info, 'cozy-planted-390.png');
  await page.getByRole('button', { name: copy.water }).click();
  await page
    .getByRole('button', {
      name: fill(copy.waterPlantLabel, {
        species: copy.species.STARFLOWER.name,
      }),
    })
    .click();
  await page.waitForTimeout(900);
  await capture(page, info, 'cozy-watering-390-mid.png');
  expect(network.writes).toEqual([
    'POST /seeds/55555555-5555-4555-8555-555555555555/plant',
    'POST /waterings',
  ]);
});

test('cozy garden at night with lanterns', async ({ page }, info) => {
  await page.clock.setFixedTime(new Date('2026-07-16T22:30:00'));
  await installMocks(page, {
    ...lush,
    sentToday: null,
    partnerSentToday: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await openGarden(page);
  await worldReady(page);
  await capture(page, info, 'cozy-night-390.png');
});
