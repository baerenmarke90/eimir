import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import de from '../../src/i18n/locales/de';
import en from '../../src/i18n/locales/en.json' with { type: 'json' };
import m5s3 from '../../src/i18n/locales/m5s3';
import momentEditor from '../../src/i18n/locales/momentEditor';
import copy from '../../src/i18n/locales/restingPlan';
import { fulfillDefaultAppIcon } from '../support/appIcon';
import AxeBuilder from '../support/axe';
import { fulfillFreeEntitlements } from '../support/freeEntitlements';
import { chooseItemMenuRow, openItemMenu } from '../support/itemMenu';
import { fulfillNoOccasionSources } from '../support/occasionSources';
import { mockEmptyPartnerNickname } from '../support/partnerNickname';
import {
  fulfillEmptyMomentPlaces,
  fulfillUnconfiguredPhotoSources,
} from '../support/photoSources';
import { fulfillEmptyPlanComments } from '../support/planComments';
import {
  fulfillDefaultProductContext,
  fulfillNoWishSelectionRound,
} from '../support/productContext';
import { captureScreenshot } from '../support/storyTimelineFixture';

/*
 * A Plan rests with its Wish instead of being deleted: return and Undo, the
 * resting row and its read-only page, planning again, unlinking, deleting for
 * good and linking another Plan, against a small stateful server.
 */

const LEA = '11111111-1111-4111-8111-111111111111';
const ALEX = '11111111-1111-4111-8111-111111111112';
const SPACE = '22222222-2222-4222-8222-222222222222';
const WISH = '55555555-5555-4555-8555-555555555551';
const PLAN = '44444444-4444-4444-8444-444444444441';
const OTHER = '44444444-4444-4444-8444-444444444442';
const PLACE = '66666666-6666-4666-8666-666666666661';
const PHOTO = '77777777-7777-4777-8777-777777777771';
const FILE = '77777777-7777-4777-8777-777777777772';
const BASE = `/api/v1/spaces/${SPACE}`;
const NOW = new Date().toISOString();
const text = {
  wish: 'A weekend at the water',
  wishBody: 'Just the two of us, a lake and no alarm clock.',
  plan: 'Weekend at the lake',
  planBody: 'Arrive Friday evening, home on Sunday.',
  place: 'House at the lake',
  file: 'Booking.pdf',
  first: 'I will bring the blankets.',
  second: 'And I the cake!',
  other: 'Cabin in the mountains',
  preview: 'A surprise',
  tag: 'lake',
};

function isoDay(offset: number): string {
  const day = new Date();
  day.setDate(day.getDate() + offset);
  return new Date(day.getTime() - day.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 10);
}

interface Server {
  planVersion: number;
  wishVersion: number;
  state: 'OPEN' | 'RESTING' | 'UNLINKED' | 'GONE' | 'LINKED_OTHER';
  completed: boolean;
  discreet: boolean;
  schedule: { plannedOn: string | null };
  conflict: boolean;
  requests: { method: string; path: string; body: unknown }[];
  unexpected: string[];
}

const author = (id: string) => ({
  id,
  displayName: id === LEA ? 'Lea' : 'Alex',
});

function photo(id: string) {
  return {
    id,
    position: 0,
    status: 'READY',
    mediaType: 'IMAGE',
    mimeType: 'image/webp',
    size: 1,
    width: 800,
    height: 600,
    hasThumbnail: false,
    isSensitive: false,
    canEditSensitivity: true,
  };
}

function planBody(server: Server, open = server.state !== 'RESTING') {
  const { plannedOn } = server.schedule;
  return {
    id: PLAN,
    spaceId: SPACE,
    createdBy: LEA,
    sourceWishId: server.state === 'UNLINKED' ? null : WISH,
    placeId: PLACE,
    title: text.plan,
    tags: [text.tag],
    description: text.planBody,
    selectedCoverAttachmentId: PHOTO,
    coverAttachment: photo(PHOTO),
    attachments: [photo(PHOTO)],
    fileAttachments: [{ id: FILE, name: text.file, size: 48_000 }],
    status: open && plannedOn ? 'PLANNED' : 'IDEA',
    plannedOn: open ? plannedOn : null,
    plannedStart: null,
    plannedEnd: null,
    plannedUntil: null,
    experiencedOn: null,
    anticipation: 'AUTOMATIC',
    discreet: server.discreet,
    discreetTitleMode: 'PREVIEW',
    previewTitle: server.discreet ? text.preview : null,
    version: server.planVersion,
    createdAt: NOW,
    updatedAt: NOW,
    creator: author(LEA),
    capabilities: {
      canEdit: open,
      canDelete: open && server.state === 'UNLINKED',
      canComment: open,
    },
  };
}

