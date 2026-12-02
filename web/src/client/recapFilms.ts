import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import type { RecapsApi } from '../api/generated/apis/RecapsApi';
import type { RecapOverview } from '../api/generated/models/RecapOverview';
import type { RecapView } from '../api/generated/models/RecapView';
import { normalizeClientError } from './problemDetails';
import { recapPeriodKey, recapPeriodLabel } from './recaps';

const POLL_WINDOW_MS = 120_000;
/** Earlier periods arrive in server-paced batches; a calm cadence is enough. */
const PREPARING_POLL_MS = 15_000;
const PREPARING_WINDOW_MS = 30 * 60_000;
const PAGE_SIZE = 24;
const MAX_PAGES = 10;
/** The page waits this long for its films, so nothing is pushed down later. */
const APPEAR_MS = 1_500;

/**
 * One film per period, newest first: ready editions without a newer version.
 * The earlier version stays reachable from the newer one's own menu.
 */
export function currentFilms(editions: readonly RecapView[]): RecapView[] {
  const films = new Map<string, RecapView>();
  for (const edition of editions) {
    if (edition.status !== 'READY' || edition.supersededById) continue;
    const key = recapPeriodKey(edition);
    if (!films.has(key)) films.set(key, edition);
  }
  return [...films.values()].sort(
    (a, b) => b.year - a.year || (b.month ?? 0) - (a.month ?? 0),
  );
}

/** A film is called what its highlight is called, like in its opening scene. */
export function filmTitle(
  film: Pick<RecapView, 'headline' | 'sources' | 'kind' | 'year' | 'month'>,
  locale: string,
): string {
  const source = film.sources.find((item) => item.available);
  return (
    film.headline || source?.title?.trim() || recapPeriodLabel(film, locale)
  );
}

/** Only a photo that may be shown without asking stands on a card. */
export function filmPhoto(film: Pick<RecapView, 'sources'>) {
  return film.sources.find(
    (source) =>
      source.available &&
      source.previewAttachmentId &&
      source.previewIsSensitive === false,
  );
}

export interface RecapFilms {
  canCompose: boolean;
  films: RecapView[];
  /** Periods whose film is still being put together. */
  preparing: number;
  paused: boolean;
}

async function readAll(
  api: RecapsApi,
  spaceId: string,
  filter: { kind?: 'MONTH' | 'YEAR'; year?: number },
  signal: AbortSignal,
): Promise<RecapOverview> {
  let result: RecapOverview | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const next = await api.getRecapOverview(
      { spaceId, offset: page * PAGE_SIZE, ...filter },
      { signal },
    );
    result = result
      ? { ...next, editions: [...result.editions, ...next.editions] }
      : next;
    if (!next.hasMore) break;
  }
  return result as RecapOverview;
}

/**
 * The films of one year, or for the overview every year film and the newest
 * monthly ones. Nothing is cached beyond the page: films are authorized anew
 * on every visit. With Pro, missing periods are prepared once per visit.
 */
export function useRecapFilms({
  api,
  accountId,
  spaceId,
  year,
}: {
  api?: RecapsApi;
  accountId: string;
  spaceId: string;
  year?: number | null;
}) {
  const client = useQueryClient();
  const started = useRef(Date.now());
  const prepared = useRef(false);
  const overview = year === undefined;
  const query = useQuery({
    queryKey: ['relationship-recaps', accountId, spaceId, year ?? 'overview'],
    enabled: Boolean(api) && year !== null,
    queryFn: async ({ signal }): Promise<RecapFilms> => {
      if (!api) throw new Error('Films are unavailable.');
      try {
        const pages = overview
          ? await Promise.all([
              readAll(api, spaceId, { kind: 'YEAR' }, signal),
              api.getRecapOverview({ spaceId, kind: 'MONTH' }, { signal }),
            ])
          : [await readAll(api, spaceId, { year: year ?? undefined }, signal)];
        const editions = pages.flatMap((page) => page.editions);
        const unready = new Set(
          editions
            .filter((item) => item.status === 'PENDING')
            .map(recapPeriodKey),
        );
        for (const period of pages[0].periods)
          if (overview || period.year === year)
            unready.add(recapPeriodKey(period));
        return {
          canCompose: pages[0].canCompose,
          films: currentFilms(editions),
          preparing: pages[0].canCompose ? unready.size : 0,
          paused: editions.some((item) => item.status === 'PAUSED'),
        };
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    retry: false,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchInterval: (state) => {
      if (!state.state.data?.preparing) return false;
      const elapsed = Date.now() - started.current;
      if (
        elapsed >= PREPARING_WINDOW_MS ||
        document.visibilityState === 'hidden'
      )
        return false;
      return elapsed < POLL_WINDOW_MS ? 5_000 : PREPARING_POLL_MS;
    },
  });
  const allowed = query.data?.canCompose === true;
  useEffect(() => {
    if (!api || !allowed || !overview || prepared.current) return;
    prepared.current = true;
    const controller = new AbortController();
    void api
      .prepareRelationshipRecaps({ spaceId }, { signal: controller.signal })
      .then(() =>
        client.invalidateQueries({
          queryKey: ['relationship-recaps', accountId, spaceId],
        }),
      )
      // The server also prepares periods by itself; the existing films stay.
      .catch(() => undefined);
    return () => controller.abort();
  }, [allowed, api, overview, spaceId, accountId, client]);

  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setLate(true), APPEAR_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return {
    data: query.data,
    isError: query.isError,
    isFetching: query.isFetching,
    /** An unanswered read never holds the couple's own moments back. */
    settled:
      !api || query.isFetched || late || query.fetchStatus !== 'fetching',
    retry: () => void query.refetch(),
  };
}
