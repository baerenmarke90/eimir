import {
  expect,
  type Locator,
  type Page,
  type TestInfo,
  test,
} from '@playwright/test';
import de from '../../src/i18n/locales/de';
import games from '../../src/i18n/locales/games';
import { fulfillDefaultAppIcon } from '../support/appIcon';
import AxeBuilder from '../support/axe';
import { fulfillGameNoticesRead } from '../support/gameNotices';
import { fulfillEmptyPlanComments } from '../support/planComments';
import { TINY_PNG } from '../support/storyTimelineFixture';

const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111';
const PARTNER_ID = '44444444-4444-4444-8444-444444444444';
const SPACE_ID = '22222222-2222-4222-8222-222222222222';
const PROFILE_ID = '33333333-3333-4333-8333-333333333333';
const TEST_NOW = '2026-09-13T10:00:00Z';
const MOMENTS = [
  ['First trip to the sea', '2022-05-14'],
  ['Our first concert', '2022-06-03'],
  ['Picnic in the park', '2022-08-20'],
] as const;
const memoryId = (index: number) =>
  `60000000-0000-4000-8000-00000000000${index + 1}`;
const attachmentId = (index: number) =>
  `70000000-0000-4000-8000-00000000000${index + 1}`;

function localized(
  template: string,
  values: Record<string, string | number>,
): string {
  return Object.entries(values).reduce(
    (text, [key, value]) => text.replace(`{{${key}}}`, String(value)),
    template,
  );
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

async function installApiMocks(
  page: Page,
  remoteState: unknown = { game: null },
): Promise<void> {
  await page.route('**/api/v1/**', async (route) => {
    if (await fulfillGameNoticesRead(route)) return;
    if (await fulfillDefaultAppIcon(route)) return;
    if (await fulfillEmptyPlanComments(route)) return;
    const request = route.request();
    const method = request.method();
    const pathname = new URL(request.url()).pathname;
    const fulfillJson = async (body: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify(body),
      });

    if (method === 'GET' && pathname === '/api/v1/instance/status') {
      await fulfillJson({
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

    if (method === 'POST' && pathname === '/api/v1/auth/sign-in') {
      await fulfillJson({
        account: { displayName: 'Anna', id: ACCOUNT_ID },
        tokens: {
          accessExpiresAt: new Date(Date.now() + 3600_000).toISOString(),
          accessToken: 'our-moments-access-token',
          refreshExpiresAt: new Date(Date.now() + 86400_000).toISOString(),
          refreshToken: 'our-moments-refresh-token',
        },
      });
      return;
    }

    if (method === 'GET' && pathname === '/api/v1/auth/me') {
      await fulfillJson({ displayName: 'Anna', id: ACCOUNT_ID });
      return;
    }
    if (method === 'GET' && pathname === '/api/v1/auth/capabilities') {
      await fulfillJson({ serverAdmin: false });
      return;
    }
    if (method === 'GET' && pathname === '/api/v1/auth/memberships') {
      await fulfillJson([
        { role: 'MEMBER', spaceId: SPACE_ID, status: 'ACTIVE' },
      ]);
      return;
    }
    if (method === 'GET' && pathname === `/api/v1/spaces/${SPACE_ID}`) {
      await fulfillJson({
        id: SPACE_ID,
        createdAt: TEST_NOW,
        partners: [
          { id: ACCOUNT_ID, displayName: 'Anna' },
          { id: PARTNER_ID, displayName: 'Alex' },
        ],
      });
      return;
    }
    if (method === 'GET' && pathname === `/api/v1/spaces/${SPACE_ID}/profile`) {
      await fulfillJson({
        spaceId: SPACE_ID,
        version: 1,
        relationshipStartedOn: null,
        showRelationshipDuration: false,
      });
      return;
    }
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/profile-preferences`
    ) {
      await fulfillJson({ items: [] });
      return;
    }
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/dashboard/preferences`
    ) {
      await fulfillJson({ items: [] });
      return;
    }
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/dashboard`
    ) {
      await fulfillJson({
        recentShared: [],
        relationshipDuration: null,
        retrospective: null,
        space: { partner: null, spaceId: SPACE_ID },
        upcoming: [],
      });
      return;
    }
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/profiles/${ACCOUNT_ID}`
    ) {
      await fulfillJson({
        accountId: ACCOUNT_ID,
        createdAt: TEST_NOW,
        displayName: 'Anna',
        id: PROFILE_ID,
        preferences: [],
        profileAttachmentId: null,
        updatedAt: TEST_NOW,
        version: 1,
      });
      return;
    }
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/notifications/unread-count`
    ) {
      await fulfillJson({ unreadCount: 0 });
      return;
    }
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/entitlements`
    ) {
      await fulfillJson({
        spaceId: SPACE_ID,
        tier: 'PREMIUM',
        status: 'ACTIVE',
        effectiveUntil: null,
        isInGracePeriod: false,
        capabilities: ['games.couple'],
      });
      return;
    }
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/games/our-moments`
    ) {
      await fulfillJson(remoteState);
      return;
    }
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/games/moments/candidates`
    ) {
      await fulfillJson({
        items: MOMENTS.map(([title, date], index) => ({
          memoryId: memoryId(index),
          title,
          effectiveDate: date,
          imageAttachmentId: attachmentId(index),
        })),
      });
      return;
    }
    if (
      method === 'POST' &&
      pathname.includes('/attachments/') &&
      pathname.endsWith('/read-access')
    ) {
      const match = pathname.match(/\/attachments\/([^/]+)\/read-access/);
      await fulfillJson({
        method: 'STREAM',
        url: `/api/v1/spaces/${SPACE_ID}/attachments/${match?.[1] ?? 'a'}/content`,
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      });
      return;
    }
    if (
      method === 'GET' &&
      pathname.includes('/attachments/') &&
      pathname.endsWith('/content')
    ) {
      await route.fulfill({
        status: 200,
        contentType: 'image/png',
        body: TINY_PNG,
      });
      return;
    }
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/story/timeline`
    ) {
      await fulfillJson({
        availableYears: [],
        hasMore: false,
        items: [],
        nextCursor: null,
      });
      return;
    }
    if (method === 'GET' && pathname === `/api/v1/spaces/${SPACE_ID}/wishes`) {
      await fulfillJson({ hasMore: false, items: [], nextCursor: null });
      return;
    }
    if (method === 'GET' && pathname === `/api/v1/spaces/${SPACE_ID}/plans`) {
      await fulfillJson({ hasMore: false, items: [], nextCursor: null });
      return;
    }

    if (
      method === 'POST' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/presence`
    ) {
      await fulfillJson({ state: null });
      return;
    }

    await fulfillJson(
      {
        code: 'E2E_UNEXPECTED_REQUEST',
        detail: `Unexpected request: ${method} ${pathname}`,
        status: 500,
        title: 'Unexpected browser test request',
      },
      500,
    );
  });
}

