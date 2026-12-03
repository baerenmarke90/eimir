/**
 * Central Dashboard module catalog (#817).
 *
 * Every separately rendered Today content section is registered here with a
 * stable key and its Settings label. `useDashboardArrangement` and `TodayPage`
 * both read this list instead of each hardcoding which modules exist, so a
 * module cannot silently exist on one surface without a visibility control on
 * the other.
 *
 * The App Shell/navigation and the "new space" empty state are not Dashboard
 * modules: the App Shell is out of #817's scope entirely, and the empty state
 * only ever appears in place of the configurable module stack, never as one
 * of its members. `relationship_presence` (the Couple Presence hero) IS a
 * module in the persisted API contract. The Wir presentation now pins it at
 * the top and always displays it, even for older saved preferences that hid or
 * moved it; the other sections remain independently configurable.
 * The page H1 stays in PageHeader rather than in the couple hero.
 *
 * `recent_shared` (the last activities) left Wir for the news page; the
 * backend still accepts it in an order an older app sends and ignores it.
 *
 * This list must stay in sync with the backend catalog in
 * `backend/src/eimir/dashboard/preferences.py`. Both are tested against
 * the single ordered key list in `dashboardModuleCatalog.contract.json`
 * (this directory) so the two can't silently drift - see
 * `dashboardModules.test.ts`.
 */

export type DashboardModuleKey =
  | 'relationship_presence'
  | 'partner_distance'
  | 'new_for_you'
  | 'shared_experience'
  | 'games_waiting'
  | 'daily_quote'
  | 'upcoming'
  | 'pinned_collection'
  | 'pinned_note'
  | 'keepsake'
  | 'retrospective'
  | 'relationship_signal'
  | 'monthly_highlights'
  | 'shared_story_summary'
  | 'shared_garden';

export interface DashboardModuleCatalogEntry {
  key: DashboardModuleKey;
  /** i18n key for the module's label in Settings, without interpolation. */
  labelKey: string;
  /**
   * Visibility without a saved choice. Only an opt-in module sets `false`;
   * the backend catalog carries the same `default_visible`.
   */
  defaultVisible?: false;
}

/**
 * Default Settings/Today order for accounts without a saved personal order.
 * The accepted #1189 composition puts the relationship hero and Euer Moment
 * before Demnaechst; #1194 preserves this default while allowing each account
 * to reorder the supported modules in Settings. The pinned collection and
 * #809's quiet story summary keep their stable catalog positions.
 */
export const DASHBOARD_MODULE_CATALOG: readonly DashboardModuleCatalogEntry[] =
  [
    { key: 'relationship_presence', labelKey: 'm5s5.today.roles.hero' },
    { key: 'partner_distance', labelKey: 'partnerLocation.wirModuleLabel' },
    // #2345 B: what is new for the reader, newest first. On by default; it
    // renders only while something is new or planned for today.
    { key: 'new_for_you', labelKey: 'wirNotices.title' },
    { key: 'shared_experience', labelKey: 'coupleExperiences.incoming.title' },
    // Product Owner 2026-12-01: hidden for new couples until it is turned on.
    {
      key: 'daily_quote',
      labelKey: 'dailyQuote.title',
      defaultVisible: false,
    },
    // #2158 C: games waiting on the reader. On by default; it renders only
    // while a game waits, so it never adds an empty section.
    { key: 'games_waiting', labelKey: 'games.waiting.settingsLabel' },
    { key: 'keepsake', labelKey: 'm5s5.today.keepsake.kicker' },
    { key: 'upcoming', labelKey: 'm5s5.dashboard.upcomingTitle' },
    {
      key: 'pinned_collection',
      labelKey: 'm5s5.dashboard.pinnedCollectionSettingsTitle',
    },
    {
      key: 'pinned_note',
      labelKey: 'sharedNotes.dashboard.settingsTitle',
    },
    { key: 'retrospective', labelKey: 'm5s5.today.living.retrospectiveLabel' },
    { key: 'relationship_signal', labelKey: 'm5s5.today.living.kicker' },
    { key: 'monthly_highlights', labelKey: 'm5s5.today.monthly.settingsTitle' },
    {
      key: 'shared_story_summary',
      labelKey: 'm5s5.dashboard.storySummaryTitle',
    },
    // Product Owner 2026-11-17: the shared garden on Wir, only when chosen.
    {
      key: 'shared_garden',
      labelKey: 'games.garden.title',
      defaultVisible: false,
    },
  ];

/**
 * Keys of modules that left Wir. A saved or cached order may still name them;
 * they are dropped so the person's order of the remaining modules holds.
 */
export const RETIRED_DASHBOARD_MODULE_KEYS: ReadonlySet<string> = new Set([
  'recent_shared',
]);

export const DASHBOARD_MODULE_KEYS: readonly DashboardModuleKey[] =
  DASHBOARD_MODULE_CATALOG.map((entry) => entry.key);

/** Pro modules whose row carries the calm Pro marker. */
export const PRO_MARKED_MODULES: readonly DashboardModuleKey[] = [
  'partner_distance',
  'games_waiting',
  'shared_garden',
  'daily_quote',
  'shared_story_summary',
];

/** Modules still being shaped, whose row carries the quiet Beta marker. */
export const BETA_MODULES: readonly DashboardModuleKey[] = ['daily_quote'];

/**
 * Opt-in Pro modules, and Pro modules whose choice has a store of its own, stay
 * in the arranged list even while off, so they can be found and keep their
 * place.
 */
export const ALWAYS_LISTED_MODULES: readonly DashboardModuleKey[] = [
  'daily_quote',
  'shared_story_summary',
  'shared_garden',
];

/** Whether a module shows on Wir before the person made a choice. */
export function dashboardModuleDefaultVisible(
  key: DashboardModuleKey,
): boolean {
  return (
    DASHBOARD_MODULE_CATALOG.find((entry) => entry.key === key)
      ?.defaultVisible !== false
  );
}
