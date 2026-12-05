import { expect, type Page, test } from '@playwright/test';
import de from '../../src/i18n/locales/de';
import gentlePrompts from '../../src/i18n/locales/gentlePrompts';
import copy from '../../src/i18n/locales/notificationSettings';
import onceCopy from '../../src/i18n/locales/onceMessages';
import profileIdentity from '../../src/i18n/locales/profileIdentity';
import AxeBuilder from '../support/axe';
import {
  ACCOUNT_ID,
  captureScreenshot,
  installMocks,
  SPACE_ID,
} from '../support/storyTimelineFixture';

async function nativePush(page: Page, deny = false, ios = false) {
  await page.addInitScript(
    ({ deny, ios }) => {
      const callbacks = new Map<
        string,
        { plugin: string; event: string; callback: (event: unknown) => void }
      >();
      let sequence = 0;
      let state = {
        accountId: null as string | null,
        apiBaseUrl: null as string | null,
        providerKey: null as string | null,
        activationId: null as string | null,
        enabled: false,
        permissionGranted: false,
        fcmAvailable: !ios,
        firebaseProjectId: ios ? null : 'test-project',
        androidPackage: ios ? '' : 'de.eimir.app',
        ...(ios
          ? { iosBundleId: 'de.eimir.app', apnsEnvironment: 'development' }
          : {}),
      };
      const host = window as unknown as {
        CapacitorCustomPlatform: unknown;
        Capacitor: unknown;
        pushCalls: string[];
        waitForDevicePermission?(): Promise<void>;
        openNativeNotification(id: string, activationId?: string): void;
      };
      host.CapacitorCustomPlatform = { name: ios ? 'ios' : 'android' };
      host.pushCalls = [];
      host.openNativeNotification = (
        id,
        activationId = state.activationId ?? '',
      ) => {
        for (const listener of callbacks.values()) {
          if (
            listener.plugin === 'EimirPush' &&
            listener.event === 'notificationOpen'
          ) {
            listener.callback({ ...state, activationId, notificationId: id });
          }
        }
      };
      host.Capacitor = {
        PluginHeaders: [
          {
            name: 'App',
            methods: [
              { name: 'addListener', rtype: 'callback' },
              ...['removeListener', 'getLaunchUrl', 'minimizeApp'].map(
                (name) => ({ name, rtype: 'promise' }),
              ),
            ],
          },
          {
            name: 'NativeSessionStorage',
            methods: ['read', 'write', 'clear'].map((name) => ({
              name,
              rtype: 'promise',
            })),
          },
          {
            name: 'EimirPush',
            methods: [
              { name: 'addListener', rtype: 'callback' },
              ...[
                'removeListener',
                'status',
                'enable',
                'refresh',
                'disable',
                'openNotificationSettings',
              ].map((name) => ({ name, rtype: 'promise' })),
            ],
          },
        ],
        nativeCallback: (
          plugin: string,
          _method: string,
          options: { eventName: string },
          callback: (value: unknown) => void,
        ) => {
          const id = String(++sequence);
          callbacks.set(id, { plugin, event: options.eventName, callback });
          return id;
        },
        nativePromise: async (
          plugin: string,
          method: string,
          options: Record<string, string> = {},
        ) => {
          if (plugin === 'NativeSessionStorage') {
            if (method === 'write')
              sessionStorage.setItem('native-test-session', options.value);
            if (method === 'clear')
              sessionStorage.removeItem('native-test-session');
            return {
              value: sessionStorage.getItem('native-test-session') ?? undefined,
            };
          }
          if (method === 'removeListener') {
            callbacks.delete(options.callbackId);
            return {};
          }
          if (plugin === 'App') return undefined;
          if (plugin !== 'EimirPush')
            throw new Error('Unexpected native plugin');
          if (method === 'status') return state;
          if (method === 'disable') {
            state = {
              ...state,
              accountId: null,
              apiBaseUrl: null,
              providerKey: null,
              activationId: null,
              enabled: false,
            };
            return {};
          }
          if (method === 'enable') {
            host.pushCalls.push(method);
            await host.waitForDevicePermission?.();
            if (deny) throw new Error('NOTIFICATION_PERMISSION_DENIED');
            state = {
              ...state,
              ...options,
              activationId: '11111111-1111-4111-8111-111111111112',
              permissionGranted: true,
              enabled: true,
            };
            for (const listener of callbacks.values()) {
              if (
                listener.plugin === 'EimirPush' &&
                listener.event === 'endpoint'
              )
                listener.callback({
                  ...state,
                  endpointValue: JSON.stringify({
                    ...(ios
                      ? { token: 'f1'.repeat(32) }
                      : { fid: 'synthetic-fcm-token' }),
                    activationId: state.activationId,
                  }),
                });
            }
            return {};
          }
          if (method === 'openNotificationSettings')
            host.pushCalls.push(method);
          return { enabled: state.enabled };
        },
      };
    },
    { deny, ios },
  );
}

