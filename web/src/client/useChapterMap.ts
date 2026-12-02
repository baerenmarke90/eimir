import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { ChapterMapEntry } from '../api/generated/models/ChapterMapEntry';
import type { MappedChapter } from '../api/generated/models/MappedChapter';
import { authorSummaryQueryKeys } from './authorSummaryConsumers';
import { chapterRoute } from './chapterMap';
import { normalizeClientError } from './problemDetails';
import type { SharedPlanningApis } from './sharedPlanning';

/** A bound on the pages one map reads; a cursor never loops. */
const MAX_PAGES = 10;

async function allPages<T>(
  load: (
    cursor: string | null,
  ) => Promise<{ items: T[]; nextCursor: string | null }>,
): Promise<T[]> {
  try {
    const items: T[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < MAX_PAGES; page++) {
      const result = await load(cursor);
      items.push(...result.items);
      cursor = result.nextCursor;
      if (!cursor) break;
    }
    return items;
  } catch (error) {
    throw await normalizeClientError(error);
  }
}

type Scope = {
  apis: SharedPlanningApis;
  spaceId: string;
  accountId?: string;
  apiBaseUrl?: string;
};

/** The shared moments of one Chapter at their places, as stations. */
export function useChapterMap(
  { apis, spaceId, accountId, apiBaseUrl }: Scope,
  chapterId: string | null | undefined,
) {
  const query = useQuery({
    queryKey: [
      ...authorSummaryQueryKeys.memoryMap(spaceId),
      'chapter',
      chapterId,
      accountId,
      apiBaseUrl,
    ],
    queryFn: ({ signal }) =>
      allPages<ChapterMapEntry>((cursor) =>
        apis.places.listChapterMap(
          { spaceId, chapterId: chapterId as string, cursor, limit: 100 },
          { signal },
        ),
      ),
    enabled: Boolean(chapterId),
    retry: false,
  });
  const route = useMemo(
    () => (query.data ? chapterRoute(query.data) : null),
    [query.data],
  );
  return { query, route };
}

/** The Chapters the map can show, read when its filter is opened. */
export function useMappedChapters(
  { apis, spaceId, accountId, apiBaseUrl }: Scope,
  enabled: boolean,
) {
  return useQuery({
    queryKey: [
      ...authorSummaryQueryKeys.memoryMap(spaceId),
      'chapters',
      accountId,
      apiBaseUrl,
    ],
    queryFn: ({ signal }) =>
      allPages<MappedChapter>((cursor) =>
        apis.places.listMappedChapters(
          { spaceId, cursor, limit: 50 },
          { signal },
        ),
      ),
    enabled,
    retry: false,
  });
}