function otherPlan(server: Server) {
  return {
    ...planBody(server, true),
    id: OTHER,
    title: text.other,
    sourceWishId: server.state === 'LINKED_OTHER' ? WISH : null,
    placeId: null,
    status: 'IDEA',
    plannedOn: null,
    attachments: [],
    coverAttachment: null,
    fileAttachments: [],
    tags: [],
    discreet: false,
    version: 1,
  };
}

function wishBody(server: Server) {
  const planned = server.state === 'OPEN' || server.state === 'LINKED_OTHER';
  return {
    id: WISH,
    spaceId: SPACE,
    createdBy: LEA,
    title: text.wish,
    description: text.wishBody,
    tags: [],
    status: server.completed ? 'COMPLETED' : planned ? 'PLANNED' : 'OPEN',
    version: server.wishVersion,
    createdAt: NOW,
    updatedAt: NOW,
    creator: author(LEA),
    capabilities: { canEdit: true, canDelete: !planned, canComment: false },
    followedFromWishId: null,
    seriesId: WISH,
    seriesPosition: 1,
    plan:
      planned && !server.completed
        ? {
            id: server.state === 'OPEN' ? PLAN : OTHER,
            status: 'PLANNED',
            plannedOn: server.schedule.plannedOn,
            plannedStart: null,
            experiencedOn: null,
          }
        : null,
    hasMemory: false,
    hasRestingPlan: server.state === 'RESTING',
  };
}

