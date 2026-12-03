import { useSyncExternalStore } from 'react';
import type { SpaceConfigurationView } from '../api/generated/models/SpaceConfigurationView';
import type { EimirIconName } from '../components/EimirIcon';
import {
  DATE_IDEAS_ROUTE,
  GAMES_GARDEN_ROUTE,
  MEMORY_MAP_ROUTE,
  MORE_COLLECTIONS_ROUTE,
  MORE_NOTES_ROUTE,
  MORE_PEOPLE_ROUTE,
  STORY_YEARS_ROUTE,
} from './routes';
import { PRIVATE_AREA_ROOT_PATH } from './privateArea';

/*
 * The app tour (Product Owner, 2026-12-03): an optional walk through
 * the app in five stations, one per bottom tab. It is entered from the
 * closing card of the guided start on Wir or from More > App and account, never
 * on its own, and it has no coach marks over the app.
 *
 * Names and lines reuse the app's own texts wherever a destination already
 * has one (Mehr subtitles, list templates, settings); the rest lives in
 * `appTour.lines`.
 */

/** The primary tab a station belongs to (the route ids of the bottom tabs). */
export type AppTourTab = 'today' | 'story' | 'plan' | 'shared' | 'more';

/** Shared modules a couple can switch off (Settings > Shared features). */
export type AppTourModule = keyof Pick<
  SpaceConfigurationView,
  'vibeCheckEnabled' | 'supportGesturesEnabled'
>;

export interface AppTourFeature {
  id: string;
  icon: EimirIconName;
  titleKey: string;
  lineKey: string;
  /** Interpolations of the line, as further translation keys. */
  lineKeyOptions?: Record<string, string>;
  to: string;
  /** Left out while the couple switched this shared module off. */
  module?: AppTourModule;
  /** Shows the same Pro mark as its row in Mehr. */
  pro?: boolean;
}

export interface AppTourStation {
  tab: AppTourTab;
  eyebrowKey: string;
  headingKey: string;
  icon: EimirIconName;
  features: readonly AppTourFeature[];
}

