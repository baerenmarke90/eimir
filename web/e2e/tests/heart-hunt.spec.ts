import fs from 'node:fs';
import path from 'node:path';
import { expect, type Page, type TestInfo, test } from '@playwright/test';
import de from '../../src/i18n/locales/de';
import games from '../../src/i18n/locales/games';
import { fulfillDefaultAppIcon } from '../support/appIcon';
import { fulfillGameNoticesRead } from '../support/gameNotices';
import { fulfillNoOccasionSources } from '../support/occasionSources';

const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111';
const PARTNER_ID = '44444444-4444-4444-8444-444444444444';
const SPACE_ID = '22222222-2222-4222-8222-222222222222';
const ROUND_ID = '33333333-3333-4333-8333-333333333333';
const PHOTO_ID = '55555555-5555-4555-8555-555555555555';
const SPACE_PATH = `/api/v1/spaces/${SPACE_ID}`;
const GAME_PATH = `${SPACE_PATH}/games/heart-hunt`;
const CREATED_AT = '2026-11-16T08:00:00Z';
const PHOTO = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jB1sAAAAASUVORK5CYII=',
  'base64',
);
const copy = games.heartHunt;
/**
 * A real photo for the trail views (#2485): the curated CC0 demo image of a
 * cabin by a lake (Pixabay, Darkmoon_Art; provenance in
 * backend/demo_assets/manifest.json), read from the repository, never fetched.
 */
const SCENE_PHOTO = fs.readFileSync(
  new URL(
    '../../../backend/demo_assets/images/cabin-lake.jpg',
    import.meta.url,
  ),
);

interface MockPhoto {
  body: Buffer;
  type: string;
}

function localized(template: string, values: Record<string, string>) {
  return Object.entries(values).reduce(
    (text, [key, value]) => text.replaceAll(`{{${key}}}`, value),
    template,
  );
}

interface Round {
  id: string;
  role: 'HIDER' | 'SEEKER';
  state: 'HIDDEN' | 'FOUND';
  partnerId: string;
  attachmentId: string;
  taps: { x: number; y: number }[];
  tapCount: number;
  bestLevel: number;
  heart: { x: number; y: number } | null;
  createdAt: string;
  foundAt: string | null;
  deleteAfter: string;
  kept: boolean;
}

function seekerRound(): Round {
  return {
    id: ROUND_ID,
    role: 'SEEKER',
    state: 'HIDDEN',
    partnerId: PARTNER_ID,
    attachmentId: PHOTO_ID,
    taps: [],
    tapCount: 0,
    bestLevel: 0,
    heart: null,
    createdAt: CREATED_AT,
    foundAt: null,
    deleteAfter: '2026-12-16T08:00:00Z',
    kept: false,
  };
}

