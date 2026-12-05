import fs from 'node:fs';
import path from 'node:path';
import { expect, type Page, type TestInfo, test } from '@playwright/test';
import appearance from '../../src/i18n/locales/appearancePages';
import de from '../../src/i18n/locales/de';
import copy from '../../src/i18n/locales/memoryWorldSettings';
import worlds from '../../src/i18n/locales/memoryWorlds';
import {
  appearanceOption,
  applyAppearance,
  applyButton,
  chooseAppearance,
} from '../support/appearance';
import { serveAppearance } from '../support/appearanceServer';
import { fulfillDefaultAppIcon } from '../support/appIcon';
import AxeBuilder from '../support/axe';
import { fulfillDefaultProductContext } from '../support/productContext';
import { fulfillSettingsOverviewStatuses } from '../support/settingsOverview';

const ACCOUNT_ID = '00000000-0000-4000-8000-000000000001';
const PARTNER_ID = '00000000-0000-4000-8000-000000000002';
const SPACE_ID = '00000000-0000-4000-8000-000000000010';

async function signIn(
  page: Page,
  path = '/more/settings/appearance/moments?view=memories',
) {
  await page.goto(path);
  await page.getByLabel(de.login.email).fill('lea@example.org');
  await page.getByLabel(de.login.password).fill('a-long-enough-test-password');
  await page.getByRole('button', { name: de.login.submit }).click();
  await expect(page.getByLabel(de.login.email)).toHaveCount(0);
  if (path.startsWith('/more/'))
    await expect(
      page.getByRole('group', { name: copy.title, exact: true }),
    ).toBeVisible();
}

const CAPABILITIES = { canEdit: true, canDelete: true, canComment: true };

function memory(id: string, title: string, happenedOn: string) {
  return {
    kind: 'MEMORY',
    effectiveDate: `${happenedOn}T18:00:00Z`,
    memory: {
      id,
      title,
      body: 'A quiet evening worth rediscovering.',
      happenedOn,
      createdAt: `${happenedOn}T18:00:00Z`,
      author: { id: ACCOUNT_ID, displayName: 'Lea' },
      capabilities: CAPABILITIES,
      visibility: 'SHARED',
      attachments: [],
    },
  };
}

/** The rediscovery selection the worlds present (no photos: no media requests). */
const DISCOVER = {
  selectionDate: '2026-09-26',
  lead: memory('world-lead', 'Morning by the lake', '2025-09-26'),
  leadContext: null,
  items: [
    memory('world-second', 'Winter evening', '2025-02-14'),
    memory('world-third', 'Our first apartment', '2024-11-18'),
  ],
};

async function capture(page: Page, info: TestInfo, name: string) {
  const output = info.outputPath(name);
  await page.screenshot({ path: output });
  if (process.env.VISUAL_EVIDENCE_DIR) {
    fs.mkdirSync(process.env.VISUAL_EVIDENCE_DIR, { recursive: true });
    fs.copyFileSync(output, path.join(process.env.VISUAL_EVIDENCE_DIR, name));
  }
}

async function installMocks(
  page: Page,
  pro: boolean,
  initialWorld = 'story',
): Promise<string[]> {
  const writes: string[] = [];
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    if (await fulfillDefaultProductContext(route)) return;
    if (
      /\/appearance\/(app-icon|wir-design)$/.test(pathname) &&
      (await fulfillDefaultAppIcon(route))
    )
      return;
    const respond = async (body: unknown) =>
      route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify(body),
      });

    if (pathname.endsWith('/partner-nickname')) {
      await respond({ nickname: null, partnerId: PARTNER_ID, version: 0 });
      return;
    }

    if (request.method() === 'POST' && pathname === '/api/v1/auth/sign-in') {
      await respond({
        account: { id: ACCOUNT_ID, displayName: 'Lea' },
        tokens: {
          accessToken: 'tour-access-token',
          accessExpiresAt: new Date(Date.now() + 3600_000).toISOString(),
          refreshToken: 'tour-refresh-token',
          refreshExpiresAt: new Date(Date.now() + 86400_000).toISOString(),
        },
      });
      return;
    }
    if (pathname === '/api/v1/instance/status') {
      await respond({
        maintenanceMode: false,
        registrationAvailable: true,
        registrationUnavailableReason: null,
        auth: {
          localPassword: true,
          passkey: true,
          magicLink: true,
          oidc: false,
        },
      });
      return;
    }
    if (pathname === '/api/v1/auth/me') {
      await respond({ id: ACCOUNT_ID, displayName: 'Lea' });
      return;
    }
    if (pathname === '/api/v1/auth/capabilities') {
      await respond({ serverAdmin: false });
      return;
    }
    if (pathname === '/api/v1/auth/memberships') {
      await respond([{ role: 'MEMBER', spaceId: SPACE_ID, status: 'ACTIVE' }]);
      return;
    }
    if (pathname === `/api/v1/spaces/${SPACE_ID}`) {
      await respond({
        id: SPACE_ID,
        createdAt: '2025-01-01T00:00:00Z',
        partners: [
          { id: ACCOUNT_ID, displayName: 'Lea' },
          { id: PARTNER_ID, displayName: 'Alex' },
        ],
      });
      return;
    }
    if (pathname.startsWith(`/api/v1/spaces/${SPACE_ID}/profiles/`)) {
      const partner = pathname.endsWith(PARTNER_ID);
      await respond({
        id: partner ? PARTNER_ID : ACCOUNT_ID,
        accountId: partner ? PARTNER_ID : ACCOUNT_ID,
        displayName: partner ? 'Alex' : 'Lea',
        birthday: null,
        profileAttachmentId: null,
        preferences: [],
        version: 1,
        createdAt: '2025-01-01T00:00:00Z',
        updatedAt: '2025-01-01T00:00:00Z',
      });
      return;
    }
    if (pathname.endsWith('/notifications/unread-count')) {
      await respond({ unreadCount: 0 });
      return;
    }
    if (pathname.endsWith('/entitlements')) {
      await respond({
        spaceId: SPACE_ID,
        capabilities: pro ? ['theme.bespoke_packs'] : [],
        isInGracePeriod: false,
        tier: pro ? 'PREMIUM' : 'FREE',
        status: 'ACTIVE',
      });
      return;
    }
    if (pathname.endsWith('/daily-quote')) {
      await respond({ checkedOn: '2026-09-26', enabled: false, quote: null });
      return;
    }
    if (pathname.endsWith('/discover')) {
      await respond(DISCOVER);
      return;
    }
    if (pathname.endsWith('/recaps')) {
      await respond({
        canCompose: false,
        editions: [],
        periods: [],
        hasMore: false,
      });
      return;
    }
    if (pathname.endsWith('/timeline')) {
      // One diary entry beyond the selection: only the Momentwolke shows it.
      await respond({
        items: [
          memory('world-diary', 'Breakfast on the balcony', '2026-09-20'),
        ],
        availableYears: [],
        hasMore: false,
        nextCursor: null,
      });
      return;
    }
    if (pathname.endsWith('/dashboard')) {
      await respond({
        space: {
          spaceId: SPACE_ID,
          partner: { id: PARTNER_ID, displayName: 'Alex' },
        },
        relationshipDuration: null,
        retrospective: null,
        upcoming: [],
        recentShared: [],
        sharedStorySummary: { memories: 0, heartMoments: 0, milestones: 0 },
      });
      return;
    }
    // The appearance overview counts the areas of the own Wir page.
    if (pathname.endsWith('/dashboard/preferences')) {
      await respond({ items: [] });
      return;
    }
    if (await fulfillSettingsOverviewStatuses(route, SPACE_ID)) return;
    throw new Error(
      `Unexpected memory-world journey request: ${request.method()} ${pathname}`,
    );
  });
  await serveAppearance(page, {
    designId: 'warm',
    worldId: initialWorld,
    pro,
    onWrite: ({ worldId }) => {
      if (worldId === 'crate' && !pro)
        throw new Error('Unexpected paid write from Free UI');
      writes.push(worldId as string);
    },
  });
  return writes;
}

