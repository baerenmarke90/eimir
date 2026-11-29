import { expect, type Page, test } from '@playwright/test';
import diaryCopy from '../../src/i18n/locales/diaryBackgroundSettings';
import followCopy from '../../src/i18n/locales/followDesign';
import wirDesign from '../../src/i18n/locales/wirDesign';
import { installMocks, signIn } from '../support/storyTimelineFixture';

/**
 * Complete designs (Product Owner 2026-11-29): a choice either follows the app
 * design or is the person's own. The server here keeps that rule.
 */

const COMPANION: Record<string, string> = {
  connected: 'paper',
  shared_album: 'linen',
  home_rooms: 'kraft',
};

interface Server {
  design: string;
  own: string | null;
  version: number;
}

async function open(page: Page, start: Partial<Server> = {}): Promise<Server> {
  const server: Server = {
    design: 'connected',
    own: null,
    version: 1,
    ...start,
  };
  await page.setViewportSize({ width: 390, height: 844 });
  await installMocks(page);
  await page.route(/\/appearance\/(wir-design|diary-background)$/, (route) => {
    const request = route.request();
    if (request.method() === 'PATCH') {
      expect(request.headers()['if-match']).toBe(`"v${server.version}"`);
      const body = request.postDataJSON() as {
        designId?: string;
        backgroundId?: string | null;
      };
      if (body.designId) server.design = body.designId;
      if (body.backgroundId !== undefined) server.own = body.backgroundId;
      server.version += 1;
    }
    return route.fulfill({
      json: request.url().endsWith('wir-design')
        ? { designId: server.design, version: server.version }
        : {
            backgroundId: server.own ?? COMPANION[server.design],
            followsDesign: server.own === null,
            version: server.version,
          },
      headers: { ETag: `"v${server.version}"` },
    });
  });
  await page.route(/\/api\/v1\/spaces\/[^/]+\/entitlements$/, (route) =>
    route.fulfill({
      json: {
        spaceId: 's',
        tier: 'PREMIUM',
        capabilities: ['theme.bespoke_packs'],
      },
    }),
  );
  await signIn(page);
  return server;
}

async function inApp(page: Page, to: string) {
  await page.evaluate((target) => {
    window.history.pushState({}, '', target);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, to);
}

async function chooseDesign(page: Page, name: string) {
  await inApp(page, '/more/settings/appearance');
  const settings = page.locator('section[aria-labelledby="wir-design-title"]');
  await settings.getByRole('button').first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText(name, { exact: true }).click();
  await dialog.getByRole('button', { name: wirDesign.save }).click();
  await expect(dialog.getByText(wirDesign.saved)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
}

const diary = (page: Page) => page.locator('#momente-diary');

test('changing the design takes the diary along at once, without a reload', async ({
  page,
}) => {
  await open(page);
  await page.goto('/story?tab=timeline');
  await expect(diary(page)).toHaveAttribute('data-diary-background', 'paper');
  // The diary's own read is held back: the saved design must be enough.
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/appearance\/diary-background$/, async (route) => {
    await held;
    await route.fallback();
  });
  await chooseDesign(page, 'Seite an Seite');
  await inApp(page, '/story?tab=timeline');
  await expect(diary(page)).toHaveAttribute('data-diary-background', 'linen');
  release();
});

test('an own choice survives a design change and returns to the design on request', async ({
  page,
}) => {
  const server = await open(page, { own: 'flowers' });
  await page.goto('/story?tab=timeline');
  await chooseDesign(page, 'Zuhause');
  await inApp(page, '/story?tab=timeline');
  await expect(diary(page)).toHaveAttribute('data-diary-background', 'flowers');
  await inApp(page, '/more/settings/appearance');
  const settings = page.locator('.diary-background-settings');
  await settings.getByRole('button', { name: diaryCopy.change }).click();
  const dialog = page.getByRole('dialog', { name: diaryCopy.choices });
  const follow = dialog.getByRole('radio', {
    name: new RegExp(followCopy.name),
  });
  await expect(follow).not.toBeChecked();
  await dialog.getByText(followCopy.name, { exact: true }).click();
  await dialog
    .getByRole('button', {
      name: diaryCopy.choose.replace('{{name}}', followCopy.name),
    })
    .click();
  await expect.poll(() => server.own).toBeNull();
  await expect(settings.locator('strong')).toHaveText(followCopy.name);
  await inApp(page, '/story?tab=timeline');
  await expect(diary(page)).toHaveAttribute('data-diary-background', 'kraft');
});
