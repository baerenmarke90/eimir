import { expect, type Page, test } from '@playwright/test';
import de from '../../src/i18n/locales/de';
import invitation from '../../src/i18n/locales/partnerConnection';
import profileIdentity from '../../src/i18n/locales/profileIdentity';
import profiles from '../../src/i18n/locales/profiles';
import reflections from '../../src/i18n/locales/relationshipReflections';
import AxeBuilder from '../support/axe';
import {
  captureScreenshot,
  installMocks,
  ME,
  PARTNER,
  SPACE_ID,
  signIn,
} from '../support/storyTimelineFixture';

/** The profile as the place for both: their date, and inviting the other one. */

interface Server {
  alone: boolean;
  startedOn: string | null;
  show: boolean;
  version: number;
  /** Whether both have set a profile picture. */
  photos: boolean;
  /** Pictures from before they were cut to a square. */
  portrait: boolean;
  /** The couple's Pro story. */
  pro: boolean;
  invitations: { id: string; createdAt: string; expiresAt: string }[];
}

async function open(page: Page, over: Partial<Server> = {}): Promise<Server> {
  const server: Server = {
    alone: false,
    startedOn: '2026-05-14',
    show: true,
    version: 1,
    photos: false,
    portrait: false,
    pro: false,
    invitations: [],
    ...over,
  };
  await page.clock.setFixedTime(new Date('2026-11-29T10:00:00Z'));
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await installMocks(page);
  await page.route(/\/api\/v1\/spaces\/[^/]+$/, (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({
          json: {
            id: route.request().url().split('/').pop(),
            createdAt: '2026-01-01T00:00:00Z',
            partners: server.alone ? [ME] : [ME, PARTNER],
          },
        })
      : route.fallback(),
  );
  await page.route(/\/entitlements$/, (route) =>
    route.fulfill({
      json: {
        spaceId: SPACE_ID,
        tier: server.pro ? 'PREMIUM' : 'FREE',
        status: 'ACTIVE',
        effectiveUntil: null,
        isInGracePeriod: false,
        capabilities: server.pro ? ['relationship.passport'] : [],
      },
    }),
  );
  await page.route(/\/api\/v1\/spaces\/[^/]+\/milestones(\?|$)/, (route) =>
    route.fulfill({ json: { items: [], nextCursor: null, hasMore: false } }),
  );
  await page.route(/\/important-dates$/, (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route(/\/api\/v1\/spaces\/[^/]+\/profile$/, (route) => {
    const request = route.request();
    if (request.method() === 'PUT') {
      expect(request.headers()['if-match']).toContain(String(server.version));
      const body = request.postDataJSON() as {
        relationshipStartedOn: string | null;
        showRelationshipDuration: boolean;
      };
      server.startedOn = body.relationshipStartedOn;
      server.show = body.showRelationshipDuration;
      server.version += 1;
    }
    return route.fulfill({
      json: {
        relationshipStartedOn: server.startedOn,
        showRelationshipDuration: server.show,
        durationDisplayMode: 'YEARS_MONTHS',
        version: server.version,
      },
    });
  });
  await page.route(/\/invitations(\/[^/]+)?$/, (route) => {
    const request = route.request();
    if (request.method() === 'POST') {
      const created = {
        id: 'invitation-1',
        createdAt: '2026-11-29T10:00:00Z',
        expiresAt: '2026-12-06T10:00:00Z',
      };
      server.invitations.push(created);
      return route.fulfill({
        status: 201,
        json: { ...created, token: 'synthetic-token', code: 'K7QM4-XPT9R' },
      });
    }
    if (request.method() === 'DELETE') {
      server.invitations = [];
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ json: server.invitations });
  });
  await page.route(/\/profiles\/[0-9a-f-]+$/, (route) => {
    const id = route.request().url().split('/').pop() as string;
    return route.fulfill({
      json: {
        accountId: id,
        displayName: id === ME.id ? ME.displayName : PARTNER.displayName,
        profileAttachmentId: server.photos ? `photo-of-${id}` : null,
        birthday: id === ME.id ? '1990-04-02' : '1991-05-03',
        preferences: [],
        version: 1,
      },
    });
  });
  await page.route(/\/profile-preferences$|\/profiles\/preferences$/, (route) =>
    route.fulfill({ json: [] }),
  );
  // The pictures differ in size, so it shows which one is drawn where.
  await page.route(/\/profiles\/[0-9a-f-]+\/avatar/, (route) => {
    const size = route.request().url().includes(ME.id) ? 40 : 60;
    return route.fulfill({
      contentType: 'image/svg+xml',
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${server.portrait ? size * 1.5 : size}"><rect width="100%" height="100%" fill="teal"/></svg>`,
    });
  });
  await signIn(page);
  await page.goto('/more/profile');
  await expect(page.locator('.profile-couple')).toBeVisible();
  return server;
}

const menu = (page: Page) =>
  page.getByRole('button', { name: profiles.menu, exact: true });

async function choose(page: Page, name: string) {
  await menu(page).click();
  await page.getByRole('button', { name, exact: true }).click();
}

async function expectFits(page: Page) {
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
}

async function expectAccessible(page: Page, scope: string) {
  const axe = await new AxeBuilder({ page }).include(scope).analyze();
  expect(axe.violations).toEqual([]);
}

test('the date is changed from the menu, seen at once and can be undone', async ({
  page,
}, info) => {
  const server = await open(page);
  const couple = page.locator('.profile-couple');
  await expect(couple).toContainText('14. Mai 2026');
  await choose(page, profiles.startEdit);
  const field = page.getByLabel(profiles.startDate, { exact: true });
  await expect(field).toHaveValue('2026-05-14');
  await captureScreenshot(page, info, 'profile-start-390-light.png');
  await expectAccessible(page, 'dialog[open]');
  await field.fill('2025-01-03');
  await page.getByRole('button', { name: de.common.done }).click();
  await expect(field).toBeHidden();
  await expect(menu(page)).toBeFocused();
  await expect(couple).toContainText('3. Januar 2025');
  await page.getByRole('button', { name: profiles.startUndo }).click();
  await expect(couple).toContainText('14. Mai 2026');
  expect(server.startedOn).toBe('2026-05-14');
  // One step back leaves the profile: no sheet stayed in the history.
  await page.goBack();
  await expect(page).not.toHaveURL(/\/more\/profile/);
});

test('alone: the free place invites, the invitation can be taken back', async ({
  page,
}, info) => {
  const server = await open(page, { alone: true, startedOn: null });
  await expect(page.getByText(profiles.heroAlone)).toBeVisible();
  const place = page.locator('.profile-couple .partner-avatar-waiting');
  await expect(place).toHaveCSS('border-top-style', 'dashed');
  await expect(place).not.toHaveCSS('border-top-width', '0px');
  await captureScreenshot(page, info, 'profile-alone-390-light.png');
  await expectAccessible(page, '.profile-page');
  await page.locator('.profile-invite').click();
  await page.getByRole('button', { name: invitation.create }).click();
  await expect(page.getByText('K7QM4-XPT9R')).toBeVisible();
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text: string) => {
          (window as unknown as { copied: string }).copied = text;
        },
      },
    }),
  );
  const copied = () =>
    page.evaluate(() => (window as unknown as { copied: string }).copied);
  await page.getByRole('button', { name: invitation.copyCode }).click();
  await expect(page.getByText(invitation.codeCopied)).toBeVisible();
  expect(await copied()).toBe('K7QM4-XPT9R');
  await page
    .getByRole('button', { name: invitation.copy, exact: true })
    .click();
  await expect(page.getByText(invitation.copied)).toBeVisible();
  expect(await copied()).toMatch(/\/auth\/invitation#token=synthetic-token$/);
  await captureScreenshot(page, info, 'profile-invite-390-light.png');
  await expectAccessible(page, 'dialog[open]');
  await page.getByRole('button', { name: de.common.done }).click();
  await expect(page.locator('.profile-couple')).toContainText(
    profiles.heroInvited.split('{{date}}')[0],
  );
  await expect(page.locator('.profile-invite')).toContainText(invitation.renew);
  await expect(page.locator('.profile-invite')).toBeFocused();
  await captureScreenshot(page, info, 'profile-invited-390-light.png');
  // The secret is gone once the sheet is closed.
  expect(await page.content()).not.toMatch(/synthetic-token|K7QM4-XPT9R/);
  await choose(page, invitation.revoke);
  await expect(page.getByText(profiles.heroAlone)).toBeVisible();
  expect(server.invitations).toEqual([]);
});

