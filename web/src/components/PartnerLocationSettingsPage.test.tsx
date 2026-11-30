// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { PartnerLocationSettingsView } from '../api/generated/models/PartnerLocationSettingsView';
import { partnerLocationSettingsQueryKey } from '../client/partnerLocation';
import { ClientProblemError } from '../client/problemDetails';
import { PARTNER_LOCATION_MAP_ROUTE } from '../client/routes';
import { postSnackbar } from '../client/snackbar';
import de from '../i18n/locales/de';
import copy from '../i18n/locales/partnerLocation';
import { PartnerLocationSettingsPage } from './PartnerLocationSettingsPage';

const env = vi.hoisted(() => ({
  online: true,
  native: false,
  capabilities: ['presence.location'] as string[],
  /** What the server has. */
  settings: null as unknown as PartnerLocationSettingsView,
  /** Why this device cannot lead, as a native or browser error code. */
  leadError: null as string | null,
  permission: 'granted' as string,
  preciseAccess: 'unknown' as string,
  background: { permission: 'unsupported', enabled: false },
}));

const location = vi.hoisted(() => ({
  locationPermission: vi.fn(async () => env.permission),
  requestLocationPermission: vi.fn(async (_precision?: string) => 'granted'),
  devicePreciseAccess: vi.fn(async () => env.preciseAccess),
  publishOwnPositionIfDue: vi.fn(
    async (): Promise<PartnerLocationSettingsView | null> => null,
  ),
  backgroundLocationStatus: vi.fn(async () => env.background),
  requestBackgroundLocationPermission: vi.fn(async () => 'granted'),
  enableBackgroundSharing: vi.fn(async () => {}),
  disableBackgroundSharing: vi.fn(async () => {}),
  openLocationSettings: vi.fn(async () => true),
  usesNativeLocationSettings: vi.fn(() => env.native),
  syncBackgroundSharing: vi.fn(async () => 'unchanged'),
}));

const lead = vi.hoisted(() => {
  class ApproximateLocationError extends Error {
    constructor(readonly code: string) {
      super(code);
    }
  }
  return {
    ApproximateLocationError,
    leadWithThisDevice: vi.fn(
      async ({
        beforeWrite,
      }: {
        beforeWrite: () => Promise<boolean>;
        settings: PartnerLocationSettingsView;
      }): Promise<PartnerLocationSettingsView | null> => {
        if (env.leadError) throw new ApproximateLocationError(env.leadError);
        if (!(await beforeWrite())) return null;
        env.settings = {
          ...env.settings,
          generation: env.settings.generation + 1,
          lastPublishedAt: new Date(),
          positionSource: 'THIS_DEVICE',
          positionDeviceName: null,
        };
        return env.settings;
      },
    ),
  };
});

const api = vi.hoisted(() => ({
  getPartnerLocationSettings: vi.fn(async () => env.settings),
  updatePartnerLocationSettings: vi.fn(),
}));

vi.mock('../client/approximateLocation', () => ({ ...location, ...lead }));
vi.mock('../api/generated/apis/PartnerLocationApi', () => ({
  PartnerLocationApi: class {
    getPartnerLocationSettings = api.getPartnerLocationSettings;
    updatePartnerLocationSettings = api.updatePartnerLocationSettings;
  },
}));
vi.mock('../api/generated/apis/SpacesApi', () => ({
  SpacesApi: class {
    getSpaceApiV1SpacesSpaceIdGet = async () => ({
      id: 'space-1',
      partners: [
        { id: 'account-1', displayName: 'Lea Example' },
        { id: 'account-2', displayName: 'Alex Example' },
      ],
    });
  },
}));
vi.mock('../api/generated/apis/EntitlementsApi', () => ({
  EntitlementsApi: class {
    getSpaceEntitlementsApiV1SpacesSpaceIdEntitlementsGet = async () => ({
      spaceId: 'space-1',
      tier: env.capabilities.length ? 'PREMIUM' : 'FREE',
      status: 'ACTIVE',
      isInGracePeriod: false,
      capabilities: env.capabilities,
    });
  },
}));
vi.mock('../client/connectivity', () => ({
  isClientOnline: () => env.online,
}));
vi.mock('../client/snackbar', () => ({ postSnackbar: vi.fn() }));

const escapeRegExp = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const startsWith = (value: string) =>
  new RegExp(`^${escapeRegExp(forPartner(value))}`);
const forPartner = (value: string) => value.replaceAll('{{partner}}', 'Alex');
const text = (value: string) => screen.queryByText(forPartner(value));
const button = (value: string) =>
  screen.queryByRole('button', { name: startsWith(value) });
const HOUR = 60 * 60 * 1000;

type Update = {
  partnerLocationSettingsUpdate: {
    level: string;
    expectedGeneration?: number;
    indefinite?: boolean;
    expiresAt?: Date | null;
    precision?: string;
  };
};

function saved(request: Update): PartnerLocationSettingsView {
  const update = request.partnerLocationSettingsUpdate;
  env.settings = {
    ...env.settings,
    precision: (update.precision ??
      env.settings.precision) as PartnerLocationSettingsView['precision'],
    level: update.level as PartnerLocationSettingsView['level'],
    state: update.level === 'OFF' ? 'OFF' : 'ACTIVE',
    indefinite: Boolean(update.indefinite),
    expiresAt: update.expiresAt ?? null,
    generation: env.settings.generation + 1,
    lastPublishedAt: null,
  };
  return env.settings;
}

function view(
  overrides: Partial<PartnerLocationSettingsView> = {},
): PartnerLocationSettingsView {
  return {
    available: true,
    level: 'OFF',
    precision: 'APPROXIMATE',
    state: 'OFF',
    indefinite: false,
    expiresAt: null,
    generation: 0,
    lastPublishedAt: null,
    positionSource: 'THIS_DEVICE',
    positionDeviceName: null,
    ...overrides,
  };
}

/** An active, indefinite share with a current position. */
function active(
  overrides: Partial<PartnerLocationSettingsView> = {},
): PartnerLocationSettingsView {
  return view({
    level: 'DISTANCE',
    state: 'ACTIVE',
    indefinite: true,
    generation: 2,
    lastPublishedAt: new Date(),
    ...overrides,
  });
}

const account = { id: 'account-1' } as Parameters<
  typeof PartnerLocationSettingsPage
>[0]['account'];
let client: QueryClient;

