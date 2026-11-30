import { readFileSync } from 'node:fs';
import { expect, type Page, type TestInfo, test } from '@playwright/test';
import de from '../../src/i18n/locales/de';
import importantDates from '../../src/i18n/locales/importantDates';
import notificationSettings from '../../src/i18n/locales/notificationSettings';
import m5s3 from '../../src/i18n/locales/m5s3';
import people from '../../src/i18n/locales/people';
import profiles from '../../src/i18n/locales/profiles';
import germanFixture from '../fixtures/locales/de';
import {
  expectFloatingAddAction,
  expectLabeledAddAction,
  expectOverviewActionPlacement,
} from '../support/addAction';
import { fulfillDefaultAppIcon } from '../support/appIcon';
import AxeBuilder from '../support/axe';
import { editViaMenu } from '../support/itemMenu';
import { fulfillNoOccasionSources } from '../support/occasionSources';
import { mockEmptyPartnerNickname } from '../support/partnerNickname';
import { fulfillUnconfiguredPhotoSources } from '../support/photoSources';
import { fulfillEmptyPlanComments } from '../support/planComments';

const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111';
const PARTNER_ID = '44444444-4444-4444-8444-444444444444';
const SPACE_ID = '22222222-2222-4222-8222-222222222222';
const PROFILE_ID = '33333333-3333-4333-8333-333333333333';
const PARTNER_PROFILE_ID = '55555555-5555-4555-8555-555555555555';
const TEST_NOW = '2026-09-09T10:00:00Z';
const LONG_PERSON_NAME =
  'Alexandra Maximiliane Example-Surname With An Exceptionally Long Display Name';
const LONG_DATE_LABEL =
  'Our first shared seaside holiday and the beginning of an exceptionally long journey together';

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

async function expectHorizontalReflow(page: Page): Promise<void> {
  const result = await page.evaluate(() => {
    const root = document.documentElement;
    const controls = Array.from(
      document.querySelectorAll<HTMLElement>(
        '#main-content a[href], #main-content button, #main-content input:not(.visually-hidden-file-input), #main-content select, #main-content textarea, #main-content summary',
      ),
    )
      .filter((element) => {
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return (
          style.display !== 'none' &&
          style.visibility !== 'hidden' &&
          rect.width > 0 &&
          rect.height > 0 &&
          // The month band is a strip that scrolls inside itself; its months
          // are reached by scrolling or focus. The strip is checked below.
          !element.closest('.occasions-band')
        );
      })
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          label:
            element.getAttribute('aria-label') ||
            element.getAttribute('name') ||
            element.textContent?.trim().slice(0, 80) ||
            element.tagName,
          left: rect.left,
          right: rect.right,
        };
      });

    const strips = Array.from(
      document.querySelectorAll<HTMLElement>('.occasions-band'),
    ).map((strip) => {
      const rect = strip.getBoundingClientRect();
      return {
        left: rect.left,
        right: rect.right,
        scrolls: getComputedStyle(strip).overflowX === 'auto',
      };
    });
    return {
      clientWidth: root.clientWidth,
      scrollWidth: root.scrollWidth,
      clippedControls: controls.filter(
        (control) => control.left < -1 || control.right > root.clientWidth + 1,
      ),
      clippedStrips: strips.filter(
        (strip) =>
          !strip.scrolls ||
          strip.left < -1 ||
          strip.right > root.clientWidth + 1,
      ),
    };
  });

  expect(result.scrollWidth).toBeLessThanOrEqual(result.clientWidth);
  expect(result.clippedControls).toEqual([]);
  expect(result.clippedStrips).toEqual([]);
}

