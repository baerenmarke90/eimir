import fs from 'node:fs';
import {
  expect,
  type Locator,
  type Page,
  type TestInfo,
  test,
} from '@playwright/test';
import AxeBuilder from '../support/axe';
import { waitForSettledMotion } from '../support/settledMotion';
import {
  ACCOUNT_ID,
  bloom,
  capture,
  copy,
  expectReflow,
  fill,
  GARDEN_PATH,
  gardenView,
  installMocks,
  openGarden,
  PARTNER_ID,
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

/** Fictional moments for the garden story: a gift with words, a watering
 *  with a species detail, and a day both were there. */
const HISTORY = {
  items: [
    {
      key: 'seed-sent-1',
      kind: 'SEED_SENT',
      happenedOn: '2026-11-16',
      actorId: PARTNER_ID,
      senderId: PARTNER_ID,
      species: 'POPPY',
      words: 'MISS_YOU',
      waiting: false,
    },
    {
      key: 'watered-1',
      kind: 'WATERED',
      happenedOn: '2026-11-15',
      actorId: ACCOUNT_ID,
      senderId: ACCOUNT_ID,
      species: 'STARFLOWER',
    },
    { key: 'shared-1', kind: 'SHARED_DAY', happenedOn: '2026-11-15' },
  ],
  nextCursor: null,
  hasMore: false,
};

/** Saves an element screenshot as test output and, on request, as evidence. */
async function shoot(
  target: ReturnType<Page['getByTestId']>,
  info: TestInfo,
  name: string,
  options: { style?: string } = {},
) {
  const output = info.outputPath(name);
  await target.screenshot({ ...options, path: output });
  if (process.env.VISUAL_EVIDENCE_DIR) {
    fs.mkdirSync(process.env.VISUAL_EVIDENCE_DIR, { recursive: true });
    fs.copyFileSync(output, `${process.env.VISUAL_EVIDENCE_DIR}/${name}`);
  }
}

/**
 * WCAG contrast as rendered, filters, opacity and overlays included: the
 * element's own pixels, with its most common colour as the surface and the
 * pixel that differs most from it as the ink.
 */
async function renderedContrast(page: Page, target: Locator) {
  const png = (await target.screenshot()).toString('base64');
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No 2D canvas');
    context.drawImage(image, 0, 0);
    const { data: pixels } = context.getImageData(
      0,
      0,
      image.width,
      image.height,
    );
    const linear = (value: number) => {
      const c = value / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    const counts = new Map<number, number>();
    const luminances: number[] = [];
    for (let index = 0; index < pixels.length; index += 4) {
      const [r, g, b] = [pixels[index], pixels[index + 1], pixels[index + 2]];
      luminances.push(
        0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b),
      );
      // Quantized, so the paper's painted grain still counts as one surface.
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const [surfaceKey] = [...counts].sort((a, b) => b[1] - a[1])[0];
    const surface = luminances.filter(
      (_, index) =>
        (((pixels[index * 4] >> 3) << 10) |
          ((pixels[index * 4 + 1] >> 3) << 5) |
          (pixels[index * 4 + 2] >> 3)) ===
        surfaceKey,
    );
    const ground =
      surface.reduce((sum, value) => sum + value, 0) / surface.length;
    const ratio = (value: number) =>
      (Math.max(value, ground) + 0.05) / (Math.min(value, ground) + 0.05);
    const best = luminances.reduce(
      (most, value) => Math.max(most, ratio(value)),
      1,
    );
    return Math.round(best * 100) / 100;
  }, png);
}

