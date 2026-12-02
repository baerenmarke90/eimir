/*
 * Route registry.
 *
 * The model is decided in
 * `docs/decisions/0003-primary-navigation-and-route-model.md` and mirrored by
 * `docs/INFORMATION-ARCHITECTURE.md` section 5. Web and Android use the same
 * stable route IDs, so this file is the Web half of a cross-client contract
 * rather than a client-local convention.
 */

export type AppRouteId =
  | 'today'
  | 'story'
  | 'plan'
  | 'games'
  | 'shared'
  | 'more';

export type AppRouteIcon =
  | 'today'
  | 'story'
  | 'plan'
  | 'games'
  | 'more'
  | 'search'
  | 'activity'
  | 'notifications'
  | 'people'
  | 'places'
  | 'collections'
  | 'notes'
  | 'media'
  | 'chapter'
  | 'birthday'
  | 'private'
  | 'profile'
  | 'settings'
  | 'add'
  | 'milestone'
  | 'wish'
  | 'gift';

export interface AppRouteDefinition {
  id: AppRouteId;
  path: string;
  labelKey: string;
  icon: AppRouteIcon;
  /** False where the destination owns sub-routes and must stay active in them. */
  end: boolean;
  /** Peer views share the primary surface without a secondary-page boundary. */
  peerPaths?: readonly string[];
}

export const MEMORY_MAP_ROUTE = '/story/map';
/** Shared Lists: the home peer of the Gemeinsam primary destination. */
export const MORE_COLLECTIONS_ROUTE = '/more/collections';
/** Shared Notes (#1969): free text both partners read and edit. */
export const MORE_NOTES_ROUTE = '/more/notes';

/** Stable top-level route registry. Primary shell destinations are derived below. */
export const APP_ROUTES = [
  {
    id: 'today',
    path: '/today',
    labelKey: 'navigation.today',
    icon: 'today',
    end: false,
  },
  {
    id: 'story',
    path: '/story',
    peerPaths: [MEMORY_MAP_ROUTE],
    labelKey: 'navigation.story',
    icon: 'story',
    end: false,
  },
  {
    id: 'plan',
    path: '/plan',
    labelKey: 'navigation.plan',
    icon: 'plan',
    end: false,
  },
  {
    id: 'games',
    path: '/games',
    labelKey: 'navigation.games',
    icon: 'games',
    end: false,
  },
  {
    id: 'shared',
    path: MORE_COLLECTIONS_ROUTE,
    peerPaths: [MORE_NOTES_ROUTE],
    labelKey: 'navigation.shared',
    icon: 'collections',
    end: false,
  },
  {
    id: 'more',
    path: '/more',
    labelKey: 'navigation.more',
    icon: 'more',
    end: false,
  },
] as const satisfies readonly AppRouteDefinition[];

/** Primary shell destinations. Games is intentionally discovered through More. */
export const PRIMARY_APP_ROUTES = APP_ROUTES.filter(
  (route) => route.id !== 'games',
);

/** Only a root or its peer views belong to the primary pager. */
export function primaryTabIndex(pathname: string): number {
  const path = pathname.replace(/\/$/, '');
  return PRIMARY_APP_ROUTES.findIndex(
    (route) =>
      route.path === path ||
      ('peerPaths' in route && route.peerPaths.some((peer) => peer === path)),
  );
}

export const DEFAULT_APP_ROUTE = APP_ROUTES[0].path;
export const LEGACY_THREAD_ROUTE = '/faden';
export const WISH_SELECTION_ROUTE = '/plan/choose';
/** Pro date inspiration (#1892); a Planning subpage, not a Wish detail path. */
export const DATE_IDEAS_ROUTE = '/plan/ideas';

