import { expect, type Locator, type Page, test } from '@playwright/test';
import de from '../../src/i18n/locales/de';
import firstVisitTips from '../../src/i18n/locales/firstVisitTips';
import quietHints from '../../src/i18n/locales/quietHints';
import { fulfillDefaultAppIcon } from '../support/appIcon';
import { captureScreenshot } from '../support/storyTimelineFixture';

/*
 * The first-visit tip keeps one content gap to what follows it, whatever the
 * page's own layout: block flow (Spielen, Menschen), a grid without row gap
 * (Listen) and a grid with its own row gap that must not be doubled (Orte).
 * Dismissing it folds the gap away with it. After the third "Got it" the
 * same slot asks once whether to stop the tips (Product Owner 2026-12-03).
 * Fictional couple Lea and Alex.
 */

const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111';
const PARTNER_ID = '44444444-4444-4444-8444-444444444444';
const SPACE_ID = '22222222-2222-4222-8222-222222222222';
const PROFILE_ID = '33333333-3333-4333-8333-333333333333';
const TEST_NOW = '2026-11-16T10:00:00Z';
/** `--space-subpage-content-gap` at the default root font size. */
const CONTENT_GAP_PX = 24;

type Scenario = {
  /** The Account's acknowledged tips on the server. */
  seenTips: string | null;
  /** Bodies of the Account settings writes. */
  writes: Record<string, unknown>[];
};

async function installMocks(
  page: Page,
  scenario: Scenario = { seenTips: null, writes: [] },
): Promise<void> {
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const method = request.method();
    const pathname = new URL(request.url()).pathname;
    const base = `/api/v1/spaces/${SPACE_ID}`;
    const json = (body: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify(body),
      });

    // The tip journey answers the Account's settings itself.
    if (pathname === '/api/v1/account/personal-settings') {
      if (method === 'PATCH') {
        const body = request.postDataJSON() as Record<string, unknown>;
        scenario.writes.push(body);
        if (typeof body.seenTips === 'string')
          scenario.seenTips = body.seenTips;
      }
      return route.fulfill({
        json: {
          theme: null,
          diaryLayout: null,
          gardenSound: null,
          gardenVibration: null,
          seenTips: scenario.seenTips,
          schemaVersion: 1,
          version: scenario.writes.length,
        },
        headers: {
          ETag: `"tip-spacing:${scenario.writes.length}"`,
          'Cache-Control': 'private, no-store',
        },
      });
    }
    if (await fulfillDefaultAppIcon(route)) return;
    const empty = { hasMore: false, items: [], nextCursor: null };

    if (method === 'POST' && pathname === '/api/v1/auth/sign-in') {
      return json({
        account: { displayName: 'Lea', id: ACCOUNT_ID },
        tokens: {
          accessExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
          accessToken: 'tip-spacing-access-token',
          refreshExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
          refreshToken: 'tip-spacing-refresh-token',
        },
      });
    }
    if (method === 'POST' && pathname === `${base}/presence`)
      return json({ state: null });
    if (method !== 'GET')
      return json({ status: 405, title: 'Unexpected write' }, 405);
    switch (pathname) {
      case '/api/v1/instance/status':
        return json({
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
      case '/api/v1/auth/me':
        return json({ displayName: 'Lea', id: ACCOUNT_ID });
      case '/api/v1/auth/capabilities':
        return json({ serverAdmin: false });
      case '/api/v1/auth/memberships':
        return json([{ role: 'MEMBER', spaceId: SPACE_ID, status: 'ACTIVE' }]);
      case base:
        return json({
          id: SPACE_ID,
          createdAt: TEST_NOW,
          partners: [
            { id: ACCOUNT_ID, displayName: 'Lea' },
            { id: PARTNER_ID, displayName: 'Alex' },
          ],
        });
      // A couple with the games unlocked, as in the reported screen.
      case `${base}/entitlements`:
        return json({
          spaceId: SPACE_ID,
          tier: 'PREMIUM',
          status: 'ACTIVE',
          effectiveUntil: null,
          isInGracePeriod: false,
          capabilities: ['core', 'games.couple'],
        });
      case `${base}/games/waiting`:
        return json({ items: [] });
      case `${base}/profiles/${ACCOUNT_ID}`:
        return json({
          accountId: ACCOUNT_ID,
          createdAt: TEST_NOW,
          displayName: 'Lea',
          id: PROFILE_ID,
          preferences: [],
          profileAttachmentId: null,
          updatedAt: TEST_NOW,
          version: 1,
        });
      case `${base}/notifications/unread-count`:
        return json({ unreadCount: 0 });
      case `${base}/related-persons`:
        return json([]);
      case `${base}/related-persons/overview`:
        return json({ items: [] });
      case `${base}/places/overview`:
        return json({
          items: [],
          grouped: false,
          total: 0,
          cities: [],
          hasMore: false,
          nextCursor: null,
        });
      case `${base}/places`:
      case `${base}/collections`:
      case `${base}/activity`:
        return json(empty);
      default:
        return json(
          { status: 404, title: 'Not part of this browser test' },
          404,
        );
    }
  });
}