async function install(page: Page, initial: Partial<Server> = {}) {
  const server: Server = {
    planVersion: 3,
    wishVersion: 2,
    state: 'RESTING',
    completed: false,
    discreet: false,
    schedule: { plannedOn: isoDay(12) },
    conflict: false,
    requests: [],
    unexpected: [],
    ...initial,
  };
  await page.route('**/api/v1/**', async (route) => {
    if (await fulfillDefaultAppIcon(route)) return;
    if (await fulfillFreeEntitlements(route, SPACE)) return;
    if (await fulfillUnconfiguredPhotoSources(route)) return;
    const request = route.request();
    const method = request.method();
    const url = new URL(request.url());
    const path = url.pathname;
    const json = (body: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify(body),
      });
    const list = (items: unknown[]) =>
      json({ items, hasMore: false, nextCursor: null });
    const is = (verb: string, target: string) =>
      method === verb && path === target;
    const conflict = () =>
      json(
        {
          type: 'conflict',
          title: 'Conflict',
          status: 409,
          detail: 'The resource was changed since it was loaded.',
          code: 'RESOURCE_VERSION_CONFLICT',
        },
        409,
      );
    if (method !== 'GET')
      server.requests.push({
        method,
        path: path.replace(BASE, '') + url.search,
        body: request.postData() ? request.postDataJSON() : null,
      });

    if (is('GET', '/api/v1/instance/status'))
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
    const tokens = {
      accessExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      accessToken: 'resting-plan-access',
      refreshExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      refreshToken: 'resting-plan-refresh',
    };
    if (is('POST', '/api/v1/auth/sign-in'))
      return json({ account: author(LEA), tokens });
    if (is('POST', '/api/v1/auth/refresh')) return json(tokens);
    if (is('GET', '/api/v1/auth/me')) return json(author(LEA));
    if (is('GET', '/api/v1/auth/capabilities'))
      return json({ serverAdmin: false });
    if (is('GET', '/api/v1/auth/memberships'))
      return json([{ role: 'MEMBER', spaceId: SPACE, status: 'ACTIVE' }]);
    if (is('GET', BASE))
      return json({ id: SPACE, createdAt: NOW, partners: [author(ALEX)] });
    if (is('GET', `${BASE}/profile`))
      return json({
        spaceId: SPACE,
        version: 1,
        relationshipStartedOn: null,
        showRelationshipDuration: false,
      });
    if (
      is('GET', `${BASE}/profile-preferences`) ||
      is('GET', `${BASE}/dashboard/preferences`)
    )
      return json({ items: [] });
    if (is('GET', `${BASE}/configuration`))
      return json({
        canManageSpaceConfiguration: true,
        dailyContextTimezone: null,
        dailyQuestionsEnabled: false,
        energyCheckInEnabled: false,
        energyVisibilityMode: 'IMMEDIATE',
        loveNotesEnabled: false,
        sharedAchievementsEnabled: false,
        spaceId: SPACE,
        supportGesturesEnabled: false,
        version: 1,
        vibeCheckEnabled: false,
        vibeVisibilityMode: 'IMMEDIATE',
      });
    if (is('GET', `${BASE}/dashboard`))
      return json({
        recentShared: [],
        relationshipDuration: null,
        retrospective: null,
        space: { partner: null, spaceId: SPACE },
        upcoming: [],
      });
    if (is('GET', `${BASE}/profiles/${LEA}`))
      return json({
        accountId: LEA,
        createdAt: NOW,
        displayName: 'Lea',
        id: LEA,
        preferences: [],
        profileAttachmentId: null,
        updatedAt: NOW,
        version: 1,
      });
    if (is('GET', `${BASE}/notifications/unread-count`))
      return json({ unreadCount: 0 });
    if (is('POST', `${BASE}/presence`)) return json({ state: null });
    if (
      is('GET', `${BASE}/link-previews`) ||
      is('POST', `${BASE}/link-previews`)
    )
      return json({ items: [] });
    const place = {
      id: PLACE,
      spaceId: SPACE,
      createdBy: LEA,
      name: text.place,
      version: 1,
      createdAt: NOW,
      updatedAt: NOW,
      creator: author(LEA),
      capabilities: { canEdit: true, canDelete: true, canComment: false },
    };
    if (is('GET', `${BASE}/places`)) return list([place]);
    if (is('GET', `${BASE}/places/${PLACE}`)) return json(place);
    if (is('POST', `${BASE}/attachments/${PHOTO}/read-access`))
      return json({
        method: 'STREAM',
        url: `${BASE}/attachments/${PHOTO}/content`,
        expiresAt: null,
      });
    if (is('GET', `${BASE}/attachments/${PHOTO}/content`))
      return route.fulfill({
        contentType: 'image/webp',
        body: readFileSync(
          new URL('../fixtures/recap-lake.webp', import.meta.url),
        ),
      });
    if (is('GET', `${BASE}/plans/${PLAN}/comments`))
      return list(
        [text.first, text.second].map((body, index) => ({
          id: `88888888-8888-4888-8888-88888888888${index}`,
          spaceId: SPACE,
          authorId: index ? LEA : ALEX,
          body,
          version: 1,
          createdAt: NOW,
          updatedAt: NOW,
          author: author(index ? LEA : ALEX),
        })),
      );
    if (await fulfillEmptyPlanComments(route)) return;

    const contents = { photos: 3, files: 1, comments: 2 };
    if (is('GET', `${BASE}/wishes/${WISH}`)) return json(wishBody(server));
    if (is('GET', `${BASE}/wishes`)) return list([wishBody(server)]);
    if (is('GET', `${BASE}/plans`))
      return list(server.state === 'OPEN' ? [planBody(server)] : []);
    if (is('GET', `${BASE}/plans/${PLAN}`))
      return server.state === 'OPEN' || server.state === 'UNLINKED'
        ? json(planBody(server))
        : json({ status: 404, code: 'PLAN_NOT_FOUND', title: 'x' }, 404);
    if (is('GET', `${BASE}/plans/${OTHER}`)) return json(otherPlan(server));
    if (is('GET', `${BASE}/plans/${PLAN}/contents`)) return json(contents);
    if (is('GET', `${BASE}/wishes/${WISH}/resting-plan`))
      return json({
        restingPlan:
          server.state === 'RESTING'
            ? {
                plan: planBody(server, false),
                formerPlannedOn: server.schedule.plannedOn,
                formerPlannedUntil: null,
                formerPlannedStart: null,
                formerPlannedEnd: null,
                restingSince: NOW,
                contents,
              }
            : null,
      });
    if (is('GET', `${BASE}/wishes/${WISH}/reminder`))
      return json({ dueAt: null });
    if (is('GET', `${BASE}/wishes/${WISH}/date-proposal`))
      return json({ canPropose: false, proposal: null });

    if (
      server.conflict &&
      ['POST', 'DELETE'].includes(method) &&
      /\/(plans|wishes)\//.test(path)
    )
      return conflict();
    if (is('POST', `${BASE}/plans/${PLAN}/return-to-wish`)) {
      server.state = 'RESTING';
      server.planVersion += 1;
      server.wishVersion += 1;
      return json({
        wish: wishBody(server),
        removedPlanId: PLAN,
        restingPlanVersion: server.planVersion,
      });
    }
    if (is('POST', `${BASE}/wishes/${WISH}/resting-plan/restore`)) {
      const body = request.postDataJSON();
      server.state = 'OPEN';
      server.planVersion += 1;
      server.wishVersion += 1;
      if (body.when === 'NONE') server.schedule.plannedOn = null;
      if (body.when === 'SCHEDULE')
        server.schedule.plannedOn = body.schedule.plannedOn;
      return json({ wish: wishBody(server), plan: planBody(server) });
    }
    if (is('DELETE', `${BASE}/wishes/${WISH}/resting-plan`)) {
      server.state = 'GONE';
      return route.fulfill({ status: 204 });
    }
    if (is('DELETE', `${BASE}/plans/${PLAN}/wish`)) {
      server.state = 'UNLINKED';
      server.planVersion += 1;
      server.wishVersion += 1;
      return json({ wish: wishBody(server), plan: planBody(server) });
    }
    if (is('POST', `${BASE}/plans/${PLAN}/wish`)) {
      server.state = 'OPEN';
      server.planVersion += 1;
      server.wishVersion += 1;
      return json({ wish: wishBody(server), plan: planBody(server) });
    }
    if (is('POST', `${BASE}/plans/${OTHER}/wish`)) {
      server.state = 'LINKED_OTHER';
      return json({ wish: wishBody(server), plan: otherPlan(server) });
    }
    if (is('DELETE', `${BASE}/plans/${PLAN}`)) {
      server.state = 'GONE';
      return route.fulfill({ status: 204 });
    }
    if (is('DELETE', `${BASE}/wishes/${WISH}`))
      return route.fulfill({ status: 204 });
    if (is('POST', `${BASE}/wishes/${WISH}/complete`)) {
      server.completed = true;
      server.wishVersion += 1;
      return json(wishBody(server));
    }
    if (await fulfillNoOccasionSources(route)) return;
    if (await fulfillNoWishSelectionRound(route)) return;
    if (
      method === 'GET' &&
      /\/(activity|tag-suggestions|collections|recaps)/.test(path)
    )
      return list([]);
    server.unexpected.push(`${method} ${path}`);
    return json(
      { status: 500, code: 'E2E_UNEXPECTED_REQUEST', title: 'x' },
      500,
    );
  });
  await mockEmptyPartnerNickname(page, SPACE, null);
  return server;
}