/** Safe direct-entry fallback; existing task origins take precedence. */
export function subpageParentPath(pathname: string): string {
  const path = pathname.replace(/\/$/, '');
  if (/^\/plan\/chapters\/(?:new|[^/]+)$/.test(path)) return '/story/chapters';
  if (/^\/plan\/places\/(?:new|[^/]+)$/.test(path)) return '/more/places';
  if (/^\/plan\/collections\/(?:new|[^/]+)$/.test(path))
    return '/more/collections';
  if (
    /^\/story\/(?:memories|heart-moments|milestones)\/(?:new|[^/]+)$/.test(path)
  )
    return '/story';
  if (/^\/plan\/(?:plans|wishes|reminders)\/(?:new|[^/]+)$/.test(path))
    return '/plan';
  // Date inspiration belongs to the Wishes peer mode of Planning.
  if (path === DATE_IDEAS_ROUTE) return '/plan#wishes';
  if (path.startsWith('/today/only-you')) return '/today';
  // Activity is a More destination with a Today-owned path (#1907 A2).
  if (path === ACTIVITY_ROUTE) return '/more';
  if (path === '/search' || path === '/games' || path === '/server-admin')
    return '/more';
  // The private area root only redirects to its first section, so its section
  // lists would loop back into themselves; Back leaves for More instead.
  if (
    /^\/more\/private\/(?:notes|gift-ideas|collections|partner-notes)$/.test(
      path,
    )
  )
    return '/more';
  const parent = path.slice(0, path.lastIndexOf('/'));
  // A settings page that is gone only redirects, out of the settings.
  if (
    SETTINGS_CATEGORY_IDS.some(
      (id) =>
        SETTINGS_CATEGORY_ROUTES[id] === parent &&
        movedSettingsCategory(id) !== null,
    )
  )
    return MORE_SETTINGS_ROUTE;
  return parent || '/more';
}

export function appRoutePath(id: AppRouteId): string {
  const route = APP_ROUTES.find((candidate) => candidate.id === id);
  if (!route) throw new Error(`Unknown app route: ${id}`);
  return route.path;
}

/* Secondary destinations ------------------------------------------------- */

/** Global search keeps its canonical path and is discovered under More. */
export const SEARCH_ROUTE = '/search';

/**
 * Stable Activity route. More is its home: it highlights More and its shell
 * Back falls back to More (#1907 A2). Route placement remains under `today`
 * for Deep-Link compatibility and domain ownership.
 */
export const ACTIVITY_ROUTE = '/today/activity';

export const MORE_PEOPLE_ROUTE = '/more/people';
export const MORE_PLACES_ROUTE = '/more/places';
export const COLLECTION_CREATE_ROUTE = '/more/collections/new';
export const NOTE_CREATE_ROUTE = '/more/notes/new';
/** The trash of the shared notes; a static segment, so it wins over `:noteId`. */
export const NOTE_TRASH_ROUTE = '/more/notes/trash';
export const NOTE_DETAIL_ROUTE_PATTERN = '/more/notes/:noteId';
export const NOTE_EDIT_ROUTE_PATTERN = '/more/notes/:noteId/edit';
/** Existing inbox; More exposes its shared authoritative unread state. */
export const MORE_NOTIFICATIONS_ROUTE = '/more/notifications';
/** Named profile destination in the More account group. */
export const MORE_PROFILE_ROUTE = '/more/profile';

const PROFILE_TASKS = ['start', 'invite'] as const;
/** A task the profile opens when another page leads there for it. */
export type ProfileTask = (typeof PROFILE_TASKS)[number];

export function profileTaskPath(task: ProfileTask): string {
  return `${MORE_PROFILE_ROUTE}?task=${task}`;
}

export function profileTaskOf(search: string): ProfileTask | null {
  const value = new URLSearchParams(search).get('task');
  return PROFILE_TASKS.find((task) => task === value) ?? null;
}
export const MORE_SETTINGS_ROUTE = '/more/settings';
/** The reminders of important days; other pages link to this group. */
export const IMPORTANT_DATE_SETTINGS_ROUTE = `${MORE_SETTINGS_ROUTE}/notifications#important-dates-heading`;
export const PRO_INFORMATION_ROUTE = `${MORE_SETTINGS_ROUTE}/account#eimir-pro`;
/** Shared eimir. Pro paywall; the context only selects copy, never access. */
export const PRO_PAYWALL_ROUTE = '/more/pro';
export const PRO_PAYWALL_CONTEXTS = [
  'dateIdeas',
  'recaps',
  'memoryMap',
  'photoSources',
  'storage',
  'calendar',
  'games',
  'general',
] as const;
export type ProPaywallContext = (typeof PRO_PAYWALL_CONTEXTS)[number];