async function signIn(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await page.getByLabel(de.login.email).fill('lea@example.org');
  await page.getByLabel(de.login.password).fill('a-long-enough-test-password');
  await page.getByRole('button', { name: de.login.submit }).click();
  await expect(page.getByLabel(de.login.email)).toHaveCount(0);
  // A screen decides its tip on arrival and never inserts it later in the
  // same visit (layout shift). Right after sign-in this device does not know
  // the seen tips yet, so the tip belongs to the next visit: open the screen
  // again once the settings read has settled.
  await expect
    .poll(() =>
      page.evaluate(() =>
        Object.keys(localStorage).some((key) =>
          key.startsWith('eimir-seen-tips-known-v1:'),
        ),
      ),
    )
    .toBe(true);
  await page.reload();
}

/** From the visible note's bottom edge to the next visible content's top. */
async function gapBelow(tip: Locator): Promise<number> {
  return tip.evaluate((node) => {
    const note = node.querySelector('.quiet-hint-body');
    if (!note) throw new Error('The tip shows its note');
    const bottom = note.getBoundingClientRect().bottom;
    let current: Element | null = node;
    while (current) {
      let next = current.nextElementSibling;
      while (next && next.getBoundingClientRect().height === 0)
        next = next.nextElementSibling;
      if (next) return next.getBoundingClientRect().top - bottom;
      current = current.parentElement;
    }
    throw new Error('No content follows the tip');
  });
}

async function settled(page: Page): Promise<void> {
  await page.evaluate(() =>
    Promise.all(
      document.getAnimations().map((animation) => animation.finished),
    ),
  );
}