const crate = copy.worlds.crate.name;
const stack = copy.worlds.stack.name;
const story = copy.worlds.story.name;

const option = (page: Page, name: string) =>
  appearanceOption(page, copy.title, name);

test('Free sees every world, keeps Pro worlds unsaved and saves the free one', async ({
  page,
}, info) => {
  const writes = await installMocks(page, false);
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  const choice = page.getByRole('group', { name: copy.title, exact: true });
  await expect(choice.getByRole('radio')).toHaveCount(13);
  await expect(choice.locator('.pro-mark')).toHaveCount(10);
  await expect(option(page, story).getByRole('radio')).toBeChecked();
  await capture(page, info, 'memory-worlds-free-390-light.png');
  await chooseAppearance(page, copy.title, crate);
  await expect(
    page
      .locator('.appearance-footer')
      .getByRole('button', { name: appearance.discover }),
  ).toBeVisible();
  expect(writes).toEqual([]);
  await capture(page, info, 'memory-worlds-free-pro-preview-390-light.png');
  await chooseAppearance(page, copy.title, stack);
  await applyAppearance(page);
  expect(writes).toEqual(['stack']);
});

test('Pro saves the crate, keeps it after reload and returns to Story', async ({
  page,
}, info) => {
  const writes = await installMocks(page, true);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await signIn(page);
  await chooseAppearance(page, copy.title, crate);
  await applyAppearance(page);
  expect(writes).toEqual(['crate']);
  await capture(page, info, 'memory-worlds-pro-saved-390-dark.png');
  await page.reload();
  await expect(option(page, crate).getByRole('radio')).toBeChecked();
  await chooseAppearance(page, copy.title, story);
  await applyAppearance(page);
  expect(writes).toEqual(['crate', 'story']);
  await page.goto('/story?tab=discover');
  await expect(page.locator('.momente-story-top')).toBeVisible();
});

test('a kept Pro world after a downgrade is named and stays selected', async ({
  page,
}) => {
  const writes = await installMocks(page, false, 'crate');
  await signIn(page);
  await expect(option(page, crate).getByRole('radio')).toBeChecked();
  await expect(page.locator('.appearance-footer')).toHaveCount(0);
  await page.goto('/more/settings/appearance');
  await expect(
    page.locator('.appearance-rows a[href$="/appearance/moments"]'),
  ).toContainText(crate);
  expect(writes).toEqual([]);
});

