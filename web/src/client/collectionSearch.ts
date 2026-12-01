import {
  type InfiniteData,
  keepPreviousData,
  onlineManager,
  type QueryClient,
  useInfiniteQuery,
} from '@tanstack/react-query';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { CollectionDetail } from '../api/generated/models/CollectionDetail';
import type { CollectionItemDetail } from '../api/generated/models/CollectionItemDetail';
import type { CollectionScope } from '../api/generated/models/CollectionScope';
import type { CollectionSearchPage } from '../api/generated/models/CollectionSearchPage';
import type { CollectionSearchResult } from '../api/generated/models/CollectionSearchResult';
import { isClientOnline } from './connectivity';
import { clientProblemKind, normalizeClientError } from './problemDetails';
import type { SharedPlanningApis } from './sharedPlanning';

/** The server refuses longer queries. */
export const COLLECTION_SEARCH_MAX_LENGTH = 200;
const PAGE_SIZE = 20;
const DEBOUNCE_MS = 250;

/** An answer keeps the query it belongs to, so its hits are marked correctly. */
type SearchPage = CollectionSearchPage & { query: string };
type SearchData = InfiniteData<SearchPage, string | null>;

/** One character at a time, so a marked part maps back to the authored text. */
function foldCharacter(character: string): string {
  return character
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/ß/g, 'ss');
}

/** Case and accents do not matter, as in the search of Plans and Wishes. */
function fold(value: string): string {
  return Array.from(value, foldCharacter).join('');
}

export function highlightParts(
  text: string,
  query: string,
): { text: string; hit: boolean }[] {
  const needle = fold(query).trim();
  if (!needle) return [{ text, hit: false }];
  let folded = '';
  // For every folded unit, where its authored character starts and ends.
  const starts: number[] = [];
  const ends: number[] = [];
  let offset = 0;
  for (const character of text) {
    const part = foldCharacter(character);
    // A combining mark belongs to the character before it.
    if (!part && ends.length > 0) {
      const end = ends.at(-1);
      for (let i = ends.length - 1; i >= 0 && ends[i] === end; i -= 1)
        ends[i] = offset + character.length;
    }
    for (let i = 0; i < part.length; i += 1) {
      starts.push(offset);
      ends.push(offset + character.length);
    }
    folded += part;
    offset += character.length;
  }
  const parts: { text: string; hit: boolean }[] = [];
  let shown = 0;
  let from = folded.indexOf(needle);
  while (from >= 0) {
    const start = Math.max(starts[from], shown);
    const end = ends[from + needle.length - 1];
    if (start > shown)
      parts.push({ text: text.slice(shown, start), hit: false });
    if (end > start) parts.push({ text: text.slice(start, end), hit: true });
    shown = Math.max(shown, end);
    from = folded.indexOf(needle, from + needle.length);
  }
  if (shown < text.length) parts.push({ text: text.slice(shown), hit: false });
  return parts;
}

/** The same question over lists that are already here, for a missing connection. */
export function searchLoadedCollections(
  collections: readonly CollectionDetail[],
  query: string,
): CollectionSearchResult[] {
  const needle = fold(query).trim();
  if (!needle) return [];
  return collections
    .map((collection) => ({
      collection,
      matchedItemIds: collection.items
        .filter((item) => fold(item.title).includes(needle))
        .map((item) => item.id),
    }))
    .filter(
      (result) =>
        result.matchedItemIds.length > 0 ||
        fold(result.collection.title).includes(needle),
    );
}

// Not below the overview's key: the paged overview caches are kept on the
// device and re-read after every write. A search lives in memory only, and a
// ticked hit must stay where it is.
const searchKey = (spaceId: string) =>
  ['m5-s3', 'collection-search', spaceId] as const;