function renderSettings() {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <PartnerLocationSettingsPage
          apiBaseUrl="https://api.example"
          accessToken="token"
          spaceId="space-1"
          account={account}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** The heading sentence, once the first answer arrived. */
async function sentence(value: string) {
  const found = await screen.findByText(forPartner(value));
  expect(found.closest('[data-own-sharing]')).toBeTruthy();
  // The person's name arrives with the Space.
  await waitFor(() =>
    expect(screen.getByText(forPartner(copy.ownDecision))).toBeTruthy(),
  );
  return found;
}

async function openRow(label: string) {
  fireEvent.click(
    await screen.findByRole('button', { name: startsWith(label) }),
  );
  return screen.findByRole('dialog');
}

function choose(sheet: HTMLElement, label: string) {
  fireEvent.click(
    within(sheet).getByRole('button', { name: startsWith(label) }),
  );
}

const updates = () =>
  api.updatePartnerLocationSettings.mock.calls.map(([request]) => {
    const { expectedGeneration: _, ...update } = (request as Update)
      .partnerLocationSettingsUpdate;
    return update;
  });
const expectedGenerations = () =>
  api.updatePartnerLocationSettings.mock.calls.map(
    ([request]) =>
      (request as Update).partnerLocationSettingsUpdate.expectedGeneration,
  );

beforeEach(() => {
  vi.clearAllMocks();
  location.locationPermission.mockImplementation(async () => env.permission);
  location.requestLocationPermission.mockImplementation(async () => 'granted');
  location.publishOwnPositionIfDue.mockImplementation(async () => null);
  api.getPartnerLocationSettings.mockImplementation(async () => env.settings);
  api.updatePartnerLocationSettings.mockImplementation(async (request) =>
    saved(request),
  );
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  env.online = true;
  env.native = false;
  env.capabilities = ['presence.location'];
  env.settings = view();
  env.permission = 'granted';
  env.preciseAccess = 'unknown';
  env.leadError = null;
  env.background = { permission: 'unsupported', enabled: false };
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

describe('the sentence on top', () => {
  it.each([
    ['DISTANCE', 'APPROXIMATE', copy.seesDistance],
    ['DISTANCE', 'PRECISE', copy.seesDistancePrecise],
    ['DISTANCE_AND_MAP', 'APPROXIMATE', copy.seesMap],
    ['DISTANCE_AND_MAP', 'PRECISE', copy.seesMapPrecise],
  ] as const)(
    'says what is visible: %s %s',
    async (level, precision, expected) => {
      env.settings = active({ level, precision });
      renderSettings();
      await sentence(expected);
      expect(text(copy.seesNow)).toBeTruthy();
      expect(text(copy.untilStop)).toBeTruthy();
      expect(button(copy.stop)).toBeTruthy();
      expect(text(copy.positionMissing)).toBeNull();
    },
  );

  it('says until when a limited share is visible', async () => {
    const expiresAt = new Date(Date.now() + HOUR);
    env.settings = active({ indefinite: false, expiresAt });
    renderSettings();
    await sentence(copy.seesDistance);
    const until = copy.untilEnd.split('{{end}}')[0];
    const day =
      expiresAt.getDate() === new Date().getDate()
        ? copy.endToday
        : copy.endTomorrow;
    const time = new Intl.DateTimeFormat('de', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(expiresAt);
    expect(
      screen.getAllByText(`${until}${day.replace('{{time}}', time)}`).length,
    ).toBeGreaterThan(0);
    expect(text(copy.untilStop)).toBeNull();
  });

  it('does not claim that anything is visible without a current position', async () => {
    env.settings = active({ lastPublishedAt: null });
    renderSettings();
    await sentence(copy.seesDistance);
    expect(text(copy.seesNow)).toBeNull();
    expect(text(copy.seesMissing)).toBeTruthy();
    expect(text(copy.positionMissing)).toBeTruthy();
    expect(button(copy.stop)).toBeTruthy();
  });

  it('treats a position older than 24 hours as missing', async () => {
    env.settings = active({
      lastPublishedAt: new Date(Date.now() - 24 * HOUR),
    });
    renderSettings();
    expect(await screen.findByText(forPartner(copy.seesMissing))).toBeTruthy();
    expect(text(copy.seesNow)).toBeNull();
  });

  it('says when this device may not read the position', async () => {
    env.permission = 'denied';
    env.settings = active();
    renderSettings();
    expect(await screen.findByText(copy.deviceBlocked)).toBeTruthy();
    expect(text(copy.seesNow)).toBeTruthy();
  });

  it('says only the owner that Android kept the grant approximate', async () => {
    env.native = true;
    env.preciseAccess = 'approximate-only';
    env.settings = active({
      level: 'DISTANCE_AND_MAP',
      precision: 'PRECISE',
    });
    renderSettings();
    await sentence(copy.seesMapDevice);
    expect(text(copy.seesMapPrecise)).toBeNull();
    expect(screen.getByText(copy.precisionApproximateOnly)).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', {
        name: copy.permissionChangeApp,
      }),
    );
    expect(location.openLocationSettings).toHaveBeenCalled();
  });

  it('says plainly that nothing is shared', async () => {
    renderSettings();
    await sentence(copy.nothingShared);
    expect(text(copy.onboardingIntro)).toBeTruthy();
    expect(button(copy.stop)).toBeNull();
    expect(button(copy.confirmShare)).toBeTruthy();
    expect(text(copy.sharingTitle)).toBeNull();
  });

  it.each([
    ['EXPIRED', copy.statusExpired, false],
    ['SUSPENDED', copy.statusSuspendedConfirm, true],
    ['PARTNER_CHANGED', copy.statusPartnerChanged, true],
  ] as const)(
    '%s: nothing is shared, sharing again is confirmed',
    async (state, body, stored) => {
      env.settings = active({ state, level: 'DISTANCE_AND_MAP' });
      renderSettings();
      await sentence(copy.nothingShared);
      expect(text(body)).toBeTruthy();
      expect(text(copy.seesNow)).toBeNull();
      expect(Boolean(button(copy.stop))).toBe(stored);
      fireEvent.click(
        screen.getByRole('button', {
          name:
            state === 'PARTNER_CHANGED' ? copy.confirmShare : copy.shareAgain,
        }),
      );
      expect(
        await screen.findByRole('dialog', { name: copy.confirmDistanceTitle }),
      ).toBeTruthy();
      expect(updates()).toEqual([]);
    },
  );

  it('an instance without the feature shows nothing to the partner', async () => {
    env.settings = active({ available: false });
    renderSettings();
    await sentence(copy.unavailable);
    expect(text(copy.unavailableBody)).toBeTruthy();
    expect(text(copy.seesNow)).toBeNull();
    expect(button(copy.stop)).toBeTruthy();
    expect(button(copy.confirmShare)).toBeNull();
  });

  it('nothing shared on an unavailable instance offers nothing', async () => {
    env.settings = view({ available: false });
    renderSettings();
    await sentence(copy.nothingShared);
    expect(text(copy.unavailable)).toBeTruthy();
    expect(button(copy.confirmShare)).toBeNull();
    expect(button(copy.stop)).toBeNull();
  });

  it('claims nothing while loading', () => {
    api.getPartnerLocationSettings.mockReturnValue(new Promise(() => {}));
    renderSettings();
    expect(screen.getByText(copy.loading)).toBeTruthy();
    expect(text(copy.nothingShared)).toBeNull();
    expect(text(copy.seesNow)).toBeNull();
  });

  it('claims nothing after a failed read and still stops', async () => {
    api.getPartnerLocationSettings.mockRejectedValue(
      new ClientProblemError('server', 500),
    );
    renderSettings();
    expect(await screen.findByText(copy.unknownTitle)).toBeTruthy();
    expect(text(copy.loadFailed)).toBeTruthy();
    expect(text(copy.nothingShared)).toBeNull();
    fireEvent.click(button(copy.stop) as HTMLElement);
    await waitFor(() => expect(updates()).toEqual([{ level: 'OFF' }]));
    expect(await screen.findByText(copy.nothingShared)).toBeTruthy();
  });

  it('marks the last answer once a later read failed', async () => {
    env.settings = active();
    renderSettings();
    await sentence(copy.seesDistance);
    api.getPartnerLocationSettings.mockRejectedValue(
      new ClientProblemError('server', 500),
    );
    await act(() =>
      client.refetchQueries({
        queryKey: partnerLocationSettingsQueryKey('account-1', 'space-1'),
      }),
    );
    expect(await screen.findByText(forPartner(copy.seesLast))).toBeTruthy();
    expect(text(copy.seesNow)).toBeNull();
    expect(text(copy.unverified)).toBeTruthy();
    expect(button(copy.stop)).toBeTruthy();
  });

  it.each([
    ['ACTIVE', copy.seesLast],
    ['OFF', copy.lastConfirmed],
  ] as const)(
    'offline, %s is only the last confirmed state and Stop stays',
    async (state, kicker) => {
      env.settings = active({ state });
      const { unmount } = renderSettings();
      await sentence(state === 'OFF' ? copy.nothingShared : copy.seesDistance);
      unmount();
      env.online = false;
      renderSettings();
      expect(await screen.findByText(forPartner(kicker))).toBeTruthy();
      expect(text(copy.seesNow)).toBeNull();
      expect(button(copy.stop)).toBeTruthy();
    },
  );

  it('asks the server when the time is over instead of deciding itself', async () => {
    env.settings = active({
      indefinite: false,
      expiresAt: new Date(Date.now() + 150),
    });
    renderSettings();
    await sentence(copy.seesDistance);
    expect(await screen.findByText(copy.endingTitle)).toBeTruthy();
    expect(text(copy.nothingShared)).toBeNull();
    expect(button(copy.stop)).toBeTruthy();
    env.settings = active({ state: 'EXPIRED', indefinite: false });
    await act(() => client.refetchQueries());
    expect(await screen.findByText(copy.statusExpired)).toBeTruthy();
  });
});

describe('Stop', () => {
  it('takes one tap and is only over once the server confirmed it', async () => {
    env.settings = active();
    let confirm: () => void = () => {};
    api.updatePartnerLocationSettings.mockImplementationOnce(
      (request) =>
        new Promise((resolve) => {
          confirm = () => resolve(saved(request));
        }),
    );
    renderSettings();
    await sentence(copy.seesDistance);
    fireEvent.click(button(copy.stop) as HTMLElement);
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(updates()).toEqual([{ level: 'OFF' }]));
    expect(text(copy.nothingShared)).toBeNull();
    expect(text(copy.seesNow)).toBeTruthy();
    act(() => confirm());
    expect(await screen.findByText(copy.nothingShared)).toBeTruthy();
    // No Undo: the notice has no action.
    expect(postSnackbar).toHaveBeenCalledWith('partnerLocation.stopped');
    expect(location.disableBackgroundSharing).toHaveBeenCalled();
    expect(button(copy.stop)).toBeNull();
    expect(document.activeElement).not.toBe(document.body);
  });

  it('stays pending while offline and is sent once connected', async () => {
    env.settings = active();
    renderSettings();
    await sentence(copy.seesDistance);
    env.online = false;
    api.updatePartnerLocationSettings.mockRejectedValueOnce(
      new ClientProblemError('offline'),
    );
    fireEvent.click(button(copy.stop) as HTMLElement);
    expect(await screen.findByText(copy.stoppingTitle)).toBeTruthy();
    expect(text(copy.stoppingBody)).toBeTruthy();
    expect(text(copy.nothingShared)).toBeNull();
    expect(text(copy.seesNow)).toBeNull();
    expect(button(copy.levelTitle)).toBeNull();
    env.online = true;
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(await screen.findByText(copy.nothingShared)).toBeTruthy();
    expect(updates()).toEqual([{ level: 'OFF' }, { level: 'OFF' }]);
  });

  it('hears the connection return before the effects of the pending state ran', async () => {
    env.settings = active();
    renderSettings();
    await sentence(copy.seesDistance);
    env.online = false;
    api.updatePartnerLocationSettings.mockRejectedValueOnce(
      new ClientProblemError('offline'),
    );
    // A mutation observer runs after the commit and before passive effects.
    let returned = 0;
    const observer = new MutationObserver(() => {
      if (returned || !text(copy.stoppingTitle)) return;
      returned += 1;
      env.online = true;
      window.dispatchEvent(new Event('online'));
    });
    observer.observe(document.body, { childList: true, subtree: true });
    fireEvent.click(button(copy.stop) as HTMLElement);
    expect(await screen.findByText(copy.nothingShared)).toBeTruthy();
    observer.disconnect();
    expect(returned).toBe(1);
    expect(updates()).toEqual([{ level: 'OFF' }, { level: 'OFF' }]);
  });

  it('hears the connection return while the failing request still runs', async () => {
    env.settings = active();
    renderSettings();
    await sentence(copy.seesDistance);
    env.online = false;
    let fail: () => void = () => {};
    api.updatePartnerLocationSettings.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          fail = () => reject(new ClientProblemError('offline'));
        }),
    );
    fireEvent.click(button(copy.stop) as HTMLElement);
    await waitFor(() => expect(updates()).toHaveLength(1));
    env.online = true;
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    fail();
    expect(await screen.findByText(copy.nothingShared)).toBeTruthy();
    expect(updates()).toEqual([{ level: 'OFF' }, { level: 'OFF' }]);
  });

  it('does not hammer a server that stays unreachable while the client says online', async () => {
    env.settings = active();
    renderSettings();
    await sentence(copy.seesDistance);
    api.updatePartnerLocationSettings.mockRejectedValue(
      new ClientProblemError('offline'),
    );
    fireEvent.click(button(copy.stop) as HTMLElement);
    expect(await screen.findByText(copy.stoppingTitle)).toBeTruthy();
    expect(updates()).toHaveLength(1);
    // One return of the connection is worth one attempt.
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(updates()).toHaveLength(2);
    expect(text(copy.stoppingTitle)).toBeTruthy();
    expect(text(copy.nothingShared)).toBeNull();
  });

  it('does not claim the end when the server refuses, and looks again', async () => {
    env.settings = active();
    renderSettings();
    await sentence(copy.seesDistance);
    const reads = api.getPartnerLocationSettings.mock.calls.length;
    api.updatePartnerLocationSettings.mockRejectedValueOnce(
      new ClientProblemError('server', 500),
    );
    fireEvent.click(button(copy.stop) as HTMLElement);
    expect(await screen.findByText(copy.stopFailed)).toBeTruthy();
    expect(text(copy.nothingShared)).toBeNull();
    expect(button(copy.stop)).toBeTruthy();
    await waitFor(() =>
      expect(api.getPartnerLocationSettings.mock.calls.length).toBeGreaterThan(
        reads,
      ),
    );
  });

  it('works without Pro for a suspended share', async () => {
    env.capabilities = [];
    env.settings = active({ available: false, state: 'SUSPENDED' });
    renderSettings();
    expect(await screen.findByText(copy.statusSuspended)).toBeTruthy();
    expect(button(copy.shareAgain)).toBeNull();
    fireEvent.click(button(copy.stop) as HTMLElement);
    await waitFor(() => expect(updates()).toEqual([{ level: 'OFF' }]));
  });

  it('is not held up by another change and has the last word', async () => {
    env.settings = active({ level: 'DISTANCE_AND_MAP' });
    let finish: () => void = () => {};
    api.updatePartnerLocationSettings.mockImplementationOnce(
      (request) =>
        new Promise((resolve) => {
          finish = () => resolve(saved(request));
        }),
    );
    renderSettings();
    choose(await openRow(copy.levelTitle), copy.levelDistance);
    await waitFor(() => expect(updates()).toHaveLength(1));
    const stop = button(copy.stop) as HTMLButtonElement;
    expect(stop.disabled).toBe(false);
    fireEvent.click(stop);
    await waitFor(() => expect(updates()).toHaveLength(2));
    // The slower narrowing reaches the server after the stop.
    act(() => finish());
    await waitFor(() => expect(updates()).toHaveLength(3));
    expect(updates()[2]).toEqual({ level: 'OFF' });
    expect(await screen.findByText(copy.nothingShared)).toBeTruthy();
    expect(env.settings.state).toBe('OFF');
  });

  it('is not undone on the screen by a slower measurement', async () => {
    env.settings = active({ precision: 'PRECISE' });
    const before = env.settings;
    let publish: (view: PartnerLocationSettingsView) => void = () => {};
    location.publishOwnPositionIfDue.mockReturnValueOnce(
      new Promise((resolve) => {
        publish = resolve;
      }),
    );
    renderSettings();
    choose(await openRow(copy.precisionTitle), copy.precisionApproximate);
    await waitFor(() =>
      expect(location.publishOwnPositionIfDue).toHaveBeenCalled(),
    );
    fireEvent.click(button(copy.stop) as HTMLElement);
    expect(await screen.findByText(copy.nothingShared)).toBeTruthy();
    await act(async () => publish({ ...before, generation: 3 }));
    expect(text(copy.nothingShared)).toBeTruthy();
    expect(location.syncBackgroundSharing).not.toHaveBeenCalled();
  });
});

