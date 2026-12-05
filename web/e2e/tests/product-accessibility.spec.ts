import { expect, type Page, test } from '@playwright/test';
import appearance from '../../src/i18n/locales/appearancePages';
import de from '../../src/i18n/locales/de';
import gentleCopy from '../../src/i18n/locales/gentlePrompts';
import m5s3 from '../../src/i18n/locales/m5s3';
import m5s5 from '../../src/i18n/locales/m5s5';
import navigation from '../../src/i18n/locales/navigation';
import notificationSettings from '../../src/i18n/locales/notificationSettings';
import privateArea from '../../src/i18n/locales/privateArea';
import profileIdentity from '../../src/i18n/locales/profileIdentity';
import profiles from '../../src/i18n/locales/profiles';
import quietHints from '../../src/i18n/locales/quietHints';
import germanFixture from '../fixtures/locales/de';
import {
  expectFloatingAddAction,
  expectLabeledAddAction,
} from '../support/addAction';
import { fulfillDefaultAppIcon } from '../support/appIcon';
import AxeBuilder from '../support/axe';
import { editViaMenu, itemMenuTrigger } from '../support/itemMenu';
import { fulfillUnconfiguredPhotoSources } from '../support/photoSources';
import { fulfillEmptyPlanComments } from '../support/planComments';
import { fulfillNoWishSelectionRound } from '../support/productContext';
import { expectVisibleFieldBoundary } from '../support/renderedContrast';

const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111';
const SPACE_ID = '22222222-2222-4222-8222-222222222222';
const PROFILE_ID = '33333333-3333-4333-8333-333333333333';
const TEST_NOW = '2026-09-01T10:00:00Z';

async function expectNoWcagViolations(page: Page): Promise<void> {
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

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const dimensions = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  if (dimensions.scrollWidth > dimensions.clientWidth) {
    const offenders = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>('body *'))
        .filter((element) => {
          const box = element.getBoundingClientRect();
          return (
            box.width > 0 &&
            box.right > document.documentElement.clientWidth + 1
          );
        })
        .slice(0, 15)
        .map((element) => ({
          element: `${element.tagName.toLowerCase()}.${element.className}`,
          right: Math.round(element.getBoundingClientRect().right),
        })),
    );
    expect(
      dimensions.scrollWidth,
      JSON.stringify(offenders),
    ).toBeLessThanOrEqual(dimensions.clientWidth);
  }
}

type SpaceConfigurationPatch = {
  supportGesturesEnabled?: boolean;
  vibeCheckEnabled?: boolean;
  energyCheckInEnabled?: boolean;
  dailyContextTimezone?: string | null;
  vibeVisibilityMode?: 'IMMEDIATE' | 'MUTUAL_REVEAL';
  energyVisibilityMode?: 'IMMEDIATE' | 'MUTUAL_REVEAL';
};

async function installAuthorizedApiMocks(page: Page): Promise<
  string[] & {
    spaceConfigurationPatches: SpaceConfigurationPatch[];
    gentleState: {
      enabled: boolean;
      dismissed: boolean;
      failNextSave: boolean;
      receipts: number;
      occasion: number;
    };
  }