export const APP_TOUR_STATIONS: readonly AppTourStation[] = [
  {
    tab: 'today',
    eyebrowKey: 'navigation.today',
    headingKey: 'appTour.headings.today',
    icon: 'wir',
    features: [
      {
        id: 'vibe',
        icon: 'vibe',
        titleKey: 'profileIdentity.vibeCheckTitle',
        lineKey: 'appTour.lines.vibe',
        to: '/today',
        module: 'vibeCheckEnabled',
      },
      {
        id: 'news',
        icon: 'neu',
        titleKey: 'wirNotices.title',
        lineKey: 'appTour.lines.news',
        to: '/today',
      },
      {
        id: 'thinking',
        icon: 'denken',
        titleKey: 'profileIdentity.supportGesturesTitle',
        lineKey: 'profileIdentity.supportGesturesIntro',
        to: '/today',
        module: 'supportGesturesEnabled',
      },
    ],
  },
  {
    tab: 'story',
    eyebrowKey: 'navigation.story',
    headingKey: 'more.groups.moments',
    icon: 'momente',
    features: [
      {
        id: 'diary',
        icon: 'erinnerungen',
        titleKey: 'story.tabTimeline',
        lineKey: 'appTour.lines.diary',
        to: '/story',
      },
      {
        id: 'map',
        icon: 'orte',
        titleKey: 'memoryMap.title',
        lineKey: 'appTour.lines.map',
        to: MEMORY_MAP_ROUTE,
        pro: true,
      },
      {
        id: 'years',
        icon: 'highlights',
        titleKey: 'more.destinations.yearsAndRecaps',
        lineKey: 'more.subtitles.yearsAndRecaps',
        to: STORY_YEARS_ROUTE,
      },
    ],
  },
  {
    tab: 'plan',
    eyebrowKey: 'navigation.plan',
    headingKey: 'appTour.headings.plan',
    icon: 'planen',
    features: [
      {
        id: 'plans',
        icon: 'planen',
        titleKey: 'm5s3.overview.segmentPlans',
        lineKey: 'appTour.lines.plans',
        to: '/plan#plans',
      },
      {
        id: 'wishes',
        icon: 'wuensche',
        titleKey: 'm5s3.overview.segmentWishes',
        lineKey: 'appTour.lines.wishes',
        to: '/plan#wishes',
      },
      {
        id: 'calendar',
        icon: 'kalender',
        titleKey: 'importantDates.heading',
        lineKey: 'appTour.lines.calendar',
        to: '/plan#dates',
      },
      {
        id: 'ideas',
        icon: 'sparkle',
        titleKey: 'dateIdeas.title',
        lineKey: 'appTour.lines.ideas',
        to: DATE_IDEAS_ROUTE,
        pro: true,
      },
    ],
  },
  {
    tab: 'shared',
    eyebrowKey: 'navigation.shared',
    headingKey: 'appTour.headings.shared',
    icon: 'listen',
    features: [
      {
        id: 'shopping',
        icon: 'cart',
        titleKey: 'm5s3.collection.kind.SHOPPING',
        lineKey: 'm5s3.collection.templates.SHOPPING.hint',
        to: MORE_COLLECTIONS_ROUTE,
      },
      {
        id: 'todo',
        icon: 'checklist',
        titleKey: 'm5s3.collection.kind.TODO',
        lineKey: 'm5s3.collection.templates.TODO.hint',
        to: MORE_COLLECTIONS_ROUTE,
      },
      {
        id: 'notes',
        icon: 'notes',
        titleKey: 'navigation.sharedNotes',
        lineKey: 'appTour.lines.notes',
        to: MORE_NOTES_ROUTE,
      },
    ],
  },
  {
    tab: 'more',
    eyebrowKey: 'navigation.more',
    headingKey: 'appTour.headings.more',
    icon: 'mehr',
    features: [
      {
        id: 'games',
        icon: 'spiele',
        titleKey: 'navigation.games',
        lineKey: 'more.subtitles.games',
        to: '/games',
        pro: true,
      },
      {
        id: 'garden',
        icon: 'ziele',
        titleKey: 'games.entries.garden.title',
        lineKey: 'games.entries.garden.description',
        to: GAMES_GARDEN_ROUTE,
        pro: true,
      },
      {
        id: 'private',
        icon: 'nurfuer',
        titleKey: 'more.private.title',
        lineKey: 'more.subtitles.private',
        lineKeyOptions: { visibility: 'more.visibility.onlyYou' },
        to: PRIVATE_AREA_ROOT_PATH,
      },
      {
        id: 'people',
        icon: 'gemeinsam',
        titleKey: 'more.people.title',
        lineKey: 'more.subtitles.people',
        to: MORE_PEOPLE_ROUTE,
      },
    ],
  },
];

/**
 * The stations this couple sees: features of switched-off shared modules are
 * left out, and so is a station that ends up empty. Without a known
 * configuration (still loading, alone in the Space, unavailable) every
 * module counts as on, like the server default.
 */
export function appTourStations(
  configuration?: Pick<SpaceConfigurationView, AppTourModule> | null,
  stations: readonly AppTourStation[] = APP_TOUR_STATIONS,
): AppTourStation[] {
  return stations
    .map((station) => ({
      ...station,
      features: station.features.filter(
        (feature) =>
          !feature.module || !configuration || configuration[feature.module],
      ),
    }))
    .filter((station) => station.features.length > 0);
}

/* The open tour ----------------------------------------------------------- */

let open = false;
const listeners = new Set<() => void>();

function publish(next: boolean): void {
  if (next === open) return;
  open = next;
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Entry points ask for the tour here; the shell's `AppTourHost` shows it. */
export function openAppTour(): void {
  publish(true);
}

export function closeAppTour(): void {
  publish(false);
}

export function isAppTourOpen(): boolean {
  return open;
}

export function useAppTourOpen(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => open,
    () => false,
  );
}

/** The tab the open tour points at, published for the bottom navigation. */
let highlightedTab: AppTourTab | null = null;
const tabListeners = new Set<() => void>();

export function setAppTourTab(tab: AppTourTab | null): void {
  if (tab === highlightedTab) return;
  highlightedTab = tab;
  for (const listener of [...tabListeners]) listener();
}

export function useAppTourTab(): AppTourTab | null {
  return useSyncExternalStore(
    (listener) => {
      tabListeners.add(listener);
      return () => {
        tabListeners.delete(listener);
      };
    },
    () => highlightedTab,
    () => null,
  );
}

/** Test seam: close the tour and forget the highlighted tab. */
export function resetAppTourForTests(): void {
  open = false;
  highlightedTab = null;
}
