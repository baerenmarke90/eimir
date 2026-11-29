import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import type { PeopleApi } from '../api/generated/apis/PeopleApi';
import type { PersonMomentView } from '../api/generated/models/PersonMomentView';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import { assertOnlineWrite } from '../client/connectivity';
import { peopleQueryKeys } from '../client/momentPeople';
import { normalizeClientError } from '../client/problemDetails';
import { createReferenceApis } from '../client/referenceFlow';
import {
  createSharedPlanningApis,
  type PlanningRelationKind,
  type PlanningRelationTarget,
  storyRelationTarget,
} from '../client/sharedPlanning';
import { postSnackbar } from '../client/snackbar';
import { useTranslation } from '../i18n';
import { AutoLoadMore } from './AutoLoadMore';
import { EimirIcon } from './EimirIcon';
import { PlanningDiscardConfirmation } from './PlanningEditorLifecycle';
import { nextRelationTargetCursor } from './PlanningRelationManager';
import { ProblemState } from './ProblemState';
import { RelationMomentPreview } from './RelationMomentPreview';
import { ShortTaskSheet } from './ShortTaskSheet';
import { UiState } from './UiState';
import './PlanningRelationManager.css';

const PAGE_SIZE = 50;
const SEARCH_DELAY_MS = 250;
const KINDS: PlanningRelationKind[] = ['MEMORY', 'HEART_MOMENT', 'MILESTONE'];

const keyOf = (kind: string, id: string) => `${kind}:${id}`;

async function apiCall<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    throw await normalizeClientError(error);
  }
}