async function installMocks(
  page: Page,
  initial: Round[],
  photo: MockPhoto = { body: PHOTO, type: 'image/png' },
) {
  const unexpected: string[] = [];
  const writes: { path: string; body: unknown }[] = [];
  const state = { rounds: initial, taps: 0, uploaded: false };
  const attachment = (status: string) => ({
    id: PHOTO_ID,
    createdAt: CREATED_AT,
    durationSeconds: null,
    hasThumbnail: false,
    isSensitive: false,
    height: 1,
    width: 1,
    mediaType: 'IMAGE',
    mimeType: photo.type,
    size: photo.body.length,
    status,
    version: 1,
  });
  const responses: Record<string, unknown> = {
    '/api/v1/instance/status': {
      maintenanceMode: false,
      registrationAvailable: true,
      registrationUnavailableReason: null,
      auth: {
        localPassword: true,
        passkey: true,
        magicLink: true,
        oidc: false,
      },
    },
    '/api/v1/auth/me': { id: ACCOUNT_ID, displayName: 'Lea' },
    '/api/v1/auth/capabilities': { serverAdmin: false },
    '/api/v1/auth/memberships': [
      { role: 'MEMBER', spaceId: SPACE_ID, status: 'ACTIVE' },
    ],
    [SPACE_PATH]: {
      id: SPACE_ID,
      createdAt: CREATED_AT,
      partners: [
        { id: ACCOUNT_ID, displayName: 'Lea' },
        { id: PARTNER_ID, displayName: 'Alex' },
      ],
    },
    [`${SPACE_PATH}/entitlements`]: {
      spaceId: SPACE_ID,
      tier: 'PREMIUM',
      status: 'ACTIVE',
      effectiveUntil: null,
      isInGracePeriod: false,
      capabilities: ['games.couple'],
    },
    [`${SPACE_PATH}/partner-nickname`]: {
      nickname: null,
      partnerId: PARTNER_ID,
      version: 0,
    },
    [`${SPACE_PATH}/notifications/unread-count`]: { unreadCount: 0 },
    [`${SPACE_PATH}/games/waiting`]: { items: [] },
  };
  for (const [id, displayName] of [
    [ACCOUNT_ID, 'Lea'],
    [PARTNER_ID, 'Alex'],
  ]) {
    responses[`${SPACE_PATH}/profiles/${id}`] = {
      id,
      accountId: id,
      displayName,
      birthday: null,
      profileAttachmentId: null,
      preferences: [],
      version: 1,
      createdAt: CREATED_AT,
      updatedAt: CREATED_AT,
    };
  }
  await page.route('**/api/v1/**', async (route) => {
    if (await fulfillGameNoticesRead(route)) return;
    if (await fulfillDefaultAppIcon(route)) return;
    const request = route.request();
    const method = request.method();
    const pathname = new URL(request.url()).pathname;
    if (method === 'POST' && pathname === '/api/v1/auth/sign-in') {
      await route.fulfill({
        json: {
          account: { id: ACCOUNT_ID, displayName: 'Lea' },
          tokens: {
            accessToken: 'heart-hunt-test-access-token',
            refreshToken: 'heart-hunt-test-refresh-token',
            accessExpiresAt: new Date(Date.now() + 3600_000).toISOString(),
            refreshExpiresAt: new Date(Date.now() + 86400_000).toISOString(),
          },
        },
      });
      return;
    }
    if (method === 'POST' && pathname === `${SPACE_PATH}/presence`) {
      await route.fulfill({ json: { state: null } });
      return;
    }
    if (method === 'GET' && pathname === GAME_PATH) {
      await route.fulfill({ json: { rounds: state.rounds } });
      return;
    }
    if (method === 'POST' && pathname === `${GAME_PATH}/rounds`) {
      const body = request.postDataJSON();
      writes.push({ path: pathname, body });
      const created: Round = {
        ...seekerRound(),
        role: 'HIDER',
        heart: body.heart,
      };
      state.rounds = [created];
      await route.fulfill({ status: 201, json: created });
      return;
    }
    if (
      method === 'POST' &&
      pathname === `${GAME_PATH}/rounds/${ROUND_ID}/taps`
    ) {
      const body = request.postDataJSON();
      writes.push({ path: pathname, body });
      state.taps += 1;
      const [level, meter] = [
        [0, 5],
        [2, 65],
      ][state.taps - 1] ?? [3, 100];
      const found = state.taps >= 3;
      const round: Round = {
        ...state.rounds[0],
        state: found ? 'FOUND' : 'HIDDEN',
        taps: [...state.rounds[0].taps, body],
        tapCount: state.taps,
        bestLevel: level,
        heart: found ? { x: 120, y: 90 } : null,
        foundAt: found ? CREATED_AT : null,
      };
      state.rounds = [round];
      await route.fulfill({ json: { level, meter, found, round } });
      return;
    }
    if (method === 'POST' && pathname === `${SPACE_PATH}/attachments`) {
      await route.fulfill({
        status: 201,
        json: {
          attachment: attachment('PENDING'),
          method: 'STREAM',
          requiredHeaders: { 'Content-Type': 'image/png' },
          uploadUrl: `${SPACE_PATH}/attachments/${PHOTO_ID}/content`,
        },
      });
      return;
    }
    const photoPath = pathname.match(
      /\/attachments\/([^/]+)(?:\/(content|finalize|read-access))?$/,
    );
    if (photoPath && photoPath[1] === PHOTO_ID) {
      const action = photoPath[2];
      if (action === 'content' && method === 'PUT') {
        state.uploaded = true;
        await route.fulfill({ status: 204 });
      } else if (action === 'content' && method === 'GET') {
        await route.fulfill({ contentType: photo.type, body: photo.body });
      } else if (action === 'finalize' && method === 'POST') {
        await route.fulfill({ json: attachment('READY') });
      } else if (action === 'read-access' && method === 'POST') {
        await route.fulfill({
          json: {
            method: 'STREAM',
            url: `${SPACE_PATH}/attachments/${PHOTO_ID}/content`,
          },
        });
      } else if (!action && method === 'GET') {
        await route.fulfill({ json: attachment('READY') });
      } else {
        unexpected.push(`${method} ${pathname}`);
        await route.fulfill({ status: 500, json: { code: 'E2E_UNEXPECTED' } });
      }
      return;
    }
    if (method === 'GET' && pathname in responses) {
      await route.fulfill({ json: responses[pathname] });
      return;
    }
    if (await fulfillNoOccasionSources(route)) return;
    unexpected.push(`${method} ${pathname}`);
    await route.fulfill({
      status: 500,
      json: { code: 'E2E_UNEXPECTED_REQUEST' },
    });
  });
  return { unexpected, writes, state };
}