export function proPaywallPath(context: ProPaywallContext = 'general'): string {
  return context === 'general'
    ? PRO_PAYWALL_ROUTE
    : `${PRO_PAYWALL_ROUTE}?context=${context}`;
}

export function proPaywallContext(search: string): ProPaywallContext {
  const value = new URLSearchParams(search).get('context');
  return PRO_PAYWALL_CONTEXTS.find((context) => context === value) ?? 'general';
}

export const SETTINGS_CATEGORY_IDS = [
  'relationship',
  'shared',
  'notifications',
  'today',
  'memories',
  'appearance',
  'app',
  'media',
  'calendar',
  'data',
  'account',
] as const;

export type SettingsCategoryId = (typeof SETTINGS_CATEGORY_IDS)[number];

export const MORE_SETTINGS_CATEGORY_ROUTE_PATTERN = `${MORE_SETTINGS_ROUTE}/:settingsCategory`;

export const SETTINGS_CATEGORY_ROUTES = {
  relationship: `${MORE_SETTINGS_ROUTE}/relationship`,
  shared: `${MORE_SETTINGS_ROUTE}/shared`,
  notifications: `${MORE_SETTINGS_ROUTE}/notifications`,
  today: `${MORE_SETTINGS_ROUTE}/today`,
  memories: `${MORE_SETTINGS_ROUTE}/memories`,
  appearance: `${MORE_SETTINGS_ROUTE}/appearance`,
  app: `${MORE_SETTINGS_ROUTE}/app`,
  media: `${MORE_SETTINGS_ROUTE}/media`,
  calendar: `${MORE_SETTINGS_ROUTE}/calendar`,
  data: `${MORE_SETTINGS_ROUTE}/data`,
  account: `${MORE_SETTINGS_ROUTE}/account`,
} as const satisfies Record<SettingsCategoryId, string>;

/** The pages below Settings › Appearance. */
export const APPEARANCE_PAGE_IDS = [
  'colours',
  'wir',
  'reel',
  'moments',
  'icon',
] as const;

export type AppearancePageId = (typeof APPEARANCE_PAGE_IDS)[number];

export const APPEARANCE_PAGE_ROUTE_PATTERN = `${SETTINGS_CATEGORY_ROUTES.appearance}/:appearancePage`;

export function appearancePagePath(page: AppearancePageId): string {
  return `${SETTINGS_CATEGORY_ROUTES.appearance}/${page}`;
}

/** Settings › Location & distance (#1792). */
export const PARTNER_LOCATION_SETTINGS_ROUTE = `${SETTINGS_CATEGORY_ROUTES.relationship}/location`;

/** The dedicated "where we are" map task, reached from the Wir distance (#1792). */
export const PARTNER_LOCATION_MAP_ROUTE = '/today/where-we-are';

export function isSettingsCategoryId(
  value: string | undefined,
): value is SettingsCategoryId {
  return SETTINGS_CATEGORY_IDS.includes(value as SettingsCategoryId);
}

/** Where a settings page that is gone leads; null for a page. */
export function movedSettingsCategory(
  category: SettingsCategoryId,
): string | null {
  switch (category) {
    case 'relationship':
      return MORE_PROFILE_ROUTE;
    // Language and vibration are rows of the overview now.
    case 'memories':
    case 'app':
      return MORE_SETTINGS_ROUTE;
    // One's own Wir page is arranged in Appearance.
    case 'today':
      return appearancePagePath('wir');
    default:
      return null;
  }
}

export function settingsCategoryPath(category: SettingsCategoryId): string {
  return SETTINGS_CATEGORY_ROUTES[category];
}