async function signIn(page: Page): Promise<void> {
  await page.getByLabel(de.login.email).fill('anna@example.org');
  await page.getByLabel(de.login.password).fill('a-long-enough-test-password');
  await page.getByRole('button', { name: de.login.submit }).click();
  await expect(page.getByLabel(de.login.email)).toHaveCount(0);
}

/** #2048: the play-mode choice comes first; this journey plays on one phone. */
async function playTogether(page: Page) {
  // The card is the tap target; the radio itself is visually hidden.
  await page.getByText(games.playMode.together, { exact: true }).click();
  await expect(
    page.getByRole('radio', { name: new RegExp(games.playMode.together) }),
  ).toBeChecked();
  await page.getByRole('button', { name: games.playMode.start }).click();
}

const card = (page: Page, title: string) =>
  page.locator('.order-card', { hasText: title });

async function center(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('The drag element is not visible.');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** A mouse drag (Expanded): five pixels start it, as configured. */
async function mouseDrag(page: Page, from: Locator, to: Locator) {
  const start = await center(from);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 12, start.y + 12, { steps: 4 });
  const end = await center(to);
  await page.mouse.move(end.x, end.y, { steps: 16 });
  await page.mouse.up();
}

/** A finger on a phone: hold briefly, then drag (Chromium touch input). */
async function touchDrag(page: Page, from: Locator, to: Locator) {
  const cdp = await page.context().newCDPSession(page);
  const start = await center(from);
  const point = (x: number, y: number) => [{ x, y, id: 1 }];
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: point(start.x, start.y),
  });
  await page.waitForTimeout(350);
  const end = await center(to);
  for (let step = 1; step <= 16; step += 1) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: point(
        start.x + ((end.x - start.x) * step) / 16,
        start.y + ((end.y - start.y) * step) / 16,
      ),
    });
  }
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [],
  });
}

