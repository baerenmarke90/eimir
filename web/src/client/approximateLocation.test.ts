import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApproximateLocationError,
  clearPublicationMemory,
  currentApproximatePosition,
  devicePreciseAccess,
  distanceKm,
  leadWithThisDevice,
  locationPermission,
  MAX_PUBLISH_INTERVAL_MS,
  publishOwnPositionIfDue,
  REUSE_CACHED_FIX_MS,
  requestLocationPermission,
  roundToGrid,
  shouldPublish,
} from './approximateLocation';
import { isAndroidApp } from './config';

const native = vi.hoisted(() => ({
  available: true,
  checkPermissions: vi.fn(
    async (): Promise<{ location: string; preciseLocation?: string }> => ({
      location: 'granted',
    }),
  ),
  requestPermissions: vi.fn(async (_options?: unknown) => ({
    location: 'granted',
  })),
  current: vi.fn(async (_options: { maxAgeMs: number; precise?: boolean }) => ({
    latitude: 53.5511,
    longitude: 9.9937,
    accuracyMeters: 1200,
    capturedAt: Date.parse('2026-11-13T10:00:00Z'),
  })),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { isPluginAvailable: () => native.available },
  registerPlugin: () => ({
    checkPermissions: native.checkPermissions,
    requestPermissions: native.requestPermissions,
    current: native.current,
  }),
}));

vi.mock('./config', () => ({ isAndroidApp: vi.fn(() => true) }));

const HAMBURG = { latitude: 53.5511, longitude: 9.9937 };
const COLOGNE = { latitude: 50.9375, longitude: 6.9603 };
const NOW = new Date('2026-11-13T10:00:00Z');

function position(at = HAMBURG) {
  return { ...at, accuracyMeters: 1000, capturedAt: NOW };
}

beforeEach(() => {
  vi.mocked(isAndroidApp).mockReturnValue(true);
  native.available = true;
  native.checkPermissions.mockResolvedValue({ location: 'granted' });
  clearPublicationMemory();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('native approximate location', () => {
  it('asks the plugin for a cached fix within the default reuse window', async () => {
    const result = await currentApproximatePosition();
    expect(native.current).toHaveBeenCalledWith({
      maxAgeMs: REUSE_CACHED_FIX_MS,
    });
    expect(result).toEqual({
      latitude: 53.5511,
      longitude: 9.9937,
      accuracyMeters: 1200,
      capturedAt: new Date('2026-11-13T10:00:00Z'),
    });
  });

  it('normalizes native failures', async () => {
    native.current.mockRejectedValueOnce({ code: 'PERMISSION_DENIED' });
    await expect(currentApproximatePosition()).rejects.toEqual(
      new ApproximateLocationError('PERMISSION_DENIED'),
    );
    native.current.mockRejectedValueOnce(new Error('unexpected'));
    await expect(currentApproximatePosition()).rejects.toMatchObject({
      code: 'LOCATION_UNAVAILABLE',
    });
  });

  it('maps the rationale state to an ordinary prompt', async () => {
    native.checkPermissions.mockResolvedValueOnce({
      location: 'prompt-with-rationale',
    });
    expect(await locationPermission()).toBe('prompt');
  });
});

describe('browser approximate location', () => {
  it('never requests high accuracy and reuses a cached fix', async () => {
    vi.mocked(isAndroidApp).mockReturnValue(false);
    const getCurrentPosition = vi.fn(
      (success: PositionCallback, _error: unknown, _options: PositionOptions) =>
        success({
          coords: { latitude: 1, longitude: 2, accuracy: 900 },
          timestamp: NOW.getTime(),
        } as GeolocationPosition),
    );
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } });

    const result = await currentApproximatePosition();

    expect(getCurrentPosition.mock.calls[0][2]).toEqual({
      enableHighAccuracy: false,
      maximumAge: REUSE_CACHED_FIX_MS,
      timeout: 20_000,
    });
    expect(result.accuracyMeters).toBe(900);
  });

  it('reports unsupported browsers', async () => {
    vi.mocked(isAndroidApp).mockReturnValue(false);
    vi.stubGlobal('navigator', {});
    expect(await locationPermission()).toBe('unsupported');
    await expect(currentApproximatePosition()).rejects.toMatchObject({
      code: 'UNSUPPORTED',
    });
  });
});

