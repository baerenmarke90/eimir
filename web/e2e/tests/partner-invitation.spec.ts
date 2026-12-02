import { expect, type Page, test } from '@playwright/test';
import de from '../../src/i18n/locales/de';
import copy from '../../src/i18n/locales/invitationEntry';
import { termsOfUseDe } from '../../src/i18n/locales/legalDocuments/termsOfUse.de.generated';
import AxeBuilder from '../support/axe';
import {
  ACCOUNT_ID,
  installMocks,
  SPACE_ID,
  signIn,
} from '../support/storyTimelineFixture';

const TOKEN = 'partner-invitation-secret';
const JOINED_SPACE = '99999999-9999-4999-8999-999999999999';
const LINK = `/auth/invitation#token=${TOKEN}`;
const CODE = 'K7QM4-XPT9R';
const title = copy.title.replace('{{name}}', 'Anna');

const session = {
  account: { id: ACCOUNT_ID, displayName: 'Ben' },
  tokens: {
    accessToken: 'joined-access-token',
    refreshToken: 'joined-refresh-token',
    accessExpiresAt: '2099-01-01T00:00:00Z',
    refreshExpiresAt: '2099-01-01T00:00:00Z',
  },
  spaceId: SPACE_ID,
};

async function cloud(page: Page): Promise<void> {
  await page.route('**/api/v1/instance/status', (route) =>
    route.fulfill({
      json: {
        maintenanceMode: false,
        registrationAvailable: true,
        accountCreation: 'self_service',
        selfServiceSignupAvailable: true,
        termsOfUseVersion: termsOfUseDe.version,
        auth: {
          localPassword: false,
          magicLink: true,
          oidc: false,
          passkey: false,
        },
      },
    }),
  );
}

async function resolves(page: Page): Promise<unknown[]> {
  const bodies: unknown[] = [];
  await page.route('**/api/v1/invitations/resolve', async (route) => {
    bodies.push(route.request().postDataJSON());
    await route.fulfill({ json: { inviterName: 'Anna', token: TOKEN } });
  });
  return bodies;
}

async function accessible(page: Page): Promise<void> {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter(
          (animation) =>
            animation.effect?.getTiming().iterations !==
            Number.POSITIVE_INFINITY,
        )
        .map((animation) => animation.finished.catch(() => undefined)),
    ),
  );
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(result.violations).toEqual([]);
  const width = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    document.documentElement.clientWidth,
  ]);
  expect(width[0]).toBeLessThanOrEqual(width[1] ?? 0);
}

async function secretIsGone(page: Page): Promise<void> {
  await expect(page).not.toHaveURL(new RegExp(TOKEN));
  expect(
    await page.evaluate(
      () => JSON.stringify(localStorage) + JSON.stringify(sessionStorage),
    ),
  ).not.toContain(TOKEN);
}

for (const scheme of ['light', 'dark'] as const) {
  test(`a new person joins with the link in one step (${scheme})`, async ({
    page,
  }, testInfo) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 360, height: 780 });
    await installMocks(page);
    await cloud(page);
    const resolved = await resolves(page);
    let joined: unknown;
    await page.route('**/api/v1/invitations/join', async (route) => {
      joined = route.request().postDataJSON();
      await route.fulfill({ status: 201, json: session });
    });
    const requested: string[] = [];
    page.on('request', (request) => requested.push(request.url()));

    await page.goto(LINK);
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    expect(resolved).toEqual([{ token: TOKEN }]);
    await accessible(page);
    await page.screenshot({
      path: testInfo.outputPath(`join-${scheme}.png`),
      fullPage: true,
    });

    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    await accessible(page);
    // The shell clips sideways, so compare with the card, not with the page.
    const outside = await page.evaluate(() => {
      const card = document.querySelector('.login-card') as HTMLElement;
      const edge = card.getBoundingClientRect().right;
      return [...card.querySelectorAll('a, p, h2, button, label, input')]
        .filter((node) => node.getBoundingClientRect().right > edge)
        .map((node) => node.textContent);
    });
    expect(outside).toEqual([]);
    await page.screenshot({
      path: testInfo.outputPath(`join-large-text-${scheme}.png`),
      fullPage: true,
    });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '';
    });
    await page.setViewportSize({ width: 1280, height: 1000 });
    await accessible(page);
    await page.screenshot({
      path: testInfo.outputPath(`join-expanded-${scheme}.png`),
    });
    await page.setViewportSize({ width: 360, height: 780 });

    await page.getByRole('checkbox').check();
    await page.getByLabel(copy.name).fill('Ben');
    await page.getByLabel(de.login.email).fill('ben@example.org');
    await page.getByRole('button', { name: copy.join, exact: true }).click();
    await expect(page.locator('.product-shell')).toBeVisible();
    expect(joined).toMatchObject({
      token: TOKEN,
      displayName: 'Ben',
      email: 'ben@example.org',
      acceptedTermsVersion: termsOfUseDe.version,
    });
    await secretIsGone(page);
    expect(requested.filter((url) => url.includes(TOKEN))).toEqual([]);
  });
}