test.describe('Unsere Momente: Was war zuerst? (#2483)', () => {
  test('one phone: drag onto and along the timeline, reveal, at 360/390/430 and Expanded', async ({
    page,
  }, testInfo) => {
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 390, height: 844 });
    await installApiMocks(page);
    await page.goto('/login');
    await signIn(page);
    await page.goto('/games/our-moments');
    await playTogether(page);
    await page
      .getByRole('button', { name: new RegExp(`^${games.momentsOrder.title}`) })
      .click();
    const reveal = page.getByRole('button', {
      name: games.momentsOrder.reveal,
    });
    await expect(reveal).toBeDisabled();
    const dropZone = page.locator('.order-drop-zone');
    const timeline = page.locator('.order-timeline .order-card-title');

    // A finger: hold, then drag the concert onto the empty timeline.
    await touchDrag(page, card(page, 'Our first concert'), dropZone);
    await expect(timeline).toHaveText(['Our first concert']);
    await mouseDrag(page, card(page, 'First trip to the sea'), dropZone);
    await expect(timeline).toHaveText([
      'Our first concert',
      'First trip to the sea',
    ]);
    for (const [width, theme] of [
      [360, 'light'],
      [390, 'light'],
      [430, 'dark'],
      [1280, 'dark'],
    ] as const) {
      await page.setViewportSize({ width, height: 844 });
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await expectNoHorizontalOverflow(page);
      const axe = await new AxeBuilder({ page })
        .include('.our-moments-page')
        .analyze();
      expect(axe.violations).toEqual([]);
      await page.screenshot({
        path: testInfo.outputPath(`order-playing-${width}-${theme}.png`),
        fullPage: true,
      });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await touchDrag(page, card(page, 'Picnic in the park'), dropZone);
    // Along the timeline: the sea goes before the concert.
    await touchDrag(
      page,
      card(page, 'First trip to the sea'),
      card(page, 'Our first concert'),
    );
    await expect(timeline).toHaveText([
      'First trip to the sea',
      'Our first concert',
      'Picnic in the park',
    ]);
    await expect(reveal).toBeEnabled();
    await reveal.click();
    await expect(
      page.getByRole('heading', {
        name: localized(games.momentsOrder.resultAll, { total: 3 }),
      }),
    ).toBeVisible();
    const may14 = new Intl.DateTimeFormat('de-DE', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date('2022-05-14T00:00:00Z'));
    await expect(page.getByText(may14)).toBeVisible();
    for (const [width, theme] of [
      [390, 'light'],
      [390, 'dark'],
    ] as const) {
      await page.setViewportSize({ width, height: 844 });
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await expectNoHorizontalOverflow(page);
      const axe = await new AxeBuilder({ page })
        .include('.our-moments-page')
        .analyze();
      expect(axe.violations).toEqual([]);
      await page.screenshot({
        path: testInfo.outputPath(`order-reveal-${width}-${theme}.png`),
        fullPage: true,
      });
    }
  });

  test('two phones: the partner agreed, the reader confirms', async ({
    page,
  }, testInfo) => {
    await page.emulateMedia({
      colorScheme: 'dark',
      reducedMotion: 'no-preference',
    });
    await page.setViewportSize({ width: 390, height: 844 });
    const ids = MOMENTS.map((_, index) => memoryId(index));
    await installApiMocks(page, {
      game: {
        id: '80000000-0000-4000-8000-000000000001',
        status: 'OPEN',
        startedBy: PARTNER_ID,
        endedBy: null,
        turnAccountId: ACCOUNT_ID,
        movesDone: 4,
        moments: MOMENTS.map(([title], index) => ({
          memoryId: memoryId(index),
          imageAttachmentId: attachmentId(index),
          title,
          effectiveDate: null,
        })),
        order: [ids[1], ids[0], ids[2]],
        agreedBy: PARTNER_ID,
        lastMove: {
          playerId: PARTNER_ID,
          kind: 'AGREE',
          memoryId: null,
          index: null,
        },
        revealed: null,
        rightCount: null,
        updatedAt: TEST_NOW,
      },
    });
    await page.goto('/login');
    await signIn(page);
    await page.goto('/games/our-moments');
    await expect(
      page.getByRole('heading', {
        name: localized(games.momentsOrder.partnerAgreed, { name: 'Alex' }),
      }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: games.momentsOrder.agreeAndReveal }),
    ).toBeVisible();
    await expectNoHorizontalOverflow(page);
    const axe = await new AxeBuilder({ page })
      .include('.our-moments-page')
      .analyze();
    expect(axe.violations).toEqual([]);
    await page.screenshot({
      path: testInfo.outputPath('order-remote-confirm-390-dark.png'),
      fullPage: true,
    });
  });
});