async function mocks(page: Page, deviceRegistered = () => false) {
  await installMocks(page);
  let gentle = false;
  await page.route('**/api/v1/notification-preferences', (route) =>
    route.fulfill({
      json: {
        catalogVersion: 1,
        capabilities: deviceRegistered()
          ? [{ channel: 'PUSH', available: true, reason: null }]
          : [],
        items: [
          {
            kind: 'GENTLE_PROMPT',
            channels: [{ channel: 'PUSH', enabled: gentle }],
          },
        ],
        quietHours: {
          enabled: false,
          start: '22:00',
          end: '08:00',
          timeZone: 'Europe/Berlin',
        },
      },
    }),
  );
  await page.route(
    '**/api/v1/notification-preferences/GENTLE_PROMPT/PUSH',
    (route) => {
      expect(route.request().method()).toBe('PATCH');
      gentle = route.request().postDataJSON().enabled;
      return route.fulfill({
        json: { kind: 'GENTLE_PROMPT', channel: 'PUSH', enabled: gentle },
      });
    },
  );
  await page.route(
    `**/api/v1/spaces/${SPACE_ID}/dashboard/preferences`,
    (route) => route.fulfill({ json: { items: [] } }),
  );
  await page.route(`**/api/v1/spaces/${SPACE_ID}/activity?*`, (route) =>
    route.fulfill({ json: { items: [], hasMore: false, nextCursor: null } }),
  );
  await page.route(`**/api/v1/spaces/${SPACE_ID}/rules/*/preference`, (route) =>
    route.fulfill({
      json: {
        ruleKey: new URL(route.request().url()).pathname.split('/').at(-2),
        enabled: false,
        parameters: { daysBefore: [1], localTime: '09:00:00' },
      },
    }),
  );
  await page.route('**/api/v1/push-endpoints/configuration', (route) =>
    route.fulfill({
      json: {
        unifiedPush: null,
        fcm: {
          providerKey: 'fcm',
          projectId: 'test-project',
          androidPackage: 'de.eimir.app',
        },
      },
    }),
  );
  await page.route('**/api/v1/push-endpoints', (route) =>
    route.fulfill({ json: { id: 'registered-endpoint' } }),
  );
}

async function signIn(page: Page) {
  await page.goto('/today');
  await expect(
    page.getByRole('dialog', { name: copy.onboardingTitle }),
  ).toHaveCount(0);
  await page.getByLabel(de.login.email).fill('lea@example.org');
  await page.getByLabel(de.login.password).fill('a-long-enough-test-password');
  await page.getByRole('button', { name: de.login.submit }).click();
  await expect(page.locator('.today-content')).toBeVisible();
  await expect(page.locator('main [role="alert"]')).toHaveCount(0);
}

for (const width of [360, 390, 430, 1280]) {
  for (const theme of ['light', 'dark'] as const) {
    test(`native post-sign-in consent ${width}px ${theme}`, async ({
      page,
    }, info) => {
      await nativePush(page);
      await mocks(page);
      await page.setViewportSize({ width, height: 844 });
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await page.addInitScript(
        (value) => localStorage.setItem('eimir.theme', value),
        theme,
      );
      await signIn(page);
      const dialog = page.getByRole('dialog', { name: copy.onboardingTitle });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByText(copy.deviceIntro)).toBeVisible();
      expect(
        await page.evaluate(
          () => (window as unknown as { pushCalls: string[] }).pushCalls,
        ),
      ).toEqual([]);
      expect(
        (await new AxeBuilder({ page }).include('dialog[open]').analyze())
          .violations,
      ).toEqual([]);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      ).toBe(true);
      await captureScreenshot(page, info, `push-consent-${width}-${theme}.png`);
      if (width === 360 && theme === 'dark') {
        await page.evaluate(() => {
          document.documentElement.style.fontSize = '200%';
        });
        await expect(
          dialog.getByRole('button', { name: copy.onboardingLater }),
        ).toBeVisible();
        const reading = dialog.getByRole('region', {
          name: copy.onboardingTitle,
        });
        await reading.focus();
        await page.keyboard.press('End');
        await expect
          .poll(() => reading.evaluate((element) => element.scrollTop))
          .toBeGreaterThan(0);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
        ).toBe(true);
        expect(
          (await new AxeBuilder({ page }).include('dialog[open]').analyze())
            .violations,
        ).toEqual([]);
        await captureScreenshot(
          page,
          info,
          'push-consent-360-dark-text200.png',
        );
      }
      await dialog.getByRole('button', { name: copy.onboardingLater }).click();
      await expect(dialog).toHaveCount(0);
      await expect(page).toHaveURL(/\/today$/);
      await page.reload();
      await expect(
        page.getByRole('heading', { name: 'Lea & Alex' }),
      ).toBeVisible();
      await expect(dialog).toHaveCount(0);
    });
  }
}

