import { expect, type Page, test } from '@playwright/test';
import { IMPORTANT_DATE_SETTINGS_ROUTE } from '../../src/client/routes';
import gentle from '../../src/i18n/locales/gentlePrompts';
import m5s5 from '../../src/i18n/locales/m5s5';
import copy from '../../src/i18n/locales/notificationSettings';
import profileIdentity from '../../src/i18n/locales/profileIdentity';
import AxeBuilder from '../support/axe';
import {
  captureScreenshot,
  installMocks,
  PARTNER,
  SPACE_ID,
  signIn,
} from '../support/storyTimelineFixture';

/** Settings > Notifications: push, topics, important days, quiet hours. */

type Channel = 'IN_APP' | 'PUSH' | 'EMAIL';
const CHANNELS: Channel[] = ['IN_APP', 'PUSH', 'EMAIL'];
const KINDS = [
  'COMMENT_CREATED',
  'REMINDER_CREATED',
  'REMINDER_DUE',
  'THINKING_OF_YOU',
  'COUPLE_EXPERIENCE_SHARED',
  'COLLECTION_SENT',
  'GARDEN_SEED_ARRIVED',
  'PARTNER_KISS',
  'PARTNER_CHECK_IN',
  'RECAP_READY',
  'GENTLE_PROMPT',
];
const NO_EMAIL = [
  'COLLECTION_SENT',
  'GARDEN_SEED_ARRIVED',
  'RECAP_READY',
  'GENTLE_PROMPT',
];

interface Options {
  /** The browser's push: ready to turn on, or the server does not answer. */
  push?: 'ready' | 'unknown';
  /** Whether any device of the Account receives push. */
  registered?: boolean;
  email?: boolean;
  quiet?: boolean;
  off?: (kind: string, channel: Channel) => boolean;
  path?: string;
}

async function open(page: Page, options: Options = {}) {
  const { email = false, registered = false, off = () => false } = options;
  const server = {
    push: options.push ?? 'ready',
    quiet: options.quiet ?? false,
    fail: false,
    writes: [] as string[],
    items: KINDS.map((kind) => ({
      kind,
      deliveryClass: kind === 'COMMENT_CREATED' ? 'DIGESTIBLE' : 'IMMEDIATE',
      channels: CHANNELS.map((channel) => ({
        channel,
        enabled:
          kind !== 'GENTLE_PROMPT' &&
          channel !== 'EMAIL' &&
          !off(kind, channel),
        configurable:
          channel === 'EMAIL'
            ? email && !NO_EMAIL.includes(kind)
            : channel === 'PUSH' || kind !== 'GENTLE_PROMPT',
      })),
    })),
  };
  await page.addInitScript(() => {
    let subscription: object | null = null;
    const worker = {
      active: {
        postMessage: (_message: unknown, [port]: [MessagePort]) =>
          port.postMessage(1),
      },
      pushManager: {
        getSubscription: async () => subscription,
        subscribe: async () => {
          subscription = {
            endpoint: 'https://push.example.org/send/fixture',
            toJSON: () => ({
              keys: { p256dh: 'fixture', auth: 'fixture' },
            }),
            unsubscribe: async () => {
              subscription = null;
              return true;
            },
          };
          return subscription;
        },
      },
      getNotifications: async () => [],
    };
    Object.defineProperty(Notification, 'permission', { value: 'granted' });
    Object.defineProperty(window, 'PushManager', { value: class {} });
    Object.defineProperty(navigator, 'serviceWorker', {
      value: Object.assign(new EventTarget(), {
        ready: Promise.resolve(worker),
        getRegistration: async () => worker,
        register: async () => worker,
      }),
    });
  });
  await page.clock.setFixedTime(new Date('2026-11-29T10:00:00Z'));
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await installMocks(page);
  await page.route('**/api/v1/push-endpoints/configuration', (route) =>
    server.push === 'unknown'
      ? route.fulfill({ status: 503, json: {} })
      : route.fulfill({
          json: {
            fcm: null,
            unifiedPush: null,
            apns: null,
            webPush: { providerKey: 'webpush', vapidPublicKey: 'test-vapid' },
          },
        }),
  );
  await page.route('**/api/v1/push-endpoints', (route) =>
    route.fulfill({ json: { id: 'bf9184d5-5225-4891-bda6-9fcaa51c7f5d' } }),
  );
  await page.route('**/api/v1/notification-preferences', (route) =>
    route.fulfill({
      json: {
        catalogVersion: 17,
        items: server.items,
        capabilities: [
          { channel: 'IN_APP', available: true, reason: null },
          {
            channel: 'PUSH',
            available: registered,
            reason: registered ? null : 'PUSH_ENDPOINT_MISSING',
          },
          {
            channel: 'EMAIL',
            available: email,
            reason: email ? null : 'EMAIL_TRANSPORT_UNAVAILABLE',
            destination: 'lea@example.org',
          },
        ],
        quietHours: {
          enabled: server.quiet,
          start: server.quiet ? '22:00:00' : null,
          end: server.quiet ? '07:00:00' : null,
          timeZone: 'Europe/Berlin',
        },
      },
    }),
  );
  await page.route('**/api/v1/notification-preferences/*/*', (route) => {
    const request = route.request();
    const [kind, channel] = new URL(request.url()).pathname
      .split('/')
      .slice(-2);
    if (server.fail) return route.fulfill({ status: 503, json: {} });
    const { enabled } = request.postDataJSON() as { enabled: boolean };
    server.writes.push(`${kind}/${channel}/${enabled}`);
    for (const item of server.items)
      for (const choice of item.channels)
        if (item.kind === kind && choice.channel === channel)
          choice.enabled = enabled;
    return route.fulfill({ json: { kind, channel, enabled } });
  });
  await page.route(`**/api/v1/spaces/${SPACE_ID}/rules/*/preference`, (route) =>
    route.fulfill({
      json: {
        ruleKey: new URL(route.request().url()).pathname.split('/').at(-2),
        enabled: true,
        parameters: { daysBefore: [7, 0], localTime: '09:00:00' },
      },
    }),
  );
  await signIn(page);
  await page.goto(options.path ?? '/more/settings/notifications');
  return server;
}

