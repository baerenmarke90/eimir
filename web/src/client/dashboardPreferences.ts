import type { DashboardModulePreferenceList } from '../api/generated/models/DashboardModulePreferenceList';
import {
  DASHBOARD_MODULE_KEYS,
  type DashboardModuleKey,
  dashboardModuleDefaultVisible,
  RETIRED_DASHBOARD_MODULE_KEYS,
} from './dashboardModules';

export const DEFAULT_UPCOMING_ITEM_LIMIT = 1;
export const UPCOMING_MODULE_KEY: DashboardModuleKey = 'upcoming';
export const PINNED_COLLECTION_MODULE_KEY: DashboardModuleKey =
  'pinned_collection';
/** The couple identity stays visible above the personal section stack. */
export const COUPLE_HERO_MODULE_KEY: DashboardModuleKey =
  'relationship_presence';
export const UPCOMING_ITEM_LIMITS = [1, 2, 3] as const;

/**
 * Absence of an explicit override resolves to visible, the product default,
 * except for an opt-in module such as `shared_garden`, which stays hidden
 * until the person turns it on (`dashboardModuleDefaultVisible`).
 */
export const DEFAULT_MODULE_VISIBLE = true;

export type UpcomingItemLimit = (typeof UPCOMING_ITEM_LIMITS)[number];

export function dashboardPreferencesQueryKey(
  accountId: string,
  spaceId: string,
): readonly ['dashboard-preferences', string, string] {
  return ['dashboard-preferences', accountId, spaceId] as const;
}

export function isUpcomingItemLimit(value: number): value is UpcomingItemLimit {
  return UPCOMING_ITEM_LIMITS.some((limit) => limit === value);
}

export function effectiveUpcomingItemLimit(
  preferences: DashboardModulePreferenceList | undefined,
): UpcomingItemLimit {
  const value = preferences?.items.find(
    (item) => item.moduleKey === UPCOMING_MODULE_KEY,
  )?.itemLimit;
  return value !== undefined && isUpcomingItemLimit(value)
    ? value
    : DEFAULT_UPCOMING_ITEM_LIMIT;
}

export function limitUpcomingItems<T>(
  items: readonly T[],
  preferences: DashboardModulePreferenceList | undefined,
): T[] {
  return items.slice(0, effectiveUpcomingItemLimit(preferences));
}

/**
 * Effective per-user visibility for one registered Dashboard module (#817).
 *
 * Absence of an explicit override — including while the preferences query is
 * still loading or unavailable — resolves to the module's default
 * (`DEFAULT_MODULE_VISIBLE` for every standard module) so a transient fetch
 * hiccup never hides real content the user never chose to hide, and never
 * reveals an opt-in module the user never chose to show.
 */
export function isDashboardModuleVisible(
  preferences: DashboardModulePreferenceList | undefined,
  moduleKey: DashboardModuleKey,
): boolean {
  if (moduleKey === COUPLE_HERO_MODULE_KEY) return true;
  if (moduleKey === 'shared_story_summary') return false;
  const value = preferences?.items.find(
    (item) => item.moduleKey === moduleKey,
  )?.visible;
  return value ?? dashboardModuleDefaultVisible(moduleKey);
}

/** The server orders complete preference lists; older/incomplete cached data uses the catalog. */
export function orderedDashboardModuleKeys(
  preferences: DashboardModulePreferenceList | undefined,
): DashboardModuleKey[] {
  const keys = preferences?.items
    .map((item) => item.moduleKey)
    .filter((key) => !RETIRED_DASHBOARD_MODULE_KEYS.has(key));
  const legacyCatalog =
    keys?.length &&
    DASHBOARD_MODULE_KEYS.every(
      (key) =>
        key === 'daily_quote' ||
        key === 'shared_experience' ||
        key === 'retrospective' ||
        // #1792: older saved orders predate the partner distance module.
        key === 'partner_distance' ||
        // #1969: older saved orders predate the pinned notes module.
        key === 'pinned_note' ||
        // 2026-11-17: older saved orders predate the shared garden module.
        key === 'shared_garden' ||
        // #2158 C: older saved orders predate the waiting games module.
        key === 'games_waiting' ||
        // #2345 B: older saved orders predate the new-for-you reel.
        key === 'new_for_you' ||
        keys.includes(key),
    );
  if (
    !keys?.length ||
    (!legacyCatalog && keys.length !== DASHBOARD_MODULE_KEYS.length) ||
    new Set(keys).size !== keys.length ||
    keys.some(
      (key) => !DASHBOARD_MODULE_KEYS.includes(key as DashboardModuleKey),
    )
  ) {
    return [...DASHBOARD_MODULE_KEYS];
  }
  // Older personal orders can put the hero lower down. Preserve the relative
  // order of every other section while keeping the shared entry point first.
  const result = [
    COUPLE_HERO_MODULE_KEY,
    ...keys.filter((key) => key !== COUPLE_HERO_MODULE_KEY),
  ] as DashboardModuleKey[];
  for (const [index, key] of DASHBOARD_MODULE_KEYS.entries()) {
    if (result.includes(key)) continue;
    const predecessor = [...DASHBOARD_MODULE_KEYS.slice(0, index)]
      .reverse()
      .find((candidate) => result.includes(candidate));
    result.splice(predecessor ? result.indexOf(predecessor) + 1 : 0, 0, key);
  }
  return result;
}

export function withDashboardModuleOrder(
  preferences: DashboardModulePreferenceList | undefined,
  keys: readonly DashboardModuleKey[],
): DashboardModulePreferenceList {
  const byKey = new Map(
    preferences?.items.map((item) => [item.moduleKey, item]),
  );
  return {
    items: keys.map(
      (moduleKey) =>
        byKey.get(moduleKey) ?? {
          moduleKey,
          visible: dashboardModuleDefaultVisible(moduleKey),
        },
    ),
  };
}

export function selectedDashboardCollectionId(
  preferences: DashboardModulePreferenceList | undefined,
  moduleKey: DashboardModuleKey,
): string | null {
  return (
    preferences?.items.find((item) => item.moduleKey === moduleKey)
      ?.selectedCollectionId ?? null
  );
}

/**
 * Every list the person chose to show on Wir, in their order. A server that
 * only reports the single selection still yields a list of one (#1808).
 */
export function selectedDashboardCollectionIds(
  preferences: DashboardModulePreferenceList | undefined,
  moduleKey: DashboardModuleKey,
): string[] {
  const item = preferences?.items.find(
    (entry) => entry.moduleKey === moduleKey,
  );
  if (item?.selectedCollectionIds?.length)
    return [...item.selectedCollectionIds];
  return item?.selectedCollectionId ? [item.selectedCollectionId] : [];
}