> {
  const spaceConfigurationPatches: SpaceConfigurationPatch[] = [];
  const gentleState = {
    enabled: false,
    dismissed: false,
    failNextSave: false,
    receipts: 0,
    occasion: 4,
  };
  const unexpectedRequests = [] as unknown as Awaited<
    ReturnType<typeof installAuthorizedApiMocks>
  >;
  // Non-enumerable so the many `expect(unexpectedRequests).toEqual([])`
  // assertions keep comparing only the recorded unexpected requests.
  Object.defineProperty(unexpectedRequests, 'spaceConfigurationPatches', {
    value: spaceConfigurationPatches,
  });
  Object.defineProperty(unexpectedRequests, 'gentleState', {
    value: gentleState,
  });
  let supportGesturesEnabled = true;
  let vibeCheckEnabled = false;
  let energyCheckInEnabled = false;
  let dailyContextTimezone: string | null = null;
  let vibeVisibilityMode: 'IMMEDIATE' | 'MUTUAL_REVEAL' = 'IMMEDIATE';
  let energyVisibilityMode: 'IMMEDIATE' | 'MUTUAL_REVEAL' = 'IMMEDIATE';
  let spaceConfigurationVersion = 7;
  let reminderEmailEnabled = false;
  let commentPushEnabled = false;
  let commentEmailEnabled = false;
  let quietHours: {
    enabled: boolean;
    start: string | null;
    end: string | null;
    timeZone: string;
  } = { enabled: false, start: null, end: null, timeZone: 'Europe/Berlin' };
  const spaceConfigurationBody = () =>
    JSON.stringify({
      canManageSpaceConfiguration: true,
      dailyContextTimezone,
      dailyQuestionsEnabled: false,
      energyCheckInEnabled,
      energyVisibilityMode,
      loveNotesEnabled: false,
      sharedAchievementsEnabled: false,
      spaceId: SPACE_ID,
      supportGesturesEnabled,
      version: spaceConfigurationVersion,
      vibeCheckEnabled,
      vibeVisibilityMode,
    });

  await page.route('**/api/v1/**', async (route) => {
    if (await fulfillDefaultAppIcon(route)) return;
    if (await fulfillEmptyPlanComments(route)) return;
    if (await fulfillUnconfiguredPhotoSources(route)) return;
    const request = route.request();
    const method = request.method();
    const pathname = new URL(request.url()).pathname;

    const fulfillJson = async (body: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify(body),
      });

    if (method === 'GET' && pathname.endsWith('/partner-nickname')) {
      await fulfillJson({ partnerId: null, nickname: null, version: 0 });
      return;
    }

    if (method === 'GET' && pathname === `/api/v1/spaces/${SPACE_ID}/recaps`) {
      await fulfillJson({
        canCompose: false,
        editions: [],
        periods: [],
        hasMore: false,
      });
      return;
    }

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
        account: {
          displayName: 'Anna',
          id: ACCOUNT_ID,
          gentlePromptsEnabled: gentleState.enabled,
        },
        tokens: {
          accessExpiresAt: new Date(Date.now() + 3600_000).toISOString(),
          accessToken: 'browser-e2e-access-token',
          refreshExpiresAt: new Date(Date.now() + 86400_000).toISOString(),
          refreshToken: 'browser-e2e-refresh-token',
        },
      });
      return;
    }

    if (method === 'GET' && pathname === '/api/v1/auth/me') {
      await fulfillJson({
        displayName: 'Anna',
        id: ACCOUNT_ID,
        gentlePromptsEnabled: gentleState.enabled,
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/v1/auth/refresh') {
      await fulfillJson({
        accessExpiresAt: new Date(Date.now() + 3600_000).toISOString(),
        accessToken: 'browser-e2e-access-token-refreshed',
        refreshExpiresAt: new Date(Date.now() + 86400_000).toISOString(),
        refreshToken: 'browser-e2e-refresh-token-refreshed',
      });
      return;
    }

    if (method === 'GET' && pathname === `/api/v1/spaces/${SPACE_ID}`) {
      await fulfillJson({ id: SPACE_ID, createdAt: TEST_NOW, partners: [] });
      return;
    }

    // The Settings overview reads the calendar connection for its row status.
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/calendar-sync`
    ) {
      await fulfillJson({
        available: false,
        canSync: false,
        connections: [],
        services: [],
        target: null,
        targetToken: 'calendar-target-token',
      });
      return;
    }

    // Settings > Data reads the Space's storage (#2141); a Free Cloud Space
    // with room, so the storage section is part of the reflow check.
    if (method === 'GET' && pathname === `/api/v1/spaces/${SPACE_ID}/storage`) {
      await fulfillJson({
        used: 1_800_000_000,
        quota: 5_000_000_000,
        available: 3_200_000_000,
      });
      return;
    }

    // Partner distance (#1792): an unpaired Free Space shares nothing.
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/partner-location/settings`
    ) {
      await fulfillJson({
        available: false,
        level: 'OFF',
        state: 'OFF',
        indefinite: false,
        expiresAt: null,
        generation: 0,
        lastPublishedAt: null,
      });
      return;
    }

    // The manager of a Space without an open suggestion of the partner.
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/configuration/suggestion`
    ) {
      await fulfillJson({ canSuggest: false, suggestion: null });
      return;
    }

    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/configuration`
    ) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { ETag: `"${spaceConfigurationVersion}"` },
        body: spaceConfigurationBody(),
      });
      return;
    }

    if (
      method === 'PATCH' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/configuration`
    ) {
      const ifMatch = request.headers()['if-match'];
      const expectedEtag = `"${spaceConfigurationVersion}"`;
      if (ifMatch !== expectedEtag) {
        unexpectedRequests.push(
          `PATCH ${pathname} used If-Match ${ifMatch ?? '<missing>'}; expected ${expectedEtag}`,
        );
        await fulfillJson(
          {
            code: 'RESOURCE_VERSION_CONFLICT',
            detail: 'The browser fixture received a stale configuration write.',
            status: 409,
            title: 'Conflict',
          },
          409,
        );
        return;
      }
      const body = request.postDataJSON() as SpaceConfigurationPatch;
      spaceConfigurationPatches.push(body);
      const nextTimezone =
        body.dailyContextTimezone !== undefined
          ? body.dailyContextTimezone
          : dailyContextTimezone;
      const nextVibe = body.vibeCheckEnabled ?? vibeCheckEnabled;
      const nextEnergy = body.energyCheckInEnabled ?? energyCheckInEnabled;
      // Mirror the server's atomic validation of the complete resulting state.
      if ((nextVibe || nextEnergy) && nextTimezone === null) {
        await fulfillJson(
          {
            code: 'SPACE_DAILY_CONTEXT_TIMEZONE_REQUIRED',
            detail: 'Daily Check-in modules require a shared time zone.',
            status: 422,
            title: 'Unprocessable',
          },
          422,
        );
        return;
      }
      if (body.supportGesturesEnabled !== undefined) {
        supportGesturesEnabled = body.supportGesturesEnabled;
      }
      vibeCheckEnabled = nextVibe;
      energyCheckInEnabled = nextEnergy;
      dailyContextTimezone = nextTimezone;
      vibeVisibilityMode = body.vibeVisibilityMode ?? vibeVisibilityMode;
      energyVisibilityMode = body.energyVisibilityMode ?? energyVisibilityMode;
      spaceConfigurationVersion += 1;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { ETag: `"${spaceConfigurationVersion}"` },
        body: spaceConfigurationBody(),
      });
      return;
    }

    if (
      method === 'GET' &&
      /\/rules\/(relationship_anniversary_reminder|partner_birthday_reminder)\/preference$/.test(
        pathname,
      )
    ) {
      await fulfillJson({
        ruleKey: pathname.split('/').at(-2),
        enabled: true,
        parameters: { daysBefore: [30, 7, 1], localTime: '09:00:00' },
      });
      return;
    }

    if (
      method === 'GET' &&
      pathname === '/api/v1/push-endpoints/configuration'
    ) {
      await fulfillJson({
        fcm: null,
        unifiedPush: null,
        webPush: null,
        apns: null,
      });
      return;
    }

    if (method === 'GET' && pathname === '/api/v1/notification-preferences') {
      await fulfillJson({
        catalogVersion: 6,
        quietHours,
        capabilities: [
          {
            channel: 'IN_APP',
            available: true,
            reason: null,
            destination: null,
          },
          {
            channel: 'PUSH',
            available: false,
            reason: 'PUSH_ENDPOINT_MISSING',
            destination: null,
          },
          {
            channel: 'EMAIL',
            available: true,
            reason: null,
            destination: 'anna@example.org',
          },
        ],
        items: [
          'COMMENT_CREATED',
          'REMINDER_DUE',
          'THINKING_OF_YOU',
          'PARTNER_KISS',
          'PARTNER_CHECK_IN',
          'GENTLE_PROMPT',
        ].map((kind) => ({
          kind,
          deliveryClass:
            kind === 'COMMENT_CREATED' ? 'DIGESTIBLE' : 'IMMEDIATE',
          channels: [
            {
              channel: 'IN_APP',
              enabled: kind !== 'GENTLE_PROMPT',
              configurable: kind !== 'GENTLE_PROMPT',
            },
            {
              channel: 'PUSH',
              enabled:
                (kind === 'GENTLE_PROMPT' && gentleState.enabled) ||
                (kind === 'COMMENT_CREATED' && commentPushEnabled),
              configurable: true,
            },
            {
              channel: 'EMAIL',
              enabled:
                (kind === 'COMMENT_CREATED' && commentEmailEnabled) ||
                (kind === 'REMINDER_DUE' && reminderEmailEnabled),
              configurable: kind !== 'GENTLE_PROMPT',
            },
          ],
        })),
      });
      return;
    }

    if (
      method === 'PATCH' &&
      pathname === '/api/v1/notification-preferences/GENTLE_PROMPT/PUSH'
    ) {
      if (gentleState.failNextSave) {
        gentleState.failNextSave = false;
        await fulfillJson(
          {
            title: 'Temporarily unavailable',
            status: 503,
            code: 'SERVICE_UNAVAILABLE',
          },
          503,
        );
        return;
      }
      gentleState.enabled = (
        request.postDataJSON() as { enabled: boolean }
      ).enabled;
      await fulfillJson({
        kind: 'GENTLE_PROMPT',
        channel: 'PUSH',
        enabled: gentleState.enabled,
      });
      return;
    }
    if (pathname.startsWith(`/api/v1/spaces/${SPACE_ID}/gentle-prompts/`)) {
      if (pathname.endsWith('/use')) {
        gentleState.receipts += 1;
        await route.fulfill({ status: 204 });
      } else if (
        pathname.endsWith('/dismiss') ||
        pathname.endsWith('/exclusion')
      ) {
        gentleState.dismissed = true;
        await route.fulfill({ status: 204 });
      } else {
        const opening = pathname.endsWith('/open');
        const available = gentleState.enabled && !gentleState.dismissed;
        if (opening) gentleState.dismissed = true;
        await fulfillJson(
          available
            ? {
                id: `44444444-4444-4444-8444-44444444444${gentleState.occasion}`,
                kind: 'WRITING',
                memoryId: null,
                expiresAt: new Date(Date.now() + 3600_000).toISOString(),
                writingVariant: 0,
              }
            : null,
        );
      }
      return;
    }

    if (
      method === 'PATCH' &&
      pathname === '/api/v1/notification-preferences/quiet-hours'
    ) {
      const body = request.postDataJSON() as {
        enabled: boolean;
        start?: string | null;
        end?: string | null;
      };
      if (
        Object.keys(body).some(
          (key) => !['enabled', 'start', 'end'].includes(key),
        )
      ) {
        unexpectedRequests.push(
          'Quiet Hours PATCH contained an unapproved field',
        );
      }
      quietHours = {
        enabled: body.enabled,
        start: body.enabled ? `${body.start}:00` : null,
        end: body.enabled ? `${body.end}:00` : null,
        timeZone: quietHours.timeZone,
      };
      await fulfillJson(quietHours);
      return;
    }

    if (
      method === 'PATCH' &&
      pathname === '/api/v1/notification-preferences/COMMENT_CREATED/PUSH'
    ) {
      const body = request.postDataJSON() as { enabled: boolean };
      if (Object.keys(body).join(',') !== 'enabled') {
        unexpectedRequests.push(
          'Comment Push PATCH contained an unapproved field',
        );
      }
      commentPushEnabled = body.enabled;
      await fulfillJson({
        kind: 'COMMENT_CREATED',
        channel: 'PUSH',
        enabled: commentPushEnabled,
      });
      return;
    }

    if (
      method === 'PATCH' &&
      pathname === '/api/v1/notification-preferences/COMMENT_CREATED/EMAIL'
    ) {
      const body = request.postDataJSON() as { enabled: boolean };
      if (Object.keys(body).join(',') !== 'enabled') {
        unexpectedRequests.push(
          'Comment Email PATCH contained an unapproved field',
        );
      }
      commentEmailEnabled = body.enabled;
      await fulfillJson({
        kind: 'COMMENT_CREATED',
        channel: 'EMAIL',
        enabled: commentEmailEnabled,
      });
      return;
    }

    if (
      method === 'PATCH' &&
      pathname === '/api/v1/notification-preferences/REMINDER_DUE/EMAIL'
    ) {
      const body = request.postDataJSON() as { enabled: boolean };
      if (Object.keys(body).join(',') !== 'enabled') {
        unexpectedRequests.push(
          'Notification PATCH contained an unapproved recipient',
        );
      }
      reminderEmailEnabled = body.enabled;
      await fulfillJson({
        kind: 'REMINDER_DUE',
        channel: 'EMAIL',
        enabled: reminderEmailEnabled,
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
      pathname === `/api/v1/spaces/${SPACE_ID}/invitations`
    ) {
      await fulfillJson([]);
      return;
    }

    if (method === 'GET' && pathname === '/api/v1/auth/sign-in-methods') {
      await fulfillJson({
        passkeys: [],
        oidc: [],
        emailLink: true,
        localPassword: false,
      });
      return;
    }

    if (method === 'GET' && pathname === '/api/v1/auth/capabilities') {
      await fulfillJson({ serverAdmin: false });
      return;
    }

    if (method === 'GET' && pathname === '/api/v1/auth/memberships') {
      await fulfillJson([
        {
          role: 'MEMBER',
          spaceId: SPACE_ID,
          status: 'ACTIVE',
        },
      ]);
      return;
    }

    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/dashboard/preferences`
    ) {
      await fulfillJson({
        items: [{ moduleKey: 'upcoming', itemLimit: 2 }],
      });
      return;
    }
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/dashboard`
    ) {
      await fulfillJson({
        recentShared: gentleState.enabled
          ? [
              {
                id: '55555555-5555-4555-8555-555555555555',
                type: 'MEMORY',
                titleOrText: 'Saved field notes',
                occurredOn: '2020-10-01',
                createdAt: TEST_NOW,
              },
            ]
          : [],
        relationshipDuration: null,
        retrospective: null,
        space: {
          partner: gentleState.enabled
            ? { id: '66666666-6666-4666-8666-666666666666', displayName: 'Ben' }
            : null,
          spaceId: SPACE_ID,
        },
        upcoming: [],
      });
      return;
    }

    if (
      method === 'GET' &&
      (pathname === `/api/v1/spaces/${SPACE_ID}/profiles/${ACCOUNT_ID}` ||
        pathname ===
          `/api/v1/spaces/${SPACE_ID}/profiles/66666666-6666-4666-8666-666666666666`)
    ) {
      await fulfillJson({
        accountId: pathname.split('/').at(-1),
        createdAt: TEST_NOW,
        displayName: pathname.endsWith(ACCOUNT_ID) ? 'Anna' : 'Ben',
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
      pathname === `/api/v1/spaces/${SPACE_ID}/activity`
    ) {
      await fulfillJson({
        hasMore: false,
        items: [],
        nextCursor: null,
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

    const planningCapabilities = {
      canComment: false,
      canDelete: true,
      canEdit: true,
    };
    const planningCreator = { id: ACCOUNT_ID, displayName: 'Anna' };
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/places/place-1`
    ) {
      await fulfillJson({
        address: 'Parkweg 1',
        capabilities: planningCapabilities,
        createdAt: TEST_NOW,
        createdBy: ACCOUNT_ID,
        creator: planningCreator,
        description: 'Unser Picknickplatz',
        id: 'place-1',
        latitude: null,
        longitude: null,
        name: 'Volkspark',
        spaceId: SPACE_ID,
        updatedAt: TEST_NOW,
        version: 1,
      });
      return;
    }
    if (
      method === 'GET' &&
      pathname.startsWith(`/api/v1/spaces/${SPACE_ID}/places/place-1/`)
    ) {
      await fulfillJson({ items: [] });
      return;
    }
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/collections/collection-1`
    ) {
      await fulfillJson({
        capabilities: planningCapabilities,
        createdAt: TEST_NOW,
        createdBy: ACCOUNT_ID,
        creator: planningCreator,
        id: 'collection-1',
        items: [],
        spaceId: SPACE_ID,
        title: 'Packliste',
        updatedAt: TEST_NOW,
        version: 1,
      });
      return;
    }
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/chapters/chapter-1`
    ) {
      await fulfillJson({
        capabilities: planningCapabilities,
        createdAt: TEST_NOW,
        createdBy: ACCOUNT_ID,
        creator: planningCreator,
        description: 'Sommergeschichten',
        endOn: null,
        id: 'chapter-1',
        placeId: null,
        spaceId: SPACE_ID,
        startOn: '2026-06-01',
        title: 'Sommer',
        updatedAt: TEST_NOW,
        version: 1,
      });
      return;
    }
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/chapters/chapter-1/content`
    ) {
      await fulfillJson({ items: [] });
      return;
    }
    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/chapters/chapter-1/moments`
    ) {
      await fulfillJson({ hasMore: false, items: [], nextCursor: null });
      return;
    }

    if (
      method === 'GET' &&
      [
        `/api/v1/spaces/${SPACE_ID}/search`,
        `/api/v1/spaces/${SPACE_ID}/notifications`,
        `/api/v1/spaces/${SPACE_ID}/story`,
        `/api/v1/spaces/${SPACE_ID}/timeline`,
        `/api/v1/spaces/${SPACE_ID}/collections`,
        `/api/v1/spaces/${SPACE_ID}/plans`,
        `/api/v1/spaces/${SPACE_ID}/places`,
        `/api/v1/spaces/${SPACE_ID}/places/overview`,
        `/api/v1/spaces/${SPACE_ID}/wishes`,
      ].includes(pathname)
    ) {
      await fulfillJson({
        cities: [],
        grouped: false,
        total: 0,
        hasMore: false,
        items: [],
        nextCursor: null,
      });
      return;
    }

    if (
      method === 'POST' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/presence`
    ) {
      await fulfillJson({ state: null });
      return;
    }

    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/entitlements`
    ) {
      await fulfillJson({
        spaceId: SPACE_ID,
        status: 'FREE',
        tier: 'FREE',
        capabilities: [],
        isInGracePeriod: false,
      });
      return;
    }

    if (await fulfillNoWishSelectionRound(route)) return;
    unexpectedRequests.push(`${method} ${pathname}`);
    await fulfillJson(
      {
        code: 'E2E_UNEXPECTED_REQUEST',
        detail: 'The browser test did not define this API request.',
        status: 500,
        title: 'Unexpected browser test request',
      },
      500,
    );
  });

  return unexpectedRequests;
}

