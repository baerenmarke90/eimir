import type { PartnerLocationSettingsView } from '../api/generated/models/PartnerLocationSettingsView';
import {
  isSameSharing,
  type OwnSharingInput,
  ownSharingStatus,
  sharedContentKey,
} from './partnerLocationStatus';

const NOW = new Date('2026-11-30T12:00:00Z');
const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

function view(
  overrides: Partial<PartnerLocationSettingsView> = {},
): PartnerLocationSettingsView {
  return {
    available: true,
    level: 'DISTANCE',
    precision: 'APPROXIMATE',
    state: 'ACTIVE',
    indefinite: true,
    expiresAt: null,
    generation: 3,
    lastPublishedAt: at(-5),
    positionSource: 'THIS_DEVICE' as const,
    positionDeviceName: null,
    ...overrides,
  };
}

function status(input: Partial<OwnSharingInput> = {}) {
  return ownSharingStatus({
    view: view(),
    waiting: false,
    unverified: false,
    stopPending: false,
    proMissing: false,
    permission: 'granted',
    preciseAccess: 'unknown',
    now: NOW,
    ...input,
  });
}

describe('the content the partner can see', () => {
  it.each([
    ['DISTANCE', 'APPROXIMATE', false, 'seesDistance'],
    ['DISTANCE', 'PRECISE', false, 'seesDistancePrecise'],
    ['DISTANCE', 'PRECISE', true, 'seesDistanceDevice'],
    ['DISTANCE_AND_MAP', 'APPROXIMATE', false, 'seesMap'],
    ['DISTANCE_AND_MAP', 'PRECISE', false, 'seesMapPrecise'],
    ['DISTANCE_AND_MAP', 'PRECISE', true, 'seesMapDevice'],
    // An approximate choice is approximate whatever the device would allow.
    ['DISTANCE_AND_MAP', 'APPROXIMATE', true, 'seesMap'],
  ] as const)(
    '%s %s, device only approximate %s: %s',
    (level, precision, only, key) => {
      expect(sharedContentKey({ level, precision }, only)).toBe(
        `partnerLocation.${key}`,
      );
    },
  );
});

describe('ownSharingStatus', () => {
  it('knows an indefinite share', () => {
    expect(status()).toEqual({
      kind: 'sharing',
      contentKey: 'partnerLocation.seesDistance',
      end: null,
      position: 'current',
      deviceBlocked: false,
      verified: true,
    });
  });

  it('knows the end of a limited share', () => {
    expect(
      status({ view: view({ indefinite: false, expiresAt: at(60) }) }),
    ).toMatchObject({ kind: 'sharing', end: at(60) });
  });

  it.each([
    ['no end', null],
    ['an end right now', at(0)],
    ['an end in the past', at(-1)],
  ])(
    'a limited share with %s is neither visible nor over',
    (_name, expiresAt) => {
      expect(status({ view: view({ indefinite: false, expiresAt }) })).toEqual({
        kind: 'ending',
      });
    },
  );

  it.each([
    ['nothing published', null],
    ['older than 24 hours', at(-24 * 60)],
  ])('claims no visible position: %s', (_name, lastPublishedAt) => {
    expect(status({ view: view({ lastPublishedAt }) })).toMatchObject({
      kind: 'sharing',
      position: 'missing',
    });
  });

  it.each(['denied', 'prompt', 'unsupported'] as const)(
    'says when this device may not read the position (%s)',
    (permission) => {
      expect(status({ permission })).toMatchObject({ deviceBlocked: true });
    },
  );

  it('claims nothing about a permission it has not read yet', () => {
    expect(status({ permission: null })).toMatchObject({
      deviceBlocked: false,
    });
  });

  it('names the device for a precise choice Android kept approximate', () => {
    expect(
      status({
        view: view({ precision: 'PRECISE' }),
        preciseAccess: 'approximate-only',
      }),
    ).toMatchObject({ contentKey: 'partnerLocation.seesDistanceDevice' });
  });

  it('is unknown while loading and after a failed read', () => {
    expect(status({ view: undefined, waiting: true })).toEqual({
      kind: 'checking',
    });
    expect(status({ view: undefined })).toEqual({ kind: 'unknown' });
  });

  it.each([
    'ACTIVE',
    'OFF',
    'EXPIRED',
    'SUSPENDED',
    'PARTNER_CHANGED',
  ] as const)('an unverified answer says so (%s)', (state) => {
    expect(status({ view: view({ state }), unverified: true })).toMatchObject({
      verified: false,
    });
  });

  it.each(['ACTIVE', 'OFF', 'SUSPENDED'] as const)(
    'a pending stop outranks %s',
    (state) => {
      expect(status({ view: view({ state }), stopPending: true })).toEqual({
        kind: 'stopping',
      });
    },
  );

  it('a pending stop outranks a missing view', () => {
    expect(status({ view: undefined, stopPending: true })).toEqual({
      kind: 'stopping',
    });
  });

  it.each([
    ['EXPIRED', false, 'expired'],
    ['PARTNER_CHANGED', false, 'partnerChanged'],
    ['SUSPENDED', true, 'suspendedPro'],
    ['SUSPENDED', false, 'suspendedConfirm'],
    ['OFF', false, 'off'],
  ] as const)('%s, Pro missing %s: %s', (state, proMissing, kind) => {
    expect(
      status({ view: view({ state, available: !proMissing }), proMissing }),
    ).toEqual({ kind, verified: true });
  });

  it('believes the server over an outdated Pro answer', () => {
    expect(status({ proMissing: true })).toMatchObject({ kind: 'sharing' });
  });

  it('an active share on an unavailable instance is not visible', () => {
    expect(status({ view: view({ available: false }) })).toEqual({
      kind: 'unavailable',
      verified: true,
    });
  });
});

describe('isSameSharing', () => {
  it('ignores a new position', () => {
    expect(isSameSharing(view(), view({ lastPublishedAt: at(0) }))).toBe(true);
  });

  it.each([
    { generation: 4 },
    { state: 'EXPIRED' as const },
    { available: false },
  ])('notices %o', (change) => {
    expect(isSameSharing(view(), view(change))).toBe(false);
  });
});
