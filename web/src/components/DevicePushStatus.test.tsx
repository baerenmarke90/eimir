// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import type { DevicePushController } from '../client/devicePush';
import { isCapacitorNative } from '../pwa';
import de from '../i18n/locales/de';
import copy from '../i18n/locales/notificationSettings';
import { DevicePushStatus } from './DevicePushStatus';

vi.mock('../pwa', () => ({ isCapacitorNative: vi.fn(() => true) }));
vi.mock('@capacitor/app', () => ({
  App: { getInfo: async () => ({ version: '0.2.0-test.7' }) },
}));

beforeEach(() => {
  vi.mocked(isCapacitorNative).mockReturnValue(true);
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

function controller(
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

type Act = 'enable' | 'disable' | 'openSettings' | 'recheck';
type Row = [
  name: string,
  overrides: Partial<DevicePushController>,
  text: string,
  actions: [label: string, act: Act][],
];

const browser = { browser: true };
const ON: [string, Act] = [copy.pushTurnOn, 'enable'];
const OFF: [string, Act] = [copy.pushTurnOff, 'disable'];
const CHECK: [string, Act] = [copy.pushCheck, 'recheck'];
const AGAIN: [string, Act] = [de.common.retry, 'enable'];
const SETTINGS: [string, Act] = [copy.deviceOpenSettings, 'openSettings'];
const PICK: [string, Act] = [copy.pushPickService, 'enable'];
const CANCEL: [string, Act] = [de.common.cancel, 'disable'];
const failed = (error: string, registered = false) =>
  ({ state: 'error', error, registered }) as const;

const ROWS: Row[] = [
  ['on', { state: 'on', registered: true }, copy.pushOn, [OFF]],
  ['off', {}, copy.pushOff, [ON]],
  ['loading', { state: 'loading' }, copy.deviceLoading, []],
  ['connecting', { state: 'connecting' }, copy.deviceConnecting, [CANCEL]],
  [
    'connecting with an older registration',
    { state: 'connecting', registered: true },
    copy.deviceConnecting,
    [CANCEL],
  ],
  ['on, unconfirmed', { state: 'on' }, copy.deviceConnecting, [CANCEL]],
  [
    'disconnecting',
    { state: 'disconnecting', registered: true },
    copy.deviceDisconnecting,
    [],
  ],
  [
    'disable failed',
    failed('PUSH_DEVICE_DISABLE_FAILED'),
    copy.deviceDisableFailed,
    [OFF],
  ],
  [
    'denied',
    failed('NOTIFICATION_PERMISSION_DENIED'),
    copy.devicePermissionDenied,
    [SETTINGS],
  ],
  [
    'denied, still registered',
    failed('NOTIFICATION_PERMISSION_DENIED', true),
    copy.devicePermissionDenied,
    [SETTINGS, OFF],
  ],
  [
    'no distributor',
    failed('NO_PUSH_DISTRIBUTOR'),
    copy.deviceNoDistributor,
    [PICK],
  ],
  [
    'no distributor, still registered',
    failed('NO_PUSH_DISTRIBUTOR', true),
    copy.deviceNoDistributor,
    [PICK, OFF],
  ],
  [
    'rejected distributor',
    failed('PUSH_ENDPOINT_UNSUPPORTED'),
    copy.deviceUnsupported,
    [],
  ],
  [
    'rejected distributor, still registered',
    failed('PUSH_ENDPOINT_UNSUPPORTED', true),
    copy.deviceUnsupported,
    [OFF],
  ],
  [
    'status unavailable',
    failed('PUSH_DEVICE_STATUS_UNAVAILABLE'),
    copy.deviceStatusUnavailable,
    [CHECK],
  ],
  [
    'status unavailable, registered',
    failed('PUSH_DEVICE_STATUS_UNAVAILABLE', true),
    copy.deviceStatusUnavailable,
    [CHECK, OFF],
  ],
  [
    'cleanup pending',
    { state: 'off', error: 'PUSH_DEVICE_CLEANUP_PENDING' },
    copy.deviceCleanupPending,
    [ON],
  ],
  [
    'failed registration',
    failed('PUSH_DEVICE_REGISTRATION_FAILED'),
    copy.deviceError,
    [ON],
  ],
  [
    'failed renewal',
    failed('PUSH_DEVICE_REGISTRATION_FAILED', true),
    copy.deviceError,
    [AGAIN, OFF],
  ],
  [
    'installation without push',
    { state: 'unavailable' },
    copy.deviceUnavailable,
    [],
  ],
  [
    'installation without push, still registered',
    { ...browser, state: 'unavailable', registered: true },
    copy.deviceUnavailable,
    [OFF],
  ],
  [
    'browser on',
    { ...browser, state: 'on', registered: true },
    copy.pushOnBrowser,
    [OFF],
  ],
  ['browser off', browser, copy.pushOffBrowser, [ON]],
  [
    'browser denied',
    { ...browser, error: 'PUSH_BROWSER_PERMISSION_DENIED' },
    copy.browserPermissionDenied,
    [CHECK],
  ],
  [
    'browser of another account',
    { ...browser, state: 'unavailable', error: 'PUSH_BROWSER_OTHER_ACCOUNT' },
    copy.browserOtherAccount,
    [CHECK],
  ],
  [
    'browser update pending',
    { ...browser, state: 'unavailable', error: 'PUSH_BROWSER_UPDATE_PENDING' },
    copy.browserUpdatePending,
    [CHECK],
  ],
  [
    'browser offline',
    { ...browser, ...failed('PUSH_BROWSER_OFFLINE') },
    copy.browserOffline,
    [CHECK],
  ],
  [
    'browser status the server did not answer',
    {
      ...browser,
      state: 'unavailable',
      error: 'PUSH_DEVICE_STATUS_UNAVAILABLE',
    },
    copy.deviceStatusUnavailable,
    [CHECK],
  ],
  [
    'browser that cannot receive push',
    { ...browser, available: false, state: 'unavailable' },
    copy.pushNotInBrowser,
    [],
  ],
];

const buttons = () =>
  screen
    .queryAllByRole('button')
    .filter(({ textContent }) => textContent !== copy.pushContents);

describe('DevicePushStatus', () => {
  it.each(ROWS)('%s', (_name, overrides, text, actions) => {
    const push = controller(overrides);
    render(<DevicePushStatus devicePush={push} />);
    expect(screen.getByRole('status').textContent).toContain(text);
    expect(buttons().map(({ textContent }) => textContent)).toEqual(
      actions.map(([label]) => label),
    );
    // Only the tapped action happens, above all no activation.
    for (const [label, act] of actions) {
      fireEvent.click(screen.getByRole('button', { name: label }));
      expect(push[act]).toHaveBeenCalledOnce();
      vi.mocked(push[act]).mockClear();
      const all: Act[] = ['enable', 'disable', 'openSettings', 'recheck'];
      for (const other of all) expect(push[other]).not.toHaveBeenCalled();
    }
  });

  it('keeps the push text reachable word for word', async () => {
    render(<DevicePushStatus devicePush={controller()} />);
    expect(screen.queryByText(copy.deviceIntro)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: copy.pushContents }));
    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByText(copy.deviceIntro)).toBeDefined();
  });

  it('keeps the iOS text for neutral notices', async () => {
    render(
      <DevicePushStatus devicePush={controller({ neutralPreview: true })} />,
    );
    fireEvent.click(screen.getByRole('button', { name: copy.pushContents }));
    expect(await screen.findByText(copy.iosDeviceIntro)).toBeDefined();
    expect(screen.queryByText(copy.deviceIntro)).toBeNull();
  });

  it('shows the failure code on test builds only', async () => {
    const push = controller({
      ...failed('PUSH_REGISTRATION_FAILED'),
      errorDetail: 'HTTP 500',
    });
    const code = copy.deviceDiagnostic.replace(
      '{{code}}',
      'PUSH_REGISTRATION_FAILED · HTTP 500',
    );
    render(<DevicePushStatus devicePush={push} />);
    expect(await screen.findByText(code)).toBeDefined();
    cleanup();
    vi.mocked(isCapacitorNative).mockReturnValue(false);
    render(<DevicePushStatus devicePush={push} />);
    expect(screen.queryByText(code)).toBeNull();
  });

  it('keeps focus when the tapped action leaves', () => {
    const push = controller();
    const { rerender, container } = render(
      <DevicePushStatus devicePush={push} />,
    );
    const turnOn = screen.getByRole('button', { name: copy.pushTurnOn });
    turnOn.focus();
    fireEvent.click(turnOn);
    rerender(<DevicePushStatus devicePush={{ ...push, state: 'loading' }} />);
    expect(container.contains(document.activeElement)).toBe(true);
  });
});
