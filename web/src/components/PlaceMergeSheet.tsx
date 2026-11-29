import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { type RefObject, useEffect, useId, useRef, useState } from 'react';
import type { PlaceDetail } from '../api/generated/models/PlaceDetail';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import { assertOnlineWrite } from '../client/connectivity';
import {
  clientProblemKind,
  normalizeClientError,
} from '../client/problemDetails';
import { fetchPlacesOverview } from '../client/placesOverview';
import {
  planningIfMatch,
  type SharedPlanningApis,
} from '../client/sharedPlanning';
import { useTranslation } from '../i18n';
import { AutoLoadMore } from './AutoLoadMore';
import { SearchField } from './CollapsibleSearch';
import { ProblemState } from './ProblemState';
import { ShortTaskSheet, type ShortTaskSheetHandle } from './ShortTaskSheet';
import { UiState } from './UiState';
import './PlaceMergeSheet.css';

const PAGE_SIZE = 50;
const SEARCH_DELAY_MS = 250;

async function apiCall<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    throw await normalizeClientError(error);
  }
}

type Choice = Pick<PlaceDetail, 'id' | 'name' | 'address' | 'archived'>;

/**
 * Merge this Place with another one: choose the other, choose which remains,
 * read what happens, confirm. It cannot be undone, so both Places are read
 * again before the question and their versions travel with the answer.
 */
