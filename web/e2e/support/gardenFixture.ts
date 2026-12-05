import fs from 'node:fs';
import path from 'node:path';
import { expect, type Page, type TestInfo } from '@playwright/test';
import de from '../../src/i18n/locales/de';
import games from '../../src/i18n/locales/games';
import { fulfillDefaultAppIcon } from './appIcon';
import { fulfillGameNoticesRead } from './gameNotices';
import { fulfillNoOccasionSources } from './occasionSources';
import { CAPABILITIES } from './storyTimelineFixture';

export const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111';
export const PARTNER_ID = '44444444-4444-4444-8444-444444444444';
export const SPACE_ID = '22222222-2222-4222-8222-222222222222';
export const SPACE_PATH = `/api/v1/spaces/${SPACE_ID}`;
export const GARDEN_PATH = `${SPACE_PATH}/games/garden`;
export const CREATED_AT = '2026-10-17T08:00:00Z';
export const SEED_ID = '55555555-5555-4555-8555-555555555555';
export const BLOOM_ID = '66666666-6666-4666-8666-666666666666';
export const copy = games.garden;

export function fill(
  template: string,
  values: Record<string, string | number>,
) {
  return Object.entries(values).reduce(
    (text, [key, value]) => text.replace(`{{${key}}}`, String(value)),
    template,
  );
}

export const bloom = {
  id: BLOOM_ID,
  species: 'STARFLOWER',
  words: 'FOR_YOU',
  senderId: PARTNER_ID,
  sentOn: '2026-11-08',
  stage: 3,
  slot: 0,
};

export function gardenView(overrides: Record<string, unknown> = {}) {
  return {
    localDate: '2026-11-16',
    plants: [bloom],
    incoming: {
      id: SEED_ID,
      species: 'BELLFLOWER',
      words: 'LOOKING_FORWARD',
      senderId: PARTNER_ID,
      sentOn: '2026-11-16',
      stage: 0,
      slot: null,
    },
    sentToday: null,
    partnerSentToday: true,
    sharedToday: false,
    wateredToday: null,
    partnerWateredToday: null,
    offer: ['POPPY', 'BELLFLOWER', 'STARFLOWER'],
    sleeping: false,
    reunionOn: null,
    reunionToday: false,
    ...overrides,
  };
}

export const MEMORY_ID = '88888888-8888-4888-8888-888888888888';
export const UPLOAD_ID = '99999999-9999-4999-8999-999999999999';