/** Adds existing shared moments to a person; the moments themselves stay as they are. */
export function PersonMomentPicker({
  open,
  personId,
  name,
  peopleApi,
  apiBaseUrl,
  accessToken,
  spaceId,
  restoreFocusRef,
  onClose,
}: {
  open: boolean;
  personId: string;
  name: string;
  peopleApi: PeopleApi;
  apiBaseUrl: string;
  accessToken: string;
  spaceId: string;
  restoreFocusRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const apis = useMemo(
    () => createSharedPlanningApis(apiBaseUrl, accessToken),
    [apiBaseUrl, accessToken],
  );
  const mediaApis = useMemo(
    () => createReferenceApis(apiBaseUrl, accessToken),
    [apiBaseUrl, accessToken],
  );
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const [selected, setSelected] = useState(
    new Map<string, PlanningRelationTarget>(),
  );
  const [discardOpen, setDiscardOpen] = useState(false);
  const submit = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => setTerm(search.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [search]);

  // Everything already linked, so nothing is offered twice.
  const linked = useQuery({
    queryKey: [...peopleQueryKeys.moments(spaceId, personId), 'linked'],
    enabled: open,
    staleTime: 0,
    retry: false,
    queryFn: () =>
      apiCall(async () => {
        const keys = new Set<string>();
        let cursor: string | null = null;
        do {
          const page: {
            items: PersonMomentView[];
            nextCursor: string | null;
          } = await peopleApi.listPersonMoments({
            spaceId,
            personId,
            cursor,
            limit: 100,
          });
          for (const item of page.items) keys.add(keyOf(item.kind, item.id));
          cursor = page.nextCursor;
        } while (cursor);
        return keys;
      }),
  });
  const browse = useInfiniteQuery({
    queryKey: [...authorSummaryQueryKeys.relationTargets(spaceId), 'person'],
    enabled: open && !term,
    initialPageParam: null as string | null,
    getNextPageParam: nextRelationTargetCursor,
    retry: false,
    queryFn: ({ pageParam, signal }) =>
      apiCall(() =>
        apis.story.getStoryTimeline(
          { spaceId, cursor: pageParam, limit: PAGE_SIZE, order: 'DESC' },
          { signal },
        ),
      ),
  });
  const found = useInfiniteQuery({
    queryKey: [
      ...authorSummaryQueryKeys.relationTargets(spaceId),
      'person-search',
      term,
    ],
    enabled: open && Boolean(term),
    initialPageParam: null as string | null,
    getNextPageParam: nextRelationTargetCursor,
    gcTime: 0,
    retry: false,
    queryFn: ({ pageParam, signal }) =>
      apiCall(() => {
        if (!apis.search) throw new Error('Search API is unavailable.');
        return apis.search.searchSpaceContent(
          {
            spaceId,
            q: term,
            type: KINDS,
            cursor: pageParam,
            limit: PAGE_SIZE,
          },
          { signal },
        );
      }),
  });
  const searchPending = search.trim() !== term;
  const active = term ? found : browse;
  const targets: PlanningRelationTarget[] = term
    ? (found.data?.pages ?? []).flatMap((page) =>
        page.items.flatMap((item) =>
          item.scope === 'SHARED' && KINDS.some((kind) => kind === item.type)
            ? [
                {
                  id: item.id,
                  kind: item.type as PlanningRelationKind,
                  label:
                    item.title ||
                    item.excerpt ||
                    t('m5s3.relations.contentFallback'),
                  excerpt: item.title ? (item.excerpt ?? undefined) : undefined,
                  effectiveDate: item.occurredOn ?? new Date(0),
                },
              ]
            : [],
        ),
      )
    : (browse.data?.pages ?? []).flatMap((page) =>
        page.items.flatMap((item) =>
          item.kind === 'HEART_MOMENT' &&
          item.heartMoment.visibility !== 'SHARED'
            ? []
            : [storyRelationTarget(item)],
        ),
      );
  const available = [
    ...new Map(
      targets.map((target) => [keyOf(target.kind, target.id), target]),
    ),
  ].filter(([key]) => linked.data && !linked.data.has(key));

  function close() {
    setSelected(new Map());
    setSearch('');
    setTerm('');
    setDiscardOpen(false);
    onClose();
  }
  const add = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async () => {
      let added = 0;
      for (const [key, { kind, id }] of selected) {
        assertOnlineWrite();
        await apiCall(() =>
          peopleApi.linkPersonMoment({
            spaceId,
            personId,
            momentKind: kind,
            momentId: id,
          }),
        );
        added += 1;
        // A failure keeps only what is still missing.
        setSelected((current) => {
          const next = new Map(current);
          next.delete(key);
          return next;
        });
      }
      return added;
    },
    onSuccess: (count) => {
      postSnackbar('m5s3.relations.added', { count });
      close();
    },
    onSettled: () => {
      void queryClient.invalidateQueries({
        queryKey: peopleQueryKeys.moments(spaceId, personId),
      });
      void queryClient.invalidateQueries({
        queryKey: peopleQueryKeys.overview(spaceId),
      });
      // An opened moment names its people as well.
      for (const { kind, id } of selected.values())
        void queryClient.invalidateQueries({
          queryKey:
            kind === 'MEMORY'
              ? authorSummaryQueryKeys.memory(spaceId, id)
              : kind === 'MILESTONE'
                ? authorSummaryQueryKeys.milestone(spaceId, id)
                : authorSummaryQueryKeys.heartMoment(spaceId, id),
        });
    },
  });
  const loading = active.isLoading || linked.isLoading || searchPending;
  const error = active.error ?? linked.error;

  return (
    <ShortTaskSheet
      open={open}
      title={t('m5s3.relations.addLabel')}
      className="relation-moment-sheet"
      restoreFocusRef={restoreFocusRef}
      onClose={close}
      isDirty={selected.size > 0}
      isCloseBlocked={add.isPending}
      onDiscardRequested={() => setDiscardOpen(true)}
      footer={
        <button
          type="button"
          ref={submit}
          disabled={!selected.size || add.isPending}
          onClick={() => add.mutate()}
        >
          {add.isPending
            ? t('common.saving')
            : selected.size
              ? t('m5s3.relations.addSelected', { count: selected.size })
              : t('m5s3.relations.chooseMoments')}
        </button>
      }
    >
      {discardOpen ? (
        <PlanningDiscardConfirmation
          onKeepEditing={() => {
            setDiscardOpen(false);
            submit.current?.focus();
          }}
          onDiscard={close}
        />
      ) : null}
      <p className="relation-moment-context">{name}</p>
      <p className="relation-moment-privacy">
        {t('m5s3.relations.pickerIntro')}
      </p>
      <label className="relation-moment-search">
        <span className="sr-only">{t('m5s3.relations.search')}</span>
        <EimirIcon name="suche" />
        <input
          type="search"
          value={search}
          placeholder={t('m5s3.relations.search')}
          disabled={add.isPending}
          onChange={(event) => setSearch(event.target.value)}
        />
      </label>
      <p role="status" className="relation-moment-count">
        {t('m5s3.relations.selected', { count: selected.size })}
      </p>
      {loading ? (
        <UiState kind="loading" title={t('m5s3.relations.loadingMoments')} />
      ) : null}
      {error ? (
        <ProblemState
          error={error}
          onRetry={() => {
            void active.refetch();
            void linked.refetch();
          }}
        />
      ) : null}
      {add.error ? <ProblemState error={add.error} /> : null}
      <ul className="relation-moment-choices" aria-busy={loading}>
        {searchPending
          ? null
          : available.map(([key, target]) => (
              <li key={key}>
                <label
                  className="relation-moment-choice"
                  data-selected={selected.has(key)}
                >
                  <input
                    type="checkbox"
                    checked={selected.has(key)}
                    disabled={add.isPending}
                    onChange={() =>
                      setSelected((current) => {
                        const next = new Map(current);
                        if (!next.delete(key)) next.set(key, target);
                        return next;
                      })
                    }
                  />
                  <RelationMomentPreview
                    target={target}
                    spaceId={spaceId}
                    mediaApis={mediaApis}
                  />
                </label>
              </li>
            ))}
      </ul>
      {!loading && !error && !available.length && !active.hasNextPage ? (
        <p className="planning-empty">
          {t(term ? 'm5s3.relations.noMatch' : 'm5s3.relations.noMoreTargets')}
        </p>
      ) : null}
      {active.hasNextPage ? (
        <AutoLoadMore
          query={active}
          className="tertiary relation-moment-more"
          blocked={active.isFetchingNextPage}
        >
          {t(
            active.isFetchingNextPage
              ? 'm5s3.common.loadingMore'
              : 'm5s3.common.loadMore',
          )}
        </AutoLoadMore>
      ) : null}
    </ShortTaskSheet>
  );
}