export function PlaceMergeSheet({
  open,
  apis,
  spaceId,
  place,
  restoreFocusRef,
  sheetRef,
  onClose,
  onMerged,
}: {
  open: boolean;
  apis: Pick<SharedPlanningApis, 'places'>;
  spaceId: string;
  place: PlaceDetail;
  restoreFocusRef: RefObject<HTMLElement | null>;
  sheetRef: RefObject<ShortTaskSheetHandle | null>;
  onClose: () => void;
  onMerged: (kept: PlaceDetail, goneId: string) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const searchRef = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLParagraphElement>(null);
  const [query, setQuery] = useState('');
  const [settled, setSettled] = useState('');
  const [other, setOther] = useState<Choice | null>(null);
  const [keepOther, setKeepOther] = useState(false);
  const [changed, setChanged] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(query.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    if (open) return;
    setQuery('');
    setSettled('');
    setOther(null);
    setKeepOther(false);
    setChanged(false);
  }, [open]);
  // The step changes inside one sheet, so focus follows it.
  useEffect(() => {
    if (other) headingRef.current?.focus({ preventScroll: true });
  }, [other]);

  const root = [
    ...authorSummaryQueryKeys.places(spaceId),
    'merge',
    place.id,
  ] as const;
  const similar = useQuery({
    queryKey: [...root, 'similar'] as const,
    queryFn: ({ signal }) =>
      apiCall(() =>
        apis.places.listSimilarPlaces(
          { spaceId, placeId: place.id },
          { signal },
        ),
      ),
    enabled: open && !other,
    gcTime: 0,
    retry: false,
  });
  const all = useInfiniteQuery({
    queryKey: [...root, 'all', settled] as const,
    queryFn: ({ pageParam, signal }) =>
      apiCall(() =>
        fetchPlacesOverview(
          apis.places,
          {
            spaceId,
            scope: 'ALL',
            q: settled || undefined,
            cursor: pageParam,
            limit: PAGE_SIZE,
          },
          signal,
        ),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: open && !other,
    placeholderData: keepPreviousData,
    gcTime: 0,
    retry: false,
  });
  const pair = useQuery({
    queryKey: [...root, 'pair', other?.id] as const,
    queryFn: ({ signal }) =>
      apiCall(() =>
        Promise.all([
          apis.places.getPlace({ spaceId, placeId: place.id }, { signal }),
          apis.places.getPlace(
            { spaceId, placeId: other?.id ?? '' },
            { signal },
          ),
        ]),
      ),
    enabled: open && Boolean(other),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const merge = useMutation({
    networkMode: 'always',
    mutationFn: ({ keep, gone }: { keep: PlaceDetail; gone: PlaceDetail }) =>
      apiCall(() => {
        assertOnlineWrite();
        return apis.places.mergePlaces({
          spaceId,
          placeId: keep.id,
          ifMatch: planningIfMatch(keep),
          placeMerge: {
            otherPlaceId: gone.id,
            expectedOtherVersion: gone.version,
          },
        });
      }),
    onSuccess: (kept, { gone }) => onMerged(kept, gone.id),
    onError: (error) => {
      // Nothing happened. Show both Places as they are now and ask again.
      if (clientProblemKind(error) !== 'conflict') return;
      setChanged(true);
      void queryClient.invalidateQueries({ queryKey: [...root, 'pair'] });
    },
  });

  const likely = settled ? [] : (similar.data?.items ?? []);
  const suggested = new Set(likely.map((item) => item.id));
  const rest = (all.data?.pages.flatMap((page) => page.items) ?? [])
    .filter((item) => item.id !== place.id && !suggested.has(item.id))
    .sort((a, b) => a.name.localeCompare(b.name));
  const choose = (choice: Choice) => {
    merge.reset();
    setChanged(false);
    setKeepOther(false);
    setOther(choice);
  };
  const list = (title: string, items: readonly Choice[]) =>
    items.length ? (
      <section className="place-merge-group">
        <h3>{title}</h3>
        <ul>
          {items.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className="place-merge-choice"
                onClick={() => choose(item)}
              >
                <strong>{item.name}</strong>
                <span className="planning-meta">
                  {[
                    item.archived ? t('m5s3.place.scopeARCHIVED') : null,
                    item.address,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    ) : null;

  const [mine, theirs] = pair.data ?? [];
  const keep = keepOther ? theirs : mine;
  const gone = keepOther ? mine : theirs;
  const ready = Boolean(keep && gone) && !pair.isFetching && !pair.error;
  const pending = merge.isPending;

  return (
    <ShortTaskSheet
      ref={sheetRef}
      open={open}
      role={other ? 'alertdialog' : 'dialog'}
      title={t(other ? 'm5s3.place.mergeWhich' : 'm5s3.place.mergeWith')}
      className="place-merge-sheet"
      restoreFocusRef={restoreFocusRef}
      isCloseBlocked={pending}
      onClose={onClose}
      footer={
        other ? (
          <div className="place-merge-actions">
            <button
              type="button"
              className="danger"
              disabled={!ready || pending}
              onClick={() => {
                if (keep && gone) merge.mutate({ keep, gone });
              }}
            >
              {t(pending ? 'common.saving' : 'm5s3.place.mergeConfirm')}
            </button>
            <button
              type="button"
              className="tertiary"
              disabled={pending}
              onClick={() => setOther(null)}
            >
              {t('m5s3.place.mergeOther')}
            </button>
          </div>
        ) : undefined
      }
    >
      {other ? (
        <div className="place-merge-review">
          <p ref={headingRef} tabIndex={-1} className="field-help">
            {t('m5s3.place.mergeWhichHelp')}
          </p>
          {changed ? <p role="alert">{t('m5s3.place.mergeChanged')}</p> : null}
          {pair.error ? (
            <ProblemState
              error={pair.error}
              onRetry={() => void pair.refetch()}
            />
          ) : null}
          {!pair.error && !pair.data ? (
            <UiState kind="loading" title={t('m5s3.place.loading')} />
          ) : null}
          {mine && theirs && !pair.error ? (
            <>
              <fieldset className="place-merge-keep" disabled={pending}>
                <legend className="sr-only">
                  {t('m5s3.place.mergeWhich')}
                </legend>
                {[mine, theirs].map((candidate, index) => (
                  <label key={candidate.id} className="choice-row">
                    <input
                      type="radio"
                      name={`${id}-keep`}
                      checked={keepOther === (index === 1)}
                      onChange={() => setKeepOther(index === 1)}
                    />
                    <span className="place-merge-copy">
                      <strong>{candidate.name}</strong>
                      <span className="planning-meta">
                        {[
                          candidate.archived
                            ? t('m5s3.place.scopeARCHIVED')
                            : null,
                          candidate.address,
                          t('m5s3.place.moments', {
                            count: candidate.momentCount ?? 0,
                          }),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </span>
                  </label>
                ))}
              </fieldset>
              {keep && gone ? (
                <div className="place-merge-result" aria-live="polite">
                  <p>
                    {t('m5s3.place.mergeMoves', {
                      count: gone.momentCount ?? 0,
                      keep: keep.name,
                      gone: gone.name,
                    })}
                  </p>
                  {gone.description?.trim() ? (
                    <p>{t('m5s3.place.mergeNotes')}</p>
                  ) : null}
                  {!keep.address && gone.address ? (
                    <p>{t('m5s3.place.mergeAddress')}</p>
                  ) : null}
                  <p>
                    <strong>
                      {t('m5s3.place.mergeGone', { gone: gone.name })}
                    </strong>
                  </p>
                </div>
              ) : null}
            </>
          ) : null}
          {merge.error && !changed ? (
            <ProblemState error={merge.error} />
          ) : null}
        </div>
      ) : (
        <div className="place-merge-list">
          <search>
            <label className="sr-only" htmlFor={`${id}-search`}>
              {t('m5s3.place.mergeSearch')}
            </label>
            <SearchField
              id={`${id}-search`}
              inputRef={searchRef}
              clearLabel={t('m5s3.place.searchClear')}
              value={query}
              maxLength={200}
              onChange={setQuery}
            />
          </search>
          {all.isLoading ? (
            <UiState kind="loading" title={t('m5s3.place.loading')} />
          ) : null}
          {all.error ? (
            <ProblemState
              error={all.error}
              onRetry={() => void all.refetch()}
            />
          ) : (
            <>
              {list(t('m5s3.place.mergeSimilar'), likely)}
              {list(
                t(
                  likely.length
                    ? 'm5s3.place.mergeRest'
                    : 'm5s3.place.headingALL',
                ),
                rest,
              )}
              {all.data && !likely.length && !rest.length ? (
                <p className="planning-empty" role="status">
                  {t(
                    settled ? 'm5s3.place.searchEmpty' : 'm5s3.place.mergeNone',
                  )}
                </p>
              ) : null}
              {all.hasNextPage ? (
                <AutoLoadMore
                  query={all}
                  className="tertiary compact-action"
                  blocked={all.isFetchingNextPage}
                >
                  {t('m5s3.common.loadMore')}
                </AutoLoadMore>
              ) : null}
            </>
          )}
        </div>
      )}
    </ShortTaskSheet>
  );
}