async function installPeopleApiMocks(
  page: Page,
  {
    now = new Date(),
    relationshipStartedOn = '2023-06-17',
    oneTimeDates = [],
    listedPlans = [],
    morePeople = [],
  }: {
    now?: Date;
    relationshipStartedOn?: string;
    oneTimeDates?: { id: string; label: string; date: string }[];
    /** Plans of the open overview, which the occasions calendar reads. */
    listedPlans?: Record<string, unknown>[];
    /** Further people, in addition to the two every journey starts with. */
    morePeople?: { name: string; relationship: string; birthday?: string }[];
  } = {},
): Promise<string[]> {
  const unexpectedRequests: string[] = [];
  let relationshipProfile = {
    spaceId: SPACE_ID,
    version: 1,
    relationshipStartedOn,
    showRelationshipDuration: true,
  };
  let createdPlan: Record<string, unknown> | undefined;
  const avatar = readFileSync(
    new URL('../fixtures/recap-lake.webp', import.meta.url),
  );
  let personRows = [
    {
      id: 'person-1',
      displayName: LONG_PERSON_NAME,
      relationship: 'FRIEND',
      birthday: '1995-05-12',
      birthdayYearKnown: true,
      visibility: 'SHARED',
      showBirthdayOnDashboard: true,
      avatarAttachmentId: 'people-avatar',
      version: 3,
      createdAt: TEST_NOW,
      updatedAt: TEST_NOW,
    },
    {
      id: 'person-2',
      displayName: 'Mara',
      relationship: 'SIBLING',
      birthday: null,
      birthdayYearKnown: false,
      visibility: 'SHARED',
      showBirthdayOnDashboard: false,
      avatarAttachmentId: null,
      version: 1,
      createdAt: TEST_NOW,
      updatedAt: TEST_NOW,
    },
    ...morePeople.map(({ name, relationship, birthday = null }) => ({
      id: name.toLowerCase(),
      displayName: name,
      relationship,
      birthday,
      birthdayYearKnown: Boolean(birthday),
      visibility: 'SHARED',
      showBirthdayOnDashboard: false,
      avatarAttachmentId: null,
      version: 1,
      createdAt: TEST_NOW,
      updatedAt: TEST_NOW,
    })),
  ];
  let dateRows = [
    {
      id: 'date-1',
      label: LONG_DATE_LABEL,
      date: '2026-09-21',
      relatedPersonId: 'person-1',
      repeats: 'ANNUALLY',
      type: 'ANNIVERSARY',
      visibility: 'SHARED',
      version: 2,
      createdAt: TEST_NOW,
      updatedAt: TEST_NOW,
    },
    {
      id: 'date-2',
      label: 'Mara birthday',
      date: '2026-11-03',
      relatedPersonId: 'person-2',
      repeats: 'ANNUALLY',
      type: 'BIRTHDAY',
      visibility: 'PRIVATE',
      version: 1,
      createdAt: TEST_NOW,
      updatedAt: TEST_NOW,
    },
    ...oneTimeDates.map((date) => ({
      ...date,
      relatedPersonId: null,
      repeats: 'NONE',
      type: 'CUSTOM',
      visibility: 'SHARED',
      version: 1,
      createdAt: TEST_NOW,
      updatedAt: TEST_NOW,
    })),
  ];

  await page.route('**/api/v1/**', async (route) => {
    if (await fulfillDefaultAppIcon(route)) return;
    if (await fulfillUnconfiguredPhotoSources(route)) return;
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
        account: { id: ACCOUNT_ID, displayName: 'Lea Summer' },
        tokens: {
          accessExpiresAt: new Date(now.getTime() + 3_600_000).toISOString(),
          accessToken: 'people-e2e-access-token',
          refreshExpiresAt: new Date(now.getTime() + 86_400_000).toISOString(),
          refreshToken: 'people-e2e-refresh-token',
        },
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/v1/auth/refresh') {
      await fulfillJson({
        accessExpiresAt: new Date(now.getTime() + 3_600_000).toISOString(),
        accessToken: 'people-e2e-refreshed-token',
        refreshExpiresAt: new Date(now.getTime() + 86_400_000).toISOString(),
        refreshToken: 'people-e2e-refresh-token-2',
      });
      return;
    }

    if (method === 'GET' && pathname === '/api/v1/auth/me') {
      await fulfillJson({ id: ACCOUNT_ID, displayName: 'Lea Summer' });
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
        createdAt: '2023-06-17T00:00:00Z',
        relationshipStartedOn: relationshipProfile.relationshipStartedOn,
        partners: [
          { id: ACCOUNT_ID, displayName: 'Lea Summer' },
          { id: PARTNER_ID, displayName: 'Alex Winter' },
        ],
      });
      return;
    }

    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/configuration`
    ) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { ETag: '"7"' },
        body: JSON.stringify({
          canManageSpaceConfiguration: true,
          dailyContextTimezone: null,
          dailyQuestionsEnabled: false,
          energyCheckInEnabled: false,
          energyVisibilityMode: 'IMMEDIATE',
          loveNotesEnabled: false,
          sharedAchievementsEnabled: false,
          spaceId: SPACE_ID,
          supportGesturesEnabled: true,
          version: 7,
          vibeCheckEnabled: false,
          vibeVisibilityMode: 'IMMEDIATE',
        }),
      });
      return;
    }

    if (pathname === `/api/v1/spaces/${SPACE_ID}/profile`) {
      if (method === 'GET') return fulfillJson(relationshipProfile);
      if (method === 'PUT') {
        relationshipProfile = {
          ...relationshipProfile,
          ...request.postDataJSON(),
          version: relationshipProfile.version + 1,
        };
        return fulfillJson(relationshipProfile);
      }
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
      pathname === `/api/v1/spaces/${SPACE_ID}/profiles/${ACCOUNT_ID}`
    ) {
      await fulfillJson({
        accountId: ACCOUNT_ID,
        createdAt: TEST_NOW,
        displayName: 'Lea Summer',
        birthday: '1991-04-13',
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
      pathname === `/api/v1/spaces/${SPACE_ID}/profiles/${PARTNER_ID}`
    ) {
      await fulfillJson({
        accountId: PARTNER_ID,
        createdAt: TEST_NOW,
        displayName: 'Alex Winter',
        birthday: '1990-05-14',
        id: PARTNER_PROFILE_ID,
        preferences: [],
        profileAttachmentId: null,
        updatedAt: TEST_NOW,
        version: 1,
      });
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
        space: {
          spaceId: SPACE_ID,
          partner: { id: PARTNER_ID, displayName: 'Alex Winter' },
        },
        relationshipDuration: {
          daysTogether: 1180,
          startedOn: '2023-06-17',
        },
        retrospective: null,
        recentShared: [],
        upcoming: [],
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

    const personPath = `/api/v1/spaces/${SPACE_ID}/related-persons`;
    const datePath = `/api/v1/spaces/${SPACE_ID}/important-dates`;
    if (pathname === `${personPath}`) {
      if (method === 'GET') return fulfillJson(personRows);
      if (method === 'POST') {
        const row = {
          ...personRows[1],
          ...request.postDataJSON(),
          id: 'new-person',
          version: 1,
        };
        personRows = [...personRows, row];
        return fulfillJson(row, 201);
      }
    }
    if (pathname === `${personPath}/overview`)
      return fulfillJson({ items: [] });
    if (pathname.startsWith(`${personPath}/`) && pathname.endsWith('/moments'))
      return fulfillJson({
        items: [],
        total: 0,
        nextCursor: null,
        hasMore: false,
      });
    if (pathname.startsWith(`${personPath}/`)) {
      const id = pathname.slice(personPath.length + 1);
      const row = personRows.find((p) => p.id === id);
      if (!row)
        return fulfillJson(
          { code: 'RELATED_PERSON_NOT_FOUND', status: 404 },
          404,
        );
      if (method === 'GET') return fulfillJson(row);
      if (method === 'PUT') {
        const updated = {
          ...row,
          ...request.postDataJSON(),
          version: row.version + 1,
        };
        personRows = personRows.map((p) => (p.id === id ? updated : p));
        return fulfillJson(updated);
      }
      if (method === 'DELETE') {
        personRows = personRows.filter((p) => p.id !== id);
        dateRows = dateRows.map((d) =>
          d.relatedPersonId === id ? { ...d, relatedPersonId: '' } : d,
        );
        return route.fulfill({ status: 204 });
      }
    }
    if (pathname === datePath) {
      if (method === 'GET') return fulfillJson(dateRows);
      if (method === 'POST') {
        const row = {
          ...dateRows[0],
          ...request.postDataJSON(),
          id: 'new-date',
          version: 1,
        };
        dateRows = [...dateRows, row];
        return fulfillJson(row, 201);
      }
    }
    if (pathname.startsWith(`${datePath}/`)) {
      const id = pathname.slice(datePath.length + 1);
      const row = dateRows.find((d) => d.id === id);
      if (!row)
        return fulfillJson(
          { code: 'IMPORTANT_DATE_NOT_FOUND', status: 404 },
          404,
        );
      if (method === 'GET') return fulfillJson(row);
      if (method === 'PUT') {
        const updated = {
          ...row,
          ...request.postDataJSON(),
          version: row.version + 1,
        };
        dateRows = dateRows.map((d) => (d.id === id ? updated : d));
        return fulfillJson(updated);
      }
      if (method === 'DELETE') {
        dateRows = dateRows.filter((d) => d.id !== id);
        return route.fulfill({ status: 204 });
      }
    }
    if (pathname.endsWith('/attachments/people-avatar/content'))
      return route.fulfill({ contentType: 'image/webp', body: avatar });
    if (pathname.endsWith('/attachments/people-avatar/read-access'))
      return fulfillJson({
        method: 'STREAM',
        url: `/api/v1/spaces/${SPACE_ID}/attachments/people-avatar/content`,
        mediaType: 'IMAGE',
      });

    const plansPath = `/api/v1/spaces/${SPACE_ID}/plans`;
    if (method === 'POST' && pathname === plansPath) {
      const body = request.postDataJSON() as {
        title: string;
        schedule?: { plannedOn?: string };
      };
      createdPlan = {
        id: 'occasion-plan',
        spaceId: SPACE_ID,
        title: body.title,
        plannedOn: body.schedule?.plannedOn ?? null,
        status: 'PLANNED',
        capabilities: { canDelete: true, canEdit: true },
        createdAt: TEST_NOW,
        createdBy: ACCOUNT_ID,
        updatedAt: TEST_NOW,
        version: 1,
      };
      return fulfillJson(createdPlan, 201);
    }
    if (
      method === 'GET' &&
      pathname === `${plansPath}/occasion-plan` &&
      createdPlan
    ) {
      return fulfillJson(createdPlan);
    }
    const listedPlan = listedPlans.find(
      (plan) => pathname === `${plansPath}/${plan.id}`,
    );
    if (method === 'GET' && listedPlan) return fulfillJson(listedPlan);
    if (method === 'GET' && pathname === plansPath && listedPlans.length) {
      return fulfillJson({
        hasMore: false,
        items: listedPlans,
        nextCursor: null,
      });
    }

    if (
      method === 'GET' &&
      [
        `/api/v1/spaces/${SPACE_ID}/activity`,
        `/api/v1/spaces/${SPACE_ID}/notifications`,
        `/api/v1/spaces/${SPACE_ID}/search`,
        `/api/v1/spaces/${SPACE_ID}/collections`,
        `/api/v1/spaces/${SPACE_ID}/plans`,
        `/api/v1/spaces/${SPACE_ID}/places`,
        `/api/v1/spaces/${SPACE_ID}/wishes`,
      ].includes(pathname)
    ) {
      await fulfillJson({ hasMore: false, items: [], nextCursor: null });
      return;
    }

    if (
      method === 'GET' &&
      pathname ===
        `/api/v1/spaces/${SPACE_ID}/rules/relationship_anniversary_reminder/preference`
    ) {
      await fulfillJson({
        ruleKey: 'relationship_anniversary_reminder',
        enabled: true,
        parameters: { daysBefore: [7, 1], localTime: '09:00:00' },
      });
      return;
    }

    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/invitations`
    ) {
      await fulfillJson([]);
      return;
    }

    if (
      (method === 'GET' || method === 'POST') &&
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

    // Partner distance (#1792): the Relationship settings read the owner's
    // own sharing state; a Free Space shares nothing.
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

    if (await fulfillNoOccasionSources(route)) return;
    unexpectedRequests.push(`${method} ${pathname}`);
    await fulfillJson(
      {
        code: 'E2E_UNEXPECTED_REQUEST',
        detail: `The People product test did not define ${method} ${pathname}.`,
        status: 500,
        title: 'Unexpected browser test request',
      },
      500,
    );
  });

  await mockEmptyPartnerNickname(page, SPACE_ID, PARTNER_ID);
  return unexpectedRequests;
}