describe('publish rules', () => {
  it('publishes the first fix and after a new consent generation', () => {
    expect(shouldPublish(undefined, position(), 3, NOW)).toBe(true);
    const last = { ...HAMBURG, publishedAt: NOW, generation: 2 };
    expect(shouldPublish(last, position(), 3, NOW)).toBe(true);
  });

  it('skips small movements until the shared value would go stale', () => {
    const last = { ...HAMBURG, publishedAt: NOW, generation: 3 };
    const nearby = { latitude: 53.555, longitude: 9.9937 };
    expect(distanceKm(HAMBURG, nearby)).toBeLessThan(1);
    expect(shouldPublish(last, position(nearby), 3, NOW)).toBe(false);
    const later = new Date(NOW.getTime() + MAX_PUBLISH_INTERVAL_MS);
    expect(shouldPublish(last, position(nearby), 3, later)).toBe(true);
    expect(shouldPublish(last, position(COLOGNE), 3, NOW)).toBe(true);
  });
});

describe('publishOwnPositionIfDue', () => {
  function api(state = 'ACTIVE') {
    return {
      publishPartnerLocationSnapshot: vi.fn(async () => ({
        available: true,
        level: 'DISTANCE' as const,
        precision: 'APPROXIMATE' as const,
        state: state as 'ACTIVE',
        indefinite: true,
        expiresAt: null,
        generation: 4,
        lastPublishedAt: NOW,
        positionSource: 'THIS_DEVICE' as const,
        positionDeviceName: null,
      })),
    };
  }

  it('sends nothing unless sharing is active and permission is granted', async () => {
    const client = api();
    expect(
      await publishOwnPositionIfDue({
        api: client,
        spaceId: 's',
        accountId: 'a',
        settings: { state: 'OFF', generation: 4, precision: 'APPROXIMATE' },
        now: NOW,
      }),
    ).toBeNull();
    native.checkPermissions.mockResolvedValueOnce({ location: 'denied' });
    expect(
      await publishOwnPositionIfDue({
        api: client,
        spaceId: 's',
        accountId: 'a',
        settings: { state: 'ACTIVE', generation: 4, precision: 'APPROXIMATE' },
        now: NOW,
      }),
    ).toBeNull();
    expect(client.publishPartnerLocationSnapshot).not.toHaveBeenCalled();
    expect(native.current).not.toHaveBeenCalled();
  });

  it('publishes once and then waits for movement or staleness', async () => {
    const client = api();
    const request = {
      api: client,
      spaceId: 's',
      accountId: 'a',
      settings: {
        state: 'ACTIVE' as const,
        generation: 4,
        precision: 'APPROXIMATE' as const,
      },
      now: NOW,
    };
    expect(await publishOwnPositionIfDue(request)).not.toBeNull();
    expect(client.publishPartnerLocationSnapshot).toHaveBeenCalledWith({
      spaceId: 's',
      presencePublish: {
        // Rounded on the device to the 0.01 degree grid before it is sent.
        latitude: 53.55,
        longitude: 9.99,
        accuracyMeters: 1200,
        capturedAt: new Date('2026-11-13T10:00:00Z'),
        consentGeneration: 4,
      },
    });
    expect(await publishOwnPositionIfDue(request)).toBeNull();
    expect(client.publishPartnerLocationSnapshot).toHaveBeenCalledTimes(1);
  });

  it('forgets the publication when the server reports sharing stopped', async () => {
    const client = api('EXPIRED');
    const request = {
      api: client,
      spaceId: 's',
      accountId: 'a',
      settings: {
        state: 'ACTIVE' as const,
        generation: 4,
        precision: 'APPROXIMATE' as const,
      },
      now: NOW,
    };
    await publishOwnPositionIfDue(request);
    await publishOwnPositionIfDue(request);
    expect(client.publishPartnerLocationSnapshot).toHaveBeenCalledTimes(2);
  });
});