const WISH_PATH = `/plan/wishes/${WISH}`;
const PLAN_PATH = `/plan/plans/${PLAN}`;

async function open(
  page: Page,
  path: string,
  {
    width = 390,
    theme = 'light',
    large = false,
  }: { width?: number; theme?: 'light' | 'dark'; large?: boolean } = {},
) {
  await page.setViewportSize({ width, height: width > 900 ? 900 : 844 });
  await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
  await page.addInitScript(
    ([choice, big]) => {
      localStorage.setItem('eimir.theme', String(choice));
      if (big)
        document.addEventListener('DOMContentLoaded', () => {
          document.documentElement.style.fontSize = '200%';
        });
    },
    [theme, large] as const,
  );
  await page.goto('/plan');
  await page.getByLabel(de.login.email).fill('lea@example.org');
  await page.getByLabel(de.login.password).fill('a-long-enough-test-password');
  await page.getByRole('button', { name: de.login.submit }).click();
  await expect(page.getByLabel(de.login.email)).toHaveCount(0);
  await page.goto(path);
}

async function check(page: Page) {
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    result.violations.map((item) => [
      item.id,
      item.nodes.map((node) => node.html),
    ]),
  ).toEqual([]);
}

const writes = (server: Server) =>
  server.requests.filter(
    ({ path }) =>
      !/read-access|presence|^\/api\/v1\/auth|link-previews/.test(path),
  );
