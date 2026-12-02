import { useQuery, useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChaptersApi } from '../api/generated/apis/ChaptersApi';
import { MilestonesApi } from '../api/generated/apis/MilestonesApi';
import { PeopleApi } from '../api/generated/apis/PeopleApi';
import { PlacesApi } from '../api/generated/apis/PlacesApi';
import { WishesApi } from '../api/generated/apis/WishesApi';
import { ContentVisibility } from '../api/generated/models/ContentVisibility';
import { DateRepeat } from '../api/generated/models/DateRepeat';
import { Configuration } from '../client/apiConfiguration';
import { calculateNextAnniversary } from '../client/relationshipPreview';
import { chapterDetailPath } from '../client/routes';
import type { MilestoneRef } from '../client/storyWaymarks';
import { resolvedLocale, useTranslation } from '../i18n';
import { AppErrorBoundary } from './AppErrorBoundary';
import type { MapLocation } from './PlaceMapCanvas';

/*
 * Further facts for the "Eure Geschichte" information page, read
 * from what the product already knows. Every read is optional: a failed or
 * empty one simply leaves its part of the page out.
 */

const MapCanvas = lazy(() => import('./PlaceMapCanvas'));

const PAGE_LIMIT = 100;
/** A hard stop so a faulty cursor can never loop forever. */
const MAX_PAGES = 30;
const DAY_MS = 86_400_000;
/**
 * How long a read started ahead of its part stays current, so the part that
 * renders a moment later uses it instead of asking again.
 */
const PREFETCHED_FRESH_MS = 10_000;

/** Reads every page, so counts and the map are complete rather than capped. */
async function readAllPages<T>(
  load: (cursor: string | null) => Promise<{
    items: T[];
    nextCursor?: string | null;
  }>,
): Promise<T[]> {
  const items: T[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = await load(cursor);
    items.push(...result.items);
    if (!result.nextCursor) break;
    cursor = result.nextCursor;
  }
  return items;
}

interface StoryScope {
  apiBaseUrl: string;
  accessToken: string;
  accountId: string;
  spaceId: string;
}

