import { fulfillUnconfiguredPhotoSources } from '../support/photoSources';
import { fulfillDefaultAppIcon } from '../support/appIcon';
import { fulfillFreeEntitlements } from '../support/freeEntitlements';
import {
  fulfillDefaultProductContext,
  fulfillNoWishDateProposal,
} from '../support/productContext';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import AxeBuilder from '../support/axe';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import de from '../../src/i18n/locales/de';
import composer from '../../src/i18n/locales/composer';
import m5s3 from '../../src/i18n/locales/m5s3';
import momentEditor from '../../src/i18n/locales/momentEditor';
import taskBoundary from '../../src/i18n/locales/taskBoundary';
import {
  chooseItemMenuRow,
  itemMenuRow,
  itemMenuTrigger,
  openItemMenu,
} from '../support/itemMenu';
import { captureScreenshot } from '../support/storyTimelineFixture';

const WISH_EVIDENCE_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../docs/product/design/evidence/1574-wir-rediscovery',
);

const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111';
const SPACE_ID = '22222222-2222-4222-8222-222222222222';
const PROFILE_ID = '33333333-3333-4333-8333-333333333333';
const WISH_ID = '55555555-5555-4555-8555-555555555555';
const TEST_NOW = '2026-09-12T09:00:00Z';
const WISH_TITLE = 'Nordlichter sehen';

type MockOptions = { failure?: number };

const MEMORY_ID = '66666666-6666-4666-8666-666666666666';
const MOMENT_BODY = 'We stood outside for a long time, amazed.';