const row = (page: Page) => page.locator('.resting-plan-row');
const dialog = (page: Page) => page.locator('dialog[open]');

const LAYOUTS = [
  { width: 360, theme: 'light', large: true },
  { width: 390, theme: 'light', large: false },
  { width: 430, theme: 'dark', large: false },
  { width: 1280, theme: 'dark', large: false },
] as const;

for (const layout of LAYOUTS) {
  const name = `${layout.width}-${layout.theme}${layout.large ? '-large' : ''}`;
  test(`a resting plan on the wish reads well at ${name}`, async ({
    page,
  }, info) => {
    const server = await install(page);
    await open(page, WISH_PATH, layout);
    await expect(row(page)).toContainText(copy.row);
    await expect(row(page)).toContainText(text.plan);
    await expect(row(page)).toContainText(text.place);
    await expect(row(page).locator('img')).toBeVisible();
    const box = await row(page).boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(48);
    await check(page);
    await captureScreenshot(page, info, `resting-wish-${name}.png`);

    await openItemMenu(page);
    await expect(
      dialog(page).getByText(copy.again.action, { exact: true }),
    ).toBeVisible();
    await check(page);
    await captureScreenshot(page, info, `resting-wish-menu-${name}.png`);
    await dialog(page).getByText(copy.again.action, { exact: true }).click();
    await expect(
      dialog(page).getByRole('radio', { checked: true }),
    ).toHaveAttribute('value', 'FORMER');
    await check(page);
    await captureScreenshot(page, info, `resting-again-${name}.png`);
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);

    await row(page).click();
    await expect(page.getByText(copy.state)).toBeVisible();
    await expect(page.getByText(copy.noDate)).toBeVisible();
    await expect(page.getByText(text.first)).toBeVisible();
    await expect(page.getByText(text.file)).toBeVisible();
    // Read-only: no menu, no composer, no completion, no comment actions.
    await expect(page.locator('.item-menu-trigger')).toHaveCount(0);
    await expect(page.locator('main textarea')).toHaveCount(0);
    await expect(page.locator('.planen-complete-cta')).toHaveCount(0);
    await expect(page.locator('.plan-discussion summary')).toHaveCount(0);
    await check(page);
    await captureScreenshot(page, info, `resting-plan-${name}.png`, {
      fullPage: true,
    });
    await page.goBack();
    await expect(row(page)).toBeVisible();
    expect(writes(server)).toEqual([]);
    expect(server.unexpected).toEqual([]);
  });
}

test('returning says what ends, opens the wish and can be undone', async ({
  page,
}, info) => {
  const server = await install(page, { state: 'OPEN' });
  await open(page, PLAN_PATH);
  await openItemMenu(page);
  await captureScreenshot(page, info, 'resting-plan-menu-390-light.png');
  await dialog(page).getByText(m5s3.plan.returnToWish, { exact: true }).click();
  await expect(dialog(page)).toContainText(m5s3.plan.returnToWishConfirmBody);
  await check(page);
  await captureScreenshot(page, info, 'resting-return-390-light.png');
  await dialog(page)
    .getByRole('button', { name: m5s3.plan.returnToWish })
    .click();
  await expect(page).toHaveURL(new RegExp(`${WISH_PATH}$`));
  await expect(page.getByText(copy.returned)).toBeVisible();
  await expect(row(page)).toBeVisible();
  await captureScreenshot(page, info, 'resting-returned-390-light.png');
  await page.getByRole('button', { name: copy.undo }).click();
  await expect(page).toHaveURL(new RegExp(`${PLAN_PATH}$`));
  await expect(page.getByRole('heading', { name: text.plan })).toBeVisible();
  expect(writes(server)).toEqual([
    { method: 'POST', path: `/plans/${PLAN}/return-to-wish`, body: null },
    {
      method: 'POST',
      path: `/wishes/${WISH}/resting-plan/restore`,
      body: { planVersion: 4, when: 'FORMER' },
    },
  ]);
  expect(server.unexpected).toEqual([]);
});

