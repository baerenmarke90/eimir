import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import type { PlacesApi } from '../api/generated/apis/PlacesApi';
import type { PlaceDetail } from '../api/generated/models/PlaceDetail';
import type { PlacePhoto } from '../api/generated/models/PlacePhoto';
import type { PlaceRecent } from '../api/generated/models/PlaceRecent';
import type { PlaceMatchedMoment } from '../api/generated/models/PlaceMatchedMoment';
import { authorSummaryQueryKeys } from './authorSummaryConsumers';

/** Below this number of Places the overview is a plain list without search. */
export const PLACES_SEARCH_THRESHOLD = 10;

export type PlaceRow = PlaceDetail & {
  /** Heading of the city group; null for Places without a city. */
  group: string | null;
  matchedMoment: PlaceMatchedMoment | null;
  momentCount: number;
  latestOn: Date | null;
  photo: PlacePhoto | null;
};

export type PlacesOverview = {
  items: PlaceRow[];
  grouped: boolean;
  total: number;
  cities: string[];
  /** Most recently experienced Places with a photo; first page only. */
  recent: PlaceRecent[];
  nextCursor: string | null;
};

export type PlaceScope = 'ACTIVE' | 'ARCHIVED' | 'ALL';

/** One page, flattened so every reader of cached Place pages keeps its shape. */
export async function fetchPlacesOverview(
  api: PlacesApi,
  request: {
    spaceId: string;
    scope: PlaceScope;
    q?: string;
    cursor: string | null;
    limit: number;
  },
  signal?: AbortSignal,
): Promise<PlacesOverview> {
  const page = await api.getPlacesOverview(
    { ...request, cursor: request.cursor ?? undefined },
    { signal },
  );
  return {
    items: page.items.map((item) => ({
      ...item.place,
      group: item.city,
      matchedMoment: item.matchedMoment,
      momentCount: item.momentCount ?? 0,
      latestOn: item.latestOn ?? null,
      photo: item.preview ?? null,
    })),
    grouped: page.grouped,
    total: page.total,
    cities: page.cities,
    recent: page.recent ?? [],
    nextCursor: page.nextCursor,
  };
}

/** Rows in the order they arrived, split at each new group. */
export function placeGroups(
  rows: readonly PlaceRow[],
): { group: string | null; rows: PlaceRow[] }[] {
  const groups: { group: string | null; rows: PlaceRow[] }[] = [];
  for (const row of rows) {
    const last = groups.at(-1);
    if (last && last.group === row.group) last.rows.push(row);
    else groups.push({ group: row.group, rows: [row] });
  }
  return groups;
}

/** City suggestions from an overview that is already loaded. */
export function loadedPlaceCities(
  queryClient: QueryClient,
  spaceId: string,
): string[] {
  const pages = queryClient
    .getQueriesData<InfiniteData<Partial<PlacesOverview>>>({
      queryKey: authorSummaryQueryKeys.placesOverview(spaceId),
    })
    .flatMap(([, data]) => data?.pages ?? []);
  return [...new Set(pages.flatMap((page) => page.cities ?? []))].sort((a, b) =>
    a.localeCompare(b),
  );
}

/** The month of a calendar day; the year only when it is not the current one. */
export function placeMonth(day: Date, locale: string, now = new Date()) {
  return new Intl.DateTimeFormat(locale, {
    month: 'long',
    year: day.getUTCFullYear() === now.getFullYear() ? undefined : 'numeric',
    timeZone: 'UTC',
  }).format(day);
}