test('the worlds reflow at 320, 430 and Expanded with reduced motion and large text', async ({
  page,
}, info) => {
  await installMocks(page, true);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signIn(page);
  const fits = async () =>
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
  for (const size of [
    { width: 320, height: 568 },
    { width: 430, height: 932 },
    { width: 1280, height: 800 },
  ]) {
    await page.setViewportSize(size);
    await chooseAppearance(page, copy.title, crate);
    await expect(applyButton(page)).toBeVisible();
    await fits();
    await capture(page, info, `memory-worlds-pro-${size.width}-light.png`);
  }
  await page.setViewportSize({ width: 360, height: 800 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  await fits();
  await applyButton(page).scrollIntoViewIfNeeded();
  await capture(page, info, 'memory-worlds-pro-360-large-text.png');
  const accessibility = await new AxeBuilder({ page })
    .include('.appearance-page')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(accessibility.violations).toEqual([]);
});

test('Erinnerungen shows the saved world', async ({ page }, info) => {
  await installMocks(page, true, 'crate');
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, '/story?tab=discover');
  const world = page.locator('.memory-world[data-world="crate"]');
  await expect(world).toBeVisible();
  // The loading card cross-fades into the world once it is painted.
  await expect(page.locator('.memory-world-stage')).toHaveAttribute(
    'data-entered',
    'true',
  );
  const crateGroup = world.getByRole('group', {
    name: worlds.crate.label_other.replace('{{count}}', '3'),
  });
  await expect(crateGroup).toBeVisible();
  await crateGroup.focus();
  await page.keyboard.press('Enter');
  await expect(world.locator('.memory-crate-deck')).toHaveAttribute(
    'data-phase',
    'playing',
    // The record is pulled, flown and lowered in one ~2.5 s timeline.
    { timeout: 10_000 },
  );
  await page.waitForTimeout(600);
  await capture(page, info, 'memory-worlds-crate-playing-390-light.png');
  const accessibility = await new AxeBuilder({ page })
    .include('.memory-world')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(accessibility.violations).toEqual([]);
});

test('Erinnerungen shows the Stapel with its position', async ({
  page,
}, info) => {
  await installMocks(page, false, 'stack');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await signIn(page, '/story?tab=discover');
  const world = page.locator('.memory-world[data-world="stack"]');
  await expect(world).toBeVisible();
  // The loading card cross-fades into the world once it is painted.
  await expect(page.locator('.memory-world-stage')).toHaveAttribute(
    'data-entered',
    'true',
  );
  await expect(
    world.getByText(
      worlds.stack.position
        .replace('{{position}}', '1')
        .replace('{{count}}', '3'),
    ),
  ).toBeVisible();
  await page.waitForTimeout(600);
  await capture(page, info, 'memory-worlds-stack-390-dark.png');
  // Browsing on: the prints that stay in the pile stay painted. A print
  // moved in the DOM replayed `@starting-style` (opacity 0): the pile
  // flashed on every swipe.
  const pile = world.locator('.memory-stack');
  await expect(pile).not.toHaveAttribute('data-landing', 'true');
  const opacities = await pile.evaluate(async (element, label) => {
    const before = [...element.querySelectorAll('.memory-stack-card')];
    const next = [
      ...(element.parentElement?.querySelectorAll('button') ?? []),
    ].find((button) => button.textContent === label);
    next?.click();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    return before
      .filter((card) => card.isConnected)
      .map((card) => Number(getComputedStyle(card).opacity));
  }, worlds.stack.next);
  expect(opacities.length).toBeGreaterThan(1);
  for (const opacity of opacities) expect(opacity).toBeGreaterThan(0.9);
  await expect(
    world.getByText(
      worlds.stack.position
        .replace('{{position}}', '2')
        .replace('{{count}}', '3'),
    ),
  ).toBeVisible();
});

test('Erinnerungen shows the Momentwolke with the loaded diary and opens a memory', async ({
  page,
}, info) => {
  await installMocks(page, true, 'cloud');
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, '/story?tab=discover');
  const world = page.locator('.memory-world[data-world="cloud"]');
  await expect(world).toBeVisible();
  await expect(page.locator('.memory-world-stage')).toHaveAttribute(
    'data-entered',
    'true',
  );
  // Three rediscovered memories plus the one diary entry, without duplicates.
  const cloud = world.getByRole('group', {
    name: worlds.cloud.label_other.replace('{{count}}', '4'),
  });
  await expect(cloud).toBeVisible();
  await page.waitForTimeout(600);
  await capture(page, info, 'memory-worlds-cloud-390-light.png');
  await cloud.focus();
  await page.keyboard.press('Enter');
  const card = page.getByRole('dialog', { name: 'Morning by the lake' });
  await expect(card).toBeVisible();
  await expect(
    card.getByRole('button', { name: worlds.cloud.backToCloud }),
  ).toBeFocused();
  await page.waitForTimeout(600);
  await capture(page, info, 'memory-worlds-cloud-card-390-light.png');
  const accessibility = await new AxeBuilder({ page })
    .include('.memory-world')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(accessibility.violations).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
  await expect(cloud).toBeFocused();
});