test('a code leads to the same invitation', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installMocks(page);
  await cloud(page);
  let refused = true;
  const bodies: unknown[] = [];
  await page.route('**/api/v1/invitations/resolve', async (route) => {
    bodies.push(route.request().postDataJSON());
    if (refused)
      await route.fulfill({
        status: 422,
        contentType: 'application/problem+json',
        json: {
          type: 'validation_error',
          title: 'Invalid request',
          status: 422,
          code: 'INVITATION_INVALID',
        },
      });
    else await route.fulfill({ json: { inviterName: 'Anna', token: TOKEN } });
  });

  await page.goto('/');
  await page.getByRole('button', { name: copy.haveCode }).click();
  await expect(page.getByLabel(copy.codeLabel)).toBeFocused();
  await page.getByLabel(copy.codeLabel).fill('K7QM4-XPT9A');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toHaveText(copy.codeInvalid);
  await accessible(page);
  await page.screenshot({ path: testInfo.outputPath('code-refused.png') });

  refused = false;
  await page.getByLabel(copy.codeLabel).fill(CODE);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  expect(bodies).toEqual([
    { code: 'K7QM4-XPT9A' },
    { code: CODE },
    { token: TOKEN },
  ]);
  await secretIsGone(page);
});

test('a signed-in person joins with one tap and may decline first', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installMocks(page);
  await resolves(page);
  let accepted: unknown;
  await page.route('**/api/v1/invitations/accept', async (route) => {
    accepted = route.request().postDataJSON();
    await route.fulfill({
      status: 201,
      json: { spaceId: JOINED_SPACE, role: 'PARTNER', status: 'ACTIVE' },
    });
  });
  await signIn(page);

  const open = () =>
    page.evaluate((url) => {
      window.history.pushState(null, '', url);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, LINK);
  await open();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  await accessible(page);
  await page.screenshot({ path: testInfo.outputPath('confirm.png') });
  await page.getByRole('button', { name: copy.notNow }).click();
  await expect(page.locator('.product-shell')).toBeVisible();
  expect(accepted).toBeUndefined();

  await open();
  // From now on the person has two Spaces; the joined one must become active.
  await page.route('**/api/v1/auth/memberships', (route) =>
    route.fulfill({
      json: [SPACE_ID, JOINED_SPACE].map((spaceId) => ({
        spaceId,
        role: 'PARTNER',
        status: 'ACTIVE',
      })),
    }),
  );
  await page.getByRole('button', { name: copy.join, exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(sessionStorage.getItem('eimir-session-v1') || '{}')
            .spaceId,
      ),
    )
    .toBe(JOINED_SPACE);
  await expect(page.getByRole('heading', { name: title })).toHaveCount(0);
  expect(accepted).toEqual({ token: TOKEN });
  await secretIsGone(page);
});

test('the mailbox owner decides about a noted address', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installMocks(page);
  await cloud(page);
  await page.route('**/api/v1/auth/email/claim/inspect', (route) =>
    route.fulfill({
      json: {
        id: ACCOUNT_ID,
        accountName: 'Ben',
        partnerName: 'Anna',
      },
    }),
  );
  let decided: unknown;
  await page.route('**/api/v1/auth/email/claim/decide', async (route) => {
    decided = route.request().postDataJSON();
    await route.fulfill({ status: 204 });
  });
  await page.goto('/auth/confirm-address#token=claim-secret');
  await expect(
    page.getByRole('heading', { name: copy.claimTitle }),
  ).toBeVisible();
  expect(decided).toBeUndefined();
  await accessible(page);
  await page.screenshot({ path: testInfo.outputPath('claim.png') });
  await page.getByRole('button', { name: copy.claimConfirm }).click();
  await expect(
    page.getByRole('heading', { name: copy.claimConfirmed }),
  ).toBeVisible();
  expect(decided).toEqual({ token: 'claim-secret', accept: true });
  await expect(page).not.toHaveURL(/claim-secret/);
});
