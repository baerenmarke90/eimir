import fs from 'node:fs';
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

/** The Content-Security-Policy nginx sends in production, without the
 *  deployment's optional extra origins. The preview server sends none. */
function productionPolicy(): string {
  const conf = fs.readFileSync(
    new URL('../../nginx.conf', import.meta.url),
    'utf8',
  );
  const match = /add_header Content-Security-Policy "([^"]+)"/u.exec(conf);
  if (!match) throw new Error('No Content-Security-Policy in nginx.conf');
  return match[1].replace(/\$\{[A-Z_]+\}/gu, '');
}

test('the world starts under the production Content-Security-Policy', async ({
  page,
}) => {
  const policy = productionPolicy();
  await page.clock.setFixedTime(new Date('2026-07-16T11:00:00'));
  await installMocks(page, lush);
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() !== 'document') {
      await route.fallback();
      return;
    }
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: { ...response.headers(), 'content-security-policy': policy },
    });
  });
  const blocked: string[] = [];
  page.on('console', (message) => {
    if (/Content.Security.Policy/iu.test(message.text())) {
      blocked.push(message.text());
    }
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await openGarden(page);
  await worldReady(page);
  expect(blocked).toEqual([]);
});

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

test('the couple rests in the front of the meadow and plays a scene where the garden has room for it', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-12-02T11:00:00'));
  await installMocks(
    page,
    gardenView({
      plants: grown.slice(0, 5),
      sharedToday: true,
      sharedDays: 30,
      unlocks: ['PATH', 'POND', 'BENCH', 'TREE', 'SWING', 'MORE_ROOM'],
      news: [],
      discovered: [],
      visitorNames: [],
    }),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await openGarden(page);
  await worldReady(page);
  const host = page.locator('[data-couple]');
  await expect(host).toHaveAttribute('data-couple', 'grass');
  // Untouched, they stay seated: no scene plays by itself.
  await page.waitForTimeout(3000);
  await expect(host).toHaveAttribute('data-couple', 'grass');
  const couple = page.getByRole('button', {
    name: copy.ambience.labels.couple,
  });
  const played: string[] = [];
  for (const line of [
    copy.ambience.tap.couple.dance,
    copy.ambience.tap.couple.flower,
    copy.ambience.tap.couple.swing,
  ]) {
    await couple.click();
    await expect(page.getByText(line)).toBeVisible();
    await expect(host).not.toHaveAttribute('data-couple', 'grass');
    played.push((await host.getAttribute('data-couple')) ?? '');
    // After the scene they sit down in their place again.
    await expect(host).toHaveAttribute('data-couple', 'grass', {
      timeout: 15_000,
    });
  }
  expect(played).toEqual(['dance', 'flower', 'swing']);
});

test('cozy garden frame times on a simulated phone', async ({
  browser,
}, info) => {
  // Phone landscape-portrait size at 3x density with a 4x slower CPU. The
  // headless browser renders WebGL in software (SwiftShader), so these are
  // upper bounds, not phone GPU numbers; they catch main-thread regressions.
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    locale: 'de-DE',
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date('2026-07-16T11:00:00'));
  await installMocks(page, lush);
  await openGarden(page);
  await worldReady(page);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const frames = await page.evaluate(
    () =>
      new Promise<number[]>((resolve) => {
        const times: number[] = [];
        let last = performance.now();
        const step = (now: number) => {
          times.push(now - last);
          last = now;
          if (times.length < 150) requestAnimationFrame(step);
          else resolve(times.slice(10));
        };
        requestAnimationFrame(step);
      }),
  );
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const sorted = [...frames].sort((a, b) => a - b);
  const pick = (q: number) =>
    sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  const report = {
    frames: frames.length,
    medianMs: Math.round(pick(0.5) * 10) / 10,
    p99Ms: Math.round(pick(0.99) * 10) / 10,
    worstMs: Math.round(sorted[sorted.length - 1] * 10) / 10,
  };
  await info.attach('frame-times.json', {
    body: JSON.stringify(report),
    contentType: 'application/json',
  });
  console.log(
    'garden frame times (4x CPU, DPR 3, SwiftShader):',
    JSON.stringify(report),
  );
  // Generous bound for software rendering (the profile shows the engine's own
  // script at well under 1 ms a frame); a regression to per-frame React renders
  // or unbounded particles blows far past it.
  expect(report.medianMs).toBeLessThan(90);
  await context.close();
});