for (const [width, theme, retryPrompts] of [
  [390, 'dark', false],
  [1280, 'light', true],
] as const) {
  test(`activation reports device and invitation progress at ${width}px ${theme}`, async ({
    page,
  }, info) => {
    const permission = Promise.withResolvers<void>();
    await page.exposeFunction(
      'waitForDevicePermission',
      () => permission.promise,
    );
    await nativePush(page);
    await mocks(page);
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.addInitScript(
      (value) => localStorage.setItem('eimir.theme', value),
      theme,
    );
    let registrations = 0;
    const registration = Promise.withResolvers<void>();
    await page.route('**/api/v1/push-endpoints', async (route) => {
      registrations += 1;
      expect(route.request().headers().authorization).toBe(
        'Bearer timeline-ref-access-token',
      );
      expect(route.request().postDataJSON().providerKey).toBe('fcm');
      await registration.promise;
      await route.fulfill({ json: { id: 'registered-endpoint' } });
    });
    const preferences = Promise.withResolvers<void>();
    let promptWrites = 0;
    await page.route(
      '**/api/v1/notification-preferences/GENTLE_PROMPT/PUSH',
      async (route) => {
        promptWrites += 1;
        expect(route.request().method()).toBe('PATCH');
        expect(route.request().postDataJSON()).toEqual({ enabled: true });
        await preferences.promise;
        if (retryPrompts && promptWrites === 1)
          return route.fulfill({ status: 503 });
        return route.fulfill({
          json: { kind: 'GENTLE_PROMPT', channel: 'PUSH', enabled: true },
        });
      },
    );
    await signIn(page);
    const dialog = page.getByRole('dialog', { name: copy.onboardingTitle });
    const preferenceRead = page.waitForResponse(
      (response) =>
        response.request().method() === 'GET' &&
        new URL(response.url()).pathname === '/api/v1/notification-preferences',
    );
    await dialog.getByRole('button', { name: copy.onboardingActivate }).click();
    const activating = dialog.getByRole('button', {
      name: copy.onboardingActivating,
    });
    await expect(activating).toBeDisabled();
    await expect(activating).toHaveAttribute('aria-busy', 'true');
    await expect(dialog.getByRole('status')).toHaveText(copy.deviceConnecting);
    expect((await preferenceRead).ok()).toBe(true);
    expect(registrations).toBe(0);
    expect(promptWrites).toBe(0);
    await captureScreenshot(
      page,
      info,
      `push-activating-${width}-${theme}.png`,
    );
    permission.resolve();
    await expect.poll(() => registrations).toBe(1);
    expect(promptWrites).toBe(0);
    await expect(dialog.getByRole('status')).toHaveText(copy.deviceConnecting);
    registration.resolve();
    await expect.poll(() => promptWrites).toBe(1);
    const saving = dialog.getByRole('button', {
      name: copy.onboardingSavingPrompts,
    });
    await expect(saving).toBeDisabled();
    await expect(saving).toHaveAttribute('aria-busy', 'true');
    await expect(dialog.getByRole('status')).toHaveText(
      copy.onboardingPushReady,
    );
    await captureScreenshot(
      page,
      info,
      `push-saving-invitations-${width}-${theme}.png`,
    );
    if (!retryPrompts) {
      await dialog
        .getByRole('button', { name: copy.onboardingContinue })
        .click();
      await expect(dialog).toHaveCount(0);
      await expect(page.getByText(copy.deviceOn, { exact: true })).toHaveCount(
        0,
      );
    }
    preferences.resolve();
    if (retryPrompts) {
      await expect(dialog.getByRole('alert')).toHaveText(
        copy.onboardingPromptsFailed,
      );
      await dialog.getByRole('button', { name: de.common.retry }).click();
      await expect.poll(() => promptWrites).toBe(2);
    }
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText(copy.deviceOn, { exact: true })).toBeVisible();
    expect(registrations).toBe(1);
    expect(
      await page.evaluate(() =>
        localStorage.getItem(
          `eimir-device-push-onboarding-v1:${location.origin}:${'11111111-1111-4111-8111-111111111111'}`,
        ),
      ),
    ).toBe('answered');
  });
}