const list = (...names: string[]) =>
  new Intl.ListFormat('de', { type: 'conjunction' }).format(names);

const row = (page: Page, title: string) =>
  page
    .locator('.notification-setting-rows')
    .getByRole('button', { name: new RegExp(`^${title}`) });
const sheet = (page: Page, title: string) =>
  page.getByRole('dialog', { name: title });
const push = (page: Page) => page.locator('.notification-push');
const toggle = (page: Page, name: string, channel: string) =>
  page.getByRole('switch', { name: `${name}: ${channel}`, exact: true });

const fits = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth + 1,
  );

test('one answer on top, the groups below, and nothing that is impossible', async ({
  page,
}) => {
  await open(page, { push: 'unknown', quiet: true });
  await expect(push(page)).toContainText(copy.deviceStatusUnavailable);
  await expect(
    push(page).getByRole('button', { name: copy.pushCheck }),
  ).toBeVisible();
  await expect(page.locator('.settings-category-page h2')).toHaveText([
    copy.title,
    copy.dates,
    copy.when,
  ]);
  for (const topic of [copy.sharedActivity, copy.closeness, copy.recaps])
    await expect(row(page, topic)).toContainText(
      `${list(copy.inApp, copy.push)} (${copy.pushNotSetUp})`,
    );
  await expect(page.getByText(copy.email, { exact: true })).toHaveCount(0);
  await expect(page.getByText(copy.transportUnavailable)).toHaveCount(0);
  await expect(
    page.locator('.settings-category-page a[href="/more/notifications"]'),
  ).toHaveCount(0);
  await expect(
    page.getByText(
      copy.ownChoiceNamed.replace('{{name}}', PARTNER.displayName),
    ),
  ).toBeVisible();
  for (const name of [
    gentle.label,
    profileIdentity.anniversaryReminderToggle,
    copy.birthdayOf.replace('{{name}}', PARTNER.displayName),
  ])
    await expect(page.getByRole('switch', { name })).toBeVisible();
});

test('push is checked again without being turned on, then on by a tap', async ({
  page,
}) => {
  const server = await open(page, { push: 'unknown' });
  const registrations: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && /push-endpoints$/.test(request.url()))
      registrations.push(request.url());
  });
  await expect(push(page)).toContainText(copy.deviceStatusUnavailable);
  server.push = 'ready';
  await push(page).getByRole('button', { name: copy.pushCheck }).click();
  await expect(push(page)).toContainText(copy.pushOffBrowser);
  expect(registrations).toEqual([]);
  const turnOn = push(page).getByRole('button', { name: copy.pushTurnOn });
  await turnOn.focus();
  await page.keyboard.press('Enter');
  await expect(push(page)).toContainText(copy.pushOnBrowser);
  expect(registrations).toHaveLength(1);
  await expect(push(page)).toBeFocused();
});