/** Per animation frame: the card's hero rect, scale and opacity. */
async function sampleCard(page: Page, run: () => Promise<void>) {
  await page.evaluate(() => {
    const w = window as unknown as {
      __cloudSamples: unknown[];
      __cloudSampling: boolean;
    };
    w.__cloudSamples = [];
    w.__cloudSampling = true;
    const tick = () => {
      const card = document.querySelector<HTMLElement>('.memory-cloud-card');
      const hero = card?.querySelector<HTMLElement>('.memory-cloud-card-media');
      if (card && hero) {
        const style = getComputedStyle(card);
        const matrix = new DOMMatrixReadOnly(style.transform);
        const rect = hero.getBoundingClientRect();
        w.__cloudSamples.push({
          x: rect.x,
          y: rect.y,
          size: rect.width,
          scale: matrix.a,
          opacity: Number(style.opacity),
        });
      }
      if (w.__cloudSampling) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await run();
  return page.evaluate(() => {
    const w = window as unknown as {
      __cloudSamples: {
        x: number;
        y: number;
        size: number;
        scale: number;
        opacity: number;
      }[];
      __cloudSampling: boolean;
    };
    w.__cloudSampling = false;
    return w.__cloudSamples;
  });
}

/** Rects of the shown bubbles, the centre one first. */
async function bubbleRects(page: Page) {
  return page.evaluate(() => {
    const stage = document
      .querySelector<HTMLElement>('.memory-cloud-stage')
      ?.getBoundingClientRect();
    if (!stage) return [];
    const cx = stage.x + stage.width / 2;
    const cy = stage.y + stage.height / 2;
    return [...document.querySelectorAll<HTMLElement>('.memory-cloud-bubble')]
      .filter((bubble) => getComputedStyle(bubble).visibility !== 'hidden')
      .map((bubble) => {
        const rect = bubble.getBoundingClientRect();
        return { x: rect.x, y: rect.y, size: rect.width };
      })
      .sort(
        (a, b) =>
          Math.hypot(a.x + a.size / 2 - cx, a.y + a.size / 2 - cy) -
          Math.hypot(b.x + b.size / 2 - cx, b.y + b.size / 2 - cy),
      );
  });
}

function expectSameRect(
  actual: { x: number; y: number; size: number },
  expected: { x: number; y: number; size: number },
  tolerance: number,
) {
  expect(Math.abs(actual.x - expected.x)).toBeLessThanOrEqual(tolerance);
  expect(Math.abs(actual.y - expected.y)).toBeLessThanOrEqual(tolerance);
  expect(Math.abs(actual.size - expected.size)).toBeLessThanOrEqual(tolerance);
}

test('the Momentwolke card grows out of its bubble and shrinks back into it without a jump', async ({
  page,
}) => {
  await installMocks(page, true, 'cloud');
  await page.setViewportSize({ width: 412, height: 900 });
  await signIn(page, '/story?tab=discover');
  await expect(page.locator('.memory-world-stage')).toHaveAttribute(
    'data-entered',
    'true',
  );
  const stage = page.locator('.memory-cloud-stage');
  await stage.scrollIntoViewIfNeeded();
  // The cloud rests: two snapshots 300 ms apart are the same.
  let last = '';
  await expect
    .poll(
      async () => {
        const now = JSON.stringify(await bubbleRects(page));
        const same = now === last;
        last = now;
        return same;
      },
      { intervals: [300] },
    )
    .toBe(true);
  const before = await bubbleRects(page);
  const bubble = before[0];
  const card = page.locator('.memory-cloud-card');
  const close = page.getByRole('button', { name: worlds.cloud.backToCloud });

  // Open: the first frame lies on the tapped bubble; no frame jumps.
  const opening = await sampleCard(page, async () => {
    await page.mouse.click(
      bubble.x + bubble.size / 2,
      bubble.y + bubble.size / 2,
    );
    await expect(card).toBeVisible();
    await expect
      .poll(() => card.evaluate((el) => Number(getComputedStyle(el).opacity)))
      .toBe(1);
    await expect
      .poll(() =>
        page
          .locator('.memory-cloud-card-body')
          .evaluate((el) => Number(el.style.opacity)),
      )
      .toBe(1);
  });
  expect(opening.length).toBeGreaterThan(5);
  expectSameRect(opening[0], bubble, 2);
  const full = opening[opening.length - 1].scale;
  const progress = (scale: number) =>
    (scale - opening[0].scale) / (full - opening[0].scale);
  for (let i = 1; i < opening.length; i += 1)
    expect(
      Math.abs(progress(opening[i].scale) - progress(opening[i - 1].scale)),
    ).toBeLessThan(0.2);

  // While the card is open, the other bubbles keep their places.
  const open = await bubbleRects(page);

  // Close: the card shrinks back continuously, hands over to the bubble by
  // opacity and ends exactly on it; nothing in the cloud moves afterwards.
  const closing = await sampleCard(page, async () => {
    await close.click();
    await expect(card).toHaveCount(0);
  });
  expect(closing.length).toBeGreaterThan(5);
  for (let i = 1; i < closing.length; i += 1)
    expect(
      Math.abs(progress(closing[i].scale) - progress(closing[i - 1].scale)),
    ).toBeLessThan(0.2);
  const fading = closing.filter((s) => s.opacity > 0 && s.opacity < 1);
  expect(fading.length).toBeGreaterThanOrEqual(2);
  expectSameRect(closing[closing.length - 1], bubble, 2);
  const after = await bubbleRects(page);
  expectSameRect(after[0], bubble, 1);
  expect(after.length).toBe(before.length);
  // The other bubbles kept their places while the card was open and closed
  // (the open card's bubble is not drawn under it) …
  for (let i = 1; i < after.length; i += 1) {
    expectSameRect(after[i], before[i], 1);
    const held = open.some(
      (rect) =>
        Math.abs(rect.x - after[i].x) <= 1 &&
        Math.abs(rect.y - after[i].y) <= 1 &&
        Math.abs(rect.size - after[i].size) <= 1,
    );
    expect(held).toBe(true);
  }
  // … and the landed bubble does not settle again.
  await page.waitForTimeout(400);
  const later = await bubbleRects(page);
  for (let i = 0; i < later.length; i += 1)
    expectSameRect(later[i], after[i], 0.5);
});

test('Erinnerungen shows the Fotoautomat with its style switch below its heading', async ({
  page,
}, info) => {
  await installMocks(page, true, 'booth');
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, '/story?tab=discover');
  const world = page.locator('.memory-world[data-world="booth"]');
  await expect(world).toBeVisible();
  await expect(page.locator('.memory-world-stage')).toHaveAttribute(
    'data-entered',
    'true',
  );
  // The heading stands alone in its row; the Klassisch/Modern switch sits
  // right below it, inside the world.
  const head = world.locator('.memory-world-head').first();
  await expect(head.getByRole('link')).toHaveCount(0);
  const styles = world.getByRole('group', { name: worlds.booth.styleLabel });
  await expect(head.getByRole('group')).toHaveCount(0);
  await expect(styles).toBeVisible();
  const classic = styles.getByRole('button', {
    name: worlds.booth.style.classic,
  });
  const modern = styles.getByRole('button', {
    name: worlds.booth.style.modern,
  });
  await expect(classic).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(600);
  await capture(page, info, 'memory-worlds-booth-classic-390-light.png');
  await modern.click();
  await expect(modern).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(600);
  await capture(page, info, 'memory-worlds-booth-modern-390-light.png');
  const accessibility = await new AxeBuilder({ page })
    .include('.memory-world')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(accessibility.violations).toEqual([]);
  // The style is a device-local choice and survives a reload.
  await page.reload();
  await expect(
    page
      .locator('.memory-booth-style')
      .getByRole('button', { name: worlds.booth.style.modern }),
  ).toHaveAttribute('aria-pressed', 'true');
});

test('Erinnerungen shows the Kühlschranktür; a note moves by keyboard and opens', async ({
  page,
}, info) => {
  await installMocks(page, true, 'fridge');
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, '/story?tab=discover');
  const world = page.locator('.memory-world[data-world="fridge"]');
  await expect(world).toBeVisible();
  await expect(page.locator('.memory-world-stage')).toHaveAttribute(
    'data-entered',
    'true',
  );
  await expect(
    world.getByRole('group', {
      name: worlds.fridge.label_other.replace('{{count}}', '3'),
    }),
  ).toBeVisible();
  // The notes are pinned up one by one; the door takes keys once it is idle.
  await expect(world.locator('[data-phase]').first()).toHaveAttribute(
    'data-phase',
    'idle',
    { timeout: 10_000 },
  );
  await capture(page, info, 'memory-worlds-fridge-390-light.png');
  const note = world.getByRole('button', { name: /Morning by the lake/ });
  await note.focus();
  await page.keyboard.press('ArrowRight');
  await expect(
    page.getByText(
      worlds.fridge.moved.right.replace('{{title}}', 'Morning by the lake'),
    ),
  ).toBeAttached();
  await page.keyboard.press('Enter');
  const card = page.getByRole('dialog');
  await expect(card).toBeVisible();
  await page.waitForTimeout(700);
  await capture(page, info, 'memory-worlds-fridge-card-390-light.png');
  const accessibility = await new AxeBuilder({ page })
    .include('.memory-world')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(accessibility.violations).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
  await expect(note).toBeFocused();
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(400);
  await capture(page, info, 'memory-worlds-fridge-390-dark.png');
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.waitForTimeout(600);
  await capture(page, info, 'memory-worlds-fridge-1280-dark.png');
});

test('Erinnerungen shows the Fotobuch and turns its pages by keyboard', async ({
  page,
}, info) => {
  await installMocks(page, true, 'album');
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, '/story?tab=discover');
  const world = page.locator('.memory-world[data-world="album"]');
  await expect(world).toBeVisible();
  await expect(page.locator('.memory-world-stage')).toHaveAttribute(
    'data-entered',
    'true',
  );
  const pageOf = (n: number) =>
    new RegExp(
      `^${worlds.album.label
        .replace('{{page}}', String(n))
        .replace('{{count}}', '[0-9]+')}$`,
    );
  const book = world.getByRole('group', { name: pageOf(1) });
  await expect(book).toBeVisible();
  await page.waitForTimeout(900);
  await capture(page, info, 'memory-worlds-album-cover-390-light.png');
  await book.focus();
  await page.keyboard.press('ArrowRight');
  await expect(world.getByRole('group', { name: pageOf(2) })).toBeVisible();
  await page.waitForTimeout(1200);
  await capture(page, info, 'memory-worlds-album-page-390-light.png');
  const accessibility = await new AxeBuilder({ page })
    .include('.memory-world')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(accessibility.violations).toEqual([]);
  await page.keyboard.press('Home');
  await expect(world.getByRole('group', { name: pageOf(1) })).toBeVisible();
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(1200);
  await capture(page, info, 'memory-worlds-album-cover-390-dark.png');
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.waitForTimeout(600);
  await capture(page, info, 'memory-worlds-album-1280-dark.png');
});