test('permission denial offers system settings and does not register an endpoint', async ({
  page,
}) => {
  await nativePush(page, true);
  await mocks(page);
  let registrations = 0;
  await page.route('**/api/v1/push-endpoints', async (route) => {
    registrations += 1;
    await route.fulfill({ json: { id: 'unexpected' } });
  });
  await signIn(page);
  const dialog = page.getByRole('dialog', { name: copy.onboardingTitle });
  await dialog.getByRole('button', { name: copy.onboardingActivate }).click();
  await expect(dialog.getByRole('status')).toHaveText(
    copy.devicePermissionDenied,
  );
  await dialog.getByRole('button', { name: copy.deviceOpenSettings }).click();
  expect(
    await page.evaluate(
      () => (window as unknown as { pushCalls: string[] }).pushCalls,
    ),
  ).toEqual(['enable', 'openNotificationSettings']);
  expect(registrations).toBe(0);
  await dialog.getByRole('button', { name: copy.onboardingLater }).click();
  await expect(dialog).toHaveCount(0);
});

test('iOS opt-in registers APNs and a tap opens the sealed view without claiming it', async ({
  page,
}) => {
  await nativePush(page, false, true);
  await mocks(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/v1/push-endpoints/configuration', (route) =>
    route.fulfill({
      json: {
        apns: {
          providerKey: 'apns',
          bundleId: 'de.eimir.app',
          environment: 'development',
        },
      },
    }),
  );
  const notificationId = '32479203-d3dd-45f7-b7e5-7ac173790c71';
  const messageId = '01b874f2-efb2-4504-9eef-7293ebab6473';
  const prefix = `/api/v1/spaces/${SPACE_ID}`;
  await page.route(
    `**${prefix}/notifications/${notificationId}/open`,
    (route) =>
      route.fulfill({
        json: {
          id: notificationId,
          kind: 'ONCE_MESSAGE_RECEIVED',
          targetType: 'ONCE_MESSAGE',
          targetId: messageId,
        },
      }),
  );
  await page.route(`**${prefix}/once-messages/status`, (route) =>
    route.fulfill({
      json: {
        canSend: false,
        ownDeviceIds: [],
        ownEnabled: true,
        partner: null,
        partnerEnabled: true,
        receptionVersion: 1,
        recipientDevices: [],
      },
    }),
  );
  await page.route(`**${prefix}/once-messages/${messageId}`, (route) =>
    route.fulfill({
      json: {
        id: messageId,
        requestId: messageId,
        expiresAt: '2030-01-01T00:00:00Z',
        sender: {
          id: '22222222-2222-4222-8222-222222222222',
          displayName: 'Alex',
        },
      },
    }),
  );
  const protectedWrites: string[] = [];
  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      request.url().includes(`/once-messages/${messageId}`)
    ) {
      protectedWrites.push(request.url());
    }
  });
  await signIn(page);
  const dialog = page.getByRole('dialog', { name: copy.onboardingTitle });
  await expect(dialog.getByText(copy.iosDeviceIntro)).toBeVisible();
  const registered = page.waitForRequest(
    (request) =>
      request.method() === 'POST' && request.url().endsWith('/push-endpoints'),
  );
  await dialog.getByRole('button', { name: copy.onboardingActivate }).click();
  const request = await registered;
  expect(request.headers().authorization).toBe(
    'Bearer timeline-ref-access-token',
  );
  const body = request.postDataJSON();
  expect(body.providerKey).toBe('apns');
  expect(body.encryptedPreview).toBeUndefined();
  expect(JSON.parse(body.endpointValue).token).toBe('f1'.repeat(32));
  await expect(dialog).toHaveCount(0);
  await page.evaluate((id) => {
    const host = window as unknown as {
      openNativeNotification(id: string): void;
    };
    host.openNativeNotification(id);
  }, notificationId);
  await expect(page).toHaveURL(new RegExp(`/today/only-you/${messageId}$`));
  // Once messages open only in the Android app, which blocks screenshots
  // (#683); iOS cannot, so it shows the same app-only note as a browser.
  await expect(page.getByText(onceCopy.appOnly)).toBeVisible();
  await expect(page.getByRole('button', { name: onceCopy.open })).toHaveCount(
    0,
  );
  expect(protectedWrites).toEqual([]);
});

