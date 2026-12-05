import type { PartnerLocationSettingsView } from '../api/generated/models/PartnerLocationSettingsView';
import type {
  DevicePreciseAccess,
  LocationPermission,
} from './approximateLocation';

/** A position is never readable longer than this (PARTNER-LOCATION.md section 5). */
const POSITION_TTL_MS = 24 * 60 * 60 * 1000;

export interface OwnSharingInput {
  view: PartnerLocationSettingsView | undefined;
  /** The first answer is still on its way. */
  waiting: boolean;
  /** Offline, or the latest read failed: the view is only the last answer. */
  unverified: boolean;
  /** Stop was asked for, but the server has not confirmed it. */
  stopPending: boolean;
  /** Pro is known to be missing. */
  proMissing: boolean;
  /** `null` until this device answered. */
  permission: LocationPermission | null;
  preciseAccess: DevicePreciseAccess;
  now: Date;
}

/**
 * What the owner is told about their own share. When in doubt it claims less,
 * and only the server's answer may say that nothing is shared.
 */
export type OwnSharingStatus =
  | { kind: 'checking' | 'unknown' | 'stopping' | 'ending' }
  | {
      kind: 'sharing';
      contentKey: string;
      /** `null`: until the owner stops. */
      end: Date | null;
      position: 'current' | 'missing';
      /** This device cannot contribute a position. */
      deviceBlocked: boolean;
      verified: boolean;
    }
  | {
      kind:
        | 'off'
        | 'expired'
        | 'suspendedPro'
        | 'suspendedConfirm'
        | 'partnerChanged'
        | 'unavailable';
      verified: boolean;
    };

/** The i18n key that names what the partner can see. */
export function sharedContentKey(
  {
    level,
    precision,
  }: Pick<PartnerLocationSettingsView, 'level' | 'precision'>,
  deviceApproximateOnly: boolean,
): string {
  const content = level === 'DISTANCE_AND_MAP' ? 'Map' : 'Distance';
  const detail =
    precision !== 'PRECISE' ? '' : deviceApproximateOnly ? 'Device' : 'Precise';
  return `partnerLocation.sees${content}${detail}`;
}

export function ownSharingStatus({
  view,
  waiting,
  unverified,
  stopPending,
  proMissing,
  permission,
  preciseAccess,
  now,
}: OwnSharingInput): OwnSharingStatus {
  if (stopPending) return { kind: 'stopping' };
  if (!view) return { kind: waiting ? 'checking' : 'unknown' };
  const verified = !unverified;
  switch (view.state) {
    case 'OFF':
      return { kind: 'off', verified };
    case 'EXPIRED':
      return { kind: 'expired', verified };
    case 'PARTNER_CHANGED':
      return { kind: 'partnerChanged', verified };
    case 'SUSPENDED':
      return {
        kind: proMissing ? 'suspendedPro' : 'suspendedConfirm',
        verified,
      };
    case 'ACTIVE':
      break;
    default:
      // A state this version does not know yet.
      return { kind: 'unknown' };
  }
  if (!view.available) return { kind: 'unavailable', verified };
  const end = view.indefinite ? null : (view.expiresAt ?? null);
  // The end passed on this clock; only the server can say that it is over.
  if (!view.indefinite && (!end || end <= now)) return { kind: 'ending' };
  const published = view.lastPublishedAt;
  return {
    kind: 'sharing',
    contentKey: sharedContentKey(view, preciseAccess === 'approximate-only'),
    end,
    position:
      published && now.getTime() - published.getTime() < POSITION_TTL_MS
        ? 'current'
        : 'missing',
    deviceBlocked: permission !== null && permission !== 'granted',
    verified,
  };
}

/**
 * Whether the owner's choice is still the one a screen showed. Writes that
 * could widen or revive a share refuse to overwrite anything newer.
 */
export function isSameSharing(
  shown: PartnerLocationSettingsView,
  latest: PartnerLocationSettingsView,
): boolean {
  return (
    shown.generation === latest.generation &&
    shown.state === latest.state &&
    shown.available === latest.available &&
    shown.positionSource === latest.positionSource
  );
}
