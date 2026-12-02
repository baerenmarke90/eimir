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
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import type { PartnerLocationSettingsView } from '../api/generated/models/PartnerLocationSettingsView';
import { resetPartnerLocationOnboardingMemory } from '../client/partnerLocation';
import { postSnackbar } from '../client/snackbar';
import copy from '../i18n/locales/partnerLocation';
import { PartnerLocationOnboarding } from './PartnerLocationOnboarding';
import { PartnerLocationSync } from './PartnerLocationSync';

const env = vi.hoisted(() => ({
  online: true,
  native: false,
  capabilities: ['presence.location'] as string[],
  settings: null as unknown as PartnerLocationSettingsView,
  permission: 'prompt' as string,
  preciseAccess: 'unknown' as string,
  background: { permission: 'unsupported', enabled: false },
}));

const location = vi.hoisted(() => ({
  locationPermission: vi.fn(async () => env.permission),
  requestLocationPermission: vi.fn(async (_precision?: string) => 'granted'),
  devicePreciseAccess: vi.fn(async () => env.preciseAccess),
  publishOwnPositionIfDue: vi.fn(async () => null),
  backgroundLocationStatus: vi.fn(async () => env.background),
  requestBackgroundLocationPermission: vi.fn(async () => 'granted'),
  enableBackgroundSharing: vi.fn(async () => {}),
  disableBackgroundSharing: vi.fn(async () => {}),
  openLocationSettings: vi.fn(async () => true),
  usesNativeLocationSettings: vi.fn(() => env.native),
  syncBackgroundSharing: vi.fn(async () => 'unchanged'),
  clearPublicationMemory: vi.fn(),
}));

const api = vi.hoisted(() => ({
  getPartnerLocationSettings: vi.fn(async () => env.settings),
  updatePartnerLocationSettings: vi.fn(
    async (request: {
      partnerLocationSettingsUpdate: {
        level: string;
        indefinite?: boolean;
        expiresAt?: Date | null;
        precision?: string;
      };
    }) => {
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
      };
      return env.settings;
    },
  ),
}));

vi.mock('../client/approximateLocation', () => location);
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
vi.mock('../client/useDocumentLeaveGuard', () => ({
  useDocumentLeaveBlocked: () => false,
}));
vi.mock('../client/snackbar', () => ({ postSnackbar: vi.fn() }));

const forPartner = (value: string) => value.replaceAll('{{partner}}', 'Alex');

const owner = {
  apiBaseUrl: 'https://api.example',
  accessToken: 'token',
  spaceId: 'space-1',
};
let storage: Map<string, string>;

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
    positionSource: 'THIS_DEVICE' as const,
    positionDeviceName: null,
    ...overrides,
  };
}

function wrap(children: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  env.online = true;
  env.native = false;
  env.capabilities = ['presence.location'];
  env.settings = view();
  env.permission = 'prompt';
  env.preciseAccess = 'unknown';
  env.background = { permission: 'unsupported', enabled: false };
  storage = new Map();
  resetPartnerLocationOnboardingMemory();
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    },
  });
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

function renderOnboarding(ready = true) {
  return render(
    wrap(
      <PartnerLocationOnboarding
        {...owner}
        accountId="account-1"
        ready={ready}
      />,
    ),
  );
}

describe('precise sharing choice', () => {
  it('is part of the start sheet and asks for the precise grant only then', async () => {
    renderOnboarding();
    const sheet = await screen.findByRole('dialog', {
      name: copy.onboardingTitle,
    });
    expect(
      within(sheet).getByRole('radio', { name: copy.precisionApproximate }),
    ).toHaveProperty('checked', true);
    expect(within(sheet).getByText(copy.onboardingCoarse)).toBeTruthy();
    fireEvent.click(
      within(sheet).getByRole('radio', { name: copy.precisionPrecise }),
    );
    expect(within(sheet).getByText(copy.onboardingPrecise)).toBeTruthy();
    expect(location.requestLocationPermission).not.toHaveBeenCalled();
    fireEvent.click(
      within(sheet).getByRole('button', { name: copy.onboardingShare }),
    );
    await waitFor(() =>
      expect(api.updatePartnerLocationSettings).toHaveBeenCalled(),
    );
    expect(location.requestLocationPermission).toHaveBeenCalledWith('PRECISE');
    expect(
      api.updatePartnerLocationSettings.mock.calls[0][0]
        .partnerLocationSettingsUpdate.precision,
    ).toBe('PRECISE');
    expect(postSnackbar).toHaveBeenCalledWith('partnerLocation.shared');
  });

  it('says so when Android only granted the approximate location', async () => {
    env.preciseAccess = 'approximate-only';
    renderOnboarding();
    const sheet = await screen.findByRole('dialog', {
      name: copy.onboardingTitle,
    });
    fireEvent.click(
      within(sheet).getByRole('radio', { name: copy.precisionPrecise }),
    );
    fireEvent.click(
      within(sheet).getByRole('button', { name: copy.onboardingShare }),
    );
    await waitFor(() =>
      expect(postSnackbar).toHaveBeenCalledWith(
        'partnerLocation.precisionApproximateOnlyShort',
      ),
    );
  });
});