function useStoryApis({ apiBaseUrl, accessToken }: StoryScope) {
  return useMemo(() => {
    const configuration = new Configuration({
      basePath: apiBaseUrl,
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    return {
      chapters: new ChaptersApi(configuration),
      milestones: new MilestonesApi(configuration),
      people: new PeopleApi(configuration),
      places: new PlacesApi(configuration),
      wishes: new WishesApi(configuration),
    };
  }, [apiBaseUrl, accessToken]);
}

type StoryApis = ReturnType<typeof useStoryApis>;

/**
 * The page's own reads, one definition each, so the page can start all of
 * them at once (`usePrefetchStoryOverview`) and its parts read the same cache
 * entries when they render.
 */
function storyOverviewQueries(apis: StoryApis, scope: StoryScope) {
  const key = (part: string) =>
    ['story-overview', part, scope.accountId, scope.spaceId] as const;
  return {
    occasions: {
      queryKey: key('occasions'),
      queryFn: () =>
        apis.people.listImportantDatesApiV1SpacesSpaceIdImportantDatesGet({
          spaceId: scope.spaceId,
        }),
      retry: false,
      staleTime: PREFETCHED_FRESH_MS,
    },
    milestones: {
      queryKey: key('milestones'),
      queryFn: () =>
        readAllPages((cursor) =>
          apis.milestones.listMilestones({
            spaceId: scope.spaceId,
            cursor,
            limit: PAGE_LIMIT,
          }),
        ),
      retry: false,
      staleTime: PREFETCHED_FRESH_MS,
    },
    wishes: {
      queryKey: key('wishes'),
      queryFn: () =>
        readAllPages((cursor) =>
          apis.wishes.listWishes({
            spaceId: scope.spaceId,
            cursor,
            limit: PAGE_LIMIT,
            status: 'COMPLETED',
          }),
        ),
      retry: false,
      staleTime: PREFETCHED_FRESH_MS,
    },
    places: {
      queryKey: key('places'),
      queryFn: () =>
        readAllPages((cursor) =>
          apis.places.listMemoryMap({
            spaceId: scope.spaceId,
            cursor,
            limit: PAGE_LIMIT,
          }),
        ),
      retry: false,
      staleTime: PREFETCHED_FRESH_MS,
    },
    chapters: {
      queryKey: key('chapters'),
      queryFn: () =>
        apis.chapters.listChapters({ spaceId: scope.spaceId, limit: 50 }),
      retry: false,
      staleTime: PREFETCHED_FRESH_MS,
    },
  };
}

/**
 * Starts every read of the page at once instead of each part asking only as
 * it renders (they rendered in turn: about a second more on a phone). Pass
 * `enabled` only once the server granted the page, so a revoked entitlement
 * reads none of its parts.
 */
export function usePrefetchStoryOverview(
  scope: StoryScope,
  enabled = true,
): void {
  const queryClient = useQueryClient();
  const apis = useStoryApis(scope);
  const { accountId, spaceId } = scope;
  // biome-ignore lint/correctness/useExhaustiveDependencies: one start per Account, Space and API scope; the scope object itself is new on every render.
  useEffect(() => {
    if (!enabled) return;
    const queries = storyOverviewQueries(apis, scope);
    void queryClient.prefetchQuery(queries.occasions);
    void queryClient.prefetchQuery(queries.milestones);
    void queryClient.prefetchQuery(queries.wishes);
    void queryClient.prefetchQuery(queries.places);
    void queryClient.prefetchQuery(queries.chapters);
  }, [enabled, apis, accountId, spaceId, queryClient]);
}

export interface StoryOccasion {
  key: string;
  label: string;
  date: Date;
  daysRemaining: number;
  /** The account's own private date: shown only on a protected screen (#683). */
  private?: boolean;
}

/** The couple's own upcoming occasions, nearest first. Holidays are not theirs. */
export function useStoryOccasions(
  scope: StoryScope,
  partnerBirthday: { name: string; date: Date | null | undefined } | null,
): { occasions: StoryOccasion[]; loading: boolean } {
  const { t } = useTranslation();
  const apis = useStoryApis(scope);
  const dates = useQuery(storyOverviewQueries(apis, scope).occasions);
  const occasions = useMemo(() => {
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const upcoming: StoryOccasion[] = [];
    const add = (
      key: string,
      label: string,
      date: Date,
      annual: boolean,
      ownPrivate = false,
    ) => {
      const next = annual
        ? calculateNextAnniversary(date, today)?.nextDate
        : date;
      if (!next || next.getTime() < today.getTime()) return;
      upcoming.push({
        key,
        label,
        date: next,
        daysRemaining: Math.round((next.getTime() - today.getTime()) / DAY_MS),
        private: ownPrivate,
      });
    };
    for (const entry of dates.data ?? [])
      add(
        entry.id,
        entry.label,
        entry.date,
        entry.repeats === DateRepeat.ANNUALLY,
        entry.visibility !== ContentVisibility.SHARED,
      );
    if (partnerBirthday?.date)
      add(
        'partner-birthday',
        t('importantDates.partnerBirthdayLabel', {
          name: partnerBirthday.name,
        }),
        partnerBirthday.date,
        true,
      );
    const seen = new Set<string>();
    return upcoming
      .sort((a, b) => a.date.getTime() - b.date.getTime())
      .filter((entry) => {
        const id = `${entry.label}:${entry.date.getTime()}`;
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      })
      .slice(0, 3);
  }, [dates.data, partnerBirthday?.date, partnerBirthday?.name, t]);
  return { occasions, loading: dates.isLoading };
}

/**
 * The couple's own authored Milestones, read across all pages. Milestones are
 * always shared, so both partners derive the same waymarks from them. A failed
 * or pending read yields an empty list and never blocks the page.
 */
export function useStoryMilestones(
  scope: StoryScope,
  { enabled = true }: { enabled?: boolean } = {},
): MilestoneRef[] {
  return useStoryMilestonesRead(scope, { enabled }).milestones;
}

/** The same read, for a page that waits for its first answer. */
export function useStoryMilestonesRead(
  scope: StoryScope,
  { enabled = true }: { enabled?: boolean } = {},
): { milestones: MilestoneRef[]; loading: boolean } {
  const apis = useStoryApis(scope);
  const milestones = useQuery({
    ...storyOverviewQueries(apis, scope).milestones,
    enabled,
  });
  const refs = useMemo(
    () =>
      (milestones.data ?? []).map(({ id, title, happenedOn }) => ({
        id,
        title,
        happenedOn,
      })),
    [milestones.data],
  );
  return { milestones: refs, loading: milestones.isLoading };
}

/** Fulfilled wishes, counted across all pages. */
export function useFulfilledWishes(scope: StoryScope) {
  const apis = useStoryApis(scope);
  const wishes = useQuery(storyOverviewQueries(apis, scope).wishes);
  return {
    fulfilledWishes: wishes.data ? { count: wishes.data.length } : null,
    loading: wishes.isLoading,
  };
}

/**
 * True once `element` comes near the viewport. The map below the fold is the
 * heaviest part of the page, so opening the page does not wait for it.
 */
function useNearViewport<T extends Element>(present: boolean) {
  const ref = useRef<T>(null);
  const [near, setNear] = useState(
    () => typeof IntersectionObserver === 'undefined',
  );
  useEffect(() => {
    const element = ref.current;
    if (near || !present || !element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setNear(true);
      },
      { rootMargin: '300px 0px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [near, present]);
  return { ref, near };
}

/** The couple's places: a small map and the place they return to most. */
export function StoryPlaces(scope: StoryScope) {
  const { t } = useTranslation();
  const apis = useStoryApis(scope);
  const map = useQuery(storyOverviewQueries(apis, scope).places);
  const locations = useMemo(() => {
    const grouped = new Map<string, MapLocation & { memories: Set<string> }>();
    for (const entry of map.data ?? []) {
      const id = `${entry.latitude}:${entry.longitude}`;
      const group = grouped.get(id) ?? {
        id,
        latitude: entry.latitude,
        longitude: entry.longitude,
        label: entry.placeName,
        count: 0,
        memories: new Set<string>(),
      };
      group.memories.add(entry.momentId);
      group.count = group.memories.size;
      grouped.set(id, group);
    }
    return [...grouped.values()];
  }, [map.data]);
  const { ref: mapRef, near } = useNearViewport<HTMLAnchorElement>(
    locations.length > 0,
  );
  if (!locations.length) return null;
  const top = locations.reduce((best, place) =>
    place.count > best.count ? place : best,
  );
  // Frame where most places are instead of the full span: the median centre
  // ignores a single far-away trip that would push everything to the edge.
  const median = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };
  const centre = {
    latitude: median(locations.map((place) => place.latitude)),
    longitude: median(locations.map((place) => place.longitude)),
  };
  const spread = Math.max(
    0.05,
    median(
      locations.map((place) =>
        Math.max(
          Math.abs(place.latitude - centre.latitude),
          Math.abs(place.longitude - centre.longitude),
        ),
      ),
    ),
  );
  // Roughly: one zoom level halves the visible span; 360 degrees at zoom 0.
  const zoom = Math.min(11, Math.max(3, Math.log2(360 / (spread * 6))));
  return (
    <div className="passport-places">
      <h3>{t('relationshipReflections.passport.placesTitle')}</h3>
      <Link
        ref={mapRef}
        className="passport-places-map"
        to="/story/map"
        aria-label={t('memoryMap.title')}
      >
        <AppErrorBoundary
          resetKey={`${scope.spaceId}:${scope.accountId}:story`}
          fallback={null}
        >
          <Suspense fallback={<span className="passport-places-loading" />}>
            {near ? (
              <MapCanvas
                locations={locations}
                initialViewport={{ ...centre, zoom }}
                ariaLabel={t('memoryMap.title')}
              />
            ) : (
              <span className="passport-places-loading" />
            )}
          </Suspense>
        </AppErrorBoundary>
      </Link>
      {top.count > 1 ? (
        <p className="passport-places-top">
          {t('relationshipReflections.passport.topPlace', {
            place: top.label,
          })}
          <span>{t('memoryMap.memoryCount', { count: top.count })}</span>
        </p>
      ) : null}
    </div>
  );
}

/** Chapters as spans on the same axis as the story: from its start to today. */
export function StoryChapters({
  startedOn,
  ...scope
}: StoryScope & { startedOn: Date | null | undefined }) {
  const { t } = useTranslation();
  const apis = useStoryApis(scope);
  const chapters = useQuery(storyOverviewQueries(apis, scope).chapters);
  const rows = useMemo(() => {
    const dated = (chapters.data?.items ?? []).flatMap((chapter) =>
      chapter.startOn ? [{ ...chapter, startOn: chapter.startOn }] : [],
    );
    if (!dated.length) return [];
    const now = Date.now();
    const origin = Math.min(
      startedOn && Number.isFinite(startedOn.getTime())
        ? startedOn.getTime()
        : now,
      ...dated.map((chapter) => chapter.startOn.getTime()),
    );
    const span = Math.max(DAY_MS, now - origin);
    const format = new Intl.DateTimeFormat(resolvedLocale(), {
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
    return dated
      .sort((a, b) => a.startOn.getTime() - b.startOn.getTime())
      .map((chapter) => {
        const start = Math.max(origin, chapter.startOn.getTime());
        const end = Math.min(now, chapter.endOn?.getTime() ?? now);
        return {
          id: chapter.id,
          title: chapter.title,
          range: chapter.endOn
            ? `${format.format(chapter.startOn)} – ${format.format(chapter.endOn)}`
            : format.format(chapter.startOn),
          from: (start - origin) / span,
          // A short chapter still needs a visible mark on the axis.
          width: Math.max(0.03, (Math.max(end, start) - start) / span),
        };
      });
  }, [chapters.data, startedOn]);
  if (!rows.length) return null;
  return (
    <div className="passport-chapters">
      <h4>{t('relationshipReflections.passport.chaptersTitle')}</h4>
      <ul>
        {rows.map((row) => (
          <li key={row.id}>
            <Link to={chapterDetailPath(row.id)}>
              <span className="passport-chapter-title">{row.title}</span>
              <span className="passport-chapter-range">{row.range}</span>
              <span
                className="passport-chapter-track"
                aria-hidden="true"
                style={{
                  ['--passport-from' as string]: String(
                    Math.min(row.from, 1 - row.width),
                  ),
                  ['--passport-width' as string]: String(row.width),
                }}
              />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