async function installMocks(page: Page, options: MockOptions = {}) {
  let completed = false;
  let completionRequests = 0;
  let completionIfMatch: string | null = null;
  let memoryCreates = 0;
  let savedMemory: Record<string, unknown> | null = null;
  const wishLinks: string[] = [];

  await page.route('**/api/v1/**', async (route) => {
    if (await fulfillDefaultAppIcon(route)) return;
    if (await fulfillUnconfiguredPhotoSources(route)) return;
    const request = route.request();
    const method = request.method();
    const pathname = new URL(request.url()).pathname;
    const fulfillJson = async (
      body: unknown,
      status = 200,
      headers?: Record<string, string>,
    ) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify(body),
        headers,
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
          accessExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
          accessToken: 'wish-completion-access-token',
          refreshExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
          refreshToken: 'wish-completion-refresh-token',
        },
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/v1/auth/refresh') {
      await fulfillJson({
        accessExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        accessToken: 'wish-completion-access-token-refreshed',
        refreshExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
        refreshToken: 'wish-completion-refresh-token-refreshed',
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
      await fulfillJson({ id: SPACE_ID, createdAt: TEST_NOW, partners: [] });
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
      pathname === `/api/v1/spaces/${SPACE_ID}/wishes/${WISH_ID}`
    ) {
      await fulfillJson(
        {
          capabilities: { canComment: false, canDelete: true, canEdit: true },
          createdAt: TEST_NOW,
          createdBy: ACCOUNT_ID,
          creator: { id: ACCOUNT_ID, displayName: 'Anna' },
          id: WISH_ID,
          spaceId: SPACE_ID,
          status: completed ? 'COMPLETED' : 'OPEN',
          title: WISH_TITLE,
          updatedAt: TEST_NOW,
          version: completed ? 2 : 1,
        },
        200,
        { ETag: completed ? '"2"' : '"1"' },
      );
      return;
    }

    if (
      method === 'POST' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/wishes/${WISH_ID}/complete`
    ) {
      completionRequests += 1;
      completionIfMatch = request.headers()['if-match'] ?? null;
      if (options.failure) {
        if (options.failure === 409) completed = true;
        await fulfillJson(
          {
            code:
              options.failure === 409
                ? 'RESOURCE_VERSION_CONFLICT'
                : 'INTERNAL_ERROR',
            status: options.failure,
            title: 'Completion failed',
          },
          options.failure,
        );
        return;
      }
      if (request.headers()['if-match']?.replaceAll('"', '') !== '1') {
        await fulfillJson(
          {
            code: 'RESOURCE_VERSION_CONFLICT',
            detail: 'Expected If-Match for the current Wish version.',
            status: 409,
            title: 'Conflict',
          },
          409,
        );
        return;
      }
      completed = true;
      await fulfillJson(
        {
          capabilities: { canComment: false, canDelete: true, canEdit: true },
          createdAt: TEST_NOW,
          createdBy: ACCOUNT_ID,
          creator: { id: ACCOUNT_ID, displayName: 'Anna' },
          id: WISH_ID,
          spaceId: SPACE_ID,
          status: 'COMPLETED',
          title: WISH_TITLE,
          updatedAt: TEST_NOW,
          version: 2,
        },
        200,
        { ETag: '"2"' },
      );
      return;
    }

    if (method === 'GET' && pathname === `/api/v1/spaces/${SPACE_ID}/places`) {
      await fulfillJson({ hasMore: false, items: [], nextCursor: null });
      return;
    }

    // The Wish detail also reads its date proposal, the personal reminder and
    // the Space entitlements. Left to the catch-all 500 below, the proposal
    // section renders a second server-error alert once its retries end, and
    // the completion-failure alert assertion then matches two alerts.
    // The moment the wish became: saved by the moment editor, then linked.
    if (
      method === 'POST' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/memories`
    ) {
      memoryCreates += 1;
      savedMemory = {
        ...request.postDataJSON(),
        id: MEMORY_ID,
        spaceId: SPACE_ID,
        author: { id: ACCOUNT_ID, displayName: 'Anna' },
        authorId: ACCOUNT_ID,
        attachments: [],
        capabilities: { canEdit: true, canDelete: true, canComment: true },
        createdAt: TEST_NOW,
        updatedAt: TEST_NOW,
        version: 1,
      };
      await fulfillJson(savedMemory, 201);
      return;
    }
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/memories/${MEMORY_ID}` &&
      savedMemory
    ) {
      await fulfillJson(savedMemory);
      return;
    }
    if (
      method === 'PUT' &&
      pathname ===
        `/api/v1/spaces/${SPACE_ID}/memories/${MEMORY_ID}/wishes/${WISH_ID}`
    ) {
      wishLinks.push(WISH_ID);
      await route.fulfill({ status: 204 });
      return;
    }
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/memories/${MEMORY_ID}/comments`
    ) {
      await fulfillJson({ hasMore: false, items: [], nextCursor: null });
      return;
    }

    if (await fulfillNoWishDateProposal(route)) return;
    if (await fulfillFreeEntitlements(route, SPACE_ID)) return;
    // "Erlebt" opens the moment editor, "Planen" the plan editor.
    if (await fulfillDefaultProductContext(route)) return;
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/wishes/${WISH_ID}/reminder`
    ) {
      await fulfillJson({ dueAt: null });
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
        detail: `Wish completion test does not define ${method} ${pathname}.`,
        status: 500,
        title: 'Unexpected browser test request',
      },
      500,
    );
  });
  return {
    requestCount: () => completionRequests,
    completionIfMatch: () => completionIfMatch,
    memoryCreates: () => memoryCreates,
    wishLinks: () => [...wishLinks],
    /** The partner marks the wish fulfilled while the moment is written. */
    completeElsewhere: () => {
      completed = true;
    },
  };
}

async function signIn(page: Page): Promise<void> {
  await page.goto('/today');
  await page.getByLabel(de.login.email).fill('anna@example.org');
  await page.getByLabel(de.login.password).fill('a-long-enough-test-password');
  await page.getByRole('button', { name: de.login.submit }).click();
  await expect(page.getByLabel(de.login.email)).toHaveCount(0);
}

async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const dimensions = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth);
}

/**
 * An open wish offers "Planen" (the plan editor with the wish linked) and
 * "Erlebt" (the moment editor with the wish linked) as the first rows of its
 * item menu. The saved moment, not the tap, marks the wish experienced.
 */
async function markExperienced(page: Page): Promise<void> {
  await chooseItemMenuRow(page, m5s3.wish.experiencedAction);
}

/** The moment editor opened for the wish, the wish already linked. */
async function expectMomentForWish(page: Page): Promise<void> {
  await expect(page).toHaveURL(/\/story\/memories\/new$/);
  await expect(
    page.getByRole('heading', { name: momentEditor.heading, level: 1 }),
  ).toBeVisible();
  await expect(page.locator('.page-composer')).toContainText(WISH_TITLE);
}

async function saveMoment(page: Page): Promise<void> {
  await page
    .getByLabel(momentEditor.bodyLabel, { exact: true })
    .fill(MOMENT_BODY);
  await page.getByRole('button', { name: de.common.save, exact: true }).click();
}

/** Leaves the editor; a discard question for its draft is answered. */
async function leaveMomentEditor(page: Page): Promise<void> {
  await page
    .getByRole('button', { name: de.common.close, exact: true })
    .click();
  const discard = page.getByRole('button', {
    name: taskBoundary.discardConfirm,
    exact: true,
  });
  await expect(discard.or(page.locator('.wish-detail')).first()).toBeVisible();
  if (await discard.isVisible()) await discard.click();
  await expect(page).toHaveURL(new RegExp(`/plan/wishes/${WISH_ID}$`));
}

async function assertNoWcagViolations(page: Page): Promise<void> {
  const result = await new AxeBuilder({ page })
    .withTags([
      'wcag2a',
      'wcag2aa',
      'wcag21a',
      'wcag21aa',
      'wcag22a',
      'wcag22aa',
    ])
    .analyze();
  const summary = result.violations
    .map(
      (violation) =>
        `${violation.id} (${violation.impact ?? 'unknown'}): ${violation.nodes.length} node(s)`,
    )
    .join('\n');
  expect(result.violations, summary || 'No axe violations').toEqual([]);
}

type VisualScenario = {
  name: string;
  viewport: { width: number; height: number };
  theme: 'light' | 'dark';
};

const visualScenarios: VisualScenario[] = [
  { name: '390-light', viewport: { width: 390, height: 844 }, theme: 'light' },
  { name: '390-dark', viewport: { width: 390, height: 844 }, theme: 'dark' },
  { name: '320-reflow', viewport: { width: 320, height: 720 }, theme: 'light' },
  {
    name: '1440-expanded-light',
    viewport: { width: 1440, height: 900 },
    theme: 'light',
  },
];

async function openExperiencedScenario(
  page: Page,
  scenario: VisualScenario,
  options: MockOptions = {},
) {
  await page.setViewportSize(scenario.viewport);
  await page.addInitScript((theme) => {
    window.localStorage.setItem('eimir.theme', theme);
  }, scenario.theme);
  const mocks = await installMocks(page, options);
  await signIn(page);
  await page.goto(`/plan/wishes/${WISH_ID}`);
  await markExperienced(page);
  await expectMomentForWish(page);
  await expect(page.locator('html')).toHaveAttribute(
    'data-theme',
    scenario.theme,
  );
  await assertNoHorizontalOverflow(page);
  return mocks;
}

for (const scenario of visualScenarios) {
  test(`Wish menu offers Planen and Erlebt; Planen opens the plan editor with the wish: ${scenario.name}`, async ({
    page,
  }, info) => {
    await page.setViewportSize(scenario.viewport);
    await page.addInitScript(
      (theme) => localStorage.setItem('eimir.theme', theme),
      scenario.theme,
    );
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const mocks = await installMocks(page);
    await signIn(page);
    await page.goto(`/plan/wishes/${WISH_ID}`);
    await openItemMenu(page);
    const options = page.locator('.item-menu-option');
    // The two next steps lead the menu, each with its quiet hint.
    await expect(options.nth(0)).toContainText(m5s3.wish.planAction);
    await expect(options.nth(0)).toContainText(m5s3.wish.planHint);
    await expect(options.nth(1)).toContainText(m5s3.wish.experiencedAction);
    await expect(options.nth(1)).toContainText(m5s3.wish.experiencedHint);
    for (const row of [options.nth(0), options.nth(1)]) {
      const minHeight = await row.evaluate((node) =>
        parseFloat(getComputedStyle(node).minHeight),
      );
      expect(minHeight).toBeGreaterThanOrEqual(44);
    }
    if (scenario.name === '320-reflow')
      await page.addStyleTag({ content: 'html { font-size: 200%; }' });
    await assertNoHorizontalOverflow(page);
    await captureScreenshot(
      page,
      info,
      `wish-next-steps-${scenario.name}.png`,
      {
        fullPage: true,
      },
    );
    await assertNoWcagViolations(page);
    await itemMenuRow(page, m5s3.wish.planAction).click();
    // Nothing is saved before the couple confirms the plan.
    await expect(page).toHaveURL(/\/plan\/plans\/new$/);
    await expect(page.locator('#planning-create-title')).toHaveValue(
      WISH_TITLE,
    );
    expect(mocks.requestCount()).toBe(0);
    await assertNoHorizontalOverflow(page);
  });

  test(`Erlebt opens the moment editor with the wish and completes nothing yet: ${scenario.name}`, async ({
    page,
  }, testInfo) => {
    const mocks = await openExperiencedScenario(page, scenario);
    if (scenario.name === '390-light') await assertNoWcagViolations(page);
    await captureScreenshot(
      page,
      testInfo,
      `r3-wish-completion-${scenario.name}.png`,
      { fullPage: false },
    );
    expect(mocks.requestCount()).toBe(0);
  });
}

test('the moment editor for a Wish does not publish Wish text in the URL', async ({
  page,
}) => {
  await openExperiencedScenario(page, visualScenarios[0]);
  const target = new URL(page.url());
  expect(target.pathname).toBe('/story/memories/new');
  expect([...target.searchParams.keys()]).toEqual([]);
});

test('keyboard activation of Erlebt opens the moment editor without a write', async ({
  page,
}) => {
  const mocks = await installMocks(page);
  await signIn(page);
  await page.goto(`/plan/wishes/${WISH_ID}`);
  await itemMenuTrigger(page).focus();
  await page.keyboard.press('Enter');
  await itemMenuRow(page, m5s3.wish.experiencedAction).focus();
  await page.keyboard.press('Enter');
  await expectMomentForWish(page);
  expect(mocks.requestCount()).toBe(0);
});

test('leaving the moment editor without saving leaves the Wish open', async ({
  page,
}) => {
  const mocks = await openExperiencedScenario(page, visualScenarios[0]);
  await leaveMomentEditor(page);
  await expect(page.getByText(m5s3.wish.completedBody)).toHaveCount(0);
  await openItemMenu(page);
  await expect(itemMenuRow(page, m5s3.wish.experiencedAction)).toBeVisible();
  expect(mocks.requestCount()).toBe(0);
  expect(mocks.memoryCreates()).toBe(0);
});

test('saving the moment links the Wish, then completes it once with its version', async ({
  page,
}, testInfo) => {
  const mocks = await openExperiencedScenario(page, visualScenarios[0]);
  await saveMoment(page);
  await expect(page).toHaveURL(new RegExp(`/story/memories/${MEMORY_ID}$`));
  expect(mocks.memoryCreates()).toBe(1);
  expect(mocks.wishLinks()).toEqual([WISH_ID]);
  // The completion follows the saved link and carries the read version.
  expect(mocks.requestCount()).toBe(1);
  expect(mocks.completionIfMatch()).toMatch(/^"?1"?$/);
  await capturePendingEvidence(page, testInfo, 'confirmed-390-light');
  await page.goto(`/plan/wishes/${WISH_ID}`);
  await expect(page.getByText(m5s3.wish.completedBody)).toBeVisible();
  await openItemMenu(page);
  await expect(itemMenuRow(page, m5s3.wish.experiencedAction)).toHaveCount(0);
  await expect(itemMenuRow(page, m5s3.wish.planAction)).toHaveCount(0);
});

test('a failed completion keeps the saved moment and retries without another create', async ({
  page,
}, testInfo) => {
  const options: MockOptions = { failure: 500 };
  const mocks = await openExperiencedScenario(
    page,
    visualScenarios[0],
    options,
  );
  await saveMoment(page);
  const recovery = page.getByRole('status').filter({
    hasText: composer.linkRecovery,
  });
  await expect(recovery).toBeVisible();
  await expect(page).toHaveURL(/\/story\/memories\/new$/);
  expect(mocks.memoryCreates()).toBe(1);
  expect(mocks.requestCount()).toBe(1);
  await capturePendingEvidence(page, testInfo, 'failure-390-light');
  options.failure = undefined;
  await recovery
    .getByRole('button', { name: de.common.retry, exact: true })
    .click();
  await expect(page).toHaveURL(new RegExp(`/story/memories/${MEMORY_ID}$`));
  expect(mocks.memoryCreates()).toBe(1);
  expect(mocks.requestCount()).toBe(2);
});

test('a Wish fulfilled meanwhile by the partner is not completed again', async ({
  page,
}) => {
  const mocks = await openExperiencedScenario(page, visualScenarios[0]);
  mocks.completeElsewhere();
  await saveMoment(page);
  await expect(page).toHaveURL(new RegExp(`/story/memories/${MEMORY_ID}$`));
  expect(mocks.wishLinks()).toEqual([WISH_ID]);
  expect(mocks.requestCount()).toBe(0);
});

function capturePendingEvidence(page: Page, testInfo: TestInfo, name: string) {
  const fileName = `planning-wish-completion-${name}.png`;
  const output = testInfo.outputPath(fileName);
  return page.screenshot({ path: output, fullPage: true }).then(async () => {
    await testInfo.attach(fileName, {
      path: output,
      contentType: 'image/png',
    });
    fs.mkdirSync(WISH_EVIDENCE_DIR, { recursive: true });
    fs.copyFileSync(output, path.join(WISH_EVIDENCE_DIR, fileName));
  });
}

for (const [width, colorScheme] of [
  [360, 'dark'],
  [390, 'light'],
  [430, 'light'],
  [1280, 'dark'],
] as const) {
  test(`fulfilled photo-free Wish remains discoverable and restores scope (${width})`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const state = await installMocks(page);
    const collection = new RegExp(
      `/spaces/${SPACE_ID}/(wishes|plans)(?:\\?.*)?$`,
    );
    await page.route(collection, async (route) => {
      const url = new URL(route.request().url());
      const fulfilled = state.requestCount() > 0;
      const status = url.searchParams.get('status');
      const items =
        url.pathname.endsWith('/wishes') &&
        ((fulfilled && status === 'COMPLETED') ||
          (!fulfilled && status === 'OPEN'))
          ? [
              {
                id: WISH_ID,
                spaceId: SPACE_ID,
                title: WISH_TITLE,
                status: fulfilled ? 'COMPLETED' : 'OPEN',
                createdBy: ACCOUNT_ID,
                creator: { id: ACCOUNT_ID, displayName: 'Anna' },
                version: fulfilled ? 2 : 1,
                createdAt: TEST_NOW,
                updatedAt: TEST_NOW,
                capabilities: { canEdit: true, canDelete: true },
              },
            ]
          : [];
      await route.fulfill({
        json: { items, nextCursor: null, hasMore: false },
      });
    });
    await signIn(page);
    await page.goto('/plan#wishes');
    await page
      .getByRole('link', { name: new RegExp(`^${WISH_TITLE}`) })
      .click();
    await markExperienced(page);
    await expectMomentForWish(page);
    await saveMoment(page);
    await expect(page).toHaveURL(new RegExp(`/story/memories/${MEMORY_ID}$`));
    await page
      .getByRole('button', { name: de.common.back, exact: true })
      .or(page.getByRole('link', { name: de.common.back, exact: true }))
      .click();
    await expect(page).toHaveURL(new RegExp(`/plan/wishes/${WISH_ID}$`));
    await expect(page.getByText(m5s3.wish.completedBody)).toBeVisible();
    await page
      .getByRole('button', { name: de.common.back, exact: true })
      .click();
    const scope = page.getByRole('group', { name: m5s3.overview.wishScope });
    await scope
      .getByRole('button', { name: m5s3.overview.fulfilledWishes, exact: true })
      .click();
    const wish = page.getByRole('link', { name: new RegExp(`^${WISH_TITLE}`) });
    await expect(wish).toBeVisible();
    await expect(
      scope.getByRole('button', {
        name: m5s3.overview.fulfilledWishes,
        exact: true,
      }),
    ).toHaveAttribute('aria-pressed', 'true');
    await captureScreenshot(
      page,
      testInfo,
      `1581-fulfilled-${width}-${colorScheme}.png`,
      { fullPage: true },
    );
    await wish.click();
    await expect(page.getByText(m5s3.wish.completedBody)).toBeVisible();
    await page
      .getByRole('button', { name: de.common.back, exact: true })
      .click();
    await expect(
      scope.getByRole('button', {
        name: m5s3.overview.fulfilledWishes,
        exact: true,
      }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(wish).toBeFocused();
    await page.reload();
    await expect(wish).toBeVisible();
    await expect(
      scope.getByRole('button', {
        name: m5s3.overview.fulfilledWishes,
        exact: true,
      }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    const audit = await new AxeBuilder({ page })
      .include('.planen-overview')
      .analyze();
    expect(audit.violations).toEqual([]);
  });
}