const SETTINGS_CATEGORY_HASHES: Readonly<Record<string, SettingsCategoryId>> = {
  'settings-connection': 'relationship',
  'settings-notifications': 'notifications',
  'settings-dashboard': 'today',
  'settings-appearance': 'appearance',
  'settings-appearance-panel': 'appearance',
  'settings-data': 'data',
  'settings-account': 'account',
};

export function settingsCategoryIdFromHash(
  hash: string,
): SettingsCategoryId | null {
  const normalized = hash.replace(/^#/, '');
  return SETTINGS_CATEGORY_HASHES[normalized] ?? null;
}

export const MORE_PRIVATE_ROUTE = '/more/private';

/**
 * Instance-wide operational administration. It is deliberately outside the
 * partner/product navigation tree and never derives authorization from a Space.
 */
export const SERVER_ADMIN_ROUTE = '/server-admin';

/** Public, login-free reading page for the eimir. Cloud terms of use. */
export const LEGAL_TERMS_ROUTE = '/legal/terms';
/** Public, login-free reading page for the eimir. Cloud privacy policy. */
export const LEGAL_PRIVACY_ROUTE = '/legal/privacy';

/* Games content ---------------------------------------------------------- */

export const GAMES_MOMENTS_ROUTE = '/games/our-moments';
export const GAMES_WISH_DETECTIVE_ROUTE = '/games/wish-detective';
export const GAMES_GARDEN_ROUTE = '/games/garden';
export const GAMES_HEART_HUNT_ROUTE = '/games/heart-hunt';
export const GAMES_PICTURE_PING_PONG_ROUTE = '/games/picture-ping-pong';
/** The remote Who of us game played on two devices. */
export const GAMES_WHO_OF_US_ROUTE = '/games/who-of-us';

/* Story content ---------------------------------------------------------- */

export const STORY_CHAPTERS_ROUTE = '/story/chapters';
export const STORY_YEARS_ROUTE = '/story/years';
export const STORY_PHOTOS_ROUTE = '/story/photos';
export const HAPPINESS_ROUTE = '/story/happiness';
export const TIME_TRAVEL_ROUTE = '/story/time-travel';
export const STORY_YEAR_ROUTE_PATTERN = '/story/years/:year';
/**
 * Automatic relationship recaps live under Momente so that tab stays active; More
 * and Wir link to the same library. The former More addresses are rewritten.
 */
export const STORY_RECAPS_ROUTE = '/story/recaps';
/** The couple's own story overview as a page of its own. */
export const STORY_OURS_ROUTE = '/story/our-story';
export const RECAP_DETAIL_ROUTE_PATTERN = `${STORY_RECAPS_ROUTE}/:recapId`;
export function recapDetailPath(recapId: string): string {
  return `${STORY_RECAPS_ROUTE}/${encodeURIComponent(recapId)}`;
}
/** Former home of the library and reader, kept as a legacy rewrite. */
export const MORE_PASSPORT_ROUTE = '/more/passport';
/** The one moment editor; the saved kind follows a chosen feeling or milestone. */
export const MEMORY_CREATE_ROUTE = '/story/memories/new';
export const MEMORY_DETAIL_ROUTE_PATTERN = '/story/memories/:memoryId';
export const MEMORY_EDIT_ROUTE_PATTERN = '/story/memories/:memoryId/edit';
export const HEART_MOMENT_CREATE_ROUTE = '/story/heart-moments/new';
export const HEART_MOMENT_DETAIL_ROUTE_PATTERN =
  '/story/heart-moments/:heartMomentId';
export const HEART_MOMENT_EDIT_ROUTE_PATTERN =
  '/story/heart-moments/:heartMomentId/edit';
export const MILESTONE_CREATE_ROUTE = '/story/milestones/new';
export const MILESTONE_DETAIL_ROUTE_PATTERN = '/story/milestones/:milestoneId';
export const MILESTONE_EDIT_ROUTE_PATTERN =
  '/story/milestones/:milestoneId/edit';
export const CHAPTER_CREATE_ROUTE = '/plan/chapters/new';
export const CHAPTER_DETAIL_ROUTE_PATTERN = '/plan/chapters/:chapterId';

/* Planning content -------------------------------------------------------- */

export const WISH_DETAIL_ROUTE_PATTERN = '/plan/wishes/:wishId';
export const PLAN_DETAIL_ROUTE_PATTERN = '/plan/plans/:planId';
export const RESTING_PLAN_ROUTE_PATTERN = '/plan/wishes/:wishId/resting-plan';
export const REMINDER_DETAIL_ROUTE_PATTERN = '/plan/reminders/:reminderId';
export const WISH_CREATE_ROUTE = '/plan/wishes/new';
export const PLAN_CREATE_ROUTE = '/plan/plans/new';

/* More / Organisieren content --------------------------------------------- */

export const PLACE_DETAIL_ROUTE_PATTERN = '/plan/places/:placeId';
export const COLLECTION_DETAIL_ROUTE_PATTERN =
  '/plan/collections/:collectionId';

/* Legacy paths ------------------------------------------------------------ */

/**
 * Paths the client shipped before the route model was decided. They are
 * rewritten by prefix and kept permanently: Deep Links to them have already
 * been shared, and a shared link that stops working is a broken promise rather
 * than a tidy-up.
 */
export const LEGACY_ROUTE_REWRITES = [
  { from: '/dashboard', to: '/today' },
  { from: '/activity', to: ACTIVITY_ROUTE },
  { from: '/planning', to: '/plan' },
  { from: '/people', to: MORE_PEOPLE_ROUTE },
  { from: '/notifications', to: MORE_NOTIFICATIONS_ROUTE },
  { from: '/profile', to: MORE_PROFILE_ROUTE },
  { from: '/settings', to: MORE_SETTINGS_ROUTE },
  { from: '/private', to: MORE_PRIVATE_ROUTE },
  { from: '/memory', to: '/story/memories' },
  { from: '/heart-moment', to: '/story/heart-moments' },
  { from: '/milestone', to: '/story/milestones' },
  // The bare address held the story overview, which has its own page again;
  // everything below it was a recap reader link and still opens that recap.
  {
    from: MORE_PASSPORT_ROUTE,
    to: STORY_RECAPS_ROUTE,
    exact: STORY_OURS_ROUTE,
  },
] as const satisfies readonly { from: string; to: string; exact?: string }[];

/**
 * Rewrites a legacy path, or returns null when the path is already current.
 * Only a whole leading segment is replaced, so `/memory-of-us` is never
 * mistaken for the `/memory` prefix.
 */
export function rewriteLegacyPath(pathname: string): string | null {
  for (const rule of LEGACY_ROUTE_REWRITES) {
    const { from, to } = rule;
    if (pathname === from) return 'exact' in rule ? rule.exact : to;
    if (pathname.startsWith(`${from}/`)) {
      return to + pathname.slice(from.length);
    }
  }
  return null;
}

/**
 * Resolves which primary navigation area is active for a given pathname.
 * Corrects active state for domains that belong to an area conceptually (e.g.
 * chapters belong to Story/Momente, places & collections belong to Mehr)
 * while keeping existing deep links stable without URL migrations.
 */
export function activeNavigationArea(pathname: string): AppRouteId | null {
  if (pathname === SEARCH_ROUTE || pathname === ACTIVITY_ROUTE) return 'more';
  if (pathname === '/today' || pathname.startsWith('/today/')) return 'today';
  if (
    pathname === '/story' ||
    pathname.startsWith('/story/') ||
    pathname.startsWith('/plan/chapters')
  ) {
    return 'story';
  }
  if (pathname === '/games' || pathname.startsWith('/games/')) return 'more';
  // Lists and Notes share one primary destination; their detail pages stay in it.
  if (
    [MORE_COLLECTIONS_ROUTE, MORE_NOTES_ROUTE].some(
      (root) => pathname === root || pathname.startsWith(`${root}/`),
    ) ||
    pathname.startsWith('/plan/collections')
  ) {
    return 'shared';
  }
  if (
    pathname === '/more' ||
    pathname.startsWith('/more/') ||
    pathname.startsWith('/plan/places')
  ) {
    return 'more';
  }
  if (pathname === '/plan' || pathname.startsWith('/plan/')) {
    return 'plan';
  }
  return null;
}

/**
 * The active area while moving through the app (#2063, Product Owner
 * 2026-11-19). Media, Chapters, Years and Recaps belong to Momente but are
 * also listed under Mehr: opened from Mehr (or from a page reached through
 * Mehr), Mehr stays highlighted until the viewer leaves those pages; opened
 * from Momente, Momente stays highlighted. Other paths keep their own area.
 */
export function stickyNavigationArea(
  previous: AppRouteId | null,
  pathname: string,
): AppRouteId | null {
  const area = activeNavigationArea(pathname);
  if (previous === 'more' && area === 'story' && pathname !== '/story')
    return 'more';
  return area;
}

/* Path builders ----------------------------------------------------------- */

export function memoryDetailPath(memoryId: string): string {
  return `/story/memories/${encodeURIComponent(memoryId)}`;
}

export function memoryEditPath(memoryId: string): string {
  return `${memoryDetailPath(memoryId)}/edit`;
}

export function heartMomentDetailPath(heartMomentId: string): string {
  return `/story/heart-moments/${encodeURIComponent(heartMomentId)}`;
}

export function heartMomentEditPath(heartMomentId: string): string {
  return `${heartMomentDetailPath(heartMomentId)}/edit`;
}

export function milestoneDetailPath(milestoneId: string): string {
  return `/story/milestones/${encodeURIComponent(milestoneId)}`;
}

export function milestoneEditPath(milestoneId: string): string {
  return `${milestoneDetailPath(milestoneId)}/edit`;
}

export function storyYearPath(year: number): string {
  return `/story/years/${encodeURIComponent(String(year))}`;
}

export function wishDetailPath(wishId: string): string {
  return `/plan/wishes/${encodeURIComponent(wishId)}`;
}

export function restingPlanPath(wishId: string): string {
  return `${wishDetailPath(wishId)}/resting-plan`;
}

export function planDetailPath(planId: string): string {
  return `/plan/plans/${encodeURIComponent(planId)}`;
}

/** Resolve the unpadded, URL-safe Base64 UUID written into synced events. */
export function planPathFromCalendarLink(pathname: string): string | null {
  const shortId = /^\/p\/([A-Za-z0-9_-]{22})\/?$/.exec(pathname)?.[1];
  if (!shortId) return null;

  const bytes = atob(shortId.replaceAll('-', '+').replaceAll('_', '/'));
  const hex = Array.from(bytes, (byte) =>
    byte.charCodeAt(0).toString(16).padStart(2, '0'),
  ).join('');
  const planId = [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
  return planDetailPath(planId);
}

export function reminderDetailPath(reminderId: string): string {
  return `/plan/reminders/${encodeURIComponent(reminderId)}`;
}

export function placeDetailPath(placeId: string): string {
  return `/plan/places/${encodeURIComponent(placeId)}`;
}

export function chapterDetailPath(chapterId: string): string {
  return `/plan/chapters/${encodeURIComponent(chapterId)}`;
}

/** The large map, showing one Chapter. */
export function chapterMapPath(chapterId: string): string {
  return `${MEMORY_MAP_ROUTE}?${new URLSearchParams({ chapter: chapterId })}`;
}

export function collectionDetailPath(collectionId: string): string {
  return `/plan/collections/${encodeURIComponent(collectionId)}`;
}

export function sharedNoteDetailPath(noteId: string): string {
  return `${MORE_NOTES_ROUTE}/${encodeURIComponent(noteId)}`;
}

export function sharedNoteEditPath(noteId: string): string {
  return `${sharedNoteDetailPath(noteId)}/edit`;
}

/**
 * Former home of the Pro Vibe/Energy insights (#1151). Einblicke was removed
 * and deferred (#2210); the path only redirects old links to More.
 */
export const MORE_INSIGHTS_ROUTE = '/more/insights';