test('Erinnerungen shows the Rubbellos and reveals a memory without scratching', async ({
  page,
}, info) => {
  await installMocks(page, true, 'scratch');
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, '/story?tab=discover');
  const world = page.locator('.memory-world[data-world="scratch"]');
  await expect(world).toBeVisible();
  await expect(page.locator('.memory-world-stage')).toHaveAttribute(
    'data-entered',
    'true',
  );
  const ticketPrefix = worlds.scratch.label.split('{{')[0];
  await expect(
    world.getByRole('group', { name: new RegExp(`^${ticketPrefix}`) }),
  ).toBeVisible();
  await page.waitForTimeout(900);
  await capture(page, info, 'memory-worlds-scratch-390-light.png');
  // The keyboard and screen-reader alternative to scratching.
  await world.getByRole('button', { name: worlds.scratch.reveal }).click();
  await expect(
    world.getByRole('link', {
      name: new RegExp(worlds.scratch.openLabel.split('{{')[0]),
    }),
  ).toBeVisible();
  await page.waitForTimeout(1200);
  await capture(page, info, 'memory-worlds-scratch-revealed-390-light.png');
  const accessibility = await new AxeBuilder({ page })
    .include('.memory-world')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(accessibility.violations).toEqual([]);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(500);
  await capture(page, info, 'memory-worlds-scratch-revealed-390-dark.png');
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.waitForTimeout(600);
  await capture(page, info, 'memory-worlds-scratch-1280-dark.png');
});

test('Erinnerungen shows the Mochis; an action sends up a memory to open', async ({
  page,
}, info) => {
  await installMocks(page, true, 'mochi');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, '/story?tab=discover');
  const world = page.locator('.memory-world[data-world="mochi"]');
  await expect(world).toBeVisible();
  await expect(page.locator('.memory-world-stage')).toHaveAttribute(
    'data-entered',
    'true',
  );
  await expect(
    world.getByRole('group', { name: worlds.mochi.label }),
  ).toBeVisible();
  await page.waitForTimeout(600);
  await capture(page, info, 'memory-worlds-mochi-390-light.png');
  const actions = world.getByRole('group', { name: worlds.mochi.actions });
  // The action row is the keyboard alternative to the touch gestures and
  // shows while one of its buttons has focus.
  const hug = actions.getByRole('button', { name: worlds.mochi.action.hug });
  await hug.focus();
  await expect(hug).toBeVisible();
  await page.keyboard.press('Enter');
  // A heart balloon with a memory rises and can be opened.
  await expect(
    world
      .getByRole('link', {
        name: /Morning by the lake|Winter evening|Our first apartment/,
      })
      .first(),
  ).toBeVisible();
  await page.waitForTimeout(600);
  await capture(page, info, 'memory-worlds-mochi-after-hug-390-light.png');
  const accessibility = await new AxeBuilder({ page })
    .include('.memory-world')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(accessibility.violations).toEqual([]);
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.waitForTimeout(400);
  await capture(page, info, 'memory-worlds-mochi-390-dark.png');
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.waitForTimeout(600);
  await capture(page, info, 'memory-worlds-mochi-1280-dark.png');
});

test('Erinnerungen shows the Sternbild; arrow keys move along the stars', async ({
  page,
}, info) => {
  await installMocks(page, true, 'stars');
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, '/story?tab=discover');
  const world = page.locator('.memory-world[data-world="stars"]');
  await expect(world).toBeVisible();
  await expect(page.locator('.memory-world-stage')).toHaveAttribute(
    'data-entered',
    'true',
  );
  const sky = world.getByRole('group', { name: worlds.stars.label });
  await expect(sky).toBeVisible();
  await page.waitForTimeout(900);
  await capture(page, info, 'memory-worlds-stars-390-light.png');
  // The lit star's memory waits on the card below and can be opened.
  await expect(
    world
      .getByRole('link', {
        name: new RegExp(worlds.stars.open.split('{{')[0]),
      })
      .first(),
  ).toBeVisible();
  const first = sky.getByRole('button').first();
  await first.focus();
  await page.keyboard.press('ArrowRight');
  await expect(sky.locator('[aria-pressed="true"]')).toHaveCount(1);
  await page.waitForTimeout(900);
  await capture(page, info, 'memory-worlds-stars-moved-390-light.png');
  const accessibility = await new AxeBuilder({ page })
    .include('.memory-world')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(accessibility.violations).toEqual([]);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(500);
  await capture(page, info, 'memory-worlds-stars-390-dark.png');
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.waitForTimeout(600);
  await capture(page, info, 'memory-worlds-stars-1280-dark.png');
});

