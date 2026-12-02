// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { NotificationsApi } from '../api/generated/apis/NotificationsApi';
import { NotificationChannel } from '../api/generated/models/NotificationChannel';
import { NotificationKind } from '../api/generated/models/NotificationKind';
import type { NotificationPreferencesView } from '../api/generated/models/NotificationPreferencesView';
import type { DevicePushController } from '../client/devicePush';
import de from '../i18n/locales/de';
import gentleCopy from '../i18n/locales/gentlePrompts';
import notificationSettings from '../i18n/locales/notificationSettings';
import { NotificationSettingsPanel } from './NotificationSettingsPanel';

const copy = notificationSettings;

function view(emailAvailable = true): NotificationPreferencesView {
  return {
    catalogVersion: 2,
    quietHours: {
      enabled: false,
      start: null,
      end: null,
      timeZone: 'Europe/Berlin',
    },
    capabilities: [
      { channel: NotificationChannel.IN_APP, available: true, reason: null },
      {
        channel: NotificationChannel.PUSH,
        available: false,
        reason: 'PUSH_ENDPOINT_MISSING',
      },
      {
        channel: NotificationChannel.EMAIL,
        available: emailAvailable,
        reason: emailAvailable ? null : 'EMAIL_TRANSPORT_UNAVAILABLE',
        destination: 'current@example.org',
      },
    ],
    items: [
      {
        kind: NotificationKind.COMMENT_CREATED,
        deliveryClass: 'DIGESTIBLE',
        channels: [
          {
            channel: NotificationChannel.IN_APP,
            enabled: true,
            configurable: true,
          },
          {
            channel: NotificationChannel.PUSH,
            enabled: false,
            configurable: true,
          },
          {
            channel: NotificationChannel.EMAIL,
            enabled: false,
            configurable: emailAvailable,
          },
        ],
      },
      {
        kind: NotificationKind.REMINDER_DUE,
        deliveryClass: 'IMMEDIATE',
        channels: [
          {
            channel: NotificationChannel.IN_APP,
            enabled: true,
            configurable: true,
          },
          {
            channel: NotificationChannel.PUSH,
            enabled: true,
            configurable: true,
          },
          {
            channel: NotificationChannel.EMAIL,
            enabled: false,
            configurable: emailAvailable,
          },
        ],
      },
    ],
  };
}

function setup(
  data: NotificationPreferencesView,
  update = vi.fn().mockResolvedValue({
    kind: NotificationKind.REMINDER_DUE,
    channel: NotificationChannel.EMAIL,
    enabled: true,
  }),
  devicePush?: DevicePushController,
  preferencesUnavailable = false,
  route = '/more/settings/notifications',
) {
  const getOwnNotificationPreferences = vi.fn().mockResolvedValue(data);
  if (preferencesUnavailable) {
    getOwnNotificationPreferences.mockRejectedValue(new Error('offline'));
  }
  const updateOwnQuietHours = vi.fn().mockResolvedValue({
    enabled: true,
    start: '22:00:00',
    end: '07:00:00',
    timeZone: data.quietHours.timeZone,
  });
  const notificationsApi = {
    getOwnNotificationPreferences,
    updateOwnNotificationPreference: update,
    updateOwnQuietHours,
  } as unknown as NotificationsApi;
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[route]}>
        <Address />
        <NotificationSettingsPanel
          notificationsApi={notificationsApi}
          accountId="owner"
          devicePush={devicePush}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return {
    update,
    updateOwnQuietHours,
    getOwnNotificationPreferences,
    queryClient,
  };
}

function Address() {
  const { pathname, search } = useLocation();
  return <output data-testid="address">{pathname + search}</output>;
}

beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: vi.fn((media: string) => ({
      matches: media === '(prefers-reduced-motion: reduce)',
      media,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});
afterEach(cleanup);

const list = (...names: string[]) =>
  new Intl.ListFormat('de', { type: 'conjunction' }).format(names);

const topicRow = (title: string) =>
  screen.findByRole('button', { name: new RegExp(`^${title}`) });

async function openTopic(title: string = copy.sharedActivity) {
  fireEvent.click(await topicRow(title));
  return screen.findByRole('dialog', { name: title });
}

async function openKind(kind: string, title?: string) {
  const sheet = await openTopic(title);
  fireEvent.click(
    within(sheet).getByRole('button', { name: new RegExp(`^${kind}`) }),
  );
  return sheet;
}

const topicSwitch = (channel: string, topic: string = copy.sharedActivity) =>
  screen.getByRole('switch', { name: `${topic}: ${channel}` });
const kindSwitch = (kind: string, channel: string) =>
  screen.getByRole('switch', { name: `${kind}: ${channel}` });
const absentSwitch = (name: string) =>
  expect(screen.queryByRole('switch', { name })).toBeNull();
const isOn = (element: HTMLElement) =>
  element.getAttribute('aria-checked') === 'true';

/** Answers every write with what was asked for. */
const accepting = () =>
  vi.fn().mockImplementation(async (request) => ({
    kind: request.kind,
    channel: request.channel,
    enabled: request.notificationPreferenceUpdate.enabled,
  }));

function deviceController(
  overrides: Partial<DevicePushController> = {},
): DevicePushController {
  return {
    available: true,
    state: 'off',
    error: null,
    registered: false,
    enable: vi.fn().mockResolvedValue(undefined),
    disable: vi.fn().mockResolvedValue(undefined),
    openSettings: vi.fn().mockResolvedValue(undefined),
    recheck: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe('NotificationSettingsPanel', () => {
  it('keeps gentle prompts to one independent off switch even without device permission', async () => {
    const data = view();
    data.items.push({
      kind: NotificationKind.GENTLE_PROMPT,
      deliveryClass: 'IMMEDIATE',
      channels: [
        {
          channel: NotificationChannel.IN_APP,
          enabled: false,
          configurable: false,
        },
        {
          channel: NotificationChannel.PUSH,
          enabled: false,
          configurable: true,
        },
        {
          channel: NotificationChannel.EMAIL,
          enabled: false,
          configurable: false,
        },
      ],
    });
    const update = vi.fn(
      async (request: {
        kind: NotificationKind;
        channel: NotificationChannel;
        notificationPreferenceUpdate: { enabled: boolean };
      }) => ({
        kind: request.kind,
        channel: request.channel,
        enabled: request.notificationPreferenceUpdate.enabled,
      }),
    );
    setup(data, update);
    const toggle = await screen.findByRole('switch', {
      name: gentleCopy.label,
    });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(screen.getAllByText(gentleCopy.description)).toHaveLength(1);
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(toggle.getAttribute('aria-checked')).toBe('true'),
    );
    // Chosen while no device receives push: the row says what is missing.
    expect(screen.getByText(gentleCopy.permissionHint)).toBeDefined();
    expect(update).toHaveBeenCalledExactlyOnceWith({
      kind: NotificationKind.GENTLE_PROMPT,
      channel: NotificationChannel.PUSH,
      notificationPreferenceUpdate: { enabled: true },
    });
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(toggle.getAttribute('aria-checked')).toBe('false'),
    );
  });

  it('preserves actual off consent when saving gentle prompts fails', async () => {
    const data = view();
    data.items.push({
      kind: NotificationKind.GENTLE_PROMPT,
      deliveryClass: 'IMMEDIATE',
      channels: [
        {
          channel: NotificationChannel.PUSH,
          enabled: false,
          configurable: true,
        },
      ],
    });
    setup(data, vi.fn().mockRejectedValue(new Error('network unavailable')));
    const toggle = await screen.findByRole('switch', {
      name: gentleCopy.label,
    });
    fireEvent.click(toggle);
    await screen.findByText(notificationSettings.groupFailed);
    expect(toggle.getAttribute('aria-checked')).toBe('false');
  });

  describe('topics', () => {
    it('say their state in words and that push still needs to be set up', async () => {
      const data = view();
      data.items[0].channels[1].enabled = true;
      setup(data);
      const row = await topicRow(copy.sharedActivity);
      expect(row.textContent).toContain(
        `${list(copy.inApp, copy.push)} (${copy.pushNotSetUp})`,
      );
    });

    it('say when their kinds differ', async () => {
      setup(view());
      const row = await topicRow(copy.sharedActivity);
      expect(row.textContent).toContain(copy.mixed);
      expect(row.textContent).toContain(copy.pushNotSetUp);
    });

    it('say off, and nothing about push nobody chose', async () => {
      const data = view();
      for (const item of data.items)
        for (const channel of item.channels) channel.enabled = false;
      setup(data);
      const row = await topicRow(copy.sharedActivity);
      expect(row.textContent).toBe(copy.sharedActivity + copy.off);
    });

    it('are not mixed by a channel the server offers for some kinds only', async () => {
      const data = view();
      data.capabilities[1].available = true;
      data.items[0].channels[1].enabled = true;
      data.items[0].channels[2].enabled = true;
      data.items[1].channels[2].configurable = false;
      setup(data);
      const row = await topicRow(copy.sharedActivity);
      expect(row.textContent).toContain(
        list(copy.inApp, copy.push, copy.email),
      );
      await openKind(copy.reminder);
      absentSwitch(`${copy.reminder}: ${copy.email}`);
    });

    it('without a kind the server reports are not offered', async () => {
      setup(view());
      await topicRow(copy.sharedActivity);
      expect(
        screen.queryByRole('button', { name: new RegExp(`^${copy.recaps}`) }),
      ).toBeNull();
    });

    it('open a sheet with the whole topic first and every kind below', async () => {
      setup(view());
      await openTopic();
      expect(isOn(topicSwitch(copy.inApp))).toBe(true);
      expect(isOn(topicSwitch(copy.push))).toBe(false);
      expect(topicSwitch(copy.push).closest('.is-mixed')).not.toBeNull();
      absentSwitch(`${copy.comment}: ${copy.push}`);
      fireEvent.click(
        screen.getByRole('button', { name: new RegExp(`^${copy.comment}`) }),
      );
      expect(isOn(kindSwitch(copy.comment, copy.push))).toBe(false);
    });

    it('with a single kind do not repeat it', async () => {
      const data = view();
      data.items = [{ ...data.items[1], kind: NotificationKind.RECAP_READY }];
      setup(data);
      await openTopic(copy.recaps);
      expect(isOn(topicSwitch(copy.inApp, copy.recaps))).toBe(true);
      expect(screen.queryByText(copy.individual)).toBeNull();
    });
  });

  describe('what is impossible', () => {
    it('does not appear', async () => {
      setup(view(false));
      await openKind(copy.reminder);
      absentSwitch(`${copy.sharedActivity}: ${copy.email}`);
      absentSwitch(`${copy.reminder}: ${copy.email}`);
      expect(screen.queryByText(copy.transportUnavailable)).toBeNull();
      expect(screen.queryByText(/current@example\.org/)).toBeNull();
    });

    it('keeps a chosen, unavailable channel so that it can be turned off', async () => {
      const data = view(false);
      data.items[1].channels[2].enabled = true;
      data.items[1].channels[2].configurable = true;
      const update = accepting();
      setup(data, update);
      expect((await topicRow(copy.sharedActivity)).textContent).toContain(
        copy.emailNotPossible,
      );
      await openKind(copy.reminder);
      expect(screen.getAllByText(copy.transportUnavailable)).toHaveLength(1);
      fireEvent.click(kindSwitch(copy.reminder, copy.email));
      await waitFor(() =>
        expect(update).toHaveBeenCalledExactlyOnceWith({
          kind: NotificationKind.REMINDER_DUE,
          channel: NotificationChannel.EMAIL,
          notificationPreferenceUpdate: { enabled: false },
        }),
      );
      // Off and impossible: it leaves, and focus does not get lost.
      await waitFor(() => absentSwitch(`${copy.reminder}: ${copy.email}`));
      expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(
        true,
      );
    });

    it('turns a mixed topic off when nothing more can be turned on', async () => {
      const data = view();
      data.items[0].channels[1].configurable = false;
      data.items.push({
        ...data.items[1],
        kind: NotificationKind.REMINDER_CREATED,
        channels: data.items[1].channels.map((channel) => ({
          ...channel,
          enabled: false,
        })),
      });
      const update = accepting();
      setup(data, update);
      await openTopic();
      fireEvent.click(topicSwitch(copy.push));
      await waitFor(() =>
        expect(update).toHaveBeenCalledExactlyOnceWith({
          kind: NotificationKind.REMINDER_DUE,
          channel: NotificationChannel.PUSH,
          notificationPreferenceUpdate: { enabled: false },
        }),
      );
    });

    it('shows a chosen channel the server has fixed without offering to change it', async () => {
      const data = view();
      data.items[1].channels[0].configurable = false;
      setup(data);
      await openKind(copy.reminder);
      const fixed = kindSwitch(copy.reminder, copy.inApp);
      expect(isOn(fixed)).toBe(true);
      expect(fixed.hasAttribute('disabled')).toBe(true);
    });
  });

  describe('writes', () => {
    it('save a topic through its eligible kinds once, and nothing on opening', async () => {
      const update = accepting();
      setup(view(), update);
      await openTopic();
      expect(update).not.toHaveBeenCalled();
      const email = topicSwitch(copy.email);
      fireEvent.click(email);
      fireEvent.click(email);
      await waitFor(() => expect(isOn(topicSwitch(copy.email))).toBe(true));
      expect(update.mock.calls.map(([request]) => request.kind)).toEqual([
        NotificationKind.COMMENT_CREATED,
        NotificationKind.REMINDER_DUE,
      ]);
      expect(
        await within(screen.getByRole('dialog')).findByText(copy.groupSaved),
      ).toBeDefined();
    });

    it('retain confirmed changes when a later kind fails, and say so in the sheet', async () => {
      const persisted = view();
      const update = vi.fn().mockImplementation(async (request) => {
        if (request.kind === NotificationKind.REMINDER_DUE)
          throw new Error('outage');
        persisted.items[0].channels[2].enabled = true;
        return { kind: request.kind, channel: request.channel, enabled: true };
      });
      const fixture = setup(persisted, update);
      fixture.getOwnNotificationPreferences.mockImplementation(async () =>
        structuredClone(persisted),
      );
      const sheet = await openTopic();
      fireEvent.click(topicSwitch(copy.email));
      await within(sheet).findByText(copy.groupFailed);
      fireEvent.click(
        screen.getByRole('button', { name: new RegExp(`^${copy.comment}`) }),
      );
      expect(isOn(kindSwitch(copy.comment, copy.email))).toBe(true);
      fireEvent.click(
        screen.getByRole('button', { name: new RegExp(`^${copy.reminder}`) }),
      );
      expect(isOn(kindSwitch(copy.reminder, copy.email))).toBe(false);
    });

    it('stop when the authorized read is removed', async () => {
      let finish: ((value: unknown) => void) | undefined;
      const update = vi.fn().mockReturnValue(
        new Promise((resolve) => {
          finish = resolve;
        }),
      );
      const fixture = setup(view(), update);
      await openTopic();
      fireEvent.click(topicSwitch(copy.email));
      await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
      fixture.queryClient.removeQueries({
        queryKey: ['notification-preferences', 'owner'],
        exact: true,
      });
      finish?.({
        kind: NotificationKind.COMMENT_CREATED,
        channel: NotificationChannel.EMAIL,
        enabled: true,
      });
      await waitFor(() => expect(fixture.queryClient.isMutating()).toBe(0));
      expect(update).toHaveBeenCalledTimes(1);
    });

    it('let comments choose push before any device receives it', async () => {
      const update = accepting();
      setup(view(), update);
      await openKind(copy.comment);
      const push = kindSwitch(copy.comment, copy.push);
      expect(push.hasAttribute('disabled')).toBe(false);
      expect(screen.getByText(copy.commentPushDescription)).toBeDefined();
      // Said once, at the topic's own push switch.
      expect(
        screen.getAllByText(copy.startsWhenSetUp, { exact: false }),
      ).toHaveLength(1);
      fireEvent.click(push);
      await waitFor(() =>
        expect(isOn(kindSwitch(copy.comment, copy.push))).toBe(true),
      );
      expect(update).toHaveBeenCalledExactlyOnceWith({
        kind: NotificationKind.COMMENT_CREATED,
        channel: NotificationChannel.PUSH,
        notificationPreferenceUpdate: { enabled: true },
      });
    });

    it('change one kind and channel only after the server confirmed it', async () => {
      const update = accepting();
      setup(view(), update);
      await openKind(copy.comment);
      expect(screen.getByText(copy.commentEmailDescription)).toBeDefined();
      fireEvent.click(kindSwitch(copy.comment, copy.email));
      await waitFor(() =>
        expect(isOn(kindSwitch(copy.comment, copy.email))).toBe(true),
      );
      expect(update).toHaveBeenCalledExactlyOnceWith({
        kind: NotificationKind.COMMENT_CREATED,
        channel: NotificationChannel.EMAIL,
        notificationPreferenceUpdate: { enabled: true },
      });
      expect(isOn(kindSwitch(copy.comment, copy.inApp))).toBe(true);
      expect(isOn(kindSwitch(copy.comment, copy.push))).toBe(false);
    });

    it('say the hourly e-mail rule for comments only', async () => {
      setup(view());
      await openKind(copy.reminder);
      expect(screen.queryByText(copy.commentEmailDescription)).toBeNull();
    });

    it.each([copy.push, copy.email])(
      'keep %s off when saving fails',
      async (channel) => {
        setup(view(), vi.fn().mockRejectedValue(new Error('offline')));
        const sheet = await openKind(copy.comment);
        fireEvent.click(kindSwitch(copy.comment, channel));
        await within(sheet).findByText(copy.groupFailed);
        expect(isOn(kindSwitch(copy.comment, channel))).toBe(false);
      },
    );
  });

  describe('address', () => {
    const toAddress = copy.destination.replace(
      '{{email}}',
      'current@example.org',
    );

    it('stands with the e-mail switch of the topic, not with a single kind', async () => {
      setup(view());
      const sheet = await openKind(copy.reminder);
      expect(screen.getAllByText(toAddress)).toHaveLength(1);
      expect(
        sheet
          .querySelector('.notification-topic-channels')
          ?.textContent?.includes(toAddress),
      ).toBe(true);
    });

    it('is not on the page', async () => {
      setup(view());
      await topicRow(copy.sharedActivity);
      expect(screen.queryByText(/current@example\.org/)).toBeNull();
    });

    it('gives way to the reason while e-mail is not possible', async () => {
      const data = view(false);
      data.items[1].channels[2].enabled = true;
      data.items[1].channels[2].configurable = true;
      setup(data);
      await openTopic();
      expect(screen.queryByText(toAddress)).toBeNull();
      expect(screen.getByText(copy.transportUnavailable)).toBeTruthy();
    });

    it('a missing verified address keeps its hint and the way to the account', async () => {
      const data = view(false);
      data.capabilities[2].reason = 'EMAIL_VERIFIED_PRIMARY_MISSING';
      data.capabilities[2].destination = null;
      setup(data);
      expect(await screen.findByText(copy.noAddress)).toBeDefined();
      expect(
        screen
          .getByRole('link', { name: copy.changeAddress })
          .getAttribute('href'),
      ).toBe('/more/settings/account');
    });
  });

  describe('a requested topic', () => {
    const at = (topic: string, data = view(), unavailable = false) =>
      setup(
        data,
        undefined,
        undefined,
        unavailable,
        `/more/settings/notifications?topic=${topic}`,
      );

    it('leaves the address and opens its sheet once', async () => {
      at('sharedActivity');
      await screen.findByRole('dialog', { name: copy.sharedActivity });
      expect(screen.getByTestId('address').textContent).toBe(
        '/more/settings/notifications',
      );
    });

    it('without anything to set opens the page alone', async () => {
      at('recaps');
      await topicRow(copy.sharedActivity);
      // The router commits the clean address after the rows.
      await waitFor(() =>
        expect(screen.getByTestId('address').textContent).toBe(
          '/more/settings/notifications',
        ),
      );
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('that does not exist opens the page alone', async () => {
      at('unknown');
      await topicRow(copy.sharedActivity);
      await waitFor(() =>
        expect(screen.getByTestId('address').textContent).toBe(
          '/more/settings/notifications',
        ),
      );
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('is not kept for later when the choices cannot be read', async () => {
      const fixture = at('sharedActivity', view(), true);
      await waitFor(() =>
        expect(screen.getByTestId('address').textContent).toBe(
          '/more/settings/notifications',
        ),
      );
      fixture.getOwnNotificationPreferences.mockResolvedValue(view());
      fireEvent.click(screen.getByRole('button', { name: de.common.retry }));
      await topicRow(copy.sharedActivity);
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it('keeps push reachable when the choices cannot be read', async () => {
    const device = deviceController({
      state: 'error',
      error: 'PUSH_DEVICE_STATUS_UNAVAILABLE',
    });
    const { getOwnNotificationPreferences } = setup(
      view(),
      undefined,
      device,
      true,
    );
    await waitFor(() =>
      expect(getOwnNotificationPreferences).toHaveBeenCalledOnce(),
    );
    fireEvent.click(screen.getByRole('button', { name: copy.pushCheck }));
    expect(device.recheck).toHaveBeenCalledOnce();
    expect(device.enable).not.toHaveBeenCalled();
  });

  describe('quiet hours', () => {
    async function openQuiet() {
      fireEvent.click(await topicRow(copy.quietHoursTitle));
      return screen.findByRole('dialog', { name: copy.quietHoursTitle });
    }

    it('are saved as one draft and the row shows the confirmed window', async () => {
      const { updateOwnQuietHours } = setup(view());
      expect((await topicRow(copy.quietHoursTitle)).textContent).toContain(
        copy.off,
      );
      await openQuiet();
      const toggle = screen.getByRole('switch', {
        name: copy.quietHoursEnable,
      });
      fireEvent.click(toggle);
      expect(updateOwnQuietHours).not.toHaveBeenCalled();
      expect(screen.getByText(copy.quietHoursUnsaved)).toBeDefined();
      expect(
        (screen.getByLabelText(copy.quietHoursStart) as HTMLInputElement).value,
      ).toBe('22:00');
      fireEvent.click(
        screen.getByRole('button', { name: copy.quietHoursSave }),
      );
      await waitFor(() =>
        expect(updateOwnQuietHours).toHaveBeenCalledWith({
          quietHoursUpdate: { enabled: true, start: '22:00', end: '07:00' },
        }),
      );
      await screen.findByText(copy.quietHoursSaved);
      expect(isOn(toggle)).toBe(true);
      const active = copy.quietHoursActive
        .replace('{{start}}', '22:00')
        .replace('{{end}}', '07:00');
      expect(screen.getAllByText(active).length).toBeGreaterThan(0);
    });

    it('reject equal times and retain a failed draft', async () => {
      const { updateOwnQuietHours } = setup(view());
      updateOwnQuietHours.mockRejectedValueOnce(new Error('offline'));
      await openQuiet();
      fireEvent.click(
        screen.getByRole('switch', { name: copy.quietHoursEnable }),
      );
      const end = screen.getByLabelText(copy.quietHoursEnd) as HTMLInputElement;
      fireEvent.change(end, { target: { value: '22:00' } });
      expect(screen.getByText(copy.quietHoursInvalid)).toBeDefined();
      expect(
        screen
          .getByRole('button', { name: copy.quietHoursSave })
          .hasAttribute('disabled'),
      ).toBe(true);
      fireEvent.change(end, { target: { value: '06:30' } });
      fireEvent.click(
        screen.getByRole('button', { name: copy.quietHoursSave }),
      );
      await screen.findByText(copy.quietHoursFailed);
      expect(end.value).toBe('06:30');
      expect(screen.getByText(copy.quietHoursUnsaved)).toBeDefined();
    });

    it('ask before an unsaved draft is dropped', async () => {
      setup(view());
      const sheet = await openQuiet();
      const toggle = screen.getByRole('switch', {
        name: copy.quietHoursEnable,
      });
      fireEvent.click(toggle);
      fireEvent(sheet, new Event('cancel', { cancelable: true }));
      expect(await screen.findByRole('alertdialog')).toBeDefined();
      expect(isOn(toggle)).toBe(true);
    });
  });
});