describe('precise location choice', () => {
  const fine = { latitude: 53.55117, longitude: 9.99371, accuracyMeters: 25 };

  it('rounds on the device: 0.001 degrees for a precise fix, 0.01 otherwise', () => {
    expect(roundToGrid(fine, 'PRECISE')).toEqual({
      latitude: 53.551,
      longitude: 9.994,
    });
    expect(roundToGrid(fine, 'APPROXIMATE')).toEqual({
      latitude: 53.55,
      longitude: 9.99,
    });
    // A precise choice with a coarse fix (approximate-only grant) stays coarse.
    expect(roundToGrid({ ...fine, accuracyMeters: 1800 }, 'PRECISE')).toEqual({
      latitude: 53.55,
      longitude: 9.99,
    });
  });

  it('asks the plugin for a precise fix only after a precise choice', async () => {
    await currentApproximatePosition();
    expect(native.current).toHaveBeenLastCalledWith({
      maxAgeMs: REUSE_CACHED_FIX_MS,
    });
    await currentApproximatePosition(undefined, 'PRECISE');
    expect(native.current).toHaveBeenLastCalledWith({
      maxAgeMs: REUSE_CACHED_FIX_MS,
      precise: true,
    });
  });

  it('requests the precise permission together with the approximate one', async () => {
    await requestLocationPermission();
    expect(native.requestPermissions).toHaveBeenLastCalledWith({
      permissions: ['location'],
    });
    await requestLocationPermission('PRECISE');
    expect(native.requestPermissions).toHaveBeenLastCalledWith({
      permissions: ['location', 'preciseLocation'],
    });
  });

  it('reports whether Android kept the grant approximate', async () => {
    native.checkPermissions.mockResolvedValueOnce({
      location: 'granted',
      preciseLocation: 'granted',
    });
    expect(await devicePreciseAccess()).toBe('granted');
    native.checkPermissions.mockResolvedValueOnce({
      location: 'granted',
      preciseLocation: 'denied',
    });
    expect(await devicePreciseAccess()).toBe('approximate-only');
    native.checkPermissions.mockResolvedValueOnce({ location: 'denied' });
    expect(await devicePreciseAccess()).toBe('unknown');
    vi.mocked(isAndroidApp).mockReturnValue(false);
    expect(await devicePreciseAccess()).toBe('unknown');
  });

  it('asks the browser for high accuracy only after a precise choice', async () => {
    vi.mocked(isAndroidApp).mockReturnValue(false);
    const getCurrentPosition = vi.fn(
      (
        success: (position: GeolocationPosition) => void,
        _error: unknown,
        _options: PositionOptions,
      ) =>
        success({
          coords: { latitude: 1, longitude: 2, accuracy: 20 },
          timestamp: 1,
        } as GeolocationPosition),
    );
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } });
    await currentApproximatePosition();
    expect(getCurrentPosition.mock.lastCall?.[2]).toMatchObject({
      enableHighAccuracy: false,
      maximumAge: REUSE_CACHED_FIX_MS,
    });
    await currentApproximatePosition(undefined, 'PRECISE');
    expect(getCurrentPosition.mock.lastCall?.[2]).toMatchObject({
      enableHighAccuracy: true,
      maximumAge: 3 * 60 * 1000,
    });
  });

  it('publishes a precise position on the fine grid and after 200 metres', async () => {
    native.current.mockResolvedValue({ ...fine, capturedAt: NOW.getTime() });
    const publish = vi.fn(async () => ({
      available: true,
      level: 'DISTANCE' as const,
      precision: 'PRECISE' as const,
      state: 'ACTIVE' as const,
      indefinite: true,
      expiresAt: null,
      generation: 4,
      lastPublishedAt: NOW,
      positionSource: 'THIS_DEVICE' as const,
      positionDeviceName: null,
    }));
    const request = {
      api: { publishPartnerLocationSnapshot: publish },
      spaceId: 's',
      accountId: 'a',
      settings: {
        state: 'ACTIVE' as const,
        generation: 4,
        precision: 'PRECISE' as const,
      },
      now: NOW,
    };
    await publishOwnPositionIfDue(request);
    expect(publish).toHaveBeenLastCalledWith({
      spaceId: 's',
      presencePublish: expect.objectContaining({
        latitude: 53.551,
        longitude: 9.994,
        accuracyMeters: 25,
      }),
    });
    // 110 m north: below the precise threshold, nothing is sent.
    native.current.mockResolvedValue({
      ...fine,
      latitude: 53.5521,
      capturedAt: NOW.getTime(),
    });
    expect(await publishOwnPositionIfDue(request)).toBeNull();
    // About 245 m north: sent.
    native.current.mockResolvedValue({
      ...fine,
      latitude: 53.5533,
      capturedAt: NOW.getTime(),
    });
    expect(await publishOwnPositionIfDue(request)).not.toBeNull();
    expect(publish).toHaveBeenCalledTimes(2);
  });
});