describe('PartnerLocationOnboarding', () => {
  it('waits for the push prompt before reading anything', async () => {
    renderOnboarding(false);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(api.getPartnerLocationSettings).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('never appears without the Pro capability', async () => {
    env.capabilities = [];
    renderOnboarding();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(api.getPartnerLocationSettings).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('remembers "Not now" without the OS dialog', async () => {
    renderOnboarding();
    const sheet = await screen.findByRole('dialog', {
      name: copy.onboardingTitle,
    });
    expect(
      within(sheet).getByText(forPartner(copy.onboardingIntro)),
    ).toBeTruthy();
    fireEvent.click(
      within(sheet).getByRole('button', { name: copy.onboardingLater }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(location.requestLocationPermission).not.toHaveBeenCalled();
    expect(api.updatePartnerLocationSettings).not.toHaveBeenCalled();
    expect([...storage.values()]).toEqual(['answered']);
  });

  it('shares the chosen level only after the OS permission', async () => {
    renderOnboarding();
    const sheet = await screen.findByRole('dialog', {
      name: copy.onboardingTitle,
    });
    fireEvent.click(
      within(sheet).getByRole('radio', { name: copy.levelMapShort }),
    );
    fireEvent.click(
      within(sheet).getByRole('button', { name: copy.onboardingShare }),
    );
    await waitFor(() =>
      expect(api.updatePartnerLocationSettings).toHaveBeenCalled(),
    );
    expect(location.requestLocationPermission).toHaveBeenCalledTimes(1);
    expect(
      api.updatePartnerLocationSettings.mock.calls[0][0]
        .partnerLocationSettingsUpdate.level,
    ).toBe('DISTANCE_AND_MAP');
    expect(postSnackbar).toHaveBeenCalledWith('partnerLocation.sharedMap');
  });

  it('stays answered when a share already exists', async () => {
    env.settings = view({
      level: 'DISTANCE',
      state: 'ACTIVE',
      indefinite: true,
    });
    renderOnboarding();
    await waitFor(() => expect([...storage.values()]).toEqual(['answered']));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('PartnerLocationSync', () => {
  function renderSync() {
    return render(
      wrap(<PartnerLocationSync {...owner} accountId="account-1" />),
    );
  }

  it('syncs background updates and publishes while sharing is active', async () => {
    env.settings = view({
      level: 'DISTANCE',
      state: 'ACTIVE',
      indefinite: true,
    });
    const { unmount } = renderSync();
    await waitFor(() =>
      expect(location.publishOwnPositionIfDue).toHaveBeenCalledWith(
        expect.objectContaining({
          spaceId: 'space-1',
          accountId: 'account-1',
          settings: env.settings,
        }),
      ),
    );
    expect(location.syncBackgroundSharing).toHaveBeenCalledWith(
      expect.objectContaining({ instance: owner.apiBaseUrl }),
    );
    unmount();
    expect(location.clearPublicationMemory).toHaveBeenCalled();
  });

  it('stays idle without Pro and without background updates', async () => {
    env.capabilities = [];
    renderSync();
    await waitFor(() =>
      expect(location.backgroundLocationStatus).toHaveBeenCalled(),
    );
    expect(api.getPartnerLocationSettings).not.toHaveBeenCalled();
    expect(location.publishOwnPositionIfDue).not.toHaveBeenCalled();
  });

  it('still stops background updates after Pro ends', async () => {
    env.capabilities = [];
    env.native = true;
    env.background = { permission: 'granted', enabled: true };
    env.settings = view({ level: 'DISTANCE', state: 'SUSPENDED' });
    renderSync();
    await waitFor(() =>
      expect(location.syncBackgroundSharing).toHaveBeenCalledWith(
        expect.objectContaining({ settings: env.settings }),
      ),
    );
    expect(location.publishOwnPositionIfDue).not.toHaveBeenCalled();
  });
});