test('an undo that came too late says so and changes nothing', async ({
  page,
}) => {
  const server = await install(page, { state: 'OPEN' });
  await open(page, PLAN_PATH);
  await chooseItemMenuRow(page, m5s3.plan.returnToWish);
  await dialog(page)
    .getByRole('button', { name: m5s3.plan.returnToWish })
    .click();
  await expect(page.getByText(copy.returned)).toBeVisible();
  server.conflict = true;
  await page.getByRole('button', { name: copy.undo }).click();
  await expect(page.getByText(copy.undoConflict)).toBeVisible();
  await expect(row(page)).toBeVisible();
});

for (const choice of ['FORMER', 'SCHEDULE', 'NONE'] as const)
  test(`planning again: ${choice}`, async ({ page }) => {
    const server = await install(page);
    await open(page, WISH_PATH);
    await chooseItemMenuRow(page, copy.again.action);
    const sheet = dialog(page);
    await sheet.locator(`input[value="${choice}"]`).check();
    const submit = sheet.getByRole('button', { name: copy.again.action });
    if (choice === 'SCHEDULE') {
      await submit.click();
      await expect(sheet.getByRole('alert')).toHaveText(copy.again.dateMissing);
      await sheet.locator('input[type="date"]').first().fill(isoDay(20));
    }
    await submit.click();
    await expect(page).toHaveURL(new RegExp(`${PLAN_PATH}$`));
    await expect(page.getByText(copy.restored)).toBeVisible();
    expect(writes(server)).toEqual([
      {
        method: 'POST',
        path: `/wishes/${WISH}/resting-plan/restore`,
        body: {
          planVersion: 3,
          when: choice,
          ...(choice === 'SCHEDULE'
            ? { schedule: { plannedOn: isoDay(20) } }
            : {}),
        },
      },
    ]);
  });

test('a former date in the past is not offered again', async ({ page }) => {
  await install(page, { schedule: { plannedOn: isoDay(-1) } });
  await open(page, WISH_PATH);
  await chooseItemMenuRow(page, copy.again.action);
  await expect(dialog(page).getByRole('radio')).toHaveCount(2);
  await expect(
    dialog(page).getByRole('radio', { checked: true }),
  ).toHaveAttribute('value', 'SCHEDULE');
});

test('planning again names a conflict and works offline only with a connection', async ({
  page,
  context,
}) => {
  const server = await install(page);
  await open(page, WISH_PATH);
  await expect(row(page)).toBeVisible();
  await chooseItemMenuRow(page, copy.again.action);
  await context.setOffline(true);
  const submit = dialog(page).getByRole('button', { name: copy.again.action });
  await submit.click();
  await expect(dialog(page).getByText(de.states.offline.title)).toBeVisible();
  expect(writes(server)).toEqual([]);
  await context.setOffline(false);
  server.conflict = true;
  await submit.click();
  await expect(dialog(page).getByText(de.states.conflict.title)).toBeVisible();
  expect(server.state).toBe('RESTING');
});

test('a discreet resting plan shows only its list title', async ({
  page,
}, info) => {
  await install(page, { discreet: true });
  await open(page, WISH_PATH);
  await expect(row(page)).toContainText(text.preview);
  await expect(row(page)).not.toContainText(text.place);
  await expect(row(page).locator('img')).toHaveCount(0);
  await expect(page.getByText(text.plan)).toHaveCount(0);
  await captureScreenshot(page, info, 'resting-discreet-390-light.png');
  await row(page).click();
  await expect(page.getByRole('heading', { name: text.preview })).toBeVisible();
  await expect(page.getByText(text.first)).toHaveCount(0);
  await expect(page.getByText(text.place)).toHaveCount(0);
  await check(page);
  await page.locator('.discreet-reveal-action').click();
  await expect(page.getByRole('heading', { name: text.plan })).toBeVisible();
  await expect(page.getByText(text.first)).toBeVisible();
});