test('Erinnerungen shows the Post; a letter is opened and filed by keyboard', async ({
  page,
}, info) => {
  await installMocks(page, true, 'post');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, '/story?tab=discover');
  const world = page.locator('.memory-world[data-world="post"]');
  await expect(world).toBeVisible();
  await expect(page.locator('.memory-world-stage')).toHaveAttribute(
    'data-entered',
    'true',
  );
  await page.waitForTimeout(400);
  await capture(page, info, 'memory-worlds-post-390-light.png');
  await world.getByRole('button', { name: worlds.post.openBox }).click();
  await world
    .getByRole('button', {
      name: new RegExp(worlds.post.openEnvelope.split('{{')[0]),
    })
    .click();
  const open = world.getByRole('link', {
    name: new RegExp(worlds.post.openNamed.split('{{')[0]),
  });
  await expect(open.first()).toBeAttached();
  await page.waitForTimeout(400);
  await capture(page, info, 'memory-worlds-post-card-390-light.png');
  const accessibility = await new AxeBuilder({ page })
    .include('.memory-world')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(accessibility.violations).toEqual([]);
  await world.getByRole('button', { name: worlds.post.file }).click();
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.waitForTimeout(400);
  await capture(page, info, 'memory-worlds-post-390-dark.png');
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.waitForTimeout(600);
  await capture(page, info, 'memory-worlds-post-1280-dark.png');
});

test('Post: a card carried into the shoebox lands where it is filed', async ({
  page,
}) => {
  await installMocks(page, true, 'post');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, '/story?tab=discover');
  const world = page.locator('.memory-world[data-world="post"]');
  await expect(world).toBeVisible();
  await world.getByRole('button', { name: worlds.post.openBox }).click();
  await world
    .getByRole('button', {
      name: new RegExp(worlds.post.openEnvelope.split('{{')[0]),
    })
    .click();
  await expect(world.locator('.memory-post-scene')).toHaveAttribute(
    'data-phase',
    'card',
    { timeout: 10_000 },
  );
  const filed = await world.locator('.memory-post-boxed').count();
  // Every frame: the flying card's box, until the filed card replaces it
  // (later frames would record the next letter).
  await page.evaluate((before) => {
    const frames: number[][] = [];
    (window as unknown as { postFrames: number[][] }).postFrames = frames;
    const step = () => {
      if (document.querySelectorAll('.memory-post-boxed').length > before)
        return;
      const card = document.querySelector('.memory-post-carry');
      if (card) {
        const r = card.getBoundingClientRect();
        frames.push([r.left, r.top, r.width, r.height]);
      }
      if (frames.length < 600) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }, filed);
  const card = await world.locator('.memory-post-turn').boundingBox();
  const mouth = await world
    .getByRole('button', { name: worlds.post.file })
    .boundingBox();
  if (!card || !mouth) throw new Error('no card or shoebox');
  const from = { x: card.x + card.width / 2, y: card.y + card.height * 0.6 };
  const to = { x: mouth.x + mouth.width / 2, y: mouth.y + mouth.height / 2 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 16 });
  await expect(world.locator('.memory-post-card')).toHaveAttribute(
    'data-near',
    'true',
  );
  // The flight's end point, measured deterministically and independent of
  // frame timing: when the sink starts, the next frame (after the world has
  // started tracking it) finishes it and reads where the card ends.
  await page.evaluate(() => {
    (window as unknown as { postEnd: Promise<number[]> }).postEnd = new Promise<
      number[]
    >((resolve) => {
      const card = document.querySelector<HTMLElement>('.memory-post-card');
      const carry = card?.querySelector('.memory-post-carry');
      if (!card || !carry) return;
      const watch = new MutationObserver(() => {
        if (card.dataset.carry !== 'sink') return;
        watch.disconnect();
        requestAnimationFrame(() => {
          carry
            .getAnimations()
            .find(
              (motion) =>
                'transitionProperty' in motion &&
                motion.transitionProperty === 'transform',
            )
            ?.finish();
          const r = carry.getBoundingClientRect();
          resolve([r.left, r.top, r.width]);
        });
      });
      watch.observe(card, { attributeFilter: ['data-carry'] });
    });
  });
  await page.mouse.up();
  await expect(world.locator('.memory-post-boxed')).toHaveCount(filed + 1, {
    timeout: 5_000,
  });
  const frames = await page.evaluate(
    () => (window as unknown as { postFrames: number[][] }).postFrames,
  );
  // The shoebox gives a little under the landing card (its settle keyframes
  // move it by up to 2 px): compare the filed card once the box is at rest.
  await world
    .locator('.memory-post-shoebox')
    .evaluate((shoebox) =>
      Promise.all(shoebox.getAnimations().map((motion) => motion.finished)),
    );
  const box = await world.locator('.memory-post-shoebox').boundingBox();
  const landed = await world.locator('.memory-post-boxed').last().boundingBox();
  if (!box || !landed) throw new Error('no shoebox');
  // The card never flies past the box, and the filed card is drawn exactly
  // where the flight ends.
  for (const [, top] of frames) expect(top).toBeLessThan(box.y + box.height);
  const [endX, endY, endWidth] = await page.evaluate(
    () => (window as unknown as { postEnd: Promise<number[]> }).postEnd,
  );
  expect(endY).toBeLessThan(box.y + box.height);
  expect(Math.abs(endX - landed.x)).toBeLessThan(1);
  expect(Math.abs(endY - landed.y)).toBeLessThan(1);
  expect(Math.abs(endWidth - landed.width)).toBeLessThan(1);
});