for (const { width, height, theme } of [
  { width: 390, height: 844, theme: 'light' },
  { width: 390, height: 844, theme: 'dark' },
  { width: 1280, height: 800, theme: 'light' },
  { width: 1280, height: 800, theme: 'dark' },
] as const) {
  test(`the garden story reads on the painted paper at ${width} px ${theme}`, async ({
    page,
  }, info) => {
    await page.clock.setFixedTime(new Date('2026-11-16T10:30:00'));
    await installMocks(page);
    // Registered after the fixture's routes, so it answers the history first.
    await page.route(
      (url) => url.pathname === `${GARDEN_PATH}/history`,
      (route) => route.fulfill({ json: HISTORY }),
    );
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: theme });
    await openGarden(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

    const story = page.getByTestId('garden-history');
    await expect(story.getByTestId('garden-history-entry')).toHaveCount(3);
    const detail = story.getByText(
      fill(copy.history.speciesFromYou, {
        species: copy.species.STARFLOWER.name,
      }),
    );
    const words = story.getByText(
      fill(copy.quoted, { words: copy.words.MISS_YOU }),
    );
    await expect(detail).toBeVisible();
    await expect(words).toBeVisible();
    await story.scrollIntoViewIfNeeded();
    await expectReflow(page);
    // The page enters with a cross-fade and the panels slide in; measure and
    // capture the settled card, not a frame of the entrance.
    await waitForSettledMotion(page);
    await shoot(story, info, `garden-history-${width}-${theme}.png`);

    // Contrast as rendered, with the Dark evening-light filter applied: each
    // line of text against the paper or pill it sits on.
    const rendered: { text: string; ratio: number }[] = [];
    for (const line of await story
      .locator(
        'h2, .garden-history-intro, .garden-history-date, .garden-history-text > span',
      )
      .all()) {
      rendered.push({
        text: (await line.textContent())?.trim() ?? '',
        ratio: await renderedContrast(page, line),
      });
    }
    await info.attach('garden-history-rendered-contrast.json', {
      body: JSON.stringify(rendered, null, 2),
      contentType: 'application/json',
    });
    expect(rendered).toHaveLength(10);
    for (const line of rendered) {
      expect(line.ratio, line.text).toBeGreaterThanOrEqual(4.5);
    }

    // WCAG contrast from the computed colours (before the filter): every
    // line of text against the surface it sits on, and the flower marks and the thread as soft
    // tones of the paper instead of the app's own (dark) surfaces.
    const report = await story.evaluate((card) => {
      const channels = (colour: string) => {
        const match = /rgba?\(([^)]+)\)/u.exec(colour);
        if (!match) throw new Error(`Unparsed colour ${colour}`);
        const [r, g, b, a = 1] = match[1]
          .split(/[\s,/]+/u)
          .filter(Boolean)
          .map(Number);
        return { r, g, b, a };
      };
      const luminance = (colour: string) => {
        const { r, g, b } = channels(colour);
        const linear = (value: number) => {
          const c = value / 255;
          return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
      };
      const ratio = (one: string, other: string) => {
        const [high, low] = [luminance(one), luminance(other)].sort(
          (a, b) => b - a,
        );
        return Math.round(((high + 0.05) / (low + 0.05)) * 100) / 100;
      };
      const surface = (element: Element) => {
        for (
          let node: Element | null = element;
          node;
          node = node.parentElement
        ) {
          const background = getComputedStyle(node).backgroundColor;
          if (channels(background).a > 0) return background;
        }
        throw new Error('No opaque surface');
      };
      const paper = surface(card);
      const text = [
        ...card.querySelectorAll(
          'h2, .garden-history-intro, .garden-history-date, .garden-history-text > span',
        ),
      ].map((element) => ({
        text: element.textContent?.trim() ?? '',
        ratio: ratio(getComputedStyle(element).color, surface(element)),
      }));
      const marks = [...card.querySelectorAll('.garden-history-mark')].map(
        (mark) => ratio(getComputedStyle(mark).backgroundColor, paper),
      );
      const thread = [...card.querySelectorAll('.garden-history-entries')].map(
        (list) =>
          ratio(
            getComputedStyle(list, '::before').borderInlineStartColor,
            paper,
          ),
      );
      return { text, marks, thread };
    });
    await info.attach('garden-history-contrast.json', {
      body: JSON.stringify(report, null, 2),
      contentType: 'application/json',
    });
    expect(report.text.length).toBeGreaterThanOrEqual(8);
    for (const line of report.text) {
      expect(line.ratio, line.text).toBeGreaterThanOrEqual(4.5);
    }
    expect(report.marks).toHaveLength(3);
    for (const mark of report.marks) expect(mark).toBeLessThan(1.5);
    for (const line of report.thread) expect(line).toBeLessThan(1.5);

    const axe = await new AxeBuilder({ page })
      .include('[data-testid="garden-history"]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(axe.violations).toEqual([]);

    if (width !== 390) return;
    // 200% text on the phone: the story wraps instead of scrolling sideways.
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    await expect(detail).toBeVisible();
    await expect(words).toBeVisible();
    await expectReflow(page);
    const overflow = await story.evaluate((card) =>
      [card, ...card.querySelectorAll('.garden-history-text > span')].some(
        (element) => element.scrollWidth > element.clientWidth + 1,
      ),
    );
    expect(overflow).toBe(false);
    // The card is taller than the phone now; keep the fixed app chrome out of
    // the evidence picture so it does not cover the card.
    await page.evaluate(() => {
      for (const element of document.querySelectorAll('body *')) {
        if (/fixed|sticky/u.test(getComputedStyle(element).position)) {
          element.setAttribute('data-evidence-hidden', '');
        }
      }
    });
    await shoot(story, info, `garden-history-390-${theme}-text-200.png`, {
      style: '[data-evidence-hidden] { visibility: hidden !important; }',
    });
  });
}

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
