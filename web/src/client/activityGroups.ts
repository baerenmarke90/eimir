import type { ActivityItem } from '../api/generated/models/ActivityItem';
import { calendarDaysAgo } from './notificationGroups';

export type ActivityPeriod =
  | { kind: 'today' | 'yesterday' | 'week' }
  /** Everything older is found by its month. */
  | { kind: 'month'; month: Date };

export interface ActivityEntry {
  key: string;
  /** Newest first; more than one is a bundle. */
  items: ActivityItem[];
  /** Shown as a large picture. */
  featured: boolean;
}

export interface ActivityGroup {
  key: string;
  period: ActivityPeriod;
  entries: ActivityEntry[];
}

/** Small additions that are told together; moments and plans stay single. */
const BUNDLED_BY_PERSON = new Set<ActivityItem['kind']>([
  'PLACE_CREATED',
  'WISH_CREATED',
  'COLLECTION_CREATED',
  'SHARED_NOTE_CREATED',
]);

const FEATURED = new Set<ActivityItem['kind']>([
  'MEMORY_CREATED',
  'HEART_MOMENT_CREATED',
]);

function bundleKey(item: ActivityItem): string | null {
  const day = item.occurredAt.toDateString();
  // A conversation belongs to its content, whoever of the two wrote.
  if (item.kind === 'COMMENT_CREATED' && item.targetId)
    return `${item.kind}:${item.targetType}:${item.targetId}:${day}`;
  return BUNDLED_BY_PERSON.has(item.kind) && item.actorId
    ? `${item.kind}:${item.actorId}:${day}`
    : null;
}

function periodOf(at: Date, now: Date): ActivityPeriod {
  const days = calendarDaysAgo(at, now);
  if (days <= 0) return { kind: 'today' };
  if (days === 1) return { kind: 'yesterday' };
  if (days <= 6) return { kind: 'week' };
  return { kind: 'month', month: new Date(at.getFullYear(), at.getMonth(), 1) };
}

/**
 * The couple's trace as it is read: by period, small additions of one day
 * together at the place of the newest, and in the recent periods at most one
 * large picture per day.
 */
export function groupActivity(
  items: readonly ActivityItem[],
  now: Date = new Date(),
): ActivityGroup[] {
  const groups = new Map<string, ActivityGroup>();
  const bundles = new Map<string, ActivityEntry>();
  const pictured = new Set<string>();
  for (const item of items) {
    const key = bundleKey(item);
    const bundle = key ? bundles.get(key) : undefined;
    if (bundle) {
      bundle.items.push(item);
      continue;
    }
    const period = periodOf(item.occurredAt, now);
    const groupKey =
      period.kind === 'month'
        ? `${period.month.getFullYear()}-${period.month.getMonth() + 1}`
        : period.kind;
    const day = item.occurredAt.toDateString();
    const featured =
      Boolean(item.photo) &&
      FEATURED.has(item.kind) &&
      period.kind !== 'month' &&
      !pictured.has(day);
    if (featured) pictured.add(day);
    const entry = { key: key ?? item.id, items: [item], featured };
    if (key) bundles.set(key, entry);
    const group = groups.get(groupKey);
    if (group) group.entries.push(entry);
    else groups.set(groupKey, { key: groupKey, period, entries: [entry] });
  }
  return [...groups.values()];
}

/** Rows share one surface; a large picture stands alone between them. */
export function activityBlocks(entries: readonly ActivityEntry[]) {
  const blocks: ActivityEntry[][] = [];
  for (const entry of entries) {
    const last = blocks.at(-1);
    if (!last || entry.featured || last[0].featured) blocks.push([entry]);
    else last.push(entry);
  }
  return blocks;
}

/** The newest entries for Wir: bundled like there, without days or pictures. */
export function recentActivityEntries(
  items: readonly ActivityItem[],
  limit: number,
): ActivityEntry[] {
  return groupActivity(items)
    .flatMap(({ entries }) => entries)
    .slice(0, limit)
    .map((entry) => ({ ...entry, featured: false }));
}