export async function installMocks(
  page: Page,
  initial: ReturnType<typeof gardenView> = gardenView(),
  { birthdays = {} }: { birthdays?: Record<string, string> } = {},
) {
  const unexpected: string[] = [];
  const writes: string[] = [];
  const moment: {
    bytes: Buffer | null;
    create: Record<string, unknown> | null;
  } = { bytes: null, create: null };
  let garden = initial;
  const planted = { ...gardenView().incoming, slot: 1, stage: 0 };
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
    // The garden reads the couple's Milestones for its memory corner.
    [`${SPACE_PATH}/milestones`]: {
      items: [],
      hasMore: false,
      nextCursor: null,
    },
    // Already on Wir, so the one-time Wir offer (wir-garden.spec.ts) stays away.
    [`${SPACE_PATH}/dashboard/preferences`]: {
      items: [{ moduleKey: 'shared_garden', visible: true }],
    },
  };
  for (const [id, displayName] of [
    [ACCOUNT_ID, 'Lea'],
    [PARTNER_ID, 'Alex'],
  ]) {
    responses[`${SPACE_PATH}/profiles/${id}`] = {
      id,
      accountId: id,
      displayName,
      birthday: birthdays[id] ?? null,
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
    const pathname = new URL(request.url()).pathname;
    const method = request.method();
    if (method === 'POST' && pathname === '/api/v1/auth/sign-in') {
      await route.fulfill({
        json: {
          account: { id: ACCOUNT_ID, displayName: 'Lea' },
          tokens: {
            accessToken: 'garden-test-access-token',
            refreshToken: 'garden-test-refresh-token',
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
    const upload = {
      id: UPLOAD_ID,
      status: 'READY',
      mediaType: 'IMAGE',
      mimeType: 'image/png',
      size: moment.bytes?.length ?? 1,
      width: 1080,
      height: 667,
      version: 1,
      hasThumbnail: false,
      isSensitive: false,
      createdAt: '2026-11-16T10:00:00Z',
      durationSeconds: null,
    };
    if (method === 'POST' && pathname === `${SPACE_PATH}/attachments`) {
      writes.push('POST /attachments');
      await route.fulfill({
        status: 201,
        json: {
          attachment: { ...upload, status: 'PENDING' },
          method: 'STREAM',
          requiredHeaders: {},
          uploadUrl: `${SPACE_PATH}/attachments/${UPLOAD_ID}/content`,
        },
      });
      return;
    }
    if (pathname.startsWith(`${SPACE_PATH}/attachments/${UPLOAD_ID}`)) {
      if (method === 'PUT') {
        moment.bytes = request.postDataBuffer() ?? Buffer.alloc(0);
        await route.fulfill({ status: 204 });
        return;
      }
      await route.fulfill({ json: upload });
      return;
    }
    const memory = {
      id: MEMORY_ID,
      spaceId: SPACE_ID,
      authorId: ACCOUNT_ID,
      author: { id: ACCOUNT_ID, displayName: 'Lea' },
      title: copy.reunion.memoryTitle,
      body: copy.reunion.memoryBody,
      tags: [],
      happenedOn: '2026-11-16',
      createdAt: '2026-11-16T10:00:00Z',
      updatedAt: '2026-11-16T10:00:00Z',
      version: 1,
      capabilities: CAPABILITIES,
      selectedCoverAttachmentId: UPLOAD_ID,
      attachments: [],
    };
    if (method === 'POST' && pathname === `${SPACE_PATH}/memories`) {
      writes.push('POST /memories');
      moment.create = request.postDataJSON() as Record<string, unknown>;
      await route.fulfill({ status: 201, json: memory });
      return;
    }
    if (pathname === `${SPACE_PATH}/memories/${MEMORY_ID}/attachments`) {
      writes.push(`${method} /memories/attachments`);
      await route.fulfill({
        json: {
          ...memory,
          version: 2,
          attachments: [{ ...upload, position: 0, canEditSensitivity: true }],
        },
      });
      return;
    }
    if (method === 'GET' && pathname === `${GARDEN_PATH}/history`) {
      await route.fulfill({
        json: { items: [], nextCursor: null, hasMore: false },
      });
      return;
    }
    if (pathname.startsWith(GARDEN_PATH)) {
      if (method !== 'GET')
        writes.push(`${method} ${pathname.slice(GARDEN_PATH.length)}`);
      if (
        method === 'POST' &&
        pathname === `${GARDEN_PATH}/seeds/${SEED_ID}/plant`
      ) {
        garden = gardenView({ incoming: null, plants: [bloom, planted] });
      } else if (method === 'POST' && pathname === `${GARDEN_PATH}/seeds`) {
        const body = request.postDataJSON() as {
          species: string;
          words: string | null;
        };
        expect(body).toEqual({ species: 'POPPY', words: 'MISS_YOU' });
        garden = gardenView({
          incoming: null,
          plants: [bloom, { ...planted, stage: 1 }],
          sentToday: {
            id: '77777777-7777-4777-8777-777777777777',
            species: 'POPPY',
            words: 'MISS_YOU',
            senderId: ACCOUNT_ID,
            sentOn: '2026-11-16',
            stage: 0,
            slot: null,
          },
          sharedToday: true,
        });
      } else if (method === 'POST' && pathname === `${GARDEN_PATH}/waterings`) {
        garden = { ...garden, wateredToday: BLOOM_ID };
      } else if (method !== 'GET') {
        unexpected.push(`${method} ${pathname}`);
      }
      await route.fulfill({ json: garden });
      return;
    }
    if (method !== 'GET') writes.push(`${method} ${pathname}`);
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
  return {
    unexpected,
    writes,
    moment,
    /** The next read (for example the live sync) answers with this view. */
    update: (next: ReturnType<typeof gardenView>) => {
      garden = next;
    },
  };
}

export async function openGarden(page: Page) {
  await page.goto('/games');
  await page.getByLabel(de.login.email).fill('lea@example.org');
  await page.getByLabel(de.login.password).fill('a-long-enough-test-password');
  await page.getByRole('button', { name: de.login.submit }).click();
  const entry = page.getByRole('link', {
    name: new RegExp(games.entries.garden.title),
  });
  await expect(entry).toBeVisible();
  await entry.click();
  await expect(page).toHaveURL(/\/games\/garden$/);
}

export async function expectReflow(page: Page) {
  const dimensions = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.width + 1);
}

export async function capture(page: Page, info: TestInfo, name: string) {
  const output = info.outputPath(name);
  await page.screenshot({ path: output, fullPage: true });
  if (process.env.VISUAL_EVIDENCE_DIR) {
    fs.mkdirSync(process.env.VISUAL_EVIDENCE_DIR, { recursive: true });
    fs.copyFileSync(output, path.join(process.env.VISUAL_EVIDENCE_DIR, name));
  }
}