test('both see the pictures they have set, the stand-in only without one', async ({
  page,
}) => {
  const width = (who: 'primary' | 'secondary') =>
    page
      .locator(`.profile-couple .partner-avatar-${who} img`)
      .evaluate((image) => (image as HTMLImageElement).naturalWidth);
  const server = await open(page, { photos: true });
  const image = (who: string) =>
    page.locator(`.profile-couple .partner-avatar-${who} img.is-loaded`);
  await expect(image('primary')).toHaveAttribute('src', /^blob:/);
  await expect(image('secondary')).toHaveAttribute('src', /^blob:/);
  expect(await width('primary')).toBe(40);
  expect(await width('secondary')).toBe(60);
  server.photos = false;
  await page.reload();
  for (const who of ['primary', 'secondary'])
    await expect(image(who)).toHaveAttribute('src', /default-avatars/);
});

test('each birthday stands with its person, and a missing nickname says where to add it', async ({
  page,
}, info) => {
  await open(page);
  const own = page.getByRole('region', { name: profiles.selfTitle });
  await expect(own.locator('.profile-facts')).toContainText('1990');
  await expect(own).toContainText(
    profiles.selfIntro.replace('{{name}}', PARTNER.displayName),
  );
  await expect(
    page.locator('.profile-identity-panel').first(),
  ).not.toContainText('1990');
  const partner = page.locator('.profile-partner-disclosure');
  await partner.locator(':scope > summary').click();
  await expect(partner.locator('.profile-facts')).toContainText('1991');
  await expect(partner.getByText(profiles.nickname.none)).toBeVisible();
  await captureScreenshot(page, info, 'profile-about-390-light.png', {
    fullPage: true,
  });
  await expectFits(page);
  await expectAccessible(page, '.profile-page');
});