describe('starting', () => {
  it('starts with the distance only, confirmed with a duration, then asks the OS', async () => {
    env.settings = view({ level: 'OFF' });
    renderSettings();
    fireEvent.click(
      await screen.findByRole('button', { name: copy.confirmShare }),
    );
    const sheet = await screen.findByRole('dialog', {
      name: copy.confirmDistanceTitle,
    });
    expect(
      within(sheet).getByText(forPartner(copy.confirmDistanceBody)),
    ).toBeTruthy();
    expect(location.requestLocationPermission).not.toHaveBeenCalled();
    expect(
      within(sheet).getByRole('radio', { name: copy.durationEvening }),
    ).toHaveProperty('checked', true);
    choose(sheet, copy.confirmShare);
    await waitFor(() => expect(updates()).toHaveLength(1));
    expect(
      location.requestLocationPermission.mock.invocationCallOrder[0],
    ).toBeLessThan(
      api.updatePartnerLocationSettings.mock.invocationCallOrder[0],
    );
    expect(updates()[0]).toMatchObject({
      level: 'DISTANCE',
      indefinite: false,
      precision: 'APPROXIMATE',
    });
    expect(updates()[0].expiresAt).toBeInstanceOf(Date);
    await waitFor(() =>
      expect(postSnackbar).toHaveBeenCalledWith('partnerLocation.shared'),
    );
    expect(location.publishOwnPositionIfDue).toHaveBeenCalled();
  });

  it('names the finer distance when the stored choice is precise', async () => {
    env.settings = view({ precision: 'PRECISE' });
    renderSettings();
    fireEvent.click(
      await screen.findByRole('button', { name: copy.confirmShare }),
    );
    expect(
      await screen.findByText(forPartner(copy.confirmDistanceBodyPrecise)),
    ).toBeTruthy();
  });

  it('stores nothing when the location permission is refused', async () => {
    location.requestLocationPermission.mockResolvedValueOnce('denied');
    renderSettings();
    fireEvent.click(
      await screen.findByRole('button', { name: copy.confirmShare }),
    );
    const sheet = await screen.findByRole('dialog');
    choose(sheet, copy.confirmShare);
    expect(await within(sheet).findByRole('alert')).toHaveProperty(
      'textContent',
      copy.permissionNeeded,
    );
    expect(updates()).toEqual([]);
  });

  it('can be given up while the OS is still asked: nothing is written', async () => {
    let answer: (value: string) => void = () => {};
    location.requestLocationPermission.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    renderSettings();
    fireEvent.click(
      await screen.findByRole('button', { name: copy.confirmShare }),
    );
    const sheet = await screen.findByRole('dialog');
    choose(sheet, copy.confirmShare);
    await waitFor(() =>
      expect(location.requestLocationPermission).toHaveBeenCalled(),
    );
    fireEvent.click(within(sheet).getByRole('button', { name: /Abbrechen/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await act(async () => answer('granted'));
    expect(updates()).toEqual([]);
  });

  it('frees the page as soon as the share is stored: measuring can take time', async () => {
    location.publishOwnPositionIfDue.mockReturnValueOnce(new Promise(() => {}));
    renderSettings();
    fireEvent.click(
      await screen.findByRole('button', { name: copy.confirmShare }),
    );
    choose(await screen.findByRole('dialog'), copy.confirmShare);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(text(copy.seesNow)).toBeNull();
    expect(text(copy.positionMissing)).toBeTruthy();
    expect((button(copy.stop) as HTMLButtonElement).disabled).toBe(false);
  });

  it('says so when no position could be measured', async () => {
    location.publishOwnPositionIfDue.mockRejectedValueOnce(new Error('x'));
    renderSettings();
    fireEvent.click(
      await screen.findByRole('button', { name: copy.confirmShare }),
    );
    choose(await screen.findByRole('dialog'), copy.confirmShare);
    expect(await screen.findByText(copy.locationUnavailable)).toBeTruthy();
  });
});

describe('what is seen', () => {
  it('has no "off" and tells the area of the chosen precision', async () => {
    env.settings = active({ precision: 'PRECISE' });
    renderSettings();
    const sheet = await openRow(copy.levelTitle);
    expect(
      within(sheet)
        .getAllByRole('button')
        .filter((entry) => entry.hasAttribute('aria-pressed')),
    ).toHaveLength(2);
    expect(within(sheet).getByText(copy.levelMapHintPrecise)).toBeTruthy();
    expect(within(sheet).queryByText(copy.levelMapHint)).toBeNull();
  });

  it('tells the approximate area for an approximate choice', async () => {
    env.settings = active();
    renderSettings();
    const sheet = await openRow(copy.levelTitle);
    expect(within(sheet).getByText(copy.levelMapHint)).toBeTruthy();
  });

  it('confirms the map before the OS is asked or anything is written', async () => {
    env.settings = active();
    renderSettings();
    choose(await openRow(copy.levelTitle), copy.levelMap);
    const confirm = await screen.findByRole('dialog', {
      name: copy.confirmMapTitle,
    });
    expect(location.requestLocationPermission).not.toHaveBeenCalled();
    expect(updates()).toEqual([]);
    choose(confirm, copy.confirmShareMap);
    await waitFor(() =>
      expect(updates()[0]).toMatchObject({ level: 'DISTANCE_AND_MAP' }),
    );
  });

  it('a refused permission says that nothing changed, not that nothing is shared', async () => {
    env.settings = active();
    location.requestLocationPermission.mockResolvedValueOnce('denied');
    renderSettings();
    choose(await openRow(copy.levelTitle), copy.levelMap);
    const confirm = await screen.findByRole('dialog', {
      name: copy.confirmMapTitle,
    });
    choose(confirm, copy.confirmShareMap);
    expect(await within(confirm).findByRole('alert')).toHaveProperty(
      'textContent',
      copy.permissionUnchanged,
    );
    expect(updates()).toEqual([]);
  });

  it('narrows at once and keeps the existing end', async () => {
    const expiresAt = new Date(Date.now() + HOUR);
    env.settings = active({
      level: 'DISTANCE_AND_MAP',
      indefinite: false,
      expiresAt,
    });
    renderSettings();
    choose(await openRow(copy.levelTitle), copy.levelDistance);
    await waitFor(() =>
      expect(updates()).toEqual([
        { level: 'DISTANCE', indefinite: false, expiresAt },
      ]),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(location.requestLocationPermission).not.toHaveBeenCalled();
  });
});

describe('how precise', () => {
  it.each([
    ['DISTANCE', copy.confirmPrecisionBody],
    ['DISTANCE_AND_MAP', copy.confirmPrecisionBodyMap],
  ] as const)(
    'confirms a more precise share first (%s)',
    async (level, body) => {
      env.settings = active({ level });
      renderSettings();
      choose(await openRow(copy.precisionTitle), copy.precisionPrecise);
      const confirm = await screen.findByRole('dialog', {
        name: copy.confirmPrecisionTitle,
      });
      expect(within(confirm).getByText(forPartner(body))).toBeTruthy();
      expect(location.requestLocationPermission).not.toHaveBeenCalled();
      expect(updates()).toEqual([]);
      choose(confirm, copy.confirmPrecision);
      await waitFor(() =>
        expect(updates()).toEqual([
          { level, indefinite: true, expiresAt: null, precision: 'PRECISE' },
        ]),
      );
      expect(location.requestLocationPermission).toHaveBeenCalledWith(
        'PRECISE',
      );
      expect(
        location.requestLocationPermission.mock.invocationCallOrder[0],
      ).toBeLessThan(
        api.updatePartnerLocationSettings.mock.invocationCallOrder[0],
      );
      await waitFor(() =>
        expect(location.syncBackgroundSharing).toHaveBeenCalled(),
      );
      expect(location.publishOwnPositionIfDue).toHaveBeenCalled();
    },
  );

  it('does nothing when the confirmation is declined', async () => {
    env.settings = active();
    renderSettings();
    choose(await openRow(copy.precisionTitle), copy.precisionPrecise);
    const confirm = await screen.findByRole('dialog', {
      name: copy.confirmPrecisionTitle,
    });
    fireEvent.click(within(confirm).getByRole('button', { name: /Abbrechen/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(location.requestLocationPermission).not.toHaveBeenCalled();
    expect(updates()).toEqual([]);
    await sentence(copy.seesDistance);
  });

  it('stores nothing when the precise permission is refused', async () => {
    env.settings = active();
    location.requestLocationPermission.mockResolvedValueOnce('denied');
    renderSettings();
    choose(await openRow(copy.precisionTitle), copy.precisionPrecise);
    const confirm = await screen.findByRole('dialog', {
      name: copy.confirmPrecisionTitle,
    });
    choose(confirm, copy.confirmPrecision);
    expect(await within(confirm).findByRole('alert')).toHaveProperty(
      'textContent',
      copy.permissionUnchanged,
    );
    expect(updates()).toEqual([]);
  });

  it('lowers at once, without a question and without the OS', async () => {
    env.settings = active({ precision: 'PRECISE' });
    renderSettings();
    choose(await openRow(copy.precisionTitle), copy.precisionApproximate);
    await waitFor(() =>
      expect(updates()).toEqual([
        {
          level: 'DISTANCE',
          indefinite: true,
          expiresAt: null,
          precision: 'APPROXIMATE',
        },
      ]),
    );
    expect(location.requestLocationPermission).not.toHaveBeenCalled();
  });

  it('can be chosen before anything is shared, without asking the OS', async () => {
    renderSettings();
    expect(await screen.findByText(copy.whenSharingTitle)).toBeTruthy();
    choose(await openRow(copy.precisionTitle), copy.precisionPrecise);
    await waitFor(() =>
      expect(updates()).toEqual([{ level: 'OFF', precision: 'PRECISE' }]),
    );
    expect(location.requestLocationPermission).not.toHaveBeenCalled();
    expect(postSnackbar).toHaveBeenCalledWith('partnerLocation.precisionSaved');
    expect(text(copy.nothingShared)).toBeTruthy();
  });

  it.each(['EXPIRED', 'SUSPENDED', 'PARTNER_CHANGED'] as const)(
    'a stored share (%s) also asks and says that it ends',
    async (state) => {
      env.settings = active({ state });
      renderSettings();
      const sheet = await openRow(copy.precisionTitle);
      expect(within(sheet).getByText(copy.precisionEndsStored)).toBeTruthy();
      choose(sheet, copy.precisionPrecise);
      expect(
        await screen.findByRole('dialog', { name: copy.confirmPrecisionTitle }),
      ).toBeTruthy();
      expect(updates()).toEqual([]);
    },
  );

  it('lowering stays reachable without Pro', async () => {
    env.capabilities = [];
    env.settings = view({ available: false, precision: 'PRECISE' });
    renderSettings();
    choose(await openRow(copy.precisionTitle), copy.precisionApproximate);
    await waitFor(() =>
      expect(updates()).toEqual([{ level: 'OFF', precision: 'APPROXIMATE' }]),
    );
  });

  it('is not offered without Pro otherwise', async () => {
    env.capabilities = [];
    env.settings = view({ available: false });
    renderSettings();
    expect(await screen.findByText(copy.proTitle)).toBeTruthy();
    expect(button(copy.precisionTitle)).toBeNull();
  });
});

describe('how long', () => {
  it('changes only after saving and only the duration', async () => {
    env.settings = active();
    renderSettings();
    const sheet = await openRow(copy.durationLegend);
    expect(
      within(sheet).getByRole('radio', { name: copy.durationIndefinite }),
    ).toHaveProperty('checked', true);
    fireEvent.click(
      within(sheet).getByRole('radio', { name: copy.durationHour }),
    );
    expect(updates()).toEqual([]);
    choose(sheet, copy.durationSave);
    await waitFor(() =>
      expect(updates()[0]).toMatchObject({
        level: 'DISTANCE',
        indefinite: false,
      }),
    );
    expect(updates()[0].precision).toBeUndefined();
    expect(location.requestLocationPermission).not.toHaveBeenCalled();
  });
});

describe('two devices', () => {
  const newer = () => {
    // Meanwhile stopped on the other device.
    env.settings = { ...env.settings, level: 'OFF', state: 'OFF' };
    env.settings.generation += 1;
  };

  it('narrowing a share that was stopped elsewhere does not revive it', async () => {
    env.settings = active({ level: 'DISTANCE_AND_MAP' });
    renderSettings();
    const sheet = await openRow(copy.levelTitle);
    newer();
    choose(sheet, copy.levelDistance);
    expect(await screen.findByText(copy.changedElsewhere)).toBeTruthy();
    expect(text(copy.nothingShared)).toBeTruthy();
    expect(updates()).toEqual([]);
  });

  it('lowering the precision does not revive it either', async () => {
    env.settings = active({ precision: 'PRECISE' });
    renderSettings();
    const sheet = await openRow(copy.precisionTitle);
    newer();
    choose(sheet, copy.precisionApproximate);
    expect(await screen.findByText(copy.changedElsewhere)).toBeTruthy();
    expect(updates()).toEqual([]);
  });

  it.each([
    ['level', copy.levelTitle, copy.levelMap, copy.confirmShareMap],
    [
      'precision',
      copy.precisionTitle,
      copy.precisionPrecise,
      copy.confirmPrecision,
    ],
  ])(
    'a confirmed higher %s is not written over a newer choice',
    async (_n, row, option, confirm) => {
      env.settings = active();
      renderSettings();
      choose(await openRow(row), option);
      await screen.findByRole('dialog');
      newer();
      choose(screen.getByRole('dialog'), confirm);
      expect(await screen.findByText(copy.changedElsewhere)).toBeTruthy();
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(updates()).toEqual([]);
    },
  );

  it('a new duration does not revive it', async () => {
    env.settings = active();
    renderSettings();
    const sheet = await openRow(copy.durationLegend);
    newer();
    choose(sheet, copy.durationSave);
    expect(await screen.findByText(copy.changedElsewhere)).toBeTruthy();
    expect(updates()).toEqual([]);
  });

  it('what was confirmed is compared, even if the page already knows better', async () => {
    env.settings = active();
    renderSettings();
    choose(await openRow(copy.levelTitle), copy.levelMap);
    const confirm = await screen.findByRole('dialog');
    env.settings = { ...env.settings, precision: 'PRECISE', generation: 9 };
    await act(() => client.refetchQueries());
    expect(
      within(confirm).getByText(forPartner(copy.confirmMapBody)),
    ).toBeTruthy();
    choose(confirm, copy.confirmShareMap);
    expect(await screen.findByText(copy.changedElsewhere)).toBeTruthy();
    expect(updates()).toEqual([]);
  });

  it('writes nothing when the current state cannot be read', async () => {
    env.settings = active({ level: 'DISTANCE_AND_MAP' });
    renderSettings();
    const sheet = await openRow(copy.levelTitle);
    api.getPartnerLocationSettings.mockRejectedValue(
      new ClientProblemError('offline'),
    );
    choose(sheet, copy.levelDistance);
    expect(await screen.findByText(copy.writeFailed)).toBeTruthy();
    expect(updates()).toEqual([]);
  });
});

describe('this device, Pro and the map', () => {
  it('explains Pro calmly without choices or partner sharing hints', async () => {
    env.capabilities = [];
    env.settings = view({ available: false });
    renderSettings();
    expect(await screen.findByText(copy.proTitle)).toBeTruthy();
    expect(text(copy.proBody)).toBeTruthy();
    expect(button(copy.stop)).toBeNull();
    expect(button(copy.confirmShare)).toBeNull();
    expect(text(copy.nothingShared)).toBeTruthy();
    expect(
      screen.queryByRole('link', { name: startsWith(copy.distanceOpenMap) }),
    ).toBeNull();
  });

  it('links to the map once sharing can be chosen', async () => {
    renderSettings();
    const link = await screen.findByRole('link', {
      name: startsWith(copy.distanceOpenMap),
    });
    expect(link.getAttribute('href')).toBe(PARTNER_LOCATION_MAP_ROUTE);
  });

  it('browser: no background switch, the permission is changed in the browser', async () => {
    env.settings = active();
    renderSettings();
    expect(await screen.findByText(copy.deviceTitleBrowser)).toBeTruthy();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(text(copy.permissionChangeBrowser)).toBeTruthy();
    expect(text(copy.permissionChangeApp)).toBeNull();
  });

  it('a permission that was not asked yet can be allowed while sharing', async () => {
    env.permission = 'prompt';
    env.settings = active({ lastPublishedAt: null });
    renderSettings();
    const allow = await screen.findByRole('button', {
      name: copy.permissionAllow,
    });
    env.permission = 'granted';
    fireEvent.click(allow);
    await waitFor(() =>
      expect(location.requestLocationPermission).toHaveBeenCalledWith(
        'APPROXIMATE',
      ),
    );
    await waitFor(() =>
      expect(location.publishOwnPositionIfDue).toHaveBeenCalled(),
    );
  });

  it('keeps an enabled background update stoppable without Pro', async () => {
    env.capabilities = [];
    env.native = true;
    env.background = { permission: 'granted', enabled: true };
    env.settings = view({ available: false });
    renderSettings();
    const toggle = await screen.findByRole('switch', {
      name: copy.backgroundLabel,
    });
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(location.disableBackgroundSharing).toHaveBeenCalled(),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows the prominent disclosure before the Android background step', async () => {
    env.native = true;
    env.background = { permission: 'prompt', enabled: false };
    env.settings = active();
    renderSettings();
    const toggle = await screen.findByRole('switch', {
      name: copy.backgroundLabel,
    });
    expect(text(copy.deviceTitleApp)).toBeTruthy();
    expect(text(copy.permissionChangeBrowser)).toBeNull();

    fireEvent.click(toggle);
    let sheet = await screen.findByRole('dialog', {
      name: copy.disclosureTitle,
    });
    expect(
      within(sheet).getByText(forPartner(copy.disclosureBody)),
    ).toBeTruthy();
    expect(
      within(sheet).getByText(forPartner(copy.disclosurePurpose)),
    ).toBeTruthy();
    choose(sheet, copy.disclosureForegroundOnly);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(location.requestBackgroundLocationPermission).not.toHaveBeenCalled();

    fireEvent.click(toggle);
    sheet = await screen.findByRole('dialog', { name: copy.disclosureTitle });
    choose(sheet, copy.disclosureContinue);
    await waitFor(() =>
      expect(location.enableBackgroundSharing).toHaveBeenCalledWith(
        expect.objectContaining({
          spaceId: 'space-1',
          instance: 'https://api.example',
        }),
      ),
    );
    expect(
      location.requestBackgroundLocationPermission.mock.invocationCallOrder[0],
    ).toBeLessThan(
      location.enableBackgroundSharing.mock.invocationCallOrder[0],
    );
  });
});

describe('one leading device', () => {
  const elsewhere = (overrides: Partial<PartnerLocationSettingsView> = {}) =>
    active({
      positionSource: 'OTHER_DEVICE',
      positionDeviceName: 'eimir. Android',
      ...overrides,
    });
  const source = () => document.querySelector('[data-position-source]');
  const use = () => button(copy.sourceUse);
  const dialog = () => within(screen.getByRole('dialog'));

  it('names this device while it leads', async () => {
    env.settings = active();
    renderSettings();
    expect(await screen.findByText(copy.sourceThis)).toBeTruthy();
    expect(source()).toBeNull();
    expect(use()).toBeNull();
  });

  it('only displays another device, without asking this one for anything', async () => {
    env.settings = elsewhere();
    env.permission = 'prompt';
    renderSettings();
    expect(await screen.findByText('eimir. Android')).toBeTruthy();
    expect(text(copy.deviceBlocked)).toBeNull();
    expect(text(copy.permissionPrompt)).toBeNull();
    expect(button(copy.permissionAllow)).toBeNull();
    expect(location.requestLocationPermission).not.toHaveBeenCalled();
    expect(lead.leadWithThisDevice).not.toHaveBeenCalled();
  });

  it('says when the other device has not reported for a while', async () => {
    env.settings = elsewhere({
      lastPublishedAt: new Date(Date.now() - 3 * HOUR),
    });
    const { unmount } = renderSettings();
    const old = copy.sourceOld.split('{{time}}')[0];
    expect(await screen.findByText(startsWith(old))).toBeTruthy();
    unmount();
    env.settings = elsewhere({ lastPublishedAt: null });
    renderSettings();
    expect(await screen.findByText(copy.sourceMissing)).toBeTruthy();
  });

  it('changes the consent only, without a permission or a measurement', async () => {
    env.settings = elsewhere({ level: 'DISTANCE' });
    renderSettings();
    await screen.findByText('eimir. Android');
    await openRow(copy.precisionTitle);
    fireEvent.click(
      dialog().getByRole('button', { name: startsWith(copy.precisionPrecise) }),
    );
    fireEvent.click(
      await dialog().findByRole('button', { name: copy.confirmPrecision }),
    );
    await waitFor(() =>
      expect(api.updatePartnerLocationSettings).toHaveBeenCalledTimes(1),
    );
    expect(location.requestLocationPermission).not.toHaveBeenCalled();
  });

  it('starts again for the leading device without asking this one', async () => {
    env.settings = view({
      positionSource: 'OTHER_DEVICE',
      positionDeviceName: 'eimir. Android',
    });
    renderSettings();
    fireEvent.click(
      await screen.findByRole('button', { name: copy.confirmShare }),
    );
    fireEvent.click(dialog().getByRole('button', { name: copy.confirmShare }));
    await waitFor(() =>
      expect(api.updatePartnerLocationSettings).toHaveBeenCalledTimes(1),
    );
    expect(location.requestLocationPermission).not.toHaveBeenCalled();
    expect(location.publishOwnPositionIfDue).not.toHaveBeenCalled();
  });

  it('takes over only after the confirmation', async () => {
    env.settings = elsewhere();
    renderSettings();
    fireEvent.click(
      await screen.findByRole('button', { name: copy.sourceUse }),
    );
    expect(lead.leadWithThisDevice).not.toHaveBeenCalled();
    fireEvent.click(dialog().getByRole('button', { name: copy.sourceUse }));
    expect(await screen.findByText(copy.sourceThis)).toBeTruthy();
    expect(lead.leadWithThisDevice.mock.calls[0][0].settings.generation).toBe(
      2,
    );
    expect(postSnackbar).toHaveBeenCalledWith('partnerLocation.sourceTaken');
  });

  it.each([
    ['PERMISSION_DENIED', copy.sourceDenied],
    ['TIMEOUT', copy.sourceUnmeasured],
  ])('leaves the old lead after %s', async (code, message) => {
    env.settings = elsewhere();
    env.leadError = code;
    renderSettings();
    fireEvent.click(
      await screen.findByRole('button', { name: copy.sourceUse }),
    );
    fireEvent.click(dialog().getByRole('button', { name: copy.sourceUse }));
    expect(await screen.findByText(message)).toBeTruthy();
    expect(env.settings.positionSource).toBe('OTHER_DEVICE');
  });

  it('writes nothing when the sharing changed meanwhile', async () => {
    env.settings = elsewhere();
    renderSettings();
    fireEvent.click(
      await screen.findByRole('button', { name: copy.sourceUse }),
    );
    env.settings = elsewhere({ generation: 9 });
    fireEvent.click(dialog().getByRole('button', { name: copy.sourceUse }));
    expect(await screen.findByText(copy.changedElsewhere)).toBeTruthy();
    expect(env.settings.positionSource).toBe('OTHER_DEVICE');
  });

  it('says that no device leads and offers this one', async () => {
    env.settings = elsewhere({
      positionSource: 'NONE',
      positionDeviceName: null,
      lastPublishedAt: null,
    });
    renderSettings();
    expect(await screen.findByText(copy.sourceNone)).toBeTruthy();
    expect(screen.getByText(copy.sourceNoneHint)).toBeTruthy();
    expect(use()).not.toBeNull();
  });

  it('writes over the shown decision only, and a Stop always', async () => {
    env.settings = elsewhere({ level: 'DISTANCE_AND_MAP' });
    renderSettings();
    await screen.findByText('eimir. Android');
    choose(await openRow(copy.levelTitle), copy.levelDistance);
    await waitFor(() => expect(expectedGenerations()).toEqual([2]));
    fireEvent.click(screen.getByRole('button', { name: copy.stop }));
    await waitFor(() => expect(expectedGenerations()).toEqual([2, undefined]));
  });

  it('does not ask this device when another one took over meanwhile', async () => {
    env.settings = active({ precision: 'APPROXIMATE' });
    renderSettings();
    await screen.findByText(copy.sourceThis);
    choose(await openRow(copy.precisionTitle), copy.precisionPrecise);
    // The generation may be the same: a lead can also end on its own.
    env.settings = elsewhere();
    fireEvent.click(
      await dialog().findByRole('button', { name: copy.confirmPrecision }),
    );
    expect(await screen.findByText(copy.changedElsewhere)).toBeTruthy();
    expect(location.requestLocationPermission).not.toHaveBeenCalled();
    expect(updates()).toEqual([]);
  });

  it('cannot be closed once the request is on its way', async () => {
    env.settings = elsewhere();
    let answer: (value: PartnerLocationSettingsView) => void = () => {};
    lead.leadWithThisDevice.mockImplementationOnce(async ({ beforeWrite }) => {
      await beforeWrite();
      return new Promise((resolve) => {
        answer = resolve;
      });
    });
    renderSettings();
    fireEvent.click(
      await screen.findByRole('button', { name: copy.sourceUse }),
    );
    fireEvent.click(dialog().getByRole('button', { name: copy.sourceUse }));
    const cancel = () =>
      dialog().getByRole('button', { name: de.common.cancel });
    await waitFor(() =>
      expect((cancel() as HTMLButtonElement).disabled).toBe(true),
    );
    await act(async () => answer(active({ generation: 3 })));
    expect(await screen.findByText(copy.sourceThis)).toBeTruthy();
  });

  it('does not take over after the page was left', async () => {
    env.settings = elsewhere();
    let measured: () => void = () => {};
    let written: boolean | undefined;
    lead.leadWithThisDevice.mockImplementationOnce(async ({ beforeWrite }) => {
      await new Promise<void>((resolve) => {
        measured = resolve;
      });
      written = await beforeWrite();
      return null;
    });
    const { unmount } = renderSettings();
    fireEvent.click(
      await screen.findByRole('button', { name: copy.sourceUse }),
    );
    fireEvent.click(dialog().getByRole('button', { name: copy.sourceUse }));
    unmount();
    await act(async () => measured());
    expect(written).toBe(false);
  });

  it('stops from a device that only displays', async () => {
    env.settings = elsewhere();
    renderSettings();
    fireEvent.click(await screen.findByRole('button', { name: copy.stop }));
    await waitFor(() => expect(env.settings.state).toBe('OFF'));
  });
});