test('a topic is set as a whole or kind by kind, by keyboard', async ({
  page,
}) => {
  const server = await open(page, { registered: true, email: true });
  const closeness = row(page, copy.closeness);
  await closeness.focus();
  await page.keyboard.press('Enter');
  const dialog = sheet(page, copy.closeness);
  await expect(dialog).toBeVisible();
  // The hourly e-mail rule belongs to comments alone.
  await expect(dialog.getByText(copy.commentEmailDescription)).toHaveCount(0);

  const all = toggle(page, copy.closeness, copy.email);
  await all.focus();
  await page.keyboard.press('Space');
  await expect(all).toBeChecked();
  await expect(all).toBeFocused();
  await expect(dialog.getByRole('status')).toHaveText(copy.groupSaved);
  // Only the kinds the server offers by e-mail.
  expect(server.writes).toEqual(
    [
      'THINKING_OF_YOU',
      'COUPLE_EXPERIENCE_SHARED',
      'PARTNER_KISS',
      'PARTNER_CHECK_IN',
    ].map((kind) => `${kind}/EMAIL/true`),
  );

  await dialog
    .getByRole('button', { name: new RegExp(`^${copy.kiss}`) })
    .click();
  await toggle(page, copy.kiss, copy.push).click();
  await expect(toggle(page, copy.kiss, copy.push)).not.toBeChecked();
  await expect(toggle(page, copy.closeness, copy.push)).not.toBeChecked();
  await expect(
    toggle(page, copy.closeness, copy.push),
  ).toHaveAccessibleDescription(copy.mixed);

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(closeness).toBeFocused();
  await expect(closeness).toContainText(copy.mixed);
});

test('a failed save says so in the sheet and keeps the choice', async ({
  page,
}) => {
  const server = await open(page, { registered: true });
  server.fail = true;
  await row(page, copy.recaps).click();
  const inApp = toggle(page, copy.recaps, copy.inApp);
  await inApp.click();
  await expect(
    sheet(page, copy.recaps).getByText(copy.groupFailed),
  ).toBeVisible();
  await expect(inApp).toBeChecked();
});

test('an unsaved quiet window is never dropped silently', async ({ page }) => {
  await open(page);
  await row(page, copy.quietHoursTitle).click();
  await page.getByRole('switch', { name: copy.quietHoursEnable }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await expect(
    page.getByRole('switch', { name: copy.quietHoursEnable }),
  ).toBeChecked();
});

test('turning off a kind in the list opens its topic; Back returns to the list', async ({
  page,
}) => {
  const base = { actorId: PARTNER.id, targetType: null, targetId: null };
  const notices = [
    { id: 'n1', kind: 'PARTNER_KISS', createdAt: '2026-11-29T08:00:00Z' },
    { id: 'n2', kind: 'PLAN_CREATED', createdAt: '2026-11-28T08:00:00Z' },
  ].map((notice) => ({
    ...base,
    ...notice,
    sourceEventId: `event-${notice.id}`,
    actor: { ...PARTNER, profileAttachmentId: null },
    target: null,
    readAt: notice.createdAt,
  }));
  await open(page);
  await page.route(/\/notifications\/?(\?.*)?$/, (route) =>
    new URL(route.request().url()).pathname.startsWith('/api/')
      ? route.fulfill({
          json: { items: notices, nextCursor: null, hasMore: false },
        })
      : route.fallback(),
  );
  await page.goto('/more/notifications');
  const mute = async (index: number) => {
    await page.locator('.notification-more').nth(index).click();
    await page
      .getByRole('dialog')
      .getByRole('button', {
        name: new RegExp(`^${m5s5.notifications.muteKind}`),
      })
      .click();
  };
  await mute(0);
  await expect(sheet(page, copy.closeness)).toBeVisible();
  await expect(page).toHaveURL(/\/more\/settings\/notifications$/);
  await page.keyboard.press('Escape');
  await expect(sheet(page, copy.closeness)).toHaveCount(0);
  await page.locator('.shell-detail-back').first().click();
  await expect(page).toHaveURL(/\/more\/notifications$/);

  // Browser Back first closes the sheet, then returns.
  await mute(0);
  await expect(sheet(page, copy.closeness)).toBeVisible();
  await page.goBack();
  await expect(sheet(page, copy.closeness)).toHaveCount(0);
  await expect(page).toHaveURL(/\/more\/settings\/notifications$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/more\/notifications$/);

  // A kind without a topic opens the page alone.
  await mute(1);
  await expect(row(page, copy.closeness)).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('the group of important days is reached directly', async ({ page }) => {
  await open(page, { path: '/more' });
  // The topics above arrive late and push the group down.
  await page.route('**/api/v1/notification-preferences', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 800));
    await route.fallback();
  });
  await page.setViewportSize({ width: 390, height: 600 });
  await page.goto(IMPORTANT_DATE_SETTINGS_ROUTE);
  await expect(row(page, copy.recaps)).toBeVisible();
  const heading = page.getByRole('heading', { name: copy.dates });
  await expect
    .poll(async () => (await heading.boundingBox())?.y ?? -1)
    .toBeLessThan(160);
  expect((await heading.boundingBox())?.y).toBeGreaterThanOrEqual(0);
});