/** The list entry itself; a coming birthday may name the same person above. */
const personEntry = (page: Page) =>
  page.locator('[data-person-link="person-1"]');

async function signIn(page: Page): Promise<void> {
  await page.goto('/today');
  await page.getByLabel(de.login.email).fill('lea@example.org');
  await page.getByLabel(de.login.password).fill('a-long-enough-test-password');
  await page.getByRole('button', { name: de.login.submit }).click();
  await expect(page.getByLabel(de.login.email)).toHaveCount(0);
  await expect(page).toHaveURL(/\/today$/);
}

async function signInAndOpenPeople(page: Page): Promise<void> {
  await signIn(page);
  await page.goto('/more/people');
  await expect(page.getByRole('heading', { name: people.title })).toBeVisible();
  await expect(personEntry(page)).toBeVisible();
}

async function capture(
  page: Page,
  testInfo: TestInfo,
  name: string,
): Promise<void> {
  await page.screenshot({
    path: testInfo.outputPath(`shell-831-${name}.png`),
    fullPage: true,
  });
}

async function openPerson(page: Page) {
  await personEntry(page).click();
  await expect(
    page.getByRole('heading', { name: LONG_PERSON_NAME, exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel(people.nameLabel, { exact: true })).toHaveCount(
    0,
  );
}
async function openEditor(page: Page) {
  // The menu button is named after the person, who may have been renamed.
  await editViaMenu(page, de.common.edit);
  await expect(
    page.getByLabel(people.nameLabel, { exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel('Sichtbarkeit')).toHaveCount(0);
  await expect(page.locator('.mobile-bottom-nav')).toBeHidden();
}
/**
 * Only the chosen month is listed on the occasions calendar. Shows the month
 * that holds the occasion and returns its row.
 */
async function occasionRow(page: Page, text: string | RegExp) {
  const row = page
    .locator('.occasions-sheet .important-date-card')
    .filter({ hasText: text });
  const months = page.locator('.occasions-band-month');
  await expect(months.first()).toBeVisible();
  const count = await months.count();
  for (let index = 0; index < count && !(await row.count()); index += 1)
    await months.nth(index).click();
  await expect(row).toBeVisible();
  return row;
}

async function openDates(page: Page) {
  await page.goto('/plan#dates');
  await expect(
    page.getByRole('tab', { name: importantDates.heading }),
  ).toHaveAttribute('aria-selected', 'true');
  await occasionRow(page, LONG_DATE_LABEL);
  const addDay = page.getByRole('button', {
    name: importantDates.create,
    exact: true,
  });
  const dock = page.locator('.mobile-bottom-shell');
  if (await dock.isVisible()) await expectFloatingAddAction(addDay, dock);
  else await expectLabeledAddAction(addDay);
}

test('People opens profiles and whole photos, saves the actual result and hands birthdays to Planning', async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  const unknown = await installPeopleApiMocks(page);
  await signInAndOpenPeople(page);
  await expect(
    page.getByText(germanFixture.retiredCopy.sharedPersonVisibility, {
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(
    page.getByText(germanFixture.retiredCopy.privatePersonVisibility, {
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(page.getByText(LONG_DATE_LABEL)).toHaveCount(0);
  const addPerson = page.getByRole('link', {
    name: people.addPersonAction,
    exact: true,
  });
  await expectFloatingAddAction(
    addPerson,
    page.locator('.mobile-bottom-shell'),
  );
  await expectHorizontalReflow(page);
  await expectNoWcagViolations(page);
  await capture(page, info, 'people-overview-390-light');
  await openPerson(page);
  await page
    .getByRole('button', {
      name: people.viewPhoto.replace('{{name}}', LONG_PERSON_NAME),
      exact: true,
    })
    .click();
  const gallery = page.getByRole('dialog');
  await expect(gallery).toBeVisible();
  await expect(gallery.locator('img')).toBeVisible();
  await expectNoWcagViolations(page);
  await capture(page, info, 'people-photo-390-light');
  await page.keyboard.press('Escape');
  await expect(gallery).toHaveCount(0);
  await expectNoWcagViolations(page);
  await capture(page, info, 'person-profile-390-light');
  await openEditor(page);
  await expect(
    page.getByLabel(people.nameLabel, { exact: true }),
  ).not.toBeFocused();
  await expect(page.getByLabel(people.optionalYear)).toHaveValue('1995');
  await capture(page, info, 'person-edit-390-light');
  await page.getByLabel(people.nameLabel, { exact: true }).fill('Lea Sommer');
  await page
    .getByRole('combobox', { name: people.relationshipLabel, exact: true })
    .selectOption('DAUGHTER');
  const note = 'Likes the sea.\nRemember the strawberry cake.';
  await page
    .getByRole('textbox', { name: people.noteLabel, exact: true })
    .fill(note);
  const noteBounds = await page
    .getByRole('textbox', { name: people.noteLabel, exact: true })
    .boundingBox();
  const footerBounds = await page
    .locator('.people-editor-footer')
    .boundingBox();
  if (!noteBounds || !footerBounds)
    throw new Error('Person note and completion are missing');
  expect(noteBounds.y + noteBounds.height).toBeLessThanOrEqual(footerBounds.y);
  await page.getByRole('button', { name: de.common.save, exact: true }).click();
  await expect(page).toHaveURL(/more\/people\/person-1$/);
  await expect(
    page.getByRole('heading', { name: 'Lea Sommer', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('status')).toContainText(people.updated);
  await expect(page.locator('.people-profile-note')).toContainText(note);
  await expect(page.locator('.people-profile-hero')).toContainText(
    people.relationship.DAUGHTER,
  );
  await openEditor(page);
  await expect(
    page.getByRole('textbox', { name: people.noteLabel, exact: true }),
  ).toHaveValue(note);
  await expect(
    page.getByRole('combobox', { name: people.relationshipLabel, exact: true }),
  ).toHaveValue('DAUGHTER');
  await capture(page, info, 'person-note-edit-390-light');
  await page.getByRole('button', { name: de.common.back, exact: true }).click();
  await capture(page, info, 'person-saved-390-light');
  await page.locator('.people-fact').click();
  await expect(
    page.getByRole('tab', { name: importantDates.heading }),
  ).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('dialog')).toContainText('Lea Sommer');
  await expect(page.getByRole('dialog').getByRole('textbox')).toHaveCount(0);
  await page
    .getByRole('dialog')
    .getByRole('button', {
      name: importantDates.openBirthdayProfile.replace(
        '{{name}}',
        'Lea Sommer',
      ),
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(/more\/people\/person-1$/);
  await page.locator('.task-back-control[data-page-back]').click();
  await expect(
    page.getByRole('tab', { name: importantDates.heading }),
  ).toHaveAttribute('aria-selected', 'true');
  // The sheet still shows the month of the birthday the task started from.
  await expect(
    page.locator('.occasions-sheet .important-date-card').filter({
      hasText: importantDates.partnerBirthdayLabel.replace(
        '{{name}}',
        'Lea Sommer',
      ),
    }),
  ).toBeFocused();
  await (await occasionRow(page, LONG_DATE_LABEL)).click();
  const reader = page.getByRole('dialog');
  await expect(reader.getByRole('textbox')).toHaveCount(0);
  await reader
    .getByRole('button', { name: de.common.edit, exact: true })
    .click();
  let editor = page.locator('.important-date-editor');
  await expect(editor).toBeVisible();
  await editor.getByLabel(de.common.title).fill('Our anniversary');
  await editor
    .getByRole('button', { name: de.common.save, exact: true })
    .click();
  await expect(editor).toHaveCount(0);
  await expect(page.getByRole('dialog')).toContainText('Our anniversary');
  await page.keyboard.press('Escape');
  const addDay = page.getByRole('button', {
    name: importantDates.create,
    exact: true,
  });
  const addDayStyle = await addDay.evaluate((node) => {
    const style = getComputedStyle(node);
    const bounds = node.getBoundingClientRect();
    return {
      background: style.backgroundColor,
      color: style.color,
      width: bounds.width,
      height: bounds.height,
    };
  });
  await expectFloatingAddAction(addDay, page.locator('.mobile-bottom-shell'));
  expect(addDayStyle.background).not.toBe('rgba(0, 0, 0, 0)');
  expect(addDayStyle.background).not.toBe(addDayStyle.color);
  expect(addDayStyle.width).toBeGreaterThanOrEqual(44);
  expect(addDayStyle.height).toBeGreaterThanOrEqual(44);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.evaluate(() => {
    document.addEventListener('animationstart', ({ target, animationName }) => {
      if (
        target instanceof HTMLElement &&
        target.matches('.important-date-editor')
      )
        target.dataset.e2eEntryAnimation = animationName;
    });
  });
  await addDay.click();
  editor = page.locator('.important-date-editor');
  await expect(editor).toHaveAttribute(
    'data-e2e-entry-animation',
    'eimir-motion-enter-shift',
  );
  await editor.getByLabel(importantDates.dateLabel).fill('2026-12-10');
  await editor.getByLabel(de.common.title).fill('Winter evening');
  await expect(editor.getByLabel(importantDates.personLabel)).toHaveValue('');
  await editor
    .getByRole('button', { name: importantDates.create, exact: true })
    .click();
  await expect(editor).toHaveCount(0);
  await expect(page.getByRole('dialog')).toContainText('Winter evening');
  await page.keyboard.press('Escape');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expectHorizontalReflow(page);
  await expectNoWcagViolations(page);
  await capture(page, info, 'occasions-390-light');
  for (const name of ['Lea Summer', 'Alex Winter'])
    await occasionRow(
      page,
      importantDates.partnerBirthdayLabel.replace('{{name}}', name),
    );
  const anniversary = await occasionRow(
    page,
    importantDates.relationshipAnniversary,
  );
  const outline = 'svg.eimir-icon-wir.eimir-icon-outline';
  const wirTab = page.locator(`.mobile-bottom-nav a[href="/today"] ${outline}`);
  await expect(anniversary.locator(outline)).toBeVisible();
  expect(await anniversary.locator(outline).innerHTML()).toBe(
    await wirTab.innerHTML(),
  );
  await anniversary.screenshot({
    path: info.outputPath('anniversary-wir-outline.png'),
  });
  await anniversary.click();
  await expect(page.getByRole('dialog').locator(outline)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(anniversary).toBeFocused();
  expect(unknown).toEqual([]);
});

test.describe('Occasions in a timezone west of UTC', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });

  test('uses the observed date for the agenda, reader, Plan, and source return', async ({
    page,
  }, info) => {
    test.setTimeout(120_000);
    const now = new Date('2027-03-01T03:30:00Z');
    const unknown = await installPeopleApiMocks(page, {
      now,
      relationshipStartedOn: '2020-02-29',
      oneTimeDates: [
        { id: 'past-date', label: 'Winter evening', date: '2026-12-10' },
        { id: 'tomorrow-date', label: 'Spring walk', date: '2027-03-01' },
      ],
    });
    await page.clock.setFixedTime(now);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await signIn(page);
    await page.locator('.mobile-bottom-nav a[href="/plan"]').click();
    await page.getByRole('tab', { name: importantDates.heading }).click();

    // The observed day is 28 February, so the sheet opens on February and
    // the occasion of the following day belongs to the March sheet.
    const anniversary = page
      .locator('.occasions-sheet .important-date-card')
      .filter({ hasText: importantDates.relationshipAnniversary });
    await expect(page.locator('.occasions-next')).toContainText(
      importantDates.relationshipAnniversary,
    );
    await expect(anniversary).toContainText('Heute');
    await expect(anniversary.locator('time')).toHaveAttribute(
      'datetime',
      '2027-02-28',
    );
    await expect(anniversary.locator('.important-date-marker-day')).toHaveText(
      '28',
    );
    const tomorrow = await occasionRow(page, 'Spring walk');
    await expect(tomorrow).toContainText('Morgen');
    await expect(tomorrow.locator('.important-date-marker-day')).toHaveText(
      '1',
    );
    await expect(
      page.locator('.occasions-past .important-date-card').last(),
    ).toContainText('Winter evening');
    await expect(page.locator('.occasions-past')).toContainText(
      importantDates.past,
    );
    await expect(page.locator('.occasions-past')).toContainText(
      'Dezember 2026',
    );
    await page.screenshot({
      path: info.outputPath('planning-occasions-390-dark.png'),
    });

    const reader = page.getByRole('dialog');
    await (await occasionRow(page, 'Mara birthday')).click();
    await expect(
      reader.getByRole('button', { name: importantDates.createPlan }),
    ).toHaveCount(0);
    await expect(
      reader.getByRole('button', { name: de.common.edit, exact: true }),
    ).toBeVisible();
    await page.keyboard.press('Escape');

    await (await occasionRow(page, 'Geburtstag von Alex Winter')).click();
    await expect(reader).toContainText(
      importantDates.partnerBirthdayProfileSource.replace(
        '{{name}}',
        'Alex Winter',
      ),
    );
    await page.keyboard.press('Escape');

    await (
      await occasionRow(page, importantDates.relationshipAnniversary)
    ).click();
    await expect(reader.locator('time')).toHaveAttribute(
      'datetime',
      '2027-02-28',
    );
    await expect(reader.locator('time')).toHaveText('So., 28. Februar 2027');
    await expect(reader).toContainText(importantDates.repeats.ANNUALLY);
    await expectNoWcagViolations(page);
    await page.screenshot({
      path: info.outputPath('planning-occasion-reader-390-dark.png'),
    });

    const createPlan = reader.getByRole('button', {
      name: importantDates.createPlan,
    });
    await createPlan.click();
    await expect(page).toHaveURL(/\/plan\/plans\/new$/);
    const planDay = page.locator('input[name="plannedDate"]');
    await expect(planDay).toHaveValue('2027-02-28');
    expect(
      await page.evaluate(() => JSON.stringify(history.state)),
    ).not.toContain('2027-02-28');
    await page.screenshot({
      path: info.outputPath('planning-occasion-create-390-dark.png'),
    });
    const back = page.getByRole('button', {
      name: de.common.back,
      exact: true,
    });
    await back.click();
    await expect(anniversary).toBeFocused();

    await anniversary.click();
    await createPlan.click();
    const planTitle = 'Dinner together';
    await page.getByLabel(m5s3.plan.intentionLabel).fill(planTitle);
    const savedRequest = page.waitForRequest(
      (request) =>
        request.method() === 'POST' &&
        request.url().endsWith(`/spaces/${SPACE_ID}/plans`),
    );
    await page
      .getByRole('button', { name: de.common.save, exact: true })
      .click();
    expect((await savedRequest).postDataJSON().schedule).toEqual({
      plannedOn: '2027-02-28',
    });
    await expect(page).toHaveURL(/\/plan\/plans\/occasion-plan$/);
    await expect(
      page.getByRole('heading', { name: planTitle, exact: true }),
    ).toBeVisible();
    await back.click();
    await expect(anniversary).toBeFocused();

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.emulateMedia({ colorScheme: 'light' });
    await anniversary.click();
    await page.screenshot({
      path: info.outputPath('planning-occasion-reader-1280-light.png'),
    });
    await reader
      .getByRole('button', { name: importantDates.editRelationshipStart })
      .click();
    const relationshipDate = page.getByLabel(profiles.startDate, {
      exact: true,
    });
    await expect(relationshipDate).toHaveValue('2020-02-29');
    await expect(page).toHaveURL(/\/more\/profile$/);
    await relationshipDate.fill('2020-03-08');
    await page
      .getByRole('button', { name: de.common.done, exact: true })
      .click();
    await expect(page.getByText(profiles.startSaved)).toBeVisible();
    await back.click();
    await expect(anniversary.locator('time')).toHaveAttribute(
      'datetime',
      '2027-03-08',
    );
    await expect(anniversary).toBeFocused();
    expect(unknown).toEqual([]);
  });
});

test('the occasions menu switches the common occasions and leads to the reminders', async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  const now = new Date('2026-11-30T11:00:00Z');
  await installPeopleApiMocks(page, { now });
  await page.clock.setFixedTime(now);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await signIn(page);
  await page.goto('/plan#dates');
  const trigger = page.getByRole('button', { name: importantDates.menu.label });
  const sheet = page.getByRole('dialog');
  const toggle = sheet.getByRole('switch', {
    name: importantDates.menu.holidays,
  });
  const OWN_BIRTHDAY = importantDates.partnerBirthdayLabel.replace(
    '{{name}}',
    'Lea Summer',
  );
  const general = page.locator('.important-date-card.is-general');
  const lead = page.locator('.occasions-next .occasions-next-title');
  await expect(lead).toHaveText(OWN_BIRTHDAY);
  await expect(general).toHaveCount(0);

  // With the keyboard: open, switch, see it behind, close, focus is back.
  await trigger.focus();
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await capture(page, info, 'occasions-menu-390-light');
  await toggle.focus();
  await page.keyboard.press('Space');
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expectNoWcagViolations(page);
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(trigger).toBeFocused();
  // The own day still leads, although holidays come earlier.
  await expect(lead).toHaveText(OWN_BIRTHDAY);
  const row = await occasionRow(page, importantDates.holidays.christmasDay);
  await expect(row).toHaveClass(/is-general/);

  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    for (const width of [360, 390, 430, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await expectHorizontalReflow(page);
      await page.screenshot({
        path: info.outputPath(`occasions-general-${width}-${colorScheme}.png`),
      });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await expectNoWcagViolations(page);
    await trigger.click();
    await page.screenshot({
      path: info.outputPath(`occasions-menu-on-390-${colorScheme}.png`),
    });
    await expectNoWcagViolations(page);
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
  }

  // A holiday leads to the menu, not away to the settings.
  await row.click();
  await sheet
    .getByRole('button', { name: importantDates.holidaySettings.manage })
    .click();
  await expect(toggle).toBeVisible();
  await expect(page).toHaveURL(/\/plan#dates$/);

  // To the reminders and back to the calendar.
  await sheet
    .getByRole('button', { name: importantDates.menu.reminders })
    .click();
  await expect(page).toHaveURL(/\/more\/settings\/notifications#/);
  await expect(
    page.getByRole('heading', { name: notificationSettings.dates }),
  ).toBeInViewport();
  // The switch lives in the calendar's menu only.
  await expect(
    page.getByRole('switch', { name: importantDates.menu.holidays }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: de.common.back, exact: true }).click();
  await expect(page).toHaveURL(/\/plan#dates$/);
  await expect(trigger).toBeFocused();
  await expect(general.first()).toBeVisible();

  await page.setViewportSize({ width: 360, height: 800 });
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  await expectHorizontalReflow(page);
  await page.screenshot({ path: info.outputPath('occasions-360-large.png') });
  await trigger.click();
  await expectHorizontalReflow(page);
  await page.screenshot({
    path: info.outputPath('occasions-menu-360-large.png'),
  });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(general).toHaveCount(0);
});

test('the occasions calendar shows dated Plans with the Planen symbol and returns from them (#1907 F3)', async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const now = new Date('2026-11-15T11:00:00Z');
  const listedPlan = (
    id: string,
    title: string,
    schedule: Record<string, unknown>,
  ) => ({
    id,
    spaceId: SPACE_ID,
    title,
    status: 'PLANNED',
    plannedOn: null,
    plannedUntil: null,
    plannedStart: null,
    plannedEnd: null,
    capabilities: { canDelete: true, canEdit: true },
    createdAt: TEST_NOW,
    createdBy: ACCOUNT_ID,
    updatedAt: TEST_NOW,
    version: 1,
    ...schedule,
  });
  const unknown = await installPeopleApiMocks(page, {
    now,
    listedPlans: [
      listedPlan('plan-cinema', 'Cinema night', {
        plannedStart: '2026-11-21T19:00:00Z',
      }),
      listedPlan('plan-market', 'Christmas market', {
        plannedOn: '2026-12-05',
      }),
      listedPlan('plan-secret', 'Surprise in the woods', {
        plannedOn: '2026-12-18',
        discreet: true,
        discreetTitleMode: 'PREVIEW',
        previewTitle: 'Evening for two',
      }),
      listedPlan('plan-cabin', 'Cabin weekend', {
        plannedOn: '2026-12-30',
        plannedUntil: '2027-01-02',
      }),
    ],
  });
  await page.clock.setFixedTime(now);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await signIn(page);
  await page.goto('/plan#dates');
  const sheet = page.locator('.occasions-sheet');
  await expect(sheet.locator('.occasions-sheet-title')).toHaveText(
    'November 2026',
  );

  // A Plan is a link row with the Planen symbol; its day carries a bar.
  const cinema = sheet.locator('a.occasion-plan-card', {
    hasText: 'Cinema night',
  });
  await expect(cinema).toHaveAttribute('href', '/plan/plans/plan-cinema');
  await expect(
    cinema.getByRole('img', { name: importantDates.planKind }),
  ).toBeVisible();
  await expect(cinema.locator('.important-date-meta')).toContainText('Plan');
  const day = sheet.locator('button.occasions-grid-day.has-plan');
  await expect(day).toHaveText('21');
  await expect(day).toHaveAttribute('aria-label', /Plan: Cinema night$/);
  await expect(
    page
      .locator('.occasions-band-month.is-active')
      .locator('.occasions-band-dots i.is-plan'),
  ).toHaveCount(1);
  await expectNoWcagViolations(page);
  await page.screenshot({
    path: info.outputPath('planning-occasions-plans-november-390-light.png'),
  });

  await page.locator('.occasions-band-month').nth(1).click();
  await expect(sheet.locator('.occasions-sheet-title')).toHaveText(
    'Dezember 2026',
  );
  // Discreet Plans show their list title and the lock only.
  const secret = sheet.locator('a.occasion-plan-card', {
    hasText: 'Evening for two',
  });
  await expect(secret.locator('.discreet-lock')).toBeVisible();
  await expect(page.locator('#main-content')).not.toContainText(
    'Surprise in the woods',
  );
  // A multi-day Plan marks each of its December days.
  for (const cabinDay of ['30', '31'])
    await expect(
      sheet.locator('button.occasions-grid-day.has-plan', {
        hasText: new RegExp(`^${cabinDay}$`),
      }),
    ).toBeVisible();
  await page.screenshot({
    path: info.outputPath('planning-occasions-plans-december-390-light.png'),
    fullPage: true,
  });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.screenshot({
    path: info.outputPath('planning-occasions-plans-december-390-dark.png'),
    fullPage: true,
  });
  // Expanded keeps the same calendar in the centered Planen column.
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(
    sheet.locator('a.occasion-plan-card', { hasText: 'Christmas market' }),
  ).toBeVisible();
  await page.screenshot({
    path: info.outputPath('planning-occasions-plans-december-1280-dark.png'),
  });
  await page.setViewportSize({ width: 390, height: 844 });

  // Opening a Plan shows its detail; Back returns to the same month.
  await sheet
    .locator('a.occasion-plan-card', { hasText: 'Christmas market' })
    .click();
  await expect(page).toHaveURL(/\/plan\/plans\/plan-market$/);
  await expect(
    page.getByRole('heading', { name: 'Christmas market' }),
  ).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/plan#dates$/);
  await expect(sheet.locator('.occasions-sheet-title')).toHaveText(
    'Dezember 2026',
  );
  await expect(
    sheet.locator('a.occasion-plan-card', { hasText: 'Christmas market' }),
  ).toBeVisible();
  expect(unknown).toEqual([]);
});

test('People creation and dirty edit return to the originating control', async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const unknown = await installPeopleApiMocks(page);
  await page.setViewportSize({ width: 360, height: 800 });
  await signInAndOpenPeople(page);
  const addPerson = page.getByRole('link', {
    name: people.addPersonAction,
    exact: true,
  });
  await expectFloatingAddAction(
    addPerson,
    page.locator('.mobile-bottom-shell'),
  );
  await addPerson.press('Enter');
  await expect(
    page.getByLabel(people.nameLabel, { exact: true }),
  ).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/more\/people$/);
  await addPerson.click();
  await page.getByRole('button', { name: de.common.back }).click();
  await expect(addPerson).toBeFocused();
  const historyIndex = () => page.evaluate(() => window.history.state?.idx);
  const listIndex = await historyIndex();
  await openPerson(page);
  await openEditor(page);
  await page
    .getByLabel(people.nameLabel, { exact: true })
    .fill('Keep this draft');
  await page.goBack();
  await expect(page.getByText(people.discardTitle)).toBeVisible();
  await page
    .getByRole('button', { name: people.keepEditing, exact: true })
    .click();
  await expect(page.getByLabel(people.nameLabel, { exact: true })).toHaveValue(
    'Keep this draft',
  );
  await page.getByLabel(people.optionalYear).fill('');
  await page.goBack();
  await page
    .getByRole('button', { name: people.discardConfirm, exact: true })
    .click();
  await expect(page).toHaveURL(/more\/people\/person-1$/);
  await expect(
    page.getByRole('heading', { name: LONG_PERSON_NAME, exact: true }),
  ).toBeVisible();
  // Discarding the editor reuses the profile entry instead of stacking a copy.
  expect(await historyIndex()).toBe(listIndex + 1);
  await expectHorizontalReflow(page);
  await capture(page, info, 'person-return-360-light');
  await page.locator('.task-back-control[data-page-back]').click();
  await expect(page).toHaveURL(/more\/people$/);
  await expect(personEntry(page)).toBeFocused();
  // Back returns to the list entry, so system Back cannot reopen the profile (#1907).
  expect(await historyIndex()).toBe(listIndex);
  await addPerson.click();
  await page.getByLabel(people.nameLabel, { exact: true }).fill('Nora Winter');
  await page.getByRole('button', { name: de.common.save, exact: true }).click();
  await expect(page).toHaveURL(/\/more\/people\/new-person$/);
  await expect(
    page.getByRole('heading', { name: 'Nora Winter', exact: true }),
  ).toBeVisible();
  await page.locator('.task-back-control[data-page-back]').click();
  await expect(page).toHaveURL(/more\/people$/);
  await expect(page.getByRole('link', { name: /Nora Winter/ })).toBeVisible();
  await expect(addPerson).toBeFocused();
  expect(unknown).toEqual([]);
});

test('People and occasions reflow at 1280 with 400 percent zoom', async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('eimir.theme', 'system'));
  await page.setViewportSize({ width: 1280, height: 1024 });
  const unknown = await installPeopleApiMocks(page);
  await signInAndOpenPeople(page);
  const addPerson = page.getByRole('link', {
    name: people.addPersonAction,
    exact: true,
  });
  await expectLabeledAddAction(addPerson);
  await expectOverviewActionPlacement(addPerson);
  await capture(page, info, 'people-overview-1280-dark');
  await page.locator('html').evaluate((el) => {
    el.style.zoom = '4';
  });
  await expect(page.locator('.mobile-bottom-nav')).toBeVisible();
  await expectHorizontalReflow(page);
  await capture(page, info, 'people-400-dark');
  await openPerson(page);
  await expectHorizontalReflow(page);
  await openEditor(page);
  await expectHorizontalReflow(page);
  await page
    .getByRole('button', { name: de.common.save, exact: true })
    .scrollIntoViewIfNeeded();
  await expectNoWcagViolations(page);
  await capture(page, info, 'person-edit-400-dark');
  await page.keyboard.press('Escape');
  await openDates(page);
  await page.locator('html').evaluate((el) => {
    el.style.zoom = '4';
  });
  await expectHorizontalReflow(page);
  await page
    .getByRole('button', { name: importantDates.create, exact: true })
    .click();
  await expectHorizontalReflow(page);
  await expectNoWcagViolations(page);
  await capture(page, info, 'occasion-create-400-dark');
  expect(unknown).toEqual([]);
});

test('People and occasions stay operable at 200 percent zoom and large text', async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 780, height: 844 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  const unknown = await installPeopleApiMocks(page);
  await signInAndOpenPeople(page);
  await page.locator('html').evaluate((el) => {
    el.style.zoom = '2';
  });
  await expectHorizontalReflow(page);
  await openPerson(page);
  await openEditor(page);
  await expectHorizontalReflow(page);
  await page
    .getByRole('button', { name: de.common.save, exact: true })
    .scrollIntoViewIfNeeded();
  await expect(
    page.getByRole('button', { name: de.common.save, exact: true }),
  ).toBeVisible();
  await capture(page, info, 'person-edit-200-light');
  await page.keyboard.press('Escape');
  await openDates(page);
  await page.locator('html').evaluate((el) => {
    el.style.zoom = '2';
  });
  await page
    .getByRole('button', { name: importantDates.create, exact: true })
    .click();
  await expect(
    page
      .locator('.important-date-editor')
      .getByRole('button', { name: importantDates.create, exact: true }),
  ).toBeVisible();
  await expectHorizontalReflow(page);
  await expectNoWcagViolations(page);
  await capture(page, info, 'occasion-create-200-light');
  expect(unknown).toEqual([]);
});

test('focused completion stays reachable at small height and Expanded preserves the same task', async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('eimir.theme', 'system'));
  await page.setViewportSize({ width: 430, height: 420 });
  const unknown = await installPeopleApiMocks(page);
  await signInAndOpenPeople(page);
  await expectFloatingAddAction(
    page.getByRole('link', { name: people.addPersonAction, exact: true }),
    page.locator('.mobile-bottom-shell'),
  );
  await capture(page, info, 'people-overview-430-dark');
  await openPerson(page);
  await openEditor(page);
  const save = page.getByRole('button', {
    name: de.common.save,
    exact: true,
  });
  await save.scrollIntoViewIfNeeded();
  await expect(save).toBeVisible();
  await expectHorizontalReflow(page);
  await capture(page, info, 'person-edit-small-height-dark');
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator('.layout-rail')).toHaveCount(0);
  await capture(page, info, 'person-profile-1440-dark');
  await openEditor(page);
  await expectHorizontalReflow(page);
  await expectNoWcagViolations(page);
  await capture(page, info, 'person-edit-1440-dark');
  await page.keyboard.press('Escape');
  await openDates(page);
  await (await occasionRow(page, LONG_DATE_LABEL)).click();
  await expect(page.getByRole('dialog').getByRole('textbox')).toHaveCount(0);
  await expectNoWcagViolations(page);
  await capture(page, info, 'occasion-reader-1440-dark');
  expect(unknown).toEqual([]);
});

const MORE_PEOPLE = [
  { name: 'Ada', relationship: 'MOTHER', birthday: '1964-04-21' },
  { name: 'Ben', relationship: 'BROTHER' },
  { name: 'Clara', relationship: 'GRANDMOTHER', birthday: '1940-11-02' },
  { name: 'Dana', relationship: 'FRIEND' },
  { name: 'Emil', relationship: 'COLLEAGUE' },
  { name: 'Finn', relationship: 'OTHER' },
  { name: 'Greta', relationship: 'FRIEND' },
  { name: 'Hugo', relationship: 'UNCLE' },
];
const SPRING = new Date('2027-04-20T10:00:00Z');

for (const { width, scheme } of [
  { width: 360, scheme: 'light' },
  { width: 390, scheme: 'dark' },
  { width: 430, scheme: 'light' },
  { width: 1280, scheme: 'dark' },
] as const)
  test(`People shows portraits for few and groups for many at ${width} ${scheme}`, async ({
    page,
  }, info) => {
    test.setTimeout(120_000);
    await page.clock.setFixedTime(SPRING);
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await page.addInitScript(() =>
      localStorage.setItem('eimir.theme', 'system'),
    );
    await page.setViewportSize({ width, height: 844 });
    const unknown = await installPeopleApiMocks(page, {
      now: SPRING,
      morePeople: MORE_PEOPLE.slice(0, 5),
    });
    await signInAndOpenPeople(page);
    // Seven people: portraits, the soonest two birthdays, no search.
    await expect(page.locator('.people-tile')).toHaveCount(7);
    await expect(page.locator('.people-coming li')).toHaveCount(2);
    await expect(page.locator('.people-coming li').first()).toContainText(
      people.comingAge.replace('{{name}}', 'Ada').replace('{{age}}', '63'),
    );
    await expect(page.getByRole('searchbox')).toHaveCount(0);
    const columns = await page
      .locator('.people-portraits')
      .evaluate(
        (node) => getComputedStyle(node).gridTemplateColumns.split(' ').length,
      );
    expect(columns).toBe(width === 1280 ? 4 : 2);
    // A photo fills its square in its own proportions.
    const photo = page.locator('.people-tile img');
    await expect(photo).toBeVisible();
    const box = await photo.boundingBox();
    if (!box) throw new Error('The portrait is missing');
    expect(Math.abs(box.width - box.height)).toBeLessThan(1);
    await expectHorizontalReflow(page);
    await expectNoWcagViolations(page);
    await capture(page, info, `people-portraits-${width}-${scheme}`);
    // A coming birthday opens the profile and gets the focus back.
    await page.locator('[data-person-link="coming:ada"]').click();
    await expect(page).toHaveURL(/more\/people\/ada$/);
    await page.locator('.task-back-control[data-page-back]').click();
    await expect(page.locator('[data-person-link="coming:ada"]')).toBeFocused();
    expect(unknown).toEqual([]);
  });

test('People groups and searches many, and keeps the search on return', async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  await page.clock.setFixedTime(SPRING);
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  const unknown = await installPeopleApiMocks(page, {
    now: SPRING,
    morePeople: MORE_PEOPLE,
  });
  await signInAndOpenPeople(page);
  const { family, friends, others } = people.group;
  await expect(page.locator('.people-group > h2')).toHaveText([
    people.coming,
    family,
    friends,
    others,
  ]);
  await expect(page.locator('.people-rows .people-row')).toHaveCount(10);
  // An unspecified relationship is not printed.
  await expect(page.locator('[data-person-link="finn"] small')).toHaveCount(0);
  await expectHorizontalReflow(page);
  await expectNoWcagViolations(page);
  await capture(page, info, 'people-groups-390-light');

  const search = page.getByRole('searchbox', { name: people.search });
  await search.fill(people.relationship.UNCLE);
  await expect(page.locator('.people-group > h2')).toHaveCount(0);
  await expect(page.locator('.people-row')).toHaveText(/Hugo/);
  await page.locator('[data-person-link="hugo"]').click();
  await expect(page.getByRole('heading', { name: 'Hugo' })).toBeVisible();
  expect(page.url()).not.toContain('q=');
  await page.locator('.task-back-control[data-page-back]').click();
  await expect(search).toHaveValue(people.relationship.UNCLE);
  await expect(page.locator('[data-person-link="hugo"]')).toBeFocused();
  // System Back keeps it as well.
  await page.locator('[data-person-link="hugo"]').click();
  await expect(page.getByRole('heading', { name: 'Hugo' })).toBeVisible();
  await page.goBack();
  await expect(search).toHaveValue(people.relationship.UNCLE);
  await search.fill('xyz');
  await expect(page.locator('.people-no-match')).toBeVisible();
  await expectNoWcagViolations(page);
  await capture(page, info, 'people-no-match-390-light');
  await page.getByRole('button', { name: people.searchClear }).click();
  await expect(search).toBeFocused();
  await expect(page.locator('.people-rows .people-row')).toHaveCount(10);

  await page.locator('html').evaluate((node) => {
    node.style.fontSize = '200%';
  });
  await expectHorizontalReflow(page);
  await capture(page, info, 'people-groups-200');
  expect(unknown).toEqual([]);
});

test('People portraits become one column at 200 percent text', async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  await page.clock.setFixedTime(SPRING);
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await installPeopleApiMocks(page, { now: SPRING });
  await signInAndOpenPeople(page);
  await page.locator('html').evaluate((node) => {
    node.style.fontSize = '200%';
  });
  const columns = await page
    .locator('.people-portraits')
    .evaluate(
      (node) => getComputedStyle(node).gridTemplateColumns.split(' ').length,
    );
  expect(columns).toBe(1);
  await expectHorizontalReflow(page);
  await capture(page, info, 'people-portraits-200');
});

test('A person keeps a note from the item menu and opens linked occasions', async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  await page.clock.setFixedTime(SPRING);
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  const unknown = await installPeopleApiMocks(page, { now: SPRING });
  await signInAndOpenPeople(page);
  await openPerson(page);
  await editViaMenu(page, people.addNote);
  const dialog = page.getByRole('dialog');
  const field = dialog.getByRole('textbox', { name: people.noteTitle });
  await expect(field).toBeFocused();
  await field.fill('Likes tea without sugar.');
  await expectNoWcagViolations(page);
  await capture(page, info, 'person-note-sheet-390-light');
  const request = page.waitForRequest((sent) => sent.method() === 'PUT');
  await dialog
    .getByRole('button', { name: de.common.save, exact: true })
    .click();
  expect((await request).postDataJSON()).toMatchObject({
    displayName: LONG_PERSON_NAME,
    birthday: '1995-05-12',
    birthdayYearKnown: true,
    avatarAttachmentId: 'people-avatar',
    showBirthdayOnDashboard: true,
    note: 'Likes tea without sugar.',
  });
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.people-profile-note')).toContainText('tea');
  await expect(page.locator('.page-heading-item-action button')).toBeFocused();
  await expect(page.locator('.people-fact')).toContainText(
    people.turns.replace('{{age}}', '32'),
  );
  await expect(page.locator('.people-occasion')).toHaveCount(1);
  await expectHorizontalReflow(page);
  await expectNoWcagViolations(page);
  await capture(page, info, 'person-facts-390-light');
  await page.locator('.people-occasion').click();
  await expect(page).toHaveURL(/\/plan#dates$/);
  await expect(page.getByRole('dialog')).toContainText(LONG_DATE_LABEL);
  expect(unknown).toEqual([]);
});