async function signIn(page: Page): Promise<void> {
  await page.getByLabel(de.login.email).fill('anna@example.org');
  await page.getByLabel(de.login.password).fill('a-long-enough-test-password');
  await page.getByRole('button', { name: de.login.submit }).click();
  // Wait for the session to be established. A full-page navigation right after
  // the click can abort the in-flight sign-in and land on the login screen (#1386).
  await expect(page.getByLabel(de.login.email)).toHaveCount(0);
}

async function navigateWithinApp(page: Page, path: string): Promise<void> {
  if (path === '/plan') {
    await page
      .getByRole('link', { name: navigation.plan, exact: true })
      .click();
    await expect(page).toHaveURL(/\/plan$/);
    return;
  }

  if (path === '/more/collections') {
    await page
      .getByRole('link', { name: navigation.shared, exact: true })
      .click();
    await expect(page).toHaveURL(/\/more\/collections$/);
    return;
  }

  await page.getByRole('link', { name: navigation.more, exact: true }).click();
  await expect(page).toHaveURL(/\/more$/);
  await page.locator(`a[href="${path}"]`).first().click();
  await expect(page).toHaveURL(new RegExp(`${path}$`));
}

for (const view of [
  { width: 390, height: 844, scheme: 'light' },
  { width: 1280, height: 900, scheme: 'dark' },
] as const) {
  test(`private profile-note context survives create, failed edit, retry and return at ${view.width} ${view.scheme}`, async ({
    page,
  }, info) => {
    await page.setViewportSize(view);
    await page.emulateMedia({
      colorScheme: view.scheme,
      reducedMotion: 'reduce',
    });
    await page.addInitScript(() =>
      localStorage.setItem('eimir.theme', 'system'),
    );
    const unexpected = await installAuthorizedApiMocks(page);
    const partnerId = '44444444-4444-4444-8444-444444444444';
    const preferenceId = '55555555-5555-4555-8555-555555555555';
    const endpoint = `/api/v1/spaces/${SPACE_ID}/profile-preferences`;
    let note: Record<string, unknown> | null = null;
    let rejectEdit = true;
    const writes: Array<{ method: string; body: unknown; ifMatch?: string }> =
      [];
    await page.route(`**/api/v1/spaces/${SPACE_ID}`, (route) =>
      route.fulfill({
        json: {
          id: SPACE_ID,
          createdAt: TEST_NOW,
          partners: [
            { id: ACCOUNT_ID, displayName: 'Anna' },
            { id: partnerId, displayName: 'Sam' },
          ],
        },
      }),
    );
    await page.route(
      `**/api/v1/spaces/${SPACE_ID}/profiles/${partnerId}`,
      (route) =>
        route.fulfill({
          json: {
            accountId: partnerId,
            displayName: 'Sam',
            profileAttachmentId: null,
            preferences: [],
            version: 1,
          },
        }),
    );
    await page.route(`**${endpoint}**`, async (route) => {
      const request = route.request();
      const method = request.method();
      const path = new URL(request.url()).pathname;
      if (method === 'GET' && path === endpoint) {
        await route.fulfill({ json: note ? [note] : [] });
        return;
      }
      if (
        (method === 'POST' && path === endpoint) ||
        (method === 'PUT' && path === `${endpoint}/${preferenceId}`)
      ) {
        const body = request.postDataJSON();
        writes.push({ method, body, ifMatch: request.headers()['if-match'] });
        if (method === 'PUT' && rejectEdit) {
          rejectEdit = false;
          await route.fulfill({
            status: 503,
            json: {
              code: 'SERVICE_UNAVAILABLE',
              title: 'Unavailable',
              status: 503,
            },
          });
          return;
        }
        note = {
          ...note,
          ...body,
          id: preferenceId,
          ownerId: ACCOUNT_ID,
          createdAt: TEST_NOW,
          updatedAt: TEST_NOW,
          version: method === 'POST' ? 1 : 2,
        };
        await route.fulfill({
          status: method === 'POST' ? 201 : 200,
          json: note,
        });
        return;
      }
      await route.fallback();
    });
    // The area opens on the notes; this journey only passes through them.
    await page.route(`**/api/v1/spaces/${SPACE_ID}/private/notes**`, (route) =>
      route.fulfill({ json: { hasMore: false, items: [], nextCursor: null } }),
    );
    const named = (text: string) => text.replace('{{partner}}', 'Sam');
    await page.goto('/more/private');
    await signIn(page);
    await page
      .getByRole('link', {
        name: named(privateArea.partnerNotes.shortTitleNamed),
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(/\/more\/private\/partner-notes$/);
    const trigger = page.getByRole('button', {
      name: profiles.addNoteShort,
      exact: true,
    });
    if (view.width === 390) {
      await expect(page.locator('[data-floating-create]')).toHaveCount(1);
      await expectFloatingAddAction(
        trigger,
        page.locator('.mobile-bottom-shell'),
      );
    } else {
      await expectLabeledAddAction(trigger);
    }
    await trigger.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toHaveAccessibleDescription(privateArea.entry.privacy);
    await expect(dialog.getByRole('note')).toHaveText(
      privateArea.entry.privacy,
    );
    // The description must resolve inside the modal, not to the background badge.
    const descriptionId = await dialog.getAttribute('aria-describedby');
    expect(await dialog.getByRole('note').getAttribute('id')).toBe(
      descriptionId,
    );
    await expect(dialog.getByLabel(profiles.categoryLabel)).toBeFocused();
    for (const label of [
      profiles.categoryLabel,
      profiles.sentimentLabel,
      profiles.topicLabel,
      profiles.valueLabel,
    ]) {
      await expectVisibleFieldBoundary(
        dialog.getByLabel(label, { exact: true }),
      );
    }
    if (view.width === 390) await expect(trigger).toBeHidden();
    await expectNoWcagViolations(page);
    await page.screenshot({
      path: info.outputPath(
        `private-area-profile-note-create-${view.width}-${view.scheme}.png`,
      ),
    });
    await dialog.getByLabel(profiles.topicLabel).fill('A birthday idea');
    await dialog
      .getByLabel(profiles.valueLabel)
      .fill('A quiet cabin by the lake');
    await dialog
      .getByRole('button', { name: profiles.create, exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    const saved = page.getByRole('button', { name: /A birthday idea/ });
    await expect(saved).toContainText('A quiet cabin by the lake');
    expect(writes[0]).toMatchObject({
      method: 'POST',
      body: {
        accountId: partnerId,
        visibility: 'PRIVATE_PARTNER_NOTE',
        topic: 'A birthday idea',
        value: 'A quiet cabin by the lake',
      },
    });
    await saved.click();
    await expect(dialog).toHaveAccessibleDescription(privateArea.entry.privacy);
    await expectVisibleFieldBoundary(dialog.getByLabel(profiles.valueLabel));
    await dialog
      .getByLabel(profiles.valueLabel)
      .fill('Book the cabin for autumn');
    await dialog
      .getByRole('button', { name: profiles.saveChanges, exact: true })
      .click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(dialog.getByLabel(profiles.valueLabel)).toHaveValue(
      'Book the cabin for autumn',
    );
    await expect(dialog).toHaveAccessibleDescription(privateArea.entry.privacy);
    await expectNoWcagViolations(page);
    await page.screenshot({
      path: info.outputPath(
        `private-area-profile-note-error-${view.width}-${view.scheme}.png`,
      ),
    });
    await dialog
      .getByRole('button', { name: profiles.saveChanges, exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    await expect(saved).toContainText('Book the cabin for autumn');
    expect(
      writes.slice(1).map(({ method, ifMatch }) => ({ method, ifMatch })),
    ).toEqual([
      { method: 'PUT', ifMatch: '1' },
      { method: 'PUT', ifMatch: '1' },
    ]);
    await saved.click();
    await expect(dialog).toHaveAccessibleDescription(privateArea.entry.privacy);
    if (view.width === 390) {
      for (const width of [360, 430, 320]) {
        await page.setViewportSize({ width, height: 844 });
        await page.locator('html').evaluate(
          (element, scale) => {
            element.style.fontSize = scale;
          },
          width === 320 ? '200%' : '100%',
        );
        await expectNoHorizontalOverflow(page);
        const dialogWidth = await dialog.evaluate((element) => ({
          client: element.clientWidth,
          scroll: element.scrollWidth,
        }));
        expect(dialogWidth.scroll).toBeLessThanOrEqual(dialogWidth.client);
        await expectNoWcagViolations(page);
        await page.screenshot({
          path: info.outputPath(
            `private-area-profile-note-reflow-${width}.png`,
          ),
        });
        if (width === 320) {
          const notice = dialog.getByRole('note');
          const noticeShape = await notice.evaluate((element) => {
            const style = getComputedStyle(element);
            return {
              radius: Number.parseFloat(style.borderTopLeftRadius),
              height: element.getBoundingClientRect().height,
            };
          });
          expect(noticeShape.radius).toBeLessThan(noticeShape.height / 4);
          const save = dialog.getByRole('button', {
            name: profiles.saveChanges,
            exact: true,
          });
          await save.focus();
          await expect(save).toBeFocused();
          await expect(save).toBeInViewport();
          await page.screenshot({
            path: info.outputPath(
              'private-area-profile-note-large-text-actions.png',
            ),
          });
        }
      }
      await page.locator('html').evaluate((element) => {
        element.style.fontSize = '';
      });
      await page.setViewportSize({ width: view.width, height: view.height });
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(saved).toBeFocused();
    await page.screenshot({
      path: info.outputPath(
        `private-area-profile-note-saved-${view.width}-${view.scheme}.png`,
      ),
    });
    await page
      .getByRole('link', { name: privateArea.backToHub, exact: true })
      .click();
    await expect(page).toHaveURL(/\/more\/private\/notes$/);
    await page.goto('/more/profile');
    await expect(
      page.getByText('Book the cabin for autumn', { exact: true }),
    ).toHaveCount(0);
    await expect(page.locator('.private-partner-notes-panel')).toHaveCount(0);
    // Adding a preference starts from the profile menu at the top right.
    await page.getByRole('button', { name: profiles.menu }).click();
    await page
      .getByRole('button', { name: profiles.addPreferenceShort, exact: false })
      .click();
    // Shared SELF_PROFILE preferences must never inherit the owner-only promise.
    await expect(dialog).not.toHaveAttribute('aria-describedby');
    await expect(dialog.getByRole('note')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(/\/more\/profile$/);
    expect(writes).toHaveLength(3);
    expect(unexpected).toEqual([]);
  });
}

test('compact sign-in is keyboard operable, wraps German copy, and is axe-clean', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/');

  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(
    page.getByRole('heading', {
      name: de.login.introHeading,
      level: 1,
    }),
  ).toBeVisible();

  await page.getByLabel(de.login.email).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel(de.login.password)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('button', { name: de.login.submit }),
  ).toBeFocused();

  await expectNoHorizontalOverflow(page);
  await expectNoWcagViolations(page);
});

test('compact Wir keeps the contextual moment action reachable and accessible', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const unexpectedRequests = await installAuthorizedApiMocks(page);

  await page.goto('/today');
  await signIn(page);

  await expect(page).toHaveURL(/\/today$/);
  // Wir is the single page H1; the optional relationship hero remains H2.
  await expect(
    page.getByRole('heading', {
      name: navigation.today,
      level: 1,
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(
    page.locator('.today-hero').getByRole('heading', {
      name: m5s5.dashboard.durationTitle,
      level: 2,
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator('.today-date-heading')).toHaveCount(0);
  await expect(
    page.getByRole('heading', {
      name: m5s5.dashboard.guidedStart.welcomeSolo.replace('{{name}}', 'Anna'),
      level: 2,
    }),
  ).toBeVisible();

  const quickCreate = page.getByRole('button', {
    name: navigation.quickCreateTitle,
  });
  await expect(quickCreate).toBeVisible();
  await quickCreate.focus();
  await page.keyboard.press('Enter');

  const sheetDialog = page.getByRole('dialog', {
    name: navigation.quickCreateTitle,
  });
  await expect(sheetDialog).toBeVisible();
  const momentTarget = sheetDialog.getByRole('link', {
    name: navigation.quickCreateMoment,
    exact: true,
  });
  await expect(momentTarget).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(
    sheetDialog.getByRole('link', {
      name: navigation.quickCreatePlan,
      exact: true,
    }),
  ).toBeFocused();
  // One Moment plus Plan, Wish and List on the Wir overview (#2063); the
  // moment's kind is chosen in its editor. The play section below them
  // (PO 2026-12-03) is covered by wir-play-menu.spec.ts.
  await expect(
    sheetDialog
      .locator('.contextual-create-view > .contextual-create-choices')
      .getByRole('link'),
  ).toHaveCount(4);

  await expectNoHorizontalOverflow(page);
  await expectNoWcagViolations(page);

  await page.keyboard.press('Escape');
  await expect(quickCreate).toBeFocused();
  await expect(sheetDialog).toHaveCount(0);
  expect(unexpectedRequests).toEqual([]);
});

test('authenticated shell removes decorative motion when reduced motion is preferred', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 320, height: 800 });
  const unexpectedRequests = await installAuthorizedApiMocks(page);

  await page.goto('/today');
  await signIn(page);

  const mainAnimation = await page
    .locator('#main-content')
    .evaluate((element) => getComputedStyle(element).animationName);
  expect(mainAnimation).toBe('none');

  const quickCreate = page.getByRole('button', {
    name: navigation.quickCreateTitle,
  });
  const quickCreateTransition = await quickCreate.evaluate(
    (element) => getComputedStyle(element).transitionDuration,
  );
  expect(quickCreateTransition).toBe('0s');

  await expectNoHorizontalOverflow(page);
  await expectNoWcagViolations(page);
  expect(unexpectedRequests).toEqual([]);
});

test('expanded authenticated shell keeps deep links, back, focus, and accessibility intact', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const unexpectedRequests = await installAuthorizedApiMocks(page);

  // Exercise the deployed SPA/direct-entry contract through an existing legacy
  // deep link. After authentication, the route model must canonicalize it.
  await page.goto('/dashboard');
  await signIn(page);

  await expect(page).toHaveURL(/\/today$/);
  // Wir is the single page H1; the optional relationship hero remains H2.
  await expect(
    page.getByRole('heading', {
      name: navigation.today,
      level: 1,
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(
    page.locator('.today-hero').getByRole('heading', {
      name: m5s5.dashboard.durationTitle,
      level: 2,
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator('.today-date-heading')).toHaveCount(0);
  await expect(
    page.getByRole('heading', {
      name: m5s5.dashboard.guidedStart.welcomeSolo.replace('{{name}}', 'Anna'),
      level: 2,
    }),
  ).toBeVisible();
  // Without a partner the guided start invites them first.
  await expect(
    page.getByRole('link', {
      name: m5s5.dashboard.guidedStart.invite.action,
    }),
  ).toBeVisible();

  const skipLink = page.getByRole('link', {
    name: de.navigation.skipToContent,
  });
  await skipLink.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main-content')).toBeFocused();

  await page.getByRole('link', { name: navigation.more, exact: true }).click();
  await expect(page).toHaveURL(/\/more$/);
  await expect(
    page.getByRole('heading', { name: de.more.title, level: 1 }),
  ).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/\/today(?:#main-content)?$/);
  await expect(
    page.getByRole('heading', {
      name: m5s5.dashboard.guidedStart.welcomeSolo.replace('{{name}}', 'Anna'),
      level: 2,
    }),
  ).toBeVisible();

  await expectNoHorizontalOverflow(page);
  await expectNoWcagViolations(page);
  expect(unexpectedRequests).toEqual([]);
});

test('Space configuration is touch operable, reload-safe, responsive, and axe-clean', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const unexpectedRequests = await installAuthorizedApiMocks(page);

  await page.goto('/today');
  await signIn(page);
  await page.goto('/more/settings/shared');

  await expect(
    page.getByRole('heading', {
      name: profileIdentity.spaceConfigurationTitle,
      level: 1,
    }),
  ).toBeVisible();

  const supportGestureSwitch = page.getByRole('switch', {
    name: profileIdentity.supportGesturesTitle,
  });
  await expect(supportGestureSwitch).toHaveAttribute('aria-checked', 'true');
  const compactBounds = await supportGestureSwitch.boundingBox();
  expect(compactBounds?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(compactBounds?.height ?? 0).toBeGreaterThanOrEqual(44);
  await expectNoHorizontalOverflow(page);
  await expectNoWcagViolations(page);
  await page.screenshot({
    path: testInfo.outputPath('shell-space-configuration-compact.png'),
    fullPage: true,
  });

  await supportGestureSwitch.click();
  await expect(supportGestureSwitch).toHaveAttribute('aria-checked', 'false');
  await expect(
    page.getByRole('status').filter({
      hasText: profileIdentity.spaceConfigurationSaved,
    }),
  ).toBeVisible();

  await page.reload();
  const reloadedSwitch = page.getByRole('switch', {
    name: profileIdentity.supportGesturesTitle,
  });
  await expect(reloadedSwitch).toHaveAttribute('aria-checked', 'false');

  await page.setViewportSize({ width: 1440, height: 900 });
  await expectNoHorizontalOverflow(page);
  await expectNoWcagViolations(page);
  await page.screenshot({
    path: testInfo.outputPath('shell-space-configuration-expanded.png'),
    fullPage: true,
  });

  await reloadedSwitch.click();
  await expect(reloadedSwitch).toHaveAttribute('aria-checked', 'true');
  expect(unexpectedRequests).toEqual([]);
});

test.describe('Space configuration Daily Check-in modules', () => {
  test.use({ timezoneId: 'Europe/Berlin' });

  test('manager enables Vibe and Energy with a confirmed shared day zone and keeps compact widths and large text usable', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const unexpectedRequests = await installAuthorizedApiMocks(page);

    await page.goto('/today');
    await signIn(page);
    await page.goto('/more/settings/shared');

    const energySwitch = page.getByRole('switch', {
      name: profileIdentity.energyCheckInTitle,
    });
    const vibeSwitch = page.getByRole('switch', {
      name: profileIdentity.vibeCheckTitle,
    });
    const zoneSelect = page.getByRole('combobox', {
      name: germanFixture.retiredCopy.sharedDayTimeZone,
    });
    await expect(energySwitch).toHaveAttribute('aria-checked', 'false');
    await expect(vibeSwitch).toHaveAttribute('aria-checked', 'false');
    await expect(zoneSelect).toHaveCount(0);

    // First enable must carry the shared day zone; without it the server
    // rejects the write and the manager would be stuck.
    await energySwitch.click();
    await expect(energySwitch).toHaveAttribute('aria-checked', 'true');
    await expect(zoneSelect).toHaveCount(0);

    // The zone is now Space state and is not sent again.
    await vibeSwitch.click();
    await expect(vibeSwitch).toHaveAttribute('aria-checked', 'true');

    // One row sets how entries are seen, for feeling and battery at once.
    const visibilityRow = page.getByRole('button', {
      name: new RegExp(profileIdentity.visibilityTitle),
    });
    await visibilityRow.click();
    await page
      .getByRole('dialog')
      .getByRole('button', {
        name: new RegExp(profileIdentity.visibilityMutualReveal),
      })
      .click();
    await expect(visibilityRow).toContainText(
      profileIdentity.visibilityMutualReveal,
    );
    expect(unexpectedRequests.spaceConfigurationPatches).toEqual([
      { energyCheckInEnabled: true, dailyContextTimezone: 'Europe/Berlin' },
      { vibeCheckEnabled: true },
      {
        vibeVisibilityMode: 'MUTUAL_REVEAL',
        energyVisibilityMode: 'MUTUAL_REVEAL',
      },
    ]);

    await page.reload();
    await expect(energySwitch).toHaveAttribute('aria-checked', 'true');
    await expect(vibeSwitch).toHaveAttribute('aria-checked', 'true');
    await page.locator('.shared-features').screenshot({
      path: testInfo.outputPath('space-configuration-daily-modules-390.png'),
    });

    for (const width of [320, 360, 390, 430]) {
      await page.setViewportSize({ width, height: 844 });
      await expectNoHorizontalOverflow(page);
      for (const control of [energySwitch, vibeSwitch, visibilityRow]) {
        const box = await control.boundingBox();
        expect(
          box?.width ?? 0,
          `${width}px control width`,
        ).toBeGreaterThanOrEqual(44);
        expect(
          box?.height ?? 0,
          `${width}px control height`,
        ).toBeGreaterThanOrEqual(44);
      }
      await expectNoWcagViolations(page);
    }

    await page.setViewportSize({ width: 320, height: 844 });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    // The complete Settings page, not an isolated panel: the shared heading,
    // the neighbouring relationship panels and the Space configuration must all
    // reflow inside the 320 px column at 200 percent text (#1162).
    await expectNoHorizontalOverflow(page);
    const overflowing = await page
      .locator('.settings-page')
      .evaluate((settingsPage) =>
        [settingsPage, ...settingsPage.querySelectorAll('*')]
          .filter((element) => {
            const box = element.getBoundingClientRect();
            return box.width > 0 && box.right > 321;
          })
          .map((element) => `${element.tagName}.${element.className}`),
      );
    expect(overflowing).toEqual([]);
    await expectNoWcagViolations(page);

    // Disable is not delete: switching off is a plain module choice.
    await energySwitch.click();
    await expect(energySwitch).toHaveAttribute('aria-checked', 'false');
    expect(unexpectedRequests.spaceConfigurationPatches.at(-1)).toEqual({
      energyCheckInEnabled: false,
    });
    expect(unexpectedRequests).toEqual([]);
  });
});

const SETTINGS_PAGES = [
  { path: '/more/settings', heading: navigation.settings },
  {
    path: '/more/settings/shared',
    heading: profileIdentity.spaceConfigurationTitle,
  },
  {
    path: '/more/settings/notifications',
    heading: profileIdentity.settingsNotifications,
  },
  { path: '/more/settings/appearance', heading: de.theme.label },
  {
    path: '/more/settings/appearance/colours',
    heading: appearance.colours.title,
  },
  { path: '/more/settings/appearance/wir', heading: appearance.wir.title },
  {
    path: '/more/settings/appearance/reel',
    heading: appearance.wir.reelTitle,
  },
  {
    path: '/more/settings/appearance/moments',
    heading: appearance.moments.title,
  },
  { path: '/more/settings/appearance/icon', heading: appearance.icon.title },
  { path: '/more/settings/data', heading: profileIdentity.settingsData },
  { path: '/more/settings/account', heading: profileIdentity.settingsAccount },
] as const;

async function expectSettingsControlsInsideViewport(page: Page): Promise<void> {
  const outside = await page.evaluate(() => {
    const viewportWidth = document.documentElement.clientWidth;
    return Array.from(
      document.querySelectorAll<HTMLElement>(
        '.settings-page a[href], .settings-page button, .settings-page input, .settings-page select, .settings-page textarea',
      ),
    )
      .filter((element) => {
        const box = element.getBoundingClientRect();
        return box.width > 1 && box.height > 1;
      })
      .filter((element) => {
        const box = element.getBoundingClientRect();
        return box.left < -1 || box.right > viewportWidth + 1;
      })
      .map(
        (element) =>
          element.getAttribute('aria-label') ||
          element.textContent?.trim().slice(0, 60) ||
          element.tagName,
      );
  });
  expect(outside, 'Settings controls outside the viewport').toEqual([]);
}

test.describe('Complete Settings pages reflow (#1162)', () => {
  test.use({ timezoneId: 'Europe/Berlin' });

  test('every Settings page fits the compact widths and 200 percent text without horizontal overflow', async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 390, height: 844 });
    const unexpectedRequests = await installAuthorizedApiMocks(page);
    await page.route(/\/deletion-proposal$/, (route) =>
      route.fulfill({
        json: { canPropose: false, proposal: null },
      }),
    );
    await page.goto('/today');
    await signIn(page);

    for (const { path, heading } of SETTINGS_PAGES) {
      await page.goto(path);
      await expect(
        page.getByRole('heading', { name: heading, level: 1 }),
      ).toBeVisible();

      for (const width of [320, 360, 390, 430]) {
        await page.setViewportSize({ width, height: 844 });
        await expectNoHorizontalOverflow(page);
        await expectSettingsControlsInsideViewport(page);
      }

      await page.setViewportSize({ width: 320, height: 844 });
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '200%';
      });
      await expectNoHorizontalOverflow(page);
      await expectSettingsControlsInsideViewport(page);
      // The page column itself must stay inside the viewport: an overflowing
      // child that only widens its own box would still be a defect.
      const columnRight = await page
        .locator('.settings-page')
        .evaluate((column) => column.getBoundingClientRect().right);
      expect(columnRight, `${path} column right edge`).toBeLessThanOrEqual(320);
      await expectNoWcagViolations(page);
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '';
      });
    }

    expect(unexpectedRequests).toEqual([]);
  });

  test('Settings switches and visibility choices stay operable with a visible focus ring at 320 px and 200 percent text', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 844 });
    const unexpectedRequests = await installAuthorizedApiMocks(page);
    await page.goto('/today');
    await signIn(page);
    await page.goto('/more/settings/shared');
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });

    const vibeSwitch = page.getByRole('switch', {
      name: profileIdentity.vibeCheckTitle,
    });
    await vibeSwitch.scrollIntoViewIfNeeded();
    await vibeSwitch.focus();
    await expect(vibeSwitch).toBeFocused();
    const focusRing = await vibeSwitch.evaluate((element) => {
      const style = getComputedStyle(element);
      const box = element.getBoundingClientRect();
      return {
        outlineStyle: style.outlineStyle,
        outlineWidth: Number.parseFloat(style.outlineWidth),
        left: box.left,
        right: box.right,
      };
    });
    expect(focusRing.outlineStyle).not.toBe('none');
    expect(focusRing.outlineWidth).toBeGreaterThanOrEqual(2);
    expect(focusRing.left).toBeGreaterThanOrEqual(0);
    expect(focusRing.right).toBeLessThanOrEqual(320);

    await vibeSwitch.click();
    await expect(vibeSwitch).toHaveAttribute('aria-checked', 'true');
    const zoneSelect = page.getByRole('combobox', {
      name: germanFixture.retiredCopy.sharedDayTimeZone,
    });
    await expect(zoneSelect).toHaveCount(0);
    expect(unexpectedRequests.spaceConfigurationPatches).toEqual([
      { vibeCheckEnabled: true, dailyContextTimezone: 'Europe/Berlin' },
    ]);

    // Time zones follow the device. The visibility choice must still be
    // reachable and keyboard operable at large text.
    const visibilityRow = page.getByRole('button', {
      name: new RegExp(profileIdentity.visibilityTitle),
    });
    await visibilityRow.focus();
    await page.keyboard.press('Enter');
    const choice = page.getByRole('dialog').getByRole('button', {
      name: new RegExp(profileIdentity.visibilityMutualReveal),
    });
    await expect(choice).toBeVisible();
    const choiceBox = await choice.boundingBox();
    expect(choiceBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(choiceBox?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((choiceBox?.x ?? 0) + (choiceBox?.width ?? 0)).toBeLessThanOrEqual(
      320,
    );
    await choice.focus();
    await expect(choice).toBeFocused();
    expect(
      await choice.evaluate((element) =>
        Number.parseFloat(getComputedStyle(element).outlineWidth),
      ),
    ).toBeGreaterThanOrEqual(2);
    await page.keyboard.press('Space');
    await expect(visibilityRow).toContainText(
      profileIdentity.visibilityMutualReveal,
    );
    expect(unexpectedRequests.spaceConfigurationPatches.at(-1)).toEqual({
      vibeVisibilityMode: 'MUTUAL_REVEAL',
      energyVisibilityMode: 'MUTUAL_REVEAL',
    });
    await expectNoHorizontalOverflow(page);
    expect(unexpectedRequests).toEqual([]);
  });
});

test('notification choices survive return and stay legible across themes and widths (#638, #515)', async ({
  page,
}) => {
  // One long journey: two reloads, every width and both themes.
  test.slow();
  await page.setViewportSize({ width: 390, height: 844 });
  const unexpectedRequests = await installAuthorizedApiMocks(page);
  await page.goto('/today');
  await signIn(page);
  await page.goto('/more/settings/notifications');

  // The topic's row opens its sheet; a kind opens its channels below.
  const sharedRow = page
    .locator('.notification-setting-rows')
    .getByRole('button', {
      name: new RegExp(`^${notificationSettings.sharedActivity}`),
    });
  const sheet = page.getByRole('dialog', {
    name: notificationSettings.sharedActivity,
  });
  const kindSwitch = (kind: string, channel: string) =>
    page.getByRole('switch', { name: `${kind}: ${channel}`, exact: true });
  const openKind = (kind: string) =>
    sheet.getByRole('button', { name: new RegExp(`^${kind}`) }).click();
  const closeSheet = async () => {
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  };
  const email = kindSwitch(
    notificationSettings.reminder,
    notificationSettings.email,
  );
  await expect(sharedRow).toBeVisible();
  await expect(email).toHaveCount(0);
  // The address stands with the e-mail switch of a topic, not on the page.
  await expect(page.getByText('anna@example.org')).toHaveCount(0);
  const reminderCards = page.locator('.important-date-reminder-card');
  await expect(reminderCards).toHaveCount(2);
  // The occasion timeline also uses "important date" terminology, but its
  // three-column layout must never leak into reminder preferences.
  const expectVerticallyStackedReminders = async () => {
    const layouts = await reminderCards.evaluateAll((cards) =>
      cards.map((card) => {
        const header = card.querySelector('.important-date-card-head');
        const schedule = card.querySelector('.important-date-details');
        if (!header || !schedule) return null;
        const headerBox = header.getBoundingClientRect();
        const scheduleBox = schedule.getBoundingClientRect();
        return {
          stacked: scheduleBox.top >= headerBox.bottom - 1,
          fullWidth: Math.abs(headerBox.width - scheduleBox.width) < 2,
        };
      }),
    );
    expect(layouts).toEqual([
      { stacked: true, fullWidth: true },
      { stacked: true, fullWidth: true },
    ]);
  };
  await expectVerticallyStackedReminders();
  await expect(
    page.getByRole('heading', { name: notificationSettings.dates }),
  ).toBeVisible();
  await expect(
    page.getByRole('switch', {
      name: profileIdentity.anniversaryReminderToggle,
    }),
  ).toBeVisible();
  await expect(reminderCards.nth(1).getByRole('switch')).toBeVisible();
  await page.screenshot({
    path: test.info().outputPath('notification-settings-390-light.png'),
    fullPage: true,
  });

  await sharedRow.click();
  await expect(page.locator('.notification-topic-channels')).toContainText(
    'anna@example.org',
  );
  await openKind(notificationSettings.comment);
  const commentEmail = kindSwitch(
    notificationSettings.comment,
    notificationSettings.email,
  );
  await expect(commentEmail).toBeEnabled();
  await expect(commentEmail).toHaveAttribute('aria-checked', 'false');
  await expect(
    page.getByText(notificationSettings.commentEmailDescription, {
      exact: false,
    }),
  ).toBeVisible();
  await commentEmail.click();
  await expect(commentEmail).toHaveAttribute('aria-checked', 'true');
  await expect(
    page.getByRole('status').filter({
      hasText: notificationSettings.groupSaved,
    }),
  ).toBeVisible();
  await page.screenshot({
    path: test
      .info()
      .outputPath('notification-settings-390-comment-email-opted-in.png'),
    fullPage: true,
  });

  const commentPush = kindSwitch(
    notificationSettings.comment,
    notificationSettings.push,
  );
  await expect(commentPush).toBeEnabled();
  await expect(commentPush).toHaveAttribute('aria-checked', 'false');
  await expect(
    page.getByText(notificationSettings.commentPushDescription, {
      exact: false,
    }),
  ).toBeVisible();
  await commentPush.click();
  await expect(commentPush).toHaveAttribute('aria-checked', 'true');
  await expect(
    page.getByRole('status').filter({
      hasText: notificationSettings.groupSaved,
    }),
  ).toBeVisible();
  await page.screenshot({
    path: test
      .info()
      .outputPath('notification-settings-390-comment-opted-in.png'),
    fullPage: true,
  });

  await closeSheet();
  const quietRow = page
    .locator('.notification-setting-rows')
    .getByRole('button', {
      name: new RegExp(`^${notificationSettings.quietHoursTitle}`),
    });
  await quietRow.click();
  const quietSwitch = page.getByRole('switch', {
    name: notificationSettings.quietHoursEnable,
  });
  await expect(quietSwitch).toHaveAttribute('aria-checked', 'false');
  await quietSwitch.click();
  const quietEnd = page.getByLabel(notificationSettings.quietHoursEnd);
  await quietEnd.fill('22:00');
  await expect(
    page.getByText(notificationSettings.quietHoursInvalid),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: notificationSettings.quietHoursSave }),
  ).toBeDisabled();
  await quietEnd.fill('07:00');
  await page
    .getByRole('button', { name: notificationSettings.quietHoursSave })
    .click();
  await expect(quietSwitch).toHaveAttribute('aria-checked', 'true');
  await expect(
    page.getByText(notificationSettings.quietHoursSaved),
  ).toBeVisible();
  await expect(
    page.locator('.quiet-hours-settings').getByText('Täglich 22:00–07:00 Uhr.'),
  ).toBeVisible();
  await page.screenshot({
    path: test.info().outputPath('notification-settings-390-light-saved.png'),
    fullPage: true,
  });
  await closeSheet();
  await expect(quietRow).toContainText('Täglich 22:00–07:00 Uhr.');
  await page.setViewportSize({ width: 320, height: 844 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  await expectNoHorizontalOverflow(page);
  await expectSettingsControlsInsideViewport(page);
  await expectVerticallyStackedReminders();
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '';
  });
  await page.setViewportSize({ width: 390, height: 844 });

  await sharedRow.click();
  await openKind(notificationSettings.reminder);
  await expect(email).toHaveAttribute('aria-checked', 'false');
  await email.click();
  await expect(email).toHaveAttribute('aria-checked', 'true');
  await expect(
    page.getByRole('status').filter({
      hasText: notificationSettings.groupSaved,
    }),
  ).toBeVisible();
  await closeSheet();
  await page
    .getByRole('link', { name: navigation.more, exact: true })
    .last()
    .click();
  await page.locator('a[href="/more/settings"]').click();
  await expect(page).toHaveURL(/\/more\/settings$/);
  // The kept More tab also has a notification link, but this return must
  // reopen the Settings category rather than the notification inbox.
  const notificationSettingsLink = page.locator(
    'a[href="/more/settings/notifications"]',
  );
  await expect(notificationSettingsLink).toBeVisible();
  await notificationSettingsLink.click();
  await expect(quietRow).toContainText('Täglich 22:00–07:00 Uhr.');
  await quietRow.click();
  await expect(
    page.getByRole('switch', { name: notificationSettings.quietHoursEnable }),
  ).toHaveAttribute('aria-checked', 'true');
  await closeSheet();
  await sharedRow.click();
  await openKind(notificationSettings.reminder);
  await openKind(notificationSettings.comment);
  await expect(email).toHaveAttribute('aria-checked', 'true');
  await expect(commentPush).toHaveAttribute('aria-checked', 'true');
  await expect(commentEmail).toHaveAttribute('aria-checked', 'true');
  await closeSheet();

  for (const width of [360, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await expectNoHorizontalOverflow(page);
    await page.screenshot({
      path: test.info().outputPath(`notification-settings-${width}-light.png`),
      fullPage: true,
    });
  }
  await page.setViewportSize({ width: 390, height: 844 });

  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expectNoWcagViolations(page);
  await page.screenshot({
    path: test.info().outputPath('notification-settings-390-dark.png'),
    fullPage: true,
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({
    path: test.info().outputPath('notification-settings-1280-dark.png'),
    fullPage: true,
  });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.screenshot({
    path: test.info().outputPath('notification-settings-1280-light.png'),
    fullPage: true,
  });
  await expectNoHorizontalOverflow(page);
  await expectNoWcagViolations(page);
  for (const choice of [commentPush, commentEmail]) {
    await sharedRow.click();
    await openKind(notificationSettings.comment);
    await choice.click();
    await expect(choice).toHaveAttribute('aria-checked', 'false');
    await page.reload();
    await sharedRow.click();
    await openKind(notificationSettings.comment);
    await expect(choice).toHaveAttribute('aria-checked', 'false');
    await closeSheet();
  }
  expect(unexpectedRequests).toEqual([]);
});

test('planning sanctuary is compact, dark, reduced-motion, keyboard operable, and axe-clean', async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    window.localStorage.setItem('eimir.theme', 'system');
  });
  await page.setViewportSize({ width: 320, height: 800 });
  const unexpectedRequests = await installAuthorizedApiMocks(page);

  await page.goto('/today');
  await signIn(page);
  await page.getByRole('link', { name: navigation.plan, exact: true }).click();

  await expect(page).toHaveURL(/\/plan$/);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(
    page.getByRole('heading', { name: m5s3.overview.title, level: 1 }),
  ).toBeVisible();
  await expect(page.getByText(m5s3.overview.openPlansEmpty)).toBeVisible();

  await page.getByRole('tab', { name: m5s3.overview.segmentWishes }).click();
  await expect(page.getByText(m5s3.overview.wishesEmpty)).toBeVisible();
  await page.getByRole('tab', { name: m5s3.overview.segmentPlans }).click();

  const revealAnimation = await page
    .locator('.planen-panel')
    .first()
    .evaluate((element) => getComputedStyle(element).animationName);
  expect(revealAnimation).toBe('none');

  const createPlan = page.getByRole('link', { name: m5s3.overview.addPlan });
  await createPlan.focus();
  await expect(createPlan).toBeFocused();
  const createPlanBox = await createPlan.boundingBox();
  expect(createPlanBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  await page.keyboard.press('Enter');
  await expect(page.locator('#planning-create-title')).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/plan#plans$/);

  await expectNoHorizontalOverflow(page);
  await expectNoWcagViolations(page);
  await page.screenshot({
    path: testInfo.outputPath('planning-overview-compact-dark.png'),
    fullPage: true,
  });

  await navigateWithinApp(page, '/more/collections');
  await expect(
    page.getByRole('heading', {
      name: navigation.sharedHeading,
      level: 1,
    }),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectNoWcagViolations(page);
  await page.screenshot({
    path: testInfo.outputPath('planning-collections-compact-dark.png'),
    fullPage: true,
  });

  await navigateWithinApp(page, '/more/places');
  await expect(
    page.getByRole('heading', { name: m5s3.place.heading, level: 1 }),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectNoWcagViolations(page);
  await page.screenshot({
    path: testInfo.outputPath('planning-places-compact-dark.png'),
    fullPage: true,
  });

  expect(unexpectedRequests).toEqual([]);
});

test('planning sanctuary stays accessible in expanded light mode at 200 percent layout zoom', async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(() => {
    window.localStorage.setItem('eimir.theme', 'system');
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  const unexpectedRequests = await installAuthorizedApiMocks(page);

  await page.goto('/today');
  await signIn(page);
  await page.getByRole('link', { name: navigation.plan, exact: true }).click();

  await expect(page).toHaveURL(/\/plan$/);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(
    page.getByRole('heading', { name: m5s3.overview.title, level: 1 }),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('planning-overview-expanded-light.png'),
    fullPage: true,
  });

  await navigateWithinApp(page, '/more/collections');
  await expect(
    page.getByRole('heading', {
      name: navigation.sharedHeading,
      level: 1,
    }),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectNoWcagViolations(page);
  await page.screenshot({
    path: testInfo.outputPath('planning-collections-expanded-light.png'),
    fullPage: true,
  });

  await navigateWithinApp(page, '/more/places');
  await expect(
    page.getByRole('heading', { name: m5s3.place.heading, level: 1 }),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectNoWcagViolations(page);
  await page.screenshot({
    path: testInfo.outputPath('planning-places-expanded-light.png'),
    fullPage: true,
  });

  await navigateWithinApp(page, '/plan');
  await expect(
    page.getByRole('heading', { name: m5s3.overview.title, level: 1 }),
  ).toBeVisible();
  await page.locator('html').evaluate((element) => {
    element.style.zoom = '2';
  });
  await expectNoHorizontalOverflow(page);
  await expectNoWcagViolations(page);
  expect(unexpectedRequests).toEqual([]);
});

test('Place, Collection, and Chapter editors honor browser focus and history', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const unexpectedRequests = await installAuthorizedApiMocks(page);
  await page.goto('/');
  await signIn(page);

  // Editing starts from the item menu; the menu button gets focus back.
  await page.goto('/plan/places/place-1');
  const placeEdit = itemMenuTrigger(page);
  await editViaMenu(page, de.common.edit);
  const placeName = page.getByLabel(m5s3.place.name);
  await expect(placeName).toBeFocused();
  await placeName.fill('Lakeside park');
  await page.goBack();
  const placeDiscard = page.getByRole('alertdialog');
  await expect(placeDiscard).toBeVisible();
  await placeDiscard
    .getByRole('button', { name: m5s3.common.keepEditing })
    .click();
  await expect(placeName).toHaveValue('Lakeside park');
  await page.keyboard.press('Escape');
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: m5s3.common.discardConfirm })
    .click();
  await expect(placeEdit).toBeFocused();

  await page.goto('/plan/collections/collection-1');
  const collectionEdit = itemMenuTrigger(page);
  await editViaMenu(page, de.common.edit);
  await expect(page.getByLabel(de.common.title)).toBeFocused();
  await page.goBack();
  await expect(collectionEdit).toBeFocused();

  await page.goto('/plan/chapters/chapter-1');
  const chapterEdit = itemMenuTrigger(page);
  await editViaMenu(page, de.common.edit);
  await expect(page.getByLabel(de.common.title)).toBeFocused();
  await expectNoHorizontalOverflow(page);
  await expectNoWcagViolations(page);
  await page.screenshot({
    path: testInfo.outputPath('planning-wave5-editor-history-compact.png'),
    fullPage: false,
  });
  await page.keyboard.press('Escape');
  await expect(chapterEdit).toBeFocused();

  await page.setViewportSize({ width: 1440, height: 900 });
  await editViaMenu(page, de.common.edit);
  await expect(page.getByLabel(de.common.title)).toBeFocused();
  await expectNoHorizontalOverflow(page);
  await expectNoWcagViolations(page);
  await page.screenshot({
    path: testInfo.outputPath('planning-wave5-editor-history-expanded.png'),
    fullPage: false,
  });
  expect(unexpectedRequests).toEqual([]);
});

// Each scenario is its own test so it gets an independent timeout. The four
// scenarios ran in one test before and needed about 80 percent of the 30 s
// budget on hosted runners (#1386).
const placeCoordinateGuidanceScenarios = [
  { colorScheme: 'light' as const, width: 390, height: 844 },
  { colorScheme: 'light' as const, width: 390, height: 520 },
  { colorScheme: 'dark' as const, width: 390, height: 844 },
  { colorScheme: 'light' as const, width: 1440, height: 900 },
];

for (const { colorScheme, width, height } of placeCoordinateGuidanceScenarios) {
  test(`Place coordinate guidance meets AA contrast in ${colorScheme} editors at ${width}x${height}`, async ({
    page,
  }, testInfo) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('eimir.theme', 'system');
    });
    const unexpectedRequests = await installAuthorizedApiMocks(page);
    await page.goto('/');
    await signIn(page);

    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });

    await page.goto('/more/places');
    await expect(page.locator('html')).toHaveAttribute(
      'data-theme',
      colorScheme,
    );
    await page
      .getByRole('button', { name: m5s3.place.create, exact: true })
      .click();
    await page
      .getByRole('dialog')
      .locator('summary', { hasText: m5s3.place.technicalDetails })
      .click();
    const createHelp = page.locator('#create-place-coordinate-help');
    await expect(createHelp).toHaveClass(
      /(?:^|\s)planning-coordinate-help(?:\s|$)/,
    );
    await expectNoHorizontalOverflow(page);
    await expectNoWcagViolations(page);
    await page.screenshot({
      path: testInfo.outputPath(
        `planning-place-coordinate-create-${colorScheme}-${width}x${height}.png`,
      ),
      fullPage: true,
    });

    await page.goto('/plan/places/place-1');
    await editViaMenu(page, de.common.edit);
    await page
      .getByRole('dialog')
      .locator('summary', { hasText: m5s3.place.technicalDetails })
      .click();
    const editHelp = page.locator('#place-edit-coordinate-help');
    await expect(editHelp).toHaveClass(
      /(?:^|\s)planning-coordinate-help(?:\s|$)/,
    );
    await expectNoHorizontalOverflow(page);
    await expectNoWcagViolations(page);
    await page.screenshot({
      path: testInfo.outputPath(
        `planning-place-coordinate-edit-${colorScheme}-${width}x${height}.png`,
      ),
      fullPage: true,
    });

    expect(unexpectedRequests).toEqual([]);
  });
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`shell navigation and utilities reflow in ${colorScheme} mode`, async ({
    page,
  }, testInfo) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.addInitScript(() =>
      localStorage.setItem('eimir.theme', 'system'),
    );
    const unexpectedRequests = await installAuthorizedApiMocks(page);
    await page.goto('/today');
    await signIn(page);
    await expect(page).toHaveURL(/\/today$/);

    // Covers both sides of the existing breakpoint and #784's proposed transition.
    for (const width of [320, 390, 599, 600, 839, 840, 959, 960, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const navigationRegion = page.getByRole('navigation', {
        name: de.navigation.primary,
      });
      await expect(navigationRegion).toHaveCount(1);
      for (const [name, path] of [
        [navigation.today, '/today'],
        [navigation.story, '/story'],
        [navigation.plan, '/plan'],
        [navigation.shared, '/more/collections'],
        [navigation.more, '/more'],
      ]) {
        const link = navigationRegion.getByRole('link', { name, exact: true });
        await expect(link).toBeVisible();
        await expect(link).toHaveAttribute('href', path);
        const box = await link.boundingBox();
        if (!box)
          throw new Error(`Navigation target ${path} has no visible bounds.`);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
      }
      await expect(
        page.getByRole('button', { name: navigation.quickCreateTitle }),
      ).toBeVisible();
      await expect(
        page.getByRole('button', { name: 'Neu festhalten' }),
      ).toHaveCount(0);
      await expectNoHorizontalOverflow(page);
      const inHeader = await navigationRegion.evaluate((element) =>
        Boolean(element.closest('header')),
      );
      expect(inHeader).toBe(width >= 840);
    }

    await page
      .getByRole('link', { name: navigation.plan, exact: true })
      .click();
    await expect(page).toHaveURL(/\/plan$/);
    await expect(
      page.getByRole('link', { name: navigation.plan, exact: true }),
    ).toHaveAttribute('aria-current', 'page');
    await page
      .getByRole('link', { name: navigation.today, exact: true })
      .click();
    const header = page.getByRole('banner');
    await header
      .getByRole('link', { name: navigation.more, exact: true })
      .click();
    const search = page.getByRole('link', {
      name: navigation.searchAll,
      exact: true,
    });
    await search.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/search$/);
    const searchInput = page.getByRole('searchbox', {
      name: m5s5.search.label,
    });
    await searchInput.focus();
    await searchInput.fill('Shared memory');
    await page.keyboard.press('Enter');
    await expect(searchInput).toBeFocused();
    await expect(
      page.getByRole('button', { name: m5s5.search.submit, exact: true }),
    ).toBeEnabled();
    await page.goBack();
    const notifications = page.getByRole('link', {
      name: navigation.news,
      exact: true,
    });
    await notifications.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/more\/notifications$/);
    await page.goBack();
    const profile = page.locator('.more-page a[href="/more/profile"]');
    await profile.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/more\/profile$/);
    await expect(
      page.getByRole('link', { name: navigation.more, exact: true }),
    ).toHaveAttribute('aria-current', 'page');
    await page
      .getByRole('link', { name: navigation.today, exact: true })
      .click();

    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await expectNoWcagViolations(page);
      await page.screenshot({
        path: testInfo.outputPath(
          `shell-${width >= 840 ? 'expanded' : 'compact'}-${colorScheme}.png`,
        ),
      });
    }
    // Browser zoom halves the CSS viewport; unlike CSS zoom it changes media queries.
    await page.setViewportSize({ width: 720, height: 450 });
    await expect(
      page.getByRole('navigation', { name: de.navigation.primary }),
    ).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await expectNoWcagViolations(page);
    expect(unexpectedRequests).toEqual([]);
  });
}