for (const [name, path, tip] of [
  ['Spielen (block flow)', '/games', 'games'],
  ['Menschen (block flow)', '/more/people', 'people'],
  ['Listen (grid without row gap)', '/more/collections', 'lists'],
  ['Orte (grid with its own row gap)', '/more/places', 'places'],
] as const) {
  test(`the first-visit tip keeps one content gap on ${name}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await installMocks(page);
    await signIn(page, path);
    const element = page.locator(`[data-first-visit-tip="${tip}"]`);
    await expect(element).toContainText(firstVisitTips[tip]);
    await settled(page);
    const gap = await gapBelow(element);
    // At least the content gap, and a page's own row gap is not added on top.
    expect(gap).toBeGreaterThanOrEqual(CONTENT_GAP_PX - 0.5);
    expect(gap).toBeLessThanOrEqual(CONTENT_GAP_PX + 0.5);
  });
}

test('the games tip stands apart from the first game and folds away with its gap', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await installMocks(page);
  await signIn(page, '/games');
  const tip = page.locator('[data-first-visit-tip="games"]');
  await expect(tip).toContainText(firstVisitTips.games);
  const shelf = page.locator('.games-shelf');
  await expect(shelf.locator('.games-entry').first()).toBeVisible();
  await settled(page);
  const tipBox = await tip.locator('.quiet-hint-body').boundingBox();
  const shelfBox = await shelf.boundingBox();
  if (!tipBox || !shelfBox) throw new Error('Tip and shelf are laid out');
  expect(shelfBox.y - (tipBox.y + tipBox.height)).toBeGreaterThanOrEqual(
    CONTENT_GAP_PX - 0.5,
  );

  await page.mouse.move(0, 0);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await captureScreenshot(
      page,
      testInfo,
      `first-visit-tip-games-390-${scheme}.png`,
      { animations: 'disabled' },
    );
  }
  // Expanded keeps the same gap in the centred column.
  await page.setViewportSize({ width: 1280, height: 900 });
  await settled(page);
  expect(await gapBelow(tip)).toBeGreaterThanOrEqual(CONTENT_GAP_PX - 0.5);
  await captureScreenshot(
    page,
    testInfo,
    'first-visit-tip-games-1280-dark.png',
    {
      animations: 'disabled',
    },
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });

  // Without the tip the shelf sits one content gap below the heading.
  const heading = page.locator('.games-heading');
  await tip.getByRole('button', { name: quietHints.gotIt }).click();
  await expect(tip).toHaveCount(0);
  const headingBox = await heading.boundingBox();
  const shelfAfter = await shelf.boundingBox();
  if (!headingBox || !shelfAfter) throw new Error('Heading and shelf');
  expect(shelfAfter.y - (headingBox.y + headingBox.height)).toBeCloseTo(
    CONTENT_GAP_PX,
    0,
  );
});

const offer = (page: Page) => page.locator('[data-first-visit-tips-offer]');

/** Answers the tips of three screens with "Got it", the last in place. */
async function acknowledgeThreeTips(page: Page): Promise<void> {
  for (const [path, tip] of [
    ['/games', 'games'],
    ['/more/people', 'people'],
    ['/more/places', 'places'],
  ] as const) {
    if (tip === 'games') await signIn(page, path);
    else await page.goto(path);
    const element = page.locator(`[data-first-visit-tip="${tip}"]`);
    await expect(element).toContainText(firstVisitTips[tip]);
    await expect(offer(page)).toHaveCount(0);
    await element.getByRole('button', { name: quietHints.gotIt }).click();
    await expect(element).toHaveCount(0);
  }
}

test('after the third "Got it" the slot asks once and "No more tips" ends them', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  const scenario: Scenario = { seenTips: null, writes: [] };
  await installMocks(page, scenario);
  await acknowledgeThreeTips(page);

  // The question takes the dismissed tip's place, with one primary answer.
  await expect(offer(page)).toContainText(firstVisitTips.offer.question);
  const off = offer(page).getByRole('button', {
    name: firstVisitTips.offer.off,
  });
  await expect(off).toBeVisible();
  await expect(
    offer(page).getByRole('button', { name: firstVisitTips.offer.keep }),
  ).toBeVisible();
  await expect(page.locator('.quiet-hint')).toHaveCount(1);
  expect(await gapBelow(offer(page))).toBeGreaterThanOrEqual(
    CONTENT_GAP_PX - 0.5,
  );
  await settled(page);
  await page.mouse.move(0, 0);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await captureScreenshot(
      page,
      testInfo,
      `first-visit-tips-offer-390-${scheme}.png`,
      { animations: 'disabled' },
    );
  }

  await off.click();
  await expect(offer(page)).toHaveCount(0);
  await expect
    .poll(() => scenario.seenTips?.split(',') ?? [])
    .toContain('tipsOff');

  // A fourth screen shows no tip, and the question never returns.
  await page.goto('/more/collections');
  await expect(page.locator('.planen-segmented').first()).toBeVisible();
  await expect(page.locator('[data-first-visit-tip]')).toHaveCount(0);
  await expect(offer(page)).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.planen-segmented').first()).toBeVisible();
  await expect(page.locator('[data-first-visit-tip]')).toHaveCount(0);
  await expect(offer(page)).toHaveCount(0);
});

test('"Keep showing" keeps the tips and the question does not return', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  const scenario: Scenario = { seenTips: null, writes: [] };
  await installMocks(page, scenario);
  await acknowledgeThreeTips(page);

  await offer(page)
    .getByRole('button', { name: firstVisitTips.offer.keep })
    .click();
  await expect(offer(page)).toHaveCount(0);
  await expect
    .poll(() => scenario.seenTips?.split(',') ?? [])
    .toContain('tipsOfferAnswered');
  expect(scenario.seenTips?.split(',')).not.toContain('tipsOff');

  // The next screen still shows its tip; after its "Got it" nothing asks.
  await page.goto('/more/collections');
  const lists = page.locator('[data-first-visit-tip="lists"]');
  await expect(lists).toContainText(firstVisitTips.lists);
  await lists.getByRole('button', { name: quietHints.gotIt }).click();
  await expect(lists).toHaveCount(0);
  await expect(offer(page)).toHaveCount(0);
});

/** The content gap token in px at the current root font size. */
async function contentGapPx(page: Page): Promise<number> {
  return page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.marginTop = 'var(--space-subpage-content-gap)';
    document.body.append(probe);
    const px = Number.parseFloat(getComputedStyle(probe).marginTop);
    probe.remove();
    return px;
  });
}

async function setLargeText(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
}

/** No horizontal page overflow; the note's text is not clipped. */
async function expectReflow(page: Page, slot: Locator): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
  const clipped = await slot.evaluate((node) =>
    [...node.querySelectorAll<HTMLElement>('.quiet-hint-body, p, button')].some(
      (element) =>
        element.scrollWidth > element.clientWidth + 1 ||
        element.scrollHeight > element.clientHeight + 1,
    ),
  );
  expect(clipped, 'Nothing in the note is clipped').toBe(false);
}

/** Fully inside the viewport's width and not covered at its centre. */
async function expectReachable(page: Page, button: Locator): Promise<void> {
  // Above the fixed navigation, as a person scrolls it into reach.
  await button.evaluate((element) =>
    element.scrollIntoView({ block: 'center' }),
  );
  await expect(button).toBeVisible();
  const box = await button.boundingBox();
  if (!box) throw new Error('The button is laid out');
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(320 + 0.5);
  const hit = await page.evaluate(
    ({ x, y }) =>
      document.elementFromPoint(x, y)?.closest('button')?.textContent,
    { x: box.x + box.width / 2, y: box.y + box.height / 2 },
  );
  expect(hit).toBe(await button.textContent());
}

test('at 320 px with large text the games tip and the offer reflow', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  const scenario: Scenario = { seenTips: null, writes: [] };
  await installMocks(page, scenario);
  await signIn(page, '/games');
  await setLargeText(page);
  const games = page.locator('[data-first-visit-tip="games"]');
  await expect(games).toContainText(firstVisitTips.games);
  await expect(page.locator('.games-entry').first()).toBeVisible();
  await settled(page);
  const gap = await contentGapPx(page);
  expect(gap).toBeGreaterThan(CONTENT_GAP_PX);
  expect(await gapBelow(games)).toBeGreaterThanOrEqual(gap - 0.5);
  await expectReflow(page, games);
  await expectReachable(
    page,
    games.getByRole('button', { name: quietHints.gotIt }),
  );
  await page.mouse.move(0, 0);
  await captureScreenshot(
    page,
    testInfo,
    'first-visit-tip-games-320-large-dark.png',
    { animations: 'disabled' },
  );
  await games.getByRole('button', { name: quietHints.gotIt }).click();
  await expect(games).toHaveCount(0);

  for (const [path, tip] of [
    ['/more/people', 'people'],
    ['/more/places', 'places'],
  ] as const) {
    await page.goto(path);
    await setLargeText(page);
    const element = page.locator(`[data-first-visit-tip="${tip}"]`);
    await expect(element).toContainText(firstVisitTips[tip]);
    await element.getByRole('button', { name: quietHints.gotIt }).click();
    await expect(element).toHaveCount(0);
  }

  // The offer at the same size: both answers fully visible and reachable.
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await expect(offer(page)).toContainText(firstVisitTips.offer.question);
  await settled(page);
  expect(await gapBelow(offer(page))).toBeGreaterThanOrEqual(gap - 0.5);
  await expectReflow(page, offer(page));
  const off = offer(page).getByRole('button', {
    name: firstVisitTips.offer.off,
  });
  const keep = offer(page).getByRole('button', {
    name: firstVisitTips.offer.keep,
  });
  await expectReachable(page, off);
  await expectReachable(page, keep);
  await offer(page).scrollIntoViewIfNeeded();
  await page.mouse.move(0, 0);
  await captureScreenshot(
    page,
    testInfo,
    'first-visit-tips-offer-320-large-light.png',
    { animations: 'disabled' },
  );
  await keep.click();
  await expect(offer(page)).toHaveCount(0);
  await expect
    .poll(() => scenario.seenTips?.split(',') ?? [])
    .toContain('tipsOfferAnswered');
});
