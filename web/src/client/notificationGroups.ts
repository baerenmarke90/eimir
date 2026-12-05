import type { NotificationItem } from '../api/generated/models/NotificationItem';

export const NOTIFICATION_PERIODS = [
  'today',
  'yesterday',
  'week',
  'earlier',
] as const;
export type NotificationPeriod = (typeof NOTIFICATION_PERIODS)[number];

/** Small repeated signals; everything with content of its own stays a row. */
export type NotificationFamily =
  | 'gesture'
  | 'heartHunt'
  | 'picture'
  | 'whoOfUs'
  | 'wishDetective'
  | 'ourMoments';

export interface NotificationEntry {
  /** Stable while newer notices join the same bundle. */
  key: string;
  /** Null for a single row. */
  family: NotificationFamily | null;
  /** Newest first. */
  items: NotificationItem[];
}

export interface NotificationGroup {
  period: NotificationPeriod;
  entries: NotificationEntry[];
}

function familyOf(item: NotificationItem): NotificationFamily | null {
  switch (item.kind) {
    case 'THINKING_OF_YOU':
    case 'PARTNER_KISS':
    case 'PARTNER_CHECK_IN':
      return 'gesture';
    case 'HEART_HUNT_HIDDEN':
    case 'HEART_HUNT_FOUND':
      return 'heartHunt';
    case 'PICTURE_PING_PONG_TURN':
    case 'PICTURE_PING_PONG_FINISHED':
      return 'picture';
    case 'COUPLE_GAME_TURN':
    case 'COUPLE_GAME_EXPIRING':
      return item.targetType === 'WHO_OF_US_GAME'
        ? 'whoOfUs'
        : item.targetType === 'WISH_DETECTIVE_GAME'
          ? 'wishDetective'
          : item.targetType === 'OUR_MOMENTS_GAME'
            ? 'ourMoments'
            : null;
    default:
      return null;
  }
}

/** Whole calendar days between a moment and now, on this device. */
export function calendarDaysAgo(at: Date, now: Date): number {
  const day = (value: Date) =>
    Date.UTC(value.getFullYear(), value.getMonth(), value.getDate());
  return Math.round((day(now) - day(at)) / 86_400_000);
}

export function notificationPeriod(at: Date, now: Date): NotificationPeriod {
  const days = calendarDaysAgo(at, now);
  return days <= 0
    ? 'today'
    : days === 1
      ? 'yesterday'
      : days <= 6
        ? 'week'
        : 'earlier';
}

/**
 * The list as it is read: by period, and within one day the same kind of small
 * signal of one person as one entry at the place of its newest.
 */
export function groupNotifications(
  items: readonly NotificationItem[],
  now: Date = new Date(),
): NotificationGroup[] {
  const groups = new Map<NotificationPeriod, NotificationEntry[]>();
  const bundles = new Map<string, NotificationEntry>();
  for (const item of items) {
    const period = notificationPeriod(item.createdAt, now);
    const entries = groups.get(period) ?? [];
    groups.set(period, entries);
    const family = familyOf(item);
    const key = family
      ? `${family}:${item.actorId}:${item.createdAt.toDateString()}`
      : item.id;
    const bundle = bundles.get(key);
    if (bundle) {
      bundle.items.push(item);
      bundle.family = family;
      continue;
    }
    const entry = { key, family: null, items: [item] };
    bundles.set(key, entry);
    entries.push(entry);
  }
  return NOTIFICATION_PERIODS.flatMap((period) => {
    const entries = groups.get(period);
    return entries ? [{ period, entries }] : [];
  });
}