// CSS layout zoom keeps the 390px CSS viewport but halves the usable layout
// width. A 320px root minimum used to survive that halving as 640 rendered
// pixels, which is exactly how #798 reproduced.
test('sign-in reflows below a 320px layout width at 200 percent zoom', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  await page.locator('html').evaluate((element) => {
    element.style.zoom = '2';
  });

  const dimensions = await page.evaluate(() => ({
    bodyScrollWidth: document.body.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));

  expect(dimensions.clientWidth).toBe(390);
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth);
  expect(dimensions.bodyScrollWidth).toBeLessThan(320);
});

test('authenticated shell reflows below a 320px layout width at 200 percent zoom', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const unexpectedRequests = await installAuthorizedApiMocks(page);

  await page.goto('/today');
  await signIn(page);
  await expect(page).toHaveURL(/\/today$/);
  await expectNoHorizontalOverflow(page);

  await page.locator('html').evaluate((element) => {
    element.style.zoom = '2';
  });

  const dimensions = await page.evaluate(() => ({
    bodyScrollWidth: document.body.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));

  expect(dimensions.clientWidth).toBe(390);
  expect(dimensions.bodyScrollWidth).toBeLessThan(320);
  expect(unexpectedRequests).toEqual([]);
});

for (const view of [
  { width: 360, height: 900, scheme: 'light', large: false },
  { width: 390, height: 1000, scheme: 'dark', large: false },
  { width: 430, height: 1000, scheme: 'light', large: false },
  { width: 1280, height: 1000, scheme: 'dark', large: false },
  { width: 320, height: 1000, scheme: 'dark', large: true },
] as const) {
  async function prepareGentlePrompts(page: Page, enabled = false) {
    await page.setViewportSize(view);
    await page.emulateMedia({
      colorScheme: view.scheme,
      reducedMotion: 'reduce',
    });
    await page.addInitScript((large) => {
      localStorage.setItem('eimir.theme', 'system');
      if (large) {
        document.addEventListener('DOMContentLoaded', () => {
          document.documentElement.style.setProperty(
            'font-size',
            '200%',
            'important',
          );
        });
      }
    }, view.large);
    const requests = await installAuthorizedApiMocks(page);
    requests.gentleState.enabled = enabled;
    await page.goto('/today');
    await signIn(page);
    return requests;
  }

  // Keep saved consent and invitation use as complete journeys with independent
  // normal test budgets; reload, accessibility and receipt contracts stay intact.
  test(`gentle prompts: saved consent survives failure and reload at ${view.width} ${view.scheme}`, async ({
    page,
  }, info) => {
    const requests = await prepareGentlePrompts(page);
    await page.goto('/more/settings/notifications');
    const toggle = page.getByRole('switch', {
      name: gentleCopy.label,
      exact: true,
    });
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    if (view.large)
      await expect(page.locator('html')).toHaveCSS('font-size', '32px');
    requests.gentleState.failNextSave = true;
    await toggle.click();
    await expect(
      page.getByText(notificationSettings.groupFailed),
    ).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await expect(
      page.getByText(gentleCopy.description, { exact: true }),
    ).toHaveCount(1);
    await expectNoHorizontalOverflow(page);
    await expectNoWcagViolations(page);
    await page.screenshot({
      path: info.outputPath(
        `notification-settings-gentle-${view.width}-${view.scheme}.png`,
      ),
      fullPage: true,
    });
    await page.reload();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await page
      .getByRole('link', { name: navigation.today, exact: true })
      .click();
    await expect(
      page.getByRole('heading', { name: gentleCopy.writingTitle }),
    ).toHaveCount(0);
    await expect(page.locator('.gentle-suggestion')).toHaveCount(0);
    if (view.large)
      await expect(page.locator('html')).toHaveCSS('font-size', '32px');
    await expectNoHorizontalOverflow(page);
    await expectNoWcagViolations(page);
    await page.screenshot({
      path: info.outputPath(`today-gentle-${view.width}-${view.scheme}.png`),
      fullPage: true,
    });
    expect(requests).toEqual([]);
  });

  test(`gentle prompts: Wir stays quiet with saved consent at ${view.width} ${view.scheme}`, async ({
    page,
  }) => {
    const requests = await prepareGentlePrompts(page, true);
    const receipts = requests.gentleState.receipts;
    await expect(page.locator('.gentle-suggestion')).toHaveCount(0);
    await expect(
      page.getByRole('heading', { name: gentleCopy.writingTitle }),
    ).toHaveCount(0);
    await page.reload();
    await expect(page.locator('.gentle-suggestion')).toHaveCount(0);
    expect(requests.gentleState.receipts).toBe(receipts);
    await page.goto('/more/settings/notifications');
    await expect(
      page.getByRole('switch', { name: gentleCopy.label, exact: true }),
    ).toHaveAttribute('aria-checked', 'true');
    expect(requests).toEqual([]);
  });
}