test('Erinnerungen shows the Glas; the tag draws a slip to read in the diary', async ({
  page,
}, info) => {
  await installMocks(page, true, 'jar');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, '/story?tab=discover');
  const world = page.locator('.memory-world[data-world="jar"]');
  await expect(world).toBeVisible();
  await expect(page.locator('.memory-world-stage')).toHaveAttribute(
    'data-entered',
    'true',
  );
  await expect(world.locator('.memory-jar-world')).toHaveAttribute(
    'data-phase',
    'idle',
  );
  await page.waitForTimeout(400);
  await capture(page, info, 'memory-worlds-jar-390-light.png');
  // With reduced motion a press on the tag draws at once into the page.
  await world.getByRole('button', { name: worlds.jar.tag.drawLabel }).click();
  await expect(
    world
      .getByRole('link', {
        name: new RegExp(worlds.jar.diaryNamed.split('{{')[0]),
      })
      .first(),
  ).toBeVisible();
  await expect(
    world.getByRole('button', { name: worlds.jar.tag.drawnLabel }),
  ).toBeVisible();
  await page.waitForTimeout(400);
  await capture(page, info, 'memory-worlds-jar-drawn-390-light.png');
  const accessibility = await new AxeBuilder({ page })
    .include('.memory-world')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(accessibility.violations).toEqual([]);
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.waitForTimeout(400);
  await capture(page, info, 'memory-worlds-jar-drawn-390-dark.png');
  const diaryLink = world.getByRole('link', {
    name: worlds.jar.diaryNamed.replace('{{title}}', 'Morning by the lake'),
  });
  await expect(diaryLink).toBeVisible();
  // One slip a day: put back, the jar gives out today's slip again, no other.
  await world.getByRole('button', { name: worlds.jar.backLabel }).click();
  await expect(diaryLink).toHaveCount(0);
  const againTag = world.getByRole('button', {
    name: worlds.jar.tag.againLabel,
  });
  await expect(againTag).toBeVisible();
  await capture(page, info, 'memory-worlds-jar-back-390-dark.png');
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.waitForTimeout(400);
  await capture(page, info, 'memory-worlds-jar-back-390-light.png');
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await againTag.click();
  await expect(diaryLink).toBeVisible();
  await expect(world.locator('.memory-jar-world > [role="status"]')).toHaveText(
    worlds.jar.announce.again.replace('{{title}}', 'Morning by the lake'),
  );
  // While it is out, the jar refuses.
  await world.getByRole('button', { name: worlds.jar.tag.drawnLabel }).click();
  await expect(world.locator('.memory-jar-note')).toHaveText(
    worlds.jar.drawnNote,
  );
  await expect(diaryLink).toBeVisible();
  await capture(page, info, 'memory-worlds-jar-again-390-dark.png');
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.waitForTimeout(600);
  await capture(page, info, 'memory-worlds-jar-1280-dark.png');
});

test('the Glas takes a slip out and lays it down in one continuous motion', async ({
  page,
}, info) => {
  await installMocks(page, true, 'jar');
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, '/story?tab=discover');
  const world = page.locator('.memory-world[data-world="jar"]');
  await expect(page.locator('.memory-world-stage')).toHaveAttribute(
    'data-entered',
    'true',
  );
  await world.getByRole('button', { name: worlds.jar.tag.drawLabel }).click();
  const stage = page.getByRole('dialog', { name: worlds.jar.stage });
  await expect(stage).toBeVisible({ timeout: 4000 });
  // One timeline: every part of the take-out starts on the same frame and
  // animates transform or opacity only (composited, never layout or paint).
  const timeline = await stage.evaluate((dialog) =>
    dialog.getAnimations({ subtree: true }).map((animation) => {
      const effect = animation.effect as KeyframeEffect;
      return {
        start: animation.startTime,
        properties: [
          ...new Set(
            effect
              .getKeyframes()
              .flatMap((frame) =>
                Object.keys(frame).filter(
                  (key) =>
                    ![
                      'offset',
                      'computedOffset',
                      'easing',
                      'composite',
                    ].includes(key),
                ),
              ),
          ),
        ],
      };
    }),
  );
  expect(timeline.length).toBeGreaterThanOrEqual(7);
  expect(new Set(timeline.map((part) => part.start)).size).toBe(1);
  for (const part of timeline)
    for (const property of part.properties)
      expect(['transform', 'opacity']).toContain(property);
  const paper = stage.locator('.memory-jar-paper');
  await expect(paper).toHaveAttribute('data-state', 'open', { timeout: 4000 });
  await capture(page, info, 'memory-worlds-jar-stage-390-light.png');
  // Laid down halfway through a second take-out is covered by the unit
  // tests; here it is laid down open and lands on the page's slip.
  await page.keyboard.press('Escape');
  await expect(stage).toHaveCount(0);
  const drawn = world.locator('.memory-jar-drawn');
  await expect(drawn).toBeVisible();
  await expect(drawn).not.toHaveAttribute('data-landing', 'true');
  await expect(world.locator('.memory-jar-world')).toHaveAttribute(
    'data-phase',
    'idle',
  );
  await expect(
    world.getByRole('button', { name: worlds.jar.tag.drawnLabel }),
  ).toBeFocused();
});