test('ordinary Web sign-in does not offer native notification setup', async ({
  page,
}) => {
  await mocks(page);
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Lea & Alex' })).toBeVisible();
  await expect(
    page.getByRole('dialog', { name: copy.onboardingTitle }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(
      (account) =>
        localStorage.getItem(
          `eimir-device-push-onboarding-v1:${location.origin}:${account}`,
        ),
      ACCOUNT_ID,
    ),
  ).toBeNull();
});

test('the device switch confirms registration and revokes push from Settings', async ({
  page,
}, info) => {
  await nativePush(page);
  let deviceRegistered = false;
  await mocks(page, () => deviceRegistered);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('eimir.theme', 'dark'));
  let registrations = 0;
  let revocations = 0;
  let preferenceWrites = 0;
  let confirmRegistration!: () => void;
  const registration = new Promise<void>((resolve) => {
    confirmRegistration = resolve;
  });
  page.on('request', (request) => {
    if (
      request.method() === 'PATCH' &&
      new URL(request.url()).pathname.startsWith(
        '/api/v1/notification-preferences/',
      )
    ) {
      preferenceWrites += 1;
    }
  });
  await page.route('**/api/v1/push-endpoints', async (route) => {
    expect(route.request().method()).toBe('POST');
    registrations += 1;
    await registration;
    deviceRegistered = true;
    await route.fulfill({ json: { id: 'registered-endpoint' } });
  });
  await page.route('**/api/v1/push-endpoints/registered-endpoint', (route) => {
    expect(route.request().method()).toBe('DELETE');
    revocations += 1;
    deviceRegistered = false;
    return route.fulfill({ status: 204 });
  });

  await signIn(page);
  const consent = page.getByRole('dialog', { name: copy.onboardingTitle });
  await expect(consent.getByText(copy.deviceIntro)).toBeVisible();
  await consent.getByRole('button', { name: copy.onboardingLater }).click();
  await expect(consent).toHaveCount(0);
  await page.goto('/more/settings/notifications');
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: profileIdentity.settingsNotifications,
    }),
  ).toBeVisible();
  await expect(
    page.getByText(profileIdentity.settingsNotificationsIntro),
  ).toHaveCount(0);
  await expect(page.getByText(copy.deviceIntro)).toHaveCount(0);
  await expect(
    page.locator('.notification-settings .settings-section-intro'),
  ).toHaveCount(0);

  const answer = page.locator('.notification-push-answer');
  const turnOn = page.getByRole('button', { name: copy.pushTurnOn });
  const turnOff = page.getByRole('button', { name: copy.pushTurnOff });
  const prompts = page.getByRole('switch', { name: gentlePrompts.label });
  await expect(prompts).toHaveClass('preference-switch-control');
  await expect(answer).toContainText(copy.pushOff);
  // What a notice shows stays reachable, word for word.
  await page.getByRole('button', { name: copy.pushContents }).click();
  await expect(page.getByText(copy.deviceIntro)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(registrations).toBe(0);
  await captureScreenshot(
    page,
    info,
    'notification-settings-device-push-off-390-dark.png',
    { fullPage: true },
  );
  await turnOn.focus();
  await page.keyboard.press('Space');
  await expect.poll(() => registrations).toBe(1);
  await expect(answer).toHaveText(copy.deviceConnecting);
  await expect(turnOff).toHaveCount(0);
  confirmRegistration();
  await expect(answer).toHaveText(copy.pushOn);
  await expect(prompts).not.toBeChecked();
  await expect(page.getByText(gentlePrompts.permissionHint)).toHaveCount(0);
  expect(
    (
      await new AxeBuilder({ page })
        .include('#settings-notifications')
        .analyze()
    ).violations,
  ).toEqual([]);
  await captureScreenshot(
    page,
    info,
    'notification-settings-device-push-390-dark.png',
  );

  await turnOff.click();
  await expect.poll(() => revocations).toBe(1);
  await expect(answer).toContainText(copy.pushOff);
  await expect(turnOn).toBeEnabled();
  await expect(prompts).not.toBeChecked();
  expect(preferenceWrites).toBe(0);
});