test('a portrait picture fills its circle and keeps its middle in it', async ({
  page,
}) => {
  await open(page, { photos: true, portrait: true });
  const expectFilled = async (circle: string) => {
    const image = page.locator(`${circle} img`).first();
    await expect(image).toBeVisible();
    await expect
      .poll(() =>
        image.evaluate((node) => {
          const outer = node.parentElement as HTMLElement;
          const box = node.getBoundingClientRect();
          const around = outer.getBoundingClientRect();
          return [
            Math.round(box.width - outer.clientWidth),
            Math.round(box.height - outer.clientHeight),
            Math.abs(
              box.top + box.height / 2 - around.top - around.height / 2,
            ) <= 1,
          ];
        }),
      )
      .toEqual([0, 0, true]);
  };
  await expectFilled('.profile-couple .partner-avatar-primary');
  await choose(page, profileIdentity.editProfile);
  await expectFilled('.profile-identity-avatar-col .people-portrait');
  await page.goto('/more');
  await expectFilled('.person-identity-avatar');
});

test('old links lead to the profile and its task', async ({ page }) => {
  await open(page, { alone: true });
  await page.goto('/more/settings/relationship');
  await expect(page).toHaveURL(/\/more\/profile$/);
  await page.goto('/more/settings/relationship#partner-connection-title');
  await expect(
    page.getByRole('button', { name: invitation.create }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/more\/profile$/);
  await page.reload();
  await expect(page.locator('.profile-couple')).toBeVisible();
  await expect(
    page.getByRole('button', { name: invitation.create }),
  ).toHaveCount(0);
});

test('the story card tells Free what is waiting and leads there and back', async ({
  page,
}, info) => {
  await open(page);
  const card = page.locator('.profile-story-card');
  await expect(card).toContainText(profiles.storyTeaser);
  await expect(card.locator('.pro-mark')).toBeVisible();
  await captureScreenshot(page, info, 'profile-story-free-390-light.png');
  await card.click();
  await expect(page).toHaveURL(/\/story\/our-story$/);
  const { passport } = reflections;
  await expect(
    page.getByRole('heading', { name: passport.lockedTitle }),
  ).toBeVisible();
  await expect(page.getByText(passport.dataRights)).toBeVisible();
  await expect(
    page.getByRole('link', { name: passport.learnMore }),
  ).toHaveAttribute('href', /pro/);
  await captureScreenshot(page, info, 'story-locked-390-light.png');
  await expectAccessible(page, '.relationship-story-page');
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await captureScreenshot(page, info, 'story-locked-390-dark.png');
  await expectAccessible(page, '.relationship-story-page');
  await page.setViewportSize({ width: 360, height: 800 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  await expectFits(page);
  await captureScreenshot(page, info, 'story-locked-360-large.png', {
    fullPage: true,
  });
  await page.getByRole('button', { name: de.common.back, exact: true }).click();
  await expect(page).toHaveURL(/\/more\/profile$/);
});

test('with Pro the card counts down to the next chapter', async ({
  page,
}, info) => {
  await open(page, { pro: true });
  const card = page.locator('.profile-story-card');
  // 14 May 2026 plus 200 days is tomorrow, the nearest round day.
  await expect(card).toContainText(
    profiles.storyNext_one.replace('{{count}}', '1'),
  );
  await expect(card.locator('.pro-mark')).toHaveCount(0);
  await captureScreenshot(page, info, 'profile-story-pro-390-light.png');
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await captureScreenshot(page, info, 'profile-story-pro-390-dark.png');
  await expectAccessible(page, '.profile-page');
});

test('alone there is no story card', async ({ page }) => {
  await open(page, { alone: true });
  await expect(page.locator('.profile-invite')).toBeVisible();
  await expect(page.locator('.profile-story-card')).toHaveCount(0);
});

for (const { width, scheme, large } of [
  { width: 360, scheme: 'light', large: true },
  { width: 390, scheme: 'dark', large: false },
  { width: 430, scheme: 'light', large: false },
  { width: 1280, scheme: 'dark', large: false },
] as const)
  test(`the profile fits at ${width} ${scheme}${large ? ' with 200 % text' : ''}`, async ({
    page,
  }, info) => {
    await open(page);
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    if (large)
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '200%';
      });
    await expectFits(page);
    await captureScreenshot(page, info, `profile-${width}-${scheme}.png`);
    await expectAccessible(page, '.profile-page');
    await menu(page).click();
    await expect(
      page.getByRole('button', { name: profiles.startEdit }),
    ).toBeVisible();
    await captureScreenshot(page, info, `profile-menu-${width}-${scheme}.png`);
    await expectFits(page);
  });