describe('a device that does not lead', () => {
  const settings = {
    state: 'ACTIVE' as const,
    generation: 4,
    precision: 'APPROXIMATE' as const,
  };

  it.each(['OTHER_DEVICE', 'NONE'] as const)(
    'neither asks nor publishes (%s)',
    async (positionSource) => {
      vi.mocked(isAndroidApp).mockReturnValue(true);
      native.checkPermissions.mockClear();
      native.current.mockClear();
      const api = { publishPartnerLocationSnapshot: vi.fn() };
      expect(
        await publishOwnPositionIfDue({
          api,
          spaceId: 's',
          accountId: 'a',
          settings: { ...settings, positionSource },
          now: NOW,
        }),
      ).toBeNull();
      expect(native.checkPermissions).not.toHaveBeenCalled();
      expect(native.current).not.toHaveBeenCalled();
      expect(api.publishPartnerLocationSnapshot).not.toHaveBeenCalled();
    },
  );
});

describe('leadWithThisDevice', () => {
  const settings = { generation: 4, precision: 'APPROXIMATE' as const };
  function browser(answer: 'position' | 'denied') {
    vi.mocked(isAndroidApp).mockReturnValue(false);
    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition: (
          success: PositionCallback,
          error: PositionErrorCallback,
        ) =>
          answer === 'position'
            ? success({
                coords: {
                  latitude: 1.23456,
                  longitude: 2.34567,
                  accuracy: 900,
                },
                timestamp: NOW.getTime(),
              } as GeolocationPosition)
            : error({
                code: 1,
                PERMISSION_DENIED: 1,
              } as GeolocationPositionError),
      },
    });
  }
  const api = () => ({
    leadPartnerLocation: vi.fn(async () => ({ generation: 5 }) as never),
  });

  it('sends the rounded position with the generation that was shown', async () => {
    browser('position');
    const client = api();
    await leadWithThisDevice({
      api: client,
      spaceId: 's',
      accountId: 'a',
      settings,
      beforeWrite: async () => true,
      now: NOW,
    });
    expect(client.leadPartnerLocation).toHaveBeenCalledWith({
      spaceId: 's',
      presencePublish: {
        latitude: 1.23,
        longitude: 2.35,
        accuracyMeters: 900,
        capturedAt: NOW,
        consentGeneration: 4,
      },
    });
  });

  it('writes nothing after a refusal or a cancelled step', async () => {
    const client = api();
    const request = {
      api: client,
      spaceId: 's',
      accountId: 'a',
      settings,
      now: NOW,
    };
    browser('denied');
    await expect(
      leadWithThisDevice({ ...request, beforeWrite: async () => true }),
    ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
    browser('position');
    expect(
      await leadWithThisDevice({ ...request, beforeWrite: async () => false }),
    ).toBeNull();
    expect(client.leadPartnerLocation).not.toHaveBeenCalled();
  });
});
