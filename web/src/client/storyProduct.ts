import type { GetStoryTimelineRequest } from '../api/generated/apis/StoryApi';
import type { StoryItem } from '../api/generated/models/StoryItem';
import {
  StoryKind,
  type StoryKind as StoryKindValue,
} from '../api/generated/models/StoryKind';
import {
  StoryOrder,
  type StoryOrder as StoryOrderValue,
} from '../api/generated/models/StoryOrder';
import type { StoryPage } from '../api/generated/models/StoryPage';
import { interleaveDiaryEntries } from './diaryEntries';

export interface StoryFilters {
  kind: StoryKindValue | null;
  year: number | null;
  order: StoryOrderValue;
}

export const DEFAULT_STORY_FILTERS: StoryFilters = {
  kind: null,
  year: null,
  order: StoryOrder.DESC,
};

export function parseStoryYear(raw: string | undefined): number | null {
  if (!raw || !/^\d{4}$/.test(raw)) return null;
  const year = Number(raw);
  return year >= 1900 && year <= 2100 ? year : null;
}

export function storyYearFilters(year: number | null): StoryFilters {
  return { kind: null, year, order: StoryOrder.ASC };
}

export function storyYearsIndexRequest(
  spaceId: string,
): GetStoryTimelineRequest {
  return {
    spaceId,
    order: StoryOrder.DESC,
    limit: 1,
    includeChapters: true,
    includeYearPhotos: true,
  };
}

function isStoryKind(value: string | null): value is StoryKindValue {
  return (
    value !== null && Object.values(StoryKind).includes(value as StoryKindValue)
  );
}

export function parseStoryFilters(search: URLSearchParams): StoryFilters {
  const kindValue = search.get('type');
  const yearValue = search.get('year');
  const parsedYear = yearValue ? Number(yearValue) : Number.NaN;
  const order =
    search.get('order') === StoryOrder.ASC ? StoryOrder.ASC : StoryOrder.DESC;

  return {
    kind: isStoryKind(kindValue) ? kindValue : null,
    year: Number.isInteger(parsedYear) && parsedYear > 0 ? parsedYear : null,
    order,
  };
}

export function storyFiltersToSearch(filters: StoryFilters): URLSearchParams {
  const search = new URLSearchParams();
  if (filters.kind) search.set('type', filters.kind);
  if (filters.year) search.set('year', String(filters.year));
  if (filters.order === StoryOrder.ASC) search.set('order', StoryOrder.ASC);
  return search;
}

export function storyCacheResourceId(filters: StoryFilters): string {
  return [
    'diary-v2',
    filters.kind ?? 'ALL',
    filters.year ?? 'ALL',
    filters.order,
  ].join(':');
}

export function storyRequest(
  spaceId: string,
  filters: StoryFilters,
  cursor: string | null,
): GetStoryTimelineRequest {
  return {
    spaceId,
    type: filters.kind ? [filters.kind] : undefined,
    includeChapters: filters.kind ? undefined : true,
    year: filters.year ?? undefined,
    order: filters.order,
    cursor: cursor ?? undefined,
    limit: 25,
  };
}

/**
 * The year page's read: the diary request for one year, whose first page
 * also carries the year photos, so the year film never stands without one.
 */
export function storyYearPageRequest(
  spaceId: string,
  year: number,
  cursor: string | null,
): GetStoryTimelineRequest {
  return {
    ...storyRequest(spaceId, storyYearFilters(year), cursor),
    includeYearPhotos: cursor === null ? true : undefined,
  };
}

/** The year page's own cache entry; the diary's never carries year photos. */
export function storyYearCacheResourceId(year: number): string {
  return `years:${storyCacheResourceId(storyYearFilters(year))}`;
}

export function aggregateStoryPages(pages: StoryPage[]): StoryPage {
  const lastPage = pages.at(-1);
  const entries = [
    ...new Map(
      pages
        .flatMap((page) =>
          interleaveDiaryEntries(page.items, page.chapterMarkers ?? []),
        )
        .map((entry) => [
          entry.type === 'chapter'
            ? `chapter-${entry.chapter.id}`
            : storyItemKey(entry.item),
          entry,
        ]),
    ).values(),
  ];
  return {
    items: entries.flatMap((entry) =>
      entry.type === 'story' ? [entry.item] : [],
    ),
    chapterMarkers: entries.flatMap((entry, position) =>
      entry.type === 'chapter' ? [{ ...entry.chapter, position }] : [],
    ),
    chapterPeriods: [
      ...new Map(
        pages
          .flatMap((page) => page.chapterPeriods ?? [])
          .map((chapter) => [chapter.id, chapter]),
      ).values(),
    ],
    hasMore: lastPage?.hasMore ?? false,
    nextCursor: lastPage?.nextCursor ?? null,
    availableYears: pages[0]?.availableYears ?? [],
    // Year photos arrive with the first page only.
    yearPhotos: pages[0]?.yearPhotos ?? [],
    // #2483: Moments an open game keeps out of the Timeline, counted once.
    hiddenDuringGame: pages[0]?.hiddenDuringGame ?? 0,
    // The whole-diary month index arrives with the first page only.
    monthIndex: pages[0]?.monthIndex ?? null,
  };
}

export function storyItemKey(item: StoryItem): string {
  switch (item.kind) {
    case 'MEMORY':
      return `memory-${item.memory.id}`;
    case 'HEART_MOMENT':
      return `heart-${item.heartMoment.id}`;
    case 'MILESTONE':
      return `milestone-${item.milestone.id}`;
  }
}

export function selectFeaturedStoryItem(
  items: StoryItem[],
  date: Date = new Date(),
): StoryItem | null {
  if (!items || items.length === 0) return null;

  const memoriesWithMedia = items.filter(
    (item) => item.kind === 'MEMORY' && item.memory.attachments.length > 0,
  );
  const heartMoments = items.filter((item) => item.kind === 'HEART_MOMENT');

  let pool: StoryItem[];
  if (memoriesWithMedia.length > 0) {
    pool = memoriesWithMedia;
  } else if (heartMoments.length > 0) {
    pool = heartMoments;
  } else {
    pool = items;
  }

  if (pool.length === 0) return null;
  if (pool.length === 1) return pool[0];

  const sortedPool = [...pool].sort((a, b) =>
    storyItemKey(a).localeCompare(storyItemKey(b)),
  );

  const dayOrdinal = Math.floor(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) /
      86_400_000,
  );

  const index =
    ((dayOrdinal % sortedPool.length) + sortedPool.length) % sortedPool.length;
  return sortedPool[index];
}