async function openHeartHunt(page: Page) {
  await page.goto('/games');
  await page.getByLabel(de.login.email).fill('lea@example.org');
  await page.getByLabel(de.login.password).fill('a-long-enough-test-password');
  await page.getByRole('button', { name: de.login.submit }).click();
  const entry = page.getByRole('link', {
    name: new RegExp(games.entries.heartHunt.title),
  });
  await expect(entry).toBeVisible();
  await expect(entry).toContainText(games.entries.heartHunt.role);
  await entry.click();
}

async function capture(page: Page, info: TestInfo, name: string) {
  const output = info.outputPath(name);
  await page.screenshot({ path: output, fullPage: true });
  if (process.env.VISUAL_EVIDENCE_DIR) {
    fs.mkdirSync(process.env.VISUAL_EVIDENCE_DIR, { recursive: true });
    fs.copyFileSync(output, path.join(process.env.VISUAL_EVIDENCE_DIR, name));
  }
}

async function expectReflow(page: Page) {
  const dimensions = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.width + 1);
}

for (const scenario of [
  { width: 390, theme: 'light', reduce: false },
  { width: 360, theme: 'dark', reduce: true },
] as const) {
  test(`seeker clears fog, reads the warmth, finds the heart and swaps roles at ${scenario.width}px ${scenario.theme}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: scenario.width, height: 900 });
    await page.emulateMedia({
      colorScheme: scenario.theme,
      reducedMotion: scenario.reduce ? 'reduce' : 'no-preference',
    });
    const network = await installMocks(page, [seekerRound()], {
      body: SCENE_PHOTO,
      type: 'image/jpeg',
    });
    await openHeartHunt(page);

    await expect(
      page.getByRole('heading', {
        name: localized(copy.seek.title, { name: 'Alex' }),
      }),
    ).toBeVisible();
    // Before it is found the heart is nowhere in the page.
    await expect(page.locator('.heart-hunt-heart')).toHaveCount(0);
    await expect(page.locator('.heart-hunt-fog')).toBeVisible();
    await expect(page.getByText(copy.seek.tapHint)).toBeVisible();
    await capture(
      page,
      info,
      `heart-hunt-seek-${scenario.width}-${scenario.theme}.png`,
    );

    const frame = page.getByRole('button', { name: copy.seek.photoLabel });
    await frame.click({ position: { x: 10, y: 10 } });
    await expect(page.getByText(copy.warmth.cold)).toBeVisible();
    await expect(page.locator('.heart-hunt-heart')).toHaveCount(0);
    await frame.click({ position: { x: 60, y: 80 } });
    await expect(
      page.getByText(copy.warmth.warm, { exact: true }),
    ).toBeVisible();
    // The warmth fill scales along its track to the meter (Motion Contract
    // M6, #2080): 65 % of the track, never a width change.
    await expect
      .poll(() =>
        page.locator('.heart-hunt-meter b').evaluate((fill) => {
          const track = fill.parentElement?.getBoundingClientRect();
          const box = fill.getBoundingClientRect();
          return {
            ratio: track ? Math.round((box.width / track.width) * 100) : 0,
            starts: track ? Math.abs(box.left - track.left) < 1 : false,
            width: fill.offsetWidth === fill.parentElement?.clientWidth,
          };
        }),
      )
      .toEqual({ ratio: 65, starts: true, width: true });
    await capture(
      page,
      info,
      `heart-hunt-warm-${scenario.width}-${scenario.theme}.png`,
    );

    await frame.click({ position: { x: 40, y: 40 } });
    await expect(
      page.getByRole('heading', { name: copy.found.title }),
    ).toBeVisible();
    // After the find the seeker sees their own search trail (#2485, PO
    // 2026-12-02): one line in their own colour, ending at the heart. With
    // reduced motion it appears only on request.
    const replayOwn = page.getByRole('button', { name: copy.trail.replay });
    await expect(replayOwn).toHaveCount(1);
    if (scenario.reduce) {
      await expect(page.locator('.heart-hunt-trail')).toHaveCount(0);
      await replayOwn.click();
    }
    await expect(page.locator('.heart-hunt-trail.person-role-own')).toHaveCount(
      1,
    );
    await expect(page.locator('.heart-hunt-trail-point')).toHaveCount(3);
    await expect(page.locator('.heart-hunt-trail-line')).toHaveCount(1);
    await expect(page.locator('.heart-hunt-trail')).toHaveText('');
    await expect(
      page.getByText(localized(copy.trail.summaryOwn_other, { count: '3' })),
    ).toBeVisible();
    await expect(page.locator('.heart-hunt-heart.is-trail-end')).toHaveCSS(
      'opacity',
      '1',
      { timeout: 5000 },
    );
    await expect(
      page.getByText(
        localized(copy.found.bodySeeker, {
          name: 'Alex',
          place: copy.places.topLeft,
        }),
      ),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: copy.found.keep }),
    ).toBeVisible();
    await capture(
      page,
      info,
      `heart-hunt-found-${scenario.width}-${scenario.theme}.png`,
    );
    await expectReflow(page);

    expect(network.writes.map((write) => write.path)).toEqual([
      `${GAME_PATH}/rounds/${ROUND_ID}/taps`,
      `${GAME_PATH}/rounds/${ROUND_ID}/taps`,
      `${GAME_PATH}/rounds/${ROUND_ID}/taps`,
    ]);
    for (const write of network.writes) {
      const tap = write.body as { x: number; y: number };
      expect(tap.x).toBeGreaterThanOrEqual(0);
      expect(tap.x).toBeLessThanOrEqual(1000);
    }

    await page.getByRole('button', { name: copy.found.swap }).click();
    await expect(
      page.getByRole('heading', {
        name: localized(copy.hide.title, { name: 'Alex' }),
      }),
    ).toBeVisible();
    expect(network.unexpected).toEqual([]);
  });
}

test('hider picks a photo, moves the heart, sends it and then waits', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  const network = await installMocks(page, []);
  await openHeartHunt(page);

  await expect(
    page.getByRole('heading', {
      name: localized(copy.hide.title, { name: 'Alex' }),
    }),
  ).toBeVisible();
  await page
    .locator('#heart-hunt-photo')
    .setInputFiles({ name: 'tag.png', mimeType: 'image/png', buffer: PHOTO });
  await expect(page.getByText(copy.hide.placeHint)).toBeVisible();
  const send = page.getByRole('button', {
    name: localized(copy.hide.send, { name: 'Alex' }),
  });
  await expect(send).toBeDisabled();

  const frame = page.getByRole('button', { name: copy.hide.photoLabel });
  await frame.click({ position: { x: 50, y: 60 } });
  await expect(page.locator('.heart-hunt-heart')).toHaveCount(1);
  // The heart can still be moved before it is sent.
  await frame.click({ position: { x: 120, y: 160 } });
  await expect(page.locator('.heart-hunt-heart')).toHaveCount(1);
  await expect(page.getByText(copy.hide.placed)).toBeVisible();
  await capture(page, info, 'heart-hunt-hide-390-light.png');
  await send.click();

  await expect(
    page.getByRole('heading', {
      name: localized(copy.waiting.title, { name: 'Alex' }),
    }),
  ).toBeVisible();
  const created = network.writes.find(
    (write) => write.path === `${GAME_PATH}/rounds`,
  );
  const body = created?.body as {
    attachmentId: string;
    heart: { x: number; y: number };
  };
  expect(body.attachmentId).toBe(PHOTO_ID);
  expect(body.heart.x).toBeGreaterThan(0);
  expect(body.heart.y).toBeGreaterThan(body.heart.x);
  expect(network.state.uploaded).toBe(true);
  expect(network.unexpected).toEqual([]);
});

// A search over the cabin photo: sky, lake, reeds, roof, then the window.
const TRAIL: { x: number; y: number }[] = [
  { x: 180, y: 150 },
  { x: 300, y: 820 },
  { x: 880, y: 700 },
  { x: 640, y: 330 },
  { x: 735, y: 540 },
  { x: 690, y: 470 },
  { x: 670, y: 486 },
];
const HEART = { x: 668, y: 482 };

function foundRound(role: Round['role']): Round {
  return {
    ...seekerRound(),
    role,
    state: 'FOUND',
    taps: TRAIL,
    tapCount: TRAIL.length,
    bestLevel: 3,
    heart: HEART,
    foundAt: CREATED_AT,
    deleteAfter: '2026-11-30T08:00:00Z',
  };
}

/** The drawn share of the trail line, 0 (nothing) .. 1 (complete). */
function drawnShare(page: Page) {
  return page
    .locator('.heart-hunt-trail-line')
    .evaluate(
      (line) => 1 - Number.parseFloat(getComputedStyle(line).strokeDashoffset),
    );
}

// #2485: after the find the hider watches the partner's search drawn as one
// line over the photo (Product Owner review 2026-12-02: a line, no numbers).
for (const scenario of [
  { width: 360, theme: 'light', reduce: false },
  { width: 360, theme: 'dark', reduce: true },
  { width: 390, theme: 'light', reduce: false },
  { width: 390, theme: 'dark', reduce: false },
  { width: 430, theme: 'light', reduce: false },
  { width: 430, theme: 'dark', reduce: false },
  { width: 1280, theme: 'light', reduce: false },
  { width: 1280, theme: 'dark', reduce: true },
  // The seeker sees their own search the same way (PO 2026-12-02).
  { width: 390, theme: 'light', reduce: false, seeker: true },
  { width: 430, theme: 'dark', reduce: true, seeker: true },
] as const) {
  const seeker = 'seeker' in scenario;
  const suffix = `${seeker ? 'seeker-' : ''}${scenario.width}-${scenario.theme}${scenario.reduce ? '-reduced' : ''}`;
  test(`${seeker ? 'seeker' : 'hider'} replays the search line at ${scenario.width}px ${scenario.theme}${scenario.reduce ? ' reduced motion' : ''}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: scenario.width, height: 900 });
    await page.emulateMedia({
      colorScheme: scenario.theme,
      reducedMotion: scenario.reduce ? 'reduce' : 'no-preference',
    });
    const network = await installMocks(
      page,
      [foundRound(seeker ? 'SEEKER' : 'HIDER')],
      {
        body: SCENE_PHOTO,
        type: 'image/jpeg',
      },
    );
    await openHeartHunt(page);

    await expect(
      page.getByRole('heading', { name: copy.found.title }),
    ).toBeVisible();
    await expect(
      page.getByText(
        localized(
          seeker ? copy.trail.summaryOwn_other : copy.trail.summary_other,
          {
            name: 'Alex',
            count: String(TRAIL.length),
          },
        ),
      ),
    ).toBeVisible();
    await expect(
      page.getByRole('img', {
        name: seeker
          ? copy.trail.photoLabelOwn
          : localized(copy.trail.photoLabel, { name: 'Alex' }),
      }),
    ).toBeVisible();
    await expect(page.locator('.heart-hunt-photo')).toHaveJSProperty(
      'complete',
      true,
    );
    const replay = page.getByRole('button', { name: copy.trail.replay });
    const heart = page.locator('.heart-hunt-heart');
    const trailLayer = page.locator('.heart-hunt-trail');
    const box = await replay.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    if (scenario.reduce) {
      // Reduced motion: photo and heart only; the line comes on request.
      await expect(trailLayer).toHaveCount(0);
      await expect(heart).toHaveCSS('opacity', '1');
      await capture(page, info, `heart-hunt-trail-before-${suffix}.png`);
      await replay.click();
    }

    // One line in the searcher's colour, soft points, no numbers.
    await expect(
      page.locator(
        `.heart-hunt-trail.person-role-${seeker ? 'own' : 'partner'}`,
      ),
    ).toBeVisible();
    await expect(page.locator('.heart-hunt-trail-line')).toHaveCount(1);
    await expect(page.locator('.heart-hunt-trail-point')).toHaveCount(
      TRAIL.length,
    );
    await expect(trailLayer).toHaveText('');

    // Nothing is clipped: every point and the heart lie fully inside the frame.
    const clear = await page.evaluate(() => {
      const frame = document
        .querySelector('.heart-hunt-found .heart-hunt-frame')
        ?.getBoundingClientRect();
      const marks = [
        ...document.querySelectorAll('.heart-hunt-trail-point'),
        document.querySelector('.heart-hunt-heart'),
      ];
      return marks.map((mark) => {
        const box = mark?.getBoundingClientRect();
        return Boolean(
          frame &&
            box &&
            box.left >= frame.left &&
            box.right <= frame.right &&
            box.top >= frame.top &&
            box.bottom <= frame.bottom,
        );
      });
    });
    expect(clear).toEqual([...TRAIL.map(() => true), true]);

    const layerOpacity = () =>
      trailLayer.evaluate((node) => Number(getComputedStyle(node).opacity));
    if (scenario.reduce) {
      // Complete and still: no animation runs, and the line stays.
      expect(await drawnShare(page)).toBe(1);
      expect(
        await page
          .locator('.heart-hunt-found .heart-hunt-frame')
          .evaluate((frame) =>
            frame
              .getAnimations({ subtree: true })
              .map((animation) => (animation as CSSAnimation).animationName),
          ),
      ).toEqual([]);
      await page.waitForTimeout(500);
      expect(await layerOpacity()).toBe(1);
      await expect(heart).toHaveCSS('opacity', '1');
    } else {
      // The opening sequence: draw, heart, a bounded heartbeat, fade out.
      await expect.poll(() => drawnShare(page), { timeout: 5000 }).toBe(1);
      await expect(heart).toHaveCSS('opacity', '1', { timeout: 5000 });
      const beats = await heart.evaluate((node) =>
        node
          .getAnimations()
          .filter(
            (animation) =>
              (animation as CSSAnimation).animationName ===
              'eimir-motion-heart-hunt-heart-beat',
          )
          .map((animation) => animation.effect?.getTiming().iterations),
      );
      expect(beats).toEqual([2]);
      await expect.poll(layerOpacity, { timeout: 8000 }).toBe(0);
      await expect(heart).toHaveCSS('opacity', '1');
      await capture(page, info, `heart-hunt-trail-faded-${suffix}.png`);

      // Replay. Hold every animation at chosen moments so the evidence
      // frames are deterministic, then let the sequence finish.
      await replay.click();
      await expect.poll(layerOpacity).toBe(1);
      const holdAt = (moment: 'draw' | 'beat') =>
        page.evaluate((which) => {
          const animations = document.getAnimations();
          const timing = (name: string) =>
            animations
              .find(
                (animation) =>
                  (animation as CSSAnimation).animationName === name,
              )
              ?.effect?.getTiming();
          const draw = timing('eimir-motion-heart-hunt-trail-draw');
          const beat = timing('eimir-motion-heart-hunt-heart-beat');
          const at =
            which === 'draw'
              ? Number(draw?.duration ?? 0) / 2
              : Number(beat?.delay ?? 0) + Number(beat?.duration ?? 0) / 4;
          for (const animation of animations) {
            animation.pause();
            animation.currentTime = at;
          }
        }, moment);
      await holdAt('draw');
      const half = await drawnShare(page);
      expect(half).toBeGreaterThan(0.2);
      expect(half).toBeLessThan(0.8);
      expect(
        await heart.evaluate((node) => Number(getComputedStyle(node).opacity)),
      ).toBeLessThan(1);
      // Tap points ahead of the line stay hidden; the first one is there.
      const pointOpacity = await page
        .locator('.heart-hunt-trail-point')
        .evaluateAll((points) =>
          points.map((point) => Number(getComputedStyle(point).opacity)),
        );
      expect(pointOpacity[0]).toBeGreaterThan(0);
      expect(pointOpacity.at(-1)).toBe(0);
      await capture(page, info, `heart-hunt-trail-mid-${suffix}.png`);

      await holdAt('beat');
      expect(await drawnShare(page)).toBe(1);
      expect(await layerOpacity()).toBe(1);
      const scale = await heart.evaluate(
        (node) => new DOMMatrix(getComputedStyle(node).transform).a,
      );
      expect(scale).toBeGreaterThan(1.35);
      await capture(page, info, `heart-hunt-trail-pulse-${suffix}.png`);
      await page.evaluate(() => {
        for (const animation of document.getAnimations()) animation.play();
      });
      await expect.poll(layerOpacity, { timeout: 8000 }).toBe(0);
      await expect(heart).toHaveCSS('opacity', '1');
      await replay.focus();
      await expect(replay).toBeFocused();
    }
    await capture(page, info, `heart-hunt-trail-${suffix}.png`);
    await expectReflow(page);
    expect(network.writes).toEqual([]);
    expect(network.unexpected).toEqual([]);
  });
}