test('unlinking keeps the plan in place and can be undone', async ({
  page,
}, info) => {
  const server = await install(page, { state: 'OPEN' });
  await open(page, PLAN_PATH);
  await chooseItemMenuRow(page, copy.unlink);
  await expect(page.getByText(copy.unlinked)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${PLAN_PATH}$`));
  await expect(page.locator('.plan-wish-origin')).toHaveCount(0);
  await captureScreenshot(page, info, 'resting-unlinked-390-light.png');
  await page.getByRole('button', { name: copy.undo }).click();
  await expect(page.locator('.plan-wish-origin')).toBeVisible();
  expect(writes(server).at(-1)).toEqual({
    method: 'POST',
    path: `/plans/${PLAN}/wish`,
    body: { wishId: WISH, wishVersion: 3 },
  });
});

test('deleting an open plan names what disappears and reopens its wish', async ({
  page,
}, info) => {
  const server = await install(page, { state: 'OPEN' });
  await open(page, PLAN_PATH);
  await chooseItemMenuRow(page, copy.delete.action);
  await expect(dialog(page)).toContainText('3 Fotos');
  await check(page);
  await captureScreenshot(page, info, 'resting-delete-open-390-light.png');
  await dialog(page).getByRole('button', { name: copy.delete.action }).click();
  await expect(page).toHaveURL(new RegExp(`${WISH_PATH}$`));
  await expect(page.getByText(copy.deleted)).toBeVisible();
  expect(writes(server)).toEqual([
    { method: 'DELETE', path: `/plans/${PLAN}?reopenWish=true`, body: null },
  ]);
});

test('deleting a resting plan for good keeps the wish', async ({
  page,
}, info) => {
  const server = await install(page);
  await open(page, WISH_PATH);
  await chooseItemMenuRow(page, copy.delete.menu);
  await expect(dialog(page)).toContainText('3 Fotos');
  await captureScreenshot(page, info, 'resting-delete-390-light.png');
  await dialog(page).getByRole('button', { name: copy.delete.action }).click();
  await expect(page.getByText(copy.deleted)).toBeVisible();
  await expect(row(page)).toHaveCount(0);
  await expect(page.locator('.item-menu-trigger')).toBeFocused();
  expect(writes(server).at(-1)?.path).toBe(`/wishes/${WISH}/resting-plan`);
});

test('deleting the wish names the resting plan that goes with it', async ({
  page,
}, info) => {
  const server = await install(page);
  await open(page, WISH_PATH);
  await chooseItemMenuRow(page, copy.wishDelete.menu);
  await expect(dialog(page)).toContainText(text.plan);
  await expect(dialog(page)).toContainText('3 Fotos');
  await captureScreenshot(page, info, 'resting-delete-wish-390-light.png');
  await dialog(page)
    .getByRole('button', { name: m5s3.common.confirmDelete })
    .click();
  await expect
    .poll(() => writes(server).at(-1)?.path)
    .toBe(`/wishes/${WISH}?restingPlanVersion=3`);
});

test('a wish fulfilled by its saved moment keeps its resting plan', async ({
  page,
}, info) => {
  const server = await install(page);
  await open(page, WISH_PATH);
  // A resting plan offers no "Planen"; "Erlebt" opens the moment editor with
  // the wish linked, and the saved moment marks the wish experienced.
  await openItemMenu(page);
  await expect(
    dialog(page).getByText(m5s3.wish.planAction, { exact: true }),
  ).toHaveCount(0);
  await captureScreenshot(page, info, 'resting-complete-390-light.png');
  const moment = {
    id: 'moment-from-wish',
    spaceId: SPACE,
    title: '',
    body: 'There together at last.',
    happenedOn: '2026-11-08',
    author: { id: 'anna', displayName: 'Anna' },
    authorId: 'anna',
    attachments: [],
    capabilities: { canEdit: true, canDelete: true, canComment: true },
    createdAt: '2026-11-08T12:00:00Z',
    updatedAt: '2026-11-08T12:00:00Z',
    version: 1,
  };
  // The moment editor and the saved moment's page read their usual context.
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === 'POST' && path.endsWith('/memories'))
      return route.fulfill({ status: 201, json: moment });
    if (
      request.method() === 'PUT' &&
      path.endsWith(`/memories/${moment.id}/wishes/${WISH}`)
    )
      return route.fulfill({ status: 204 });
    if (request.method() === 'GET' && path.endsWith(`/memories/${moment.id}`))
      return route.fulfill({ json: moment });
    if (
      request.method() === 'GET' &&
      path.endsWith(`/memories/${moment.id}/comments`)
    )
      return route.fulfill({
        json: { items: [], hasMore: false, nextCursor: null },
      });
    if (await fulfillDefaultProductContext(route)) return;
    if (await fulfillEmptyMomentPlaces(route)) return;
    return route.fallback();
  });
  await dialog(page).getByText(m5s3.wish.experiencedAction).click();
  await expect(page).toHaveURL(/\/story\/memories\/new$/);
  expect(server.completed).toBe(false);
  await page
    .getByLabel(momentEditor.bodyLabel, { exact: true })
    .fill(moment.body);
  await page.getByRole('button', { name: de.common.save, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/story/memories/${moment.id}$`));
  expect(server.completed).toBe(true);
  await page.goto(WISH_PATH);
  await expect(page.getByText(m5s3.wish.completedBody)).toBeVisible();
  await expect(row(page)).toBeVisible();
  await openItemMenu(page);
  await expect(dialog(page).getByText(copy.again.action)).toHaveCount(0);
  await expect(dialog(page).getByText(copy.delete.menu)).toBeVisible();
  expect(server.unexpected).toEqual([]);
});