test('a reload does not ask for the topic again', async ({ page }) => {
  await open(page, { path: '/more/settings/notifications?topic=recaps' });
  await expect(sheet(page, copy.recaps)).toBeVisible();
  await expect(page).toHaveURL(/\/more\/settings\/notifications$/);
  await page.reload();
  await expect(row(page, copy.recaps)).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`reflow, targets and accessibility, ${scheme}`, async ({
    page,
  }, info) => {
    await open(page, {
      registered: true,
      email: true,
      quiet: true,
      off: (kind, channel) => kind === 'PARTNER_KISS' && channel === 'PUSH',
    });
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await expect(push(page)).toContainText(copy.pushOffBrowser);
    await page.setViewportSize({ width: 390, height: 1400 });
    await captureScreenshot(page, info, `settings-off-390-${scheme}.png`, {
      fullPage: true,
    });
    await push(page).getByRole('button', { name: copy.pushTurnOn }).click();
    await expect(push(page)).toContainText(copy.pushOnBrowser);
    for (const width of [360, 390, 430, 1280]) {
      await page.setViewportSize({ width, height: 1400 });
      expect(await fits(page)).toBe(true);
      await captureScreenshot(page, info, `settings-${width}-${scheme}.png`, {
        fullPage: true,
      });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    for (const box of await page
      .locator('.notification-setting-rows button, .notification-push button')
      .evaluateAll((all) =>
        all.map((one) => one.getBoundingClientRect().height),
      ))
      expect(box).toBeGreaterThanOrEqual(44);
  });

  test(`sheets and accessibility, ${scheme}`, async ({ page }, info) => {
    await open(page, {
      registered: true,
      email: true,
      quiet: true,
      off: (kind, channel) => kind === 'PARTNER_KISS' && channel === 'PUSH',
    });
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await row(page, copy.sharedActivity).click();
    await sheet(page, copy.sharedActivity)
      .getByRole('button', { name: new RegExp(`^${copy.comment}`) })
      .click();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await captureScreenshot(page, info, `topic-390-${scheme}.png`);
    await page.keyboard.press('Escape');
    await row(page, copy.closeness).click();
    await captureScreenshot(page, info, `closeness-390-${scheme}.png`);
    await page.keyboard.press('Escape');
    await row(page, copy.quietHoursTitle).click();
    await captureScreenshot(page, info, `quiet-390-${scheme}.png`);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.locator('.important-date-details > summary').first().click();
    await captureScreenshot(page, info, `dates-390-${scheme}.png`, {
      fullPage: true,
    });
  });

  test(`large text, ${scheme}`, async ({ page }, info) => {
    await open(page, {
      registered: true,
      email: true,
      quiet: true,
      off: (kind, channel) => kind === 'PARTNER_KISS' && channel === 'PUSH',
    });
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await push(page).getByRole('button', { name: copy.pushTurnOn }).click();
    await expect(push(page)).toContainText(copy.pushOnBrowser);
    await page.setViewportSize({ width: 360, height: 800 });
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    expect(await fits(page)).toBe(true);
    // Words stay readable: no line of the answer holds a letter or two.
    const answer = await page
      .locator('.notification-push-answer > strong')
      .boundingBox();
    expect(answer?.width).toBeGreaterThan(200);
    await captureScreenshot(page, info, `large-360-${scheme}.png`, {
      fullPage: true,
    });
    await row(page, copy.closeness).click();
    const dialog = sheet(page, copy.closeness);
    await dialog
      .getByRole('button', { name: new RegExp(`^${copy.kiss}`) })
      .click();
    expect(
      await dialog.evaluate((one) => one.scrollWidth <= one.clientWidth),
    ).toBe(true);
    await captureScreenshot(page, info, `large-topic-360-${scheme}.png`);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}

test('push that cannot be checked', async ({ page }, info) => {
  await open(page, { push: 'unknown' });
  await expect(push(page)).toContainText(copy.deviceStatusUnavailable);
  await expect(row(page, copy.recaps)).toBeVisible();
  await expect(page.locator('.important-date-details')).toHaveCount(2);
  await page.setViewportSize({ width: 390, height: 1400 });
  await captureScreenshot(page, info, 'settings-unknown-390-light.png', {
    fullPage: true,
  });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});