test.describe('Our moments time limit (#2483)', () => {
  // The end time is shown on the device's own clock.
  test.use({ timezoneId: 'Europe/Berlin' });

  function remoteGame(overrides: Record<string, unknown>) {
    const ids = MOMENTS.map((_, index) => memoryId(index));
    return {
      game: {
        id: '80000000-0000-4000-8000-000000000002',
        status: 'OPEN',
        startedBy: PARTNER_ID,
        endedBy: null,
        turnAccountId: ACCOUNT_ID,
        movesDone: 2,
        moments: MOMENTS.map(([title], index) => ({
          memoryId: memoryId(index),
          imageAttachmentId: attachmentId(index),
          title,
          effectiveDate: null,
        })),
        order: [ids[1], ids[0]],
        agreedBy: null,
        lastMove: {
          playerId: PARTNER_ID,
          kind: 'PLACE',
          memoryId: ids[0],
          index: 1,
        },
        revealed: null,
        rightCount: null,
        expiresAt: null,
        expiredAt: null,
        updatedAt: TEST_NOW,
        ...overrides,
      },
    };
  }

  async function open(page: Page, state: unknown): Promise<void> {
    await page.clock.setFixedTime(new Date(TEST_NOW));
    await page.setViewportSize({ width: 390, height: 844 });
    await installApiMocks(page, state);
    await page.goto('/login');
    await signIn(page);
    await page.goto('/games/our-moments');
  }

  async function capture(page: Page, name: string, testInfo: TestInfo) {
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await expectNoHorizontalOverflow(page);
      const axe = await new AxeBuilder({ page })
        .include('.our-moments-page')
        .analyze();
      expect(axe.violations).toEqual([]);
      await page.screenshot({
        path: testInfo.outputPath(`${name}-390-${theme}.png`),
        fullPage: true,
      });
    }
  }

  test('the last day names when an untouched game ends', async ({
    page,
  }, testInfo) => {
    // 20 hours left: tomorrow at 08:00 in Berlin.
    await open(page, remoteGame({ expiresAt: '2026-09-14T06:00:00Z' }));
    await expect(
      page.getByText(localized(games.remote.endsTomorrow, { time: '08:00' })),
    ).toBeVisible();
    // The note sits in the turn card, under its heading.
    await expect(
      page.locator('.order-game #order-turn-title + .remote-game-time-limit'),
    ).toBeVisible();
    await capture(page, 'order-time-limit-last-day', testInfo);
  });

  test('more than a day left shows no end time', async ({ page }) => {
    await open(page, remoteGame({ expiresAt: '2026-09-15T10:00:00Z' }));
    await expect(page.locator('.order-timeline')).toBeVisible();
    await expect(page.locator('.remote-game-time-limit')).toHaveCount(0);
  });

  test('an expired game ends calmly and can start again', async ({
    page,
  }, testInfo) => {
    await open(
      page,
      remoteGame({
        status: 'ENDED',
        endedBy: ACCOUNT_ID,
        turnAccountId: null,
        expiredAt: '2026-09-13T09:00:00Z',
      }),
    );
    await expect(
      page.getByRole('heading', { name: games.remote.expired }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: games.remote.newGame }),
    ).toBeVisible();
    // Nothing is revealed: no dates appear.
    await expect(page.locator('.order-card-date')).toHaveCount(0);
    await capture(page, 'order-time-limit-expired', testInfo);
  });
});