/** Show a changed entry in every open search without asking the server again. */
export function patchSearchedItem(
  client: QueryClient,
  spaceId: string,
  collectionId: string,
  itemId: string,
  patch: Partial<CollectionItemDetail>,
): void {
  client.setQueriesData<SearchData>(
    { queryKey: searchKey(spaceId) },
    (data) =>
      data && {
        ...data,
        pages: data.pages.map((page) => ({
          ...page,
          items: page.items.map((result) =>
            result.collection.id !== collectionId
              ? result
              : {
                  ...result,
                  collection: {
                    ...result.collection,
                    items: result.collection.items.map((item) =>
                      item.id === itemId ? { ...item, ...patch } : item,
                    ),
                  },
                },
          ),
        })),
      },
  );
}

/** Read open searches again: all of them, or only those still on their way. */
export function rereadCollectionSearch(
  client: QueryClient,
  spaceId: string,
  onlyRunning = false,
): void {
  void client.invalidateQueries({
    queryKey: searchKey(spaceId),
    predicate: (query) =>
      !onlyRunning || query.state.fetchStatus === 'fetching',
  });
}

function useClientOnline(): boolean {
  return useSyncExternalStore(
    (notify) => onlineManager.subscribe(notify),
    isClientOnline,
    isClientOnline,
  );
}

function useSettled(value: string): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (!value) {
      setSettled(value);
      return;
    }
    const timer = setTimeout(() => setSettled(value), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}

export interface CollectionSearchState {
  query: string;
  results: CollectionSearchResult[];
  collectionCount: number;
  itemCount: number;
  elsewhereCount: number;
  /** An answer to the current query is still missing. */
  waiting: boolean;
  /** Only the loaded lists could be searched. */
  offline: boolean;
  error: unknown;
  retry: () => void;
  pages: ReturnType<typeof useSearchPages>;
}

function useSearchPages(
  apis: SharedPlanningApis,
  spaceId: string,
  scope: CollectionScope,
  query: string,
) {
  return useInfiniteQuery({
    queryKey: [...searchKey(spaceId), scope, query],
    queryFn: async ({ pageParam, signal }): Promise<SearchPage> => {
      try {
        const page = await apis.collections.searchCollections(
          {
            spaceId,
            collectionSearchRequest: {
              query,
              scope,
              cursor: pageParam,
              limit: PAGE_SIZE,
            },
          },
          { signal },
        );
        return { ...page, query };
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    enabled: Boolean(query),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    // While typing, the last answer of this Space and status stays in view.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === spaceId &&
      previousQuery.queryKey[3] === scope
        ? keepPreviousData(previous)
        : undefined,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

/**
 * The search of the lists overview. `null` while nothing is searched. Every
 * query has its own cache entry, so a late answer cannot replace a newer one.
 */
export function useCollectionSearch({
  apis,
  spaceId,
  scope,
  query,
  loaded,
}: {
  apis: SharedPlanningApis;
  spaceId: string;
  scope: CollectionScope;
  query: string;
  /** What the overview has loaded for this status. */
  loaded: readonly CollectionDetail[];
}): CollectionSearchState | null {
  const online = useClientOnline();
  const settled = useSettled(query);
  const pages = useSearchPages(apis, spaceId, scope, settled);
  if (!query) return null;
  const retry = () => void pages.refetch();
  const kind = pages.error ? clientProblemKind(pages.error) : null;
  if (!online || (settled === query && kind === 'offline')) {
    const results = searchLoadedCollections(loaded, query);
    return {
      query,
      results,
      collectionCount: results.length,
      itemCount: results.reduce(
        (sum, result) => sum + result.matchedItemIds.length,
        0,
      ),
      elsewhereCount: 0,
      waiting: false,
      offline: true,
      error: null,
      retry,
      pages,
    };
  }
  const denied =
    kind === 'unauthorized' || kind === 'permission' || kind === 'notFound';
  const data = denied ? undefined : pages.data;
  const first = data?.pages[0];
  return {
    query: first?.query ?? query,
    results: data?.pages.flatMap((page) => page.items) ?? [],
    collectionCount: first?.matchedCollectionCount ?? 0,
    itemCount: first?.matchedItemCount ?? 0,
    elsewhereCount: first?.elsewhereCollectionCount ?? 0,
    waiting: settled !== query || pages.isPending || pages.isPlaceholderData,
    offline: false,
    error: pages.error,
    retry,
    pages,
  };
}