for (const choice of ['KEEP_SEPARATE', 'DELETE'] as const)
  test(`linking another plan asks first: ${choice}`, async ({ page }, info) => {
    const server = await install(page);
    await open(page, `/plan/plans/${OTHER}`);
    await chooseItemMenuRow(page, de.common.edit);
    await page.getByRole('button', { name: m5s3.plan.linkWish }).click();
    const sheet = dialog(page);
    await sheet.getByRole('radio', { name: text.wish }).check();
    const confirm = sheet.getByRole('button', {
      name: m5s3.plan.confirmWishLink,
    });
    await expect(sheet.locator(`input[value="${choice}"]`)).toBeVisible();
    await expect(confirm).toBeDisabled();
    await check(page);
    await captureScreenshot(page, info, 'resting-link-390-light.png');
    await sheet.locator(`input[value="${choice}"]`).check();
    await confirm.click();
    await expect
      .poll(() => writes(server).at(-1))
      .toEqual({
        method: 'POST',
        path: `/plans/${OTHER}/wish`,
        body: {
          wishId: WISH,
          wishVersion: 2,
          restingPlan: { choice, version: 3 },
        },
      });
  });

test('the keyboard reaches the row, the menu and the choices', async ({
  page,
}) => {
  await install(page);
  await open(page, WISH_PATH);
  await row(page).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText(copy.state)).toBeVisible();
  await page.goBack();
  const menu = page.locator('.item-menu-trigger');
  await menu.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(menu).toBeFocused();
});

test.describe('in English', () => {
  test.use({ locale: 'en-GB' });
  test('names the resting plan', async ({ page }) => {
    await install(page);
    await page.addInitScript(() => localStorage.setItem('eimir.locale', 'en'));
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/plan');
    await page.getByLabel(en.login.email).fill('lea@example.org');
    await page
      .getByLabel(en.login.password)
      .fill('a-long-enough-test-password');
    await page.getByRole('button', { name: en.login.submit }).click();
    await expect(page.getByLabel(en.login.email)).toHaveCount(0);
    await page.goto(WISH_PATH);
    await expect(row(page)).toContainText(en.restingPlan.row);
    await chooseItemMenuRow(page, en.restingPlan.again.action);
    await check(page);
  });
});