test('the Fotobuch turns a held page over in view, with its back, both ways', async ({
  page,
}, info) => {
  await installMocks(page, true, 'album');
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, '/story?tab=discover');
  const world = page.locator('.memory-world[data-world="album"]');
  await expect(page.locator('.memory-world-stage')).toHaveAttribute(
    'data-entered',
    'true',
  );
  const book = world.locator('.memory-album-book');
  await book.focus();
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(1200);
  const stage = await world.locator('.memory-album-stage').boundingBox();
  if (!stage) throw new Error('The album stage is not laid out.');
  const y = stage.y + stage.height * 0.45;
  const frame = () =>
    page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
  /** How much of the held leaf's paper lies inside the book, in page widths. */
  const inView = (role: string) =>
    page.evaluate(
      ({ role, left, width }) => {
        const flap = document.querySelector<HTMLElement>(
          `.memory-album-leaf[data-role="${role}"] [data-album-fx="flap"]`,
        );
        if (!flap || Number(getComputedStyle(flap).opacity) < 0.99) return 0;
        const box = flap.getBoundingClientRect();
        const from = Math.max(box.left, left);
        const to = Math.min(box.right, left + width);
        return Math.max(0, to - from) / width;
      },
      { role, left: stage.x, width: stage.width },
    );

  // Back: the finger pulls the turned-over page out of the spine again
  // (ALBUM_TURN.backGrab = 0.42 page widths).
  const grabBack = 0.42 * stage.width;
  const startBack = stage.x + 4;
  await page.mouse.move(startBack, y);
  await page.mouse.down();
  await page.mouse.move(startBack + 12, y, { steps: 2 });
  const seen: number[] = [];
  for (const angle of [150, 120, 90]) {
    const dx = grabBack * (1 + Math.cos((angle * Math.PI) / 180));
    await page.mouse.move(startBack + dx, y, { steps: 4 });
    await frame();
    await capture(
      page,
      info,
      `memory-worlds-album-turn-back-${angle}-390-light.png`,
    );
    seen.push(await inView('prev'));
  }
  await page.mouse.move(startBack, y, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(900);
  // The page stays in view while it lies over the spine: its back covers
  // the part between the spine and the fold, never nothing.
  expect(seen[0]).toBeGreaterThan(0.03);
  expect(seen[1]).toBeGreaterThan(0.2);
  expect(seen[2]).toBeGreaterThan(0.4);

  // Forward in Dark: the open page lifts and folds over towards the spine.
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(400);
  const startForward = stage.x + stage.width * 0.9;
  const grabForward = 0.9 * stage.width;
  await page.mouse.move(startForward, y);
  await page.mouse.down();
  await page.mouse.move(startForward - 12, y, { steps: 2 });
  for (const angle of [60, 85]) {
    const dx = grabForward * (1 - Math.cos((angle * Math.PI) / 180));
    await page.mouse.move(startForward - dx, y, { steps: 4 });
    await frame();
    await capture(
      page,
      info,
      `memory-worlds-album-turn-forward-${angle}-390-dark.png`,
    );
    expect(await inView('current')).toBeGreaterThan(0.2);
  }
  await page.mouse.up();
  await page.waitForTimeout(900);
  await expect(
    world.getByRole('group', {
      name: new RegExp(
        `^${worlds.album.label.replace('{{page}}', '3').replace('{{count}}', '[0-9]+')}$`,
      ),
    }),
  ).toBeVisible();
});

/** RGB of screenshot pixels at `points` (viewport px), read in the page. */
async function pixels(page: Page, points: { x: number; y: number }[]) {
  const shot = await page.screenshot();
  return page.evaluate(
    async ({ data, points }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d');
      if (!context) return [];
      context.drawImage(image, 0, 0);
      return points.map(({ x, y }) => [
        ...context.getImageData(Math.round(x), Math.round(y), 1, 1).data,
      ]);
    },
    { data: shot.toString('base64'), points },
  );
}

test('the Momentwolke floats in the painted sky without a box around its stage', async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  await installMocks(page, true, 'cloud');
  // Reduced motion holds the painting, the glow and the bubbles still, so
  // two screenshots differ only by the layer under test.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, '/story?tab=discover');
  for (const [colorScheme, width] of [
    ['light', 390],
    ['dark', 390],
    ['light', 1280],
    ['dark', 1280],
  ] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator('.memory-world-stage')).toHaveAttribute(
      'data-entered',
      'true',
    );
    const stage = page.locator('.memory-cloud-stage');
    await stage.scrollIntoViewIfNeeded();
    await expect(
      page.locator('.memory-world-scenery[data-loaded="true"]'),
    ).toHaveCount(1);
    await expect(
      page.locator('.memory-cloud-glow[data-on="true"]'),
    ).toHaveCount(1);
    // The stage paints nothing of its own over the painting.
    expect(
      await stage.evaluate((element) => {
        const style = getComputedStyle(element);
        return [
          style.backgroundImage,
          style.backgroundColor,
          style.boxShadow,
          style.backdropFilter,
        ];
      }),
    ).toEqual(['none', 'rgba(0, 0, 0, 0)', 'none', 'none']);
    // The painting's fade-in and the glow's crossfade have settled.
    await page.waitForTimeout(1200);
    const box = await stage.boundingBox();
    if (!box) throw new Error('The cloud stage has no box.');
    // Just inside both side edges, between the corner radii, and the centre.
    const edges: { x: number; y: number }[] = [];
    for (let y = box.y + 48; y < box.y + box.height - 48; y += 12)
      edges.push({ x: box.x + 1, y }, { x: box.x + box.width - 2, y });
    // A grid over the stage, to see that the glow still lights the sky.
    const inside: { x: number; y: number }[] = [];
    for (let x = 0.1; x < 0.95; x += 0.1)
      for (let y = 0.1; y < 0.95; y += 0.1)
        inside.push({ x: box.x + box.width * x, y: box.y + box.height * y });
    const lit = await pixels(page, [...edges, ...inside]);
    const hide = await page.addStyleTag({
      content: '.memory-cloud-glow-tilt { visibility: hidden !important; }',
    });
    const unlit = await pixels(page, [...edges, ...inside]);
    await hide.evaluate((element) => element.remove());
    const delta = (a: number[], b: number[]) =>
      Math.max(
        ...[0, 1, 2].map((channel) => Math.abs(a[channel] - b[channel])),
      );
    // The glow has fully faded where the stage's clip begins: no edge.
    const edge = Math.max(
      ...edges.map((_, index) => delta(lit[index], unlit[index])),
    );
    const glow = Math.max(
      ...inside.map((_, index) =>
        delta(lit[edges.length + index], unlit[edges.length + index]),
      ),
    );
    expect(
      edge,
      `${colorScheme} ${width}px glow at the stage edge`,
    ).toBeLessThanOrEqual(3);
    expect(glow, `${colorScheme} ${width}px glow in the sky`).toBeGreaterThan(
      8,
    );
    await capture(
      page,
      info,
      `memory-worlds-cloud-sky-${width}-${colorScheme}.png`,
    );
  }
});
