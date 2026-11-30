import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  type MouseEvent,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { ChapterContentItem } from '../api/generated/models/ChapterContentItem';
import type { StoryItem } from '../api/generated/models/StoryItem';
import { useApiRuntime } from '../client/apiRuntimeContext';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import { assertOnlineWrite } from '../client/connectivity';
import { useDiaryBackgroundId } from '../client/diaryBackgroundContext';
import { seasonRuns } from '../client/diarySeason';
import { galleryCover } from '../client/galleryCover';
import { normalizeClientError } from '../client/problemDetails';
import { captureAuthorizedQuery } from '../client/queryIdentity';
import { createReferenceApis } from '../client/referenceFlow';
import {
  heartMomentDetailPath,
  memoryDetailPath,
  milestoneDetailPath,
} from '../client/routes';
import {
  type PlanningRelationKind,
  type PlanningRelationTarget,
  type SharedPlanningApis,
  storyRelationTarget,
} from '../client/sharedPlanning';
import { postSnackbar } from '../client/snackbar';
import { loadAuthorizedStoryImageResource } from '../client/storyMediaLoader';
import { useTaskOrigin } from '../client/taskOrigin';
import { useDiaryLayout } from '../client/useDiaryLayout';
import { useTaskListReturn } from '../client/useTaskListReturn';
import { i18n, useTranslation } from '../i18n';
import { AutoLoadMore } from './AutoLoadMore';
import { DiaryPage, DiarySeasonPage, shownDiaryBackground } from './DiaryPage';
import { EimirIcon } from './EimirIcon';
import { ProblemState } from './ProblemState';
import { RelationMomentActions } from './RelationMomentActions';
import { RelationMomentPreview } from './RelationMomentPreview';
import { ShortTaskSheet } from './ShortTaskSheet';
import { StoryList } from './StoryList';
import { UiState } from './UiState';
import './PlanningRelationManager.css';

const STORY_PAGE_SIZE = 50;
const MOMENT_PAGE_SIZE = 25;

type RelationTargetPage = {
  items: StoryItem[];
  nextCursor: string | null;
};

async function apiCall<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    throw await normalizeClientError(error);
  }
}

function targetKey(kind: PlanningRelationKind, id: string): string {
  return `${kind}:${id}`;
}

async function loadRelationTargetPage(
  apis: SharedPlanningApis,
  spaceId: string,
  cursor: string | null,
  kind: PlanningRelationKind | null,
  signal: AbortSignal,
): Promise<RelationTargetPage> {
  return apiCall(() =>
    apis.story.getStoryTimeline(
      {
        spaceId,
        cursor,
        limit: STORY_PAGE_SIZE,
        order: 'DESC',
        ...(kind ? { type: [kind] } : {}),
      },
      { signal },
    ),
  );
}

export function nextRelationTargetCursor(
  lastPage: { nextCursor: string | null; items?: unknown[] },
  _allPages: { nextCursor: string | null; items?: unknown[] }[],
  lastPageParam: string | null,
  allPageParams: Array<string | null>,
): string | undefined {
  const nextCursor = lastPage.nextCursor;
  if (!nextCursor) return undefined;
  if (nextCursor === lastPageParam || allPageParams.includes(nextCursor)) {
    return undefined;
  }
  return nextCursor;
}

async function loadLinkedRelationTargets(
  apis: SharedPlanningApis,
  spaceId: string,
  relations: ChapterContentItem[],
): Promise<PlanningRelationTarget[]> {
  const targets = await Promise.all(
    relations.map(async (relation): Promise<PlanningRelationTarget | null> => {
      try {
        switch (relation.targetType) {
          case 'MEMORY': {
            const memory = await apis.memories.getMemory({
              spaceId,
              memoryId: relation.targetId,
            });
            const effectiveDate = memory.happenedOn ?? memory.createdAt;
            return {
              id: memory.id,
              kind: 'MEMORY',
              label: memory.title,
              effectiveDate,
              attachment: (() => {
                const cover = galleryCover(memory);
                return cover?.mediaType === 'IMAGE' && cover.status === 'READY'
                  ? cover
                  : undefined;
              })(),
            };
          }
          case 'HEART_MOMENT': {
            const heartMoment = await apis.heartMoments.getHeartMoment({
              spaceId,
              heartMomentId: relation.targetId,
            });
            if (heartMoment.visibility !== 'SHARED') return null;
            return {
              id: heartMoment.id,
              kind: 'HEART_MOMENT',
              label: heartMoment.text || i18n.t('heartMomentProduct.untitled'),
              effectiveDate: heartMoment.happenedOn,
              attachment:
                heartMoment.attachment?.mediaType === 'IMAGE' &&
                heartMoment.attachment.status === 'READY'
                  ? heartMoment.attachment
                  : undefined,
            };
          }
          case 'MILESTONE': {
            const milestone = await apis.milestones.getMilestone({
              spaceId,
              milestoneId: relation.targetId,
            });
            return {
              id: milestone.id,
              kind: 'MILESTONE',
              label: milestone.title,
              effectiveDate: milestone.happenedOn,
            };
          }
        }
      } catch {
        // Detail APIs enforce authorization. An unreadable target stays an
        // opaque relation row and is never reconstructed client-side.
        return null;
      }
    }),
  );
  return targets.filter(
    (target): target is PlanningRelationTarget => target !== null,
  );
}

async function loadPlaceRelations(
  apis: SharedPlanningApis,
  spaceId: string,
  placeId: string,
): Promise<ChapterContentItem[]> {
  const [memories, heartMoments, milestones] = await Promise.all([
    apiCall(() => apis.placeRelations.listPlaceMemories({ spaceId, placeId })),
    apiCall(() =>
      apis.placeRelations.listPlaceHeartMoments({ spaceId, placeId }),
    ),
    apiCall(() =>
      apis.placeRelations.listPlaceMilestones({ spaceId, placeId }),
    ),
  ]);

  return [
    ...memories.items.map((targetId) => ({
      targetId,
      targetType: 'MEMORY' as const,
    })),
    ...heartMoments.items.map((targetId) => ({
      targetId,
      targetType: 'HEART_MOMENT' as const,
    })),
    ...milestones.items.map((targetId) => ({
      targetId,
      targetType: 'MILESTONE' as const,
    })),
  ];
}

function relationTargetPath(target: PlanningRelationTarget): string {
  switch (target.kind) {
    case 'MEMORY':
      return memoryDetailPath(target.id);
    case 'HEART_MOMENT':
      return heartMomentDetailPath(target.id);
    case 'MILESTONE':
      return milestoneDetailPath(target.id);
  }
}

type PlanningRelationManagerProps = {
  apis: SharedPlanningApis;
  spaceId: string;
  ownerKind: 'place' | 'chapter';
  ownerId: string;
  canManage: boolean;
  ownerName?: string;
  /** Shared moments of a Chapter, loaded or not. */
  momentCount?: number;
  /** Adding starts in the page's item menu, so the page owns the picker. */
  pickerOpen: boolean;
  onPickerOpenChange: (open: boolean) => void;
  /** The item menu's trigger; focus returns there. */
  restoreFocusRef: RefObject<HTMLButtonElement | null>;
  /** False until the linked moments are known and adding is safe. */
  onReadyChange: (ready: boolean) => void;
};

export function PlanningRelationManager(props: PlanningRelationManagerProps) {
  return (
    <ScopedPlanningRelationManager
      key={`${props.spaceId}:${props.ownerKind}:${props.ownerId}`}
      {...props}
    />
  );
}

function ScopedPlanningRelationManager({
  apis,
  spaceId,
  ownerKind,
  ownerId,
  canManage,
  ownerName,
  momentCount,
  pickerOpen,
  onPickerOpenChange,
  restoreFocusRef: trigger,
  onReadyChange,
}: PlanningRelationManagerProps) {
  const { t } = useTranslation();
  const [diaryLayout] = useDiaryLayout();
  const diaryBackground = shownDiaryBackground(
    useDiaryBackgroundId(),
    diaryLayout,
  );
  const navigate = useNavigate();
  const { captureOrigin } = useTaskOrigin();
  const queryClient = useQueryClient();
  const runtime = useApiRuntime();
  const mediaApis = useMemo(
    () =>
      runtime
        ? createReferenceApis(runtime.apiBaseUrl, runtime.accessToken)
        : null,
    [runtime],
  );
  const inFlight = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [isSaving, setIsSaving] = useState(false);
  const [filter, setFilter] = useState<PlanningRelationKind | null>(null);
  const [search, setSearch] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [selected, setSelected] = useState<Map<string, PlanningRelationTarget>>(
    new Map(),
  );
  const [recentlyLinked, setRecentlyLinked] = useState<
    Map<string, PlanningRelationTarget>
  >(new Map());
  const [discardOpen, setDiscardOpen] = useState(false);
  const keepChoosingRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (discardOpen) keepChoosingRef.current?.focus({ preventScroll: true });
  }, [discardOpen]);
  const selectionFocus = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => setSearchTerm(search.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [search]);
  const relationKey = [
    'm5-s3',
    'relations',
    ownerKind,
    spaceId,
    ownerId,
  ] as const;

  const targetsQuery = useInfiniteQuery({
    queryKey: [...authorSummaryQueryKeys.relationTargets(spaceId), filter],
    queryFn: ({ pageParam, signal }) =>
      loadRelationTargetPage(apis, spaceId, pageParam, filter, signal),
    initialPageParam: null as string | null,
    getNextPageParam: nextRelationTargetCursor,
    staleTime: 60_000,
    retry: false,
    enabled: canManage && pickerOpen && !searchTerm,
  });
  const searchQuery = useInfiniteQuery({
    queryKey: [
      ...authorSummaryQueryKeys.relationTargets(spaceId),
      'search',
      filter,
      searchTerm,
    ],
    queryFn: ({ pageParam, signal }) =>
      apiCall(() => {
        if (!apis.search) throw new Error('Search API is unavailable.');
        return apis.search.searchSpaceContent(
          {
            spaceId,
            q: searchTerm,
            type: filter ? [filter] : ['MEMORY', 'HEART_MOMENT', 'MILESTONE'],
            cursor: pageParam,
            limit: STORY_PAGE_SIZE,
          },
          { signal },
        );
      }),
    initialPageParam: null as string | null,
    getNextPageParam: nextRelationTargetCursor,
    staleTime: 60_000,
    retry: false,
    enabled:
      canManage && pickerOpen && Boolean(searchTerm) && Boolean(apis.search),
  });

  const relationsQuery = useQuery({
    queryKey: relationKey,
    queryFn: () =>
      ownerKind === 'chapter'
        ? apiCall(() =>
            apis.chapterRelations.listChapterContent({
              spaceId,
              chapterId: ownerId,
            }),
          ).then((content) => content.items)
        : loadPlaceRelations(apis, spaceId, ownerId),
    retry: false,
  });

  const linkedTargetSignature = (relationsQuery.data ?? [])
    .map((relation) => targetKey(relation.targetType, relation.targetId))
    .sort()
    .join('|');
  const linkedTargetsQuery = useQuery({
    queryKey: [...relationKey, 'targets', linkedTargetSignature],
    queryFn: () =>
      loadLinkedRelationTargets(apis, spaceId, relationsQuery.data ?? []),
    enabled:
      ownerKind === 'place' &&
      relationsQuery.isSuccess &&
      linkedTargetSignature.length > 0,
    staleTime: 60_000,
    retry: false,
  });
  // A Chapter reads its moments as cards in one request per page.
  const momentsQuery = useInfiniteQuery({
    queryKey: [...relationKey, 'moments'],
    queryFn: ({ pageParam, signal }) =>
      apiCall(() =>
        apis.chapterRelations.listChapterMoments(
          {
            spaceId,
            chapterId: ownerId,
            cursor: pageParam ?? undefined,
            limit: MOMENT_PAGE_SIZE,
          },
          { signal },
        ),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: nextRelationTargetCursor,
    enabled: ownerKind === 'chapter',
    retry: false,
  });
  const loadedMomentPages = momentsQuery.data?.pages.length ?? 1;
  useTaskListReturn({
    ready: ownerKind === 'chapter' && momentsQuery.isSuccess,
    busy: momentsQuery.isFetching,
    loadedPageCount: loadedMomentPages,
    canLoadMore: Boolean(momentsQuery.hasNextPage) && !momentsQuery.isError,
    loadMore: momentsQuery.fetchNextPage,
  });

  const linkMutation = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async ({
      kind,
      targetId,
    }: {
      kind: PlanningRelationKind;
      targetId: string;
    }) => {
      assertOnlineWrite();
      if (ownerKind === 'chapter') {
        switch (kind) {
          case 'MEMORY':
            return apiCall(() =>
              apis.chapterRelations.linkChapterMemory({
                spaceId,
                chapterId: ownerId,
                targetId,
              }),
            );
          case 'HEART_MOMENT':
            return apiCall(() =>
              apis.chapterRelations.linkChapterHeartMoment({
                spaceId,
                chapterId: ownerId,
                targetId,
              }),
            );
          case 'MILESTONE':
            return apiCall(() =>
              apis.chapterRelations.linkChapterMilestone({
                spaceId,
                chapterId: ownerId,
                targetId,
              }),
            );
        }
      }

      switch (kind) {
        case 'MEMORY':
          return apiCall(() =>
            apis.placeRelations.linkPlaceMemory({
              spaceId,
              placeId: ownerId,
              targetId,
            }),
          );
        case 'HEART_MOMENT':
          return apiCall(() =>
            apis.placeRelations.linkPlaceHeartMoment({
              spaceId,
              placeId: ownerId,
              targetId,
            }),
          );
        case 'MILESTONE':
          return apiCall(() =>
            apis.placeRelations.linkPlaceMilestone({
              spaceId,
              placeId: ownerId,
              targetId,
            }),
          );
      }
    },
  });

  /** Photo and count of a Chapter follow its moments. */
  function refreshChapters() {
    if (ownerKind !== 'chapter') return;
    void queryClient.invalidateQueries({
      queryKey: authorSummaryQueryKeys.chapters(spaceId),
    });
    void queryClient.invalidateQueries({
      queryKey: authorSummaryQueryKeys.chapterDetail(spaceId),
    });
  }

  const unlinkFocusRef = useRef<string | null>(null);
  const unlinkMutation = useMutation({
    onMutate: ({ kind, targetId }) => {
      unlinkFocusRef.current = targetKey(kind, targetId);
    },
    onError: () => {
      unlinkFocusRef.current = null;
    },
    networkMode: 'always',
    retry: false,
    mutationFn: async ({
      kind,
      targetId,
    }: {
      kind: PlanningRelationKind;
      targetId: string;
    }) => {
      assertOnlineWrite();
      if (ownerKind === 'chapter') {
        switch (kind) {
          case 'MEMORY':
            return apiCall(() =>
              apis.chapterRelations.unlinkChapterMemory({
                spaceId,
                chapterId: ownerId,
                targetId,
              }),
            );
          case 'HEART_MOMENT':
            return apiCall(() =>
              apis.chapterRelations.unlinkChapterHeartMoment({
                spaceId,
                chapterId: ownerId,
                targetId,
              }),
            );
          case 'MILESTONE':
            return apiCall(() =>
              apis.chapterRelations.unlinkChapterMilestone({
                spaceId,
                chapterId: ownerId,
                targetId,
              }),
            );
        }
      }

      switch (kind) {
        case 'MEMORY':
          return apiCall(() =>
            apis.placeRelations.unlinkPlaceMemory({
              spaceId,
              placeId: ownerId,
              targetId,
            }),
          );
        case 'HEART_MOMENT':
          return apiCall(() =>
            apis.placeRelations.unlinkPlaceHeartMoment({
              spaceId,
              placeId: ownerId,
              targetId,
            }),
          );
        case 'MILESTONE':
          return apiCall(() =>
            apis.placeRelations.unlinkPlaceMilestone({
              spaceId,
              placeId: ownerId,
              targetId,
            }),
          );
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: relationKey });
      // Photo, count and city row of a Place follow its moments.
      void queryClient.invalidateQueries({
        queryKey: authorSummaryQueryKeys.places(spaceId),
      });
      refreshChapters();
    },
  });

  useEffect(() => {
    const removed = unlinkFocusRef.current;
    if (
      !removed ||
      !relationsQuery.data ||
      relationsQuery.data.some(
        (relation) =>
          targetKey(relation.targetType, relation.targetId) === removed,
      )
    )
      return;
    unlinkFocusRef.current = null;
    trigger.current?.focus();
  }, [relationsQuery.data, trigger]);

  const ready = canManage && relationsQuery.isSuccess;
  useEffect(() => {
    onReadyChange(ready);
    return () => onReadyChange(false);
  }, [ready, onReadyChange]);
  const resetLink = linkMutation.reset;
  useEffect(() => {
    if (pickerOpen) resetLink();
  }, [pickerOpen, resetLink]);

  const loadedTargets = useMemo(() => {
    const byKey = new Map<string, PlanningRelationTarget>();
    for (const page of targetsQuery.data?.pages ?? []) {
      for (const item of page.items) {
        if (
          item.kind === 'HEART_MOMENT' &&
          item.heartMoment.visibility !== 'SHARED'
        )
          continue;
        const target = storyRelationTarget(item);
        byKey.set(targetKey(target.kind, target.id), target);
      }
    }
    return [...byKey.values()];
  }, [targetsQuery.data?.pages]);
  const targetMap = new Map(
    (linkedTargetsQuery.isSuccess
      ? linkedTargetsQuery.data
      : [...recentlyLinked.values()]
    ).map((target) => [targetKey(target.kind, target.id), target]),
  );
  const linkedStoryItems: StoryItem[] =
    ownerKind === 'chapter'
      ? (momentsQuery.data?.pages.flatMap((page) => page.items) ?? [])
      : [];
  // Only Seasons draws more than one page; the list stays one for the others.
  const momentRuns =
    diaryBackground === 'seasons'
      ? seasonRuns(linkedStoryItems, ({ effectiveDate }) =>
          effectiveDate.toISOString().slice(0, 7),
        )
      : linkedStoryItems.length
        ? [{ month: '', items: linkedStoryItems }]
        : [];
  const previewRelations =
    ownerKind === 'place' ? (relationsQuery.data ?? []) : [];
  const linkedKeys = new Set(
    (relationsQuery.data ?? []).map((relation) =>
      targetKey(relation.targetType, relation.targetId),
    ),
  );
  const searchTargets: PlanningRelationTarget[] = (
    searchQuery.data?.pages ?? []
  ).flatMap((page) =>
    page.items.flatMap((item) => {
      if (
        item.scope !== 'SHARED' ||
        !['MEMORY', 'HEART_MOMENT', 'MILESTONE'].includes(item.type)
      )
        return [];
      return [
        {
          id: item.id,
          kind: item.type as PlanningRelationKind,
          label:
            item.title || item.excerpt || t('m5s3.relations.contentFallback'),
          excerpt: item.title ? (item.excerpt ?? undefined) : undefined,
          effectiveDate: item.occurredOn ?? new Date(0),
        },
      ];
    }),
  );
  const availableTargets = [
    ...new Map(
      (searchTerm ? searchTargets : loadedTargets)
        .filter((target) => !linkedKeys.has(targetKey(target.kind, target.id)))
        .map((target) => [targetKey(target.kind, target.id), target]),
    ).values(),
  ];
  const activeQuery = searchTerm ? searchQuery : targetsQuery;
  const searchPending = search.trim() !== searchTerm;

  function closePicker() {
    onPickerOpenChange(false);
    setSelected(new Map());
    setDiscardOpen(false);
  }

  async function addSelected() {
    if (inFlight.current || !selected.size) return;
    const admitted = captureAuthorizedQuery(queryClient, relationKey);
    if (!admitted()) return;
    inFlight.current = true;
    setIsSaving(true);
    let saved = 0;
    try {
      for (const [key, target] of selected) {
        if (!mounted.current || !admitted()) return;
        if (!linkedKeys.has(key)) {
          await linkMutation.mutateAsync({
            kind: target.kind,
            targetId: target.id,
          });
          if (!mounted.current || !admitted()) return;
          queryClient.setQueryData<ChapterContentItem[]>(
            relationKey,
            (current = []) =>
              current.some(
                (item) => targetKey(item.targetType, item.targetId) === key,
              )
                ? current
                : [
                    ...current,
                    { targetType: target.kind, targetId: target.id },
                  ],
          );
          setRecentlyLinked((current) => new Map(current).set(key, target));
          saved += 1;
        }
        setSelected((current) => {
          const next = new Map(current);
          next.delete(key);
          return next;
        });
      }
      if (mounted.current && admitted()) closePicker();
    } catch {
      // The mutation owns its inline error; retain only unsaved selections.
    } finally {
      inFlight.current = false;
      if (mounted.current) setIsSaving(false);
      if (mounted.current && admitted() && saved) {
        void queryClient.invalidateQueries({ queryKey: relationKey });
        void queryClient.invalidateQueries({
          queryKey: authorSummaryQueryKeys.places(spaceId),
        });
        refreshChapters();
        postSnackbar('m5s3.relations.added', { count: saved });
      }
    }
  }

  function openTarget(event: MouseEvent<HTMLAnchorElement>, path: string) {
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    const selectedKey =
      ownerKind === 'chapter'
        ? event.currentTarget.dataset.taskItemKey
        : undefined;
    const taskOriginKey = captureOrigin(
      selectedKey
        ? {
            selectedKey,
            loadedPageCount: loadedMomentPages,
            selectedOffset: event.currentTarget.getBoundingClientRect().top,
          }
        : undefined,
    );
    if (!taskOriginKey) return;
    event.preventDefault();
    void navigate(path, { state: { taskOriginKey } });
  }

  function renderMomentActions({
    kind,
    id,
    label,
  }: Pick<PlanningRelationTarget, 'kind' | 'id' | 'label'>) {
    return (
      <RelationMomentActions
        ownerKind={ownerKind}
        name={label}
        pending={unlinkMutation.isPending}
        error={
          unlinkMutation.variables?.targetId === id
            ? unlinkMutation.error
            : null
        }
        onRemove={() => unlinkMutation.mutateAsync({ kind, targetId: id })}
      />
    );
  }

  function loadChapterImage(
    parent: 'MEMORY' | 'HEART_MOMENT',
    parentId: string,
    attachmentId: string,
    signal?: AbortSignal,
    variant?: 'original' | 'thumbnail',
  ) {
    if (!mediaApis) return Promise.reject(new Error('Media is unavailable.'));
    return loadAuthorizedStoryImageResource(
      mediaApis,
      spaceId,
      parent,
      parentId,
      attachmentId,
      { signal, variant },
    );
  }

  return (
    <section
      className="planning-subsection"
      aria-labelledby={`${ownerKind}-relations-heading`}
      data-owner-kind={ownerKind}
    >
      <div className="layout-section-head">
        <div>
          <h2 id={`${ownerKind}-relations-heading`}>
            {ownerKind === 'place'
              ? t('m5s3.relations.momentsHere')
              : momentCount
                ? t('m5s3.place.moments', { count: momentCount })
                : t('m5s3.relations.headingChapter')}
          </h2>
        </div>
      </div>

      {relationsQuery.isLoading || momentsQuery.isLoading ? (
        <UiState kind="loading" title={t('m5s3.relations.loading')} />
      ) : null}
      {relationsQuery.error ? (
        <ProblemState
          error={relationsQuery.error}
          onRetry={() => void relationsQuery.refetch()}
        />
      ) : null}

      {momentsQuery.error && !relationsQuery.error ? (
        <ProblemState
          error={momentsQuery.error}
          onRetry={() => void momentsQuery.refetch()}
        />
      ) : null}
      {ownerKind === 'chapter' &&
      momentsQuery.isPaused &&
      !momentsQuery.data ? (
        <UiState
          kind="offline"
          title={t('states.offline.title')}
          body={t('states.offline.body')}
        />
      ) : null}

      {linkedStoryItems.length ? (
        <div className="story-page-unified">
          <div
            className="momente-diary-section"
            data-diary-layout={diaryLayout}
            data-diary-background={diaryBackground}
          >
            <DiaryPage background={diaryBackground} />
            <div className="story-timeline-months">
              {momentRuns.map((run, index) => (
                <div
                  key={`${run.month}:${storyRelationTarget(run.items[0]).id}`}
                  className="story-year-month"
                >
                  {diaryBackground === 'seasons' ? (
                    <DiarySeasonPage
                      month={run.month}
                      previousMonth={momentRuns[index - 1]?.month}
                    />
                  ) : null}
                  <StoryList
                    items={run.items}
                    spaceId={spaceId}
                    loadMemoryImage={(...args) =>
                      loadChapterImage('MEMORY', ...args)
                    }
                    loadHeartMomentImage={(id, attachmentId, signal, variant) =>
                      loadChapterImage(
                        'HEART_MOMENT',
                        id,
                        attachmentId,
                        signal,
                        variant,
                      )
                    }
                    imageLoadingMode="near-viewport"
                    onOpenItem={(event, _item, to) => openTarget(event, to)}
                    renderItemActions={
                      canManage
                        ? (item) =>
                            renderMomentActions(storyRelationTarget(item))
                        : undefined
                    }
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}
      {momentsQuery.hasNextPage ? (
        <AutoLoadMore
          query={momentsQuery}
          className="tertiary compact-action"
          blocked={momentsQuery.isFetchingNextPage}
        >
          {momentsQuery.isFetchingNextPage
            ? t('m5s3.common.loadingMore')
            : t('m5s3.common.loadMore')}
        </AutoLoadMore>
      ) : null}
      {previewRelations.length ? (
        <ul className="planning-relation-list">
          {previewRelations.map((relation) => {
            const target = targetMap.get(
              targetKey(relation.targetType, relation.targetId),
            );
            const path = target ? relationTargetPath(target) : null;
            return (
              <li key={targetKey(relation.targetType, relation.targetId)}>
                {target && path ? (
                  <Link
                    className="planning-relation-target relation-moment-link"
                    to={path}
                    onClick={(event) => openTarget(event, path)}
                  >
                    <RelationMomentPreview
                      target={target}
                      spaceId={spaceId}
                      mediaApis={mediaApis}
                    />
                  </Link>
                ) : (
                  <div className="planning-relation-target-copy">
                    <strong>{t('m5s3.relations.contentFallback')}</strong>
                    <span className="planning-meta">
                      {t(`m5s3.relations.kind.${relation.targetType}`)}
                    </span>
                  </div>
                )}
                {canManage
                  ? renderMomentActions({
                      kind: relation.targetType,
                      id: relation.targetId,
                      label:
                        target?.label ?? t('m5s3.relations.contentFallback'),
                    })
                  : null}
              </li>
            );
          })}
        </ul>
      ) : relationsQuery.data?.length === 0 ? (
        <p className="planning-empty">
          {t(
            ownerKind === 'chapter' && canManage
              ? 'm5s3.relations.emptyChapter'
              : 'm5s3.relations.empty',
          )}
        </p>
      ) : null}

      <ShortTaskSheet
        open={pickerOpen && canManage}
        title={t('m5s3.relations.addLabel')}
        className="relation-moment-sheet"
        restoreFocusRef={trigger}
        onClose={closePicker}
        isDirty={selected.size > 0}
        isCloseBlocked={isSaving || inFlight.current}
        onDiscardRequested={() => setDiscardOpen(true)}
        footer={
          <button
            type="button"
            ref={selectionFocus}
            disabled={!selected.size || isSaving || inFlight.current}
            onClick={() => void addSelected()}
          >
            {isSaving
              ? t('common.saving')
              : selected.size
                ? t('m5s3.relations.addSelected', { count: selected.size })
                : t('m5s3.relations.chooseMoments')}
          </button>
        }
      >
        {ownerName ? (
          <p className="relation-moment-context">{ownerName}</p>
        ) : null}
        <p className="relation-moment-privacy">
          {t('m5s3.relations.pickerIntro')}
        </p>
        {discardOpen ? (
          <div
            role="alertdialog"
            aria-label={t('m5s3.relations.discardTitle')}
            className="inline-message"
          >
            <p>{t('m5s3.relations.discardTitle')}</p>
            <div className="short-task-sheet-actions">
              <button
                type="button"
                className="secondary"
                ref={keepChoosingRef}
                onClick={() => {
                  setDiscardOpen(false);
                  selectionFocus.current?.focus();
                }}
              >
                {t('m5s3.relations.keepChoosing')}
              </button>
              <button type="button" className="tertiary" onClick={closePicker}>
                {t('m5s3.relations.discard')}
              </button>
            </div>
          </div>
        ) : null}
        {apis.search ? (
          <label className="relation-moment-search">
            <span className="sr-only">{t('m5s3.relations.search')}</span>
            <EimirIcon name="suche" />
            <input
              type="search"
              value={search}
              placeholder={t('m5s3.relations.search')}
              disabled={isSaving}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
        ) : null}
        <fieldset className="relation-moment-filters">
          <legend className="sr-only">{t('m5s3.relations.filterLabel')}</legend>
          {([null, 'MEMORY', 'HEART_MOMENT', 'MILESTONE'] as const).map(
            (kind) => (
              <button
                key={kind ?? 'all'}
                type="button"
                className="tertiary"
                aria-pressed={filter === kind}
                disabled={isSaving}
                onClick={() => setFilter(kind)}
              >
                {t(
                  kind ? `m5s3.relations.filter.${kind}` : 'm5s3.relations.all',
                )}
              </button>
            ),
          )}
        </fieldset>
        <p role="status" className="relation-moment-count">
          {t('m5s3.relations.selected', { count: selected.size })}
        </p>
        {activeQuery.isLoading || searchPending ? (
          <UiState kind="loading" title={t('m5s3.relations.loadingMoments')} />
        ) : null}
        {activeQuery.error ? (
          <ProblemState
            error={activeQuery.error}
            onRetry={() => void activeQuery.refetch()}
          />
        ) : null}
        {linkMutation.error ? (
          <ProblemState error={linkMutation.error} />
        ) : null}
        <ul
          className="relation-moment-choices"
          aria-busy={activeQuery.isFetching || searchPending}
        >
          {!searchPending &&
            availableTargets.map((target) => {
              const key = targetKey(target.kind, target.id);
              return (
                <li key={key}>
                  <label
                    className="relation-moment-choice"
                    data-selected={selected.has(key)}
                  >
                    <input
                      type="checkbox"
                      checked={selected.has(key)}
                      disabled={isSaving || inFlight.current}
                      onChange={() => {
                        setSelected((current) => {
                          const next = new Map(current);
                          if (next.has(key)) next.delete(key);
                          else next.set(key, target);
                          return next;
                        });
                      }}
                    />
                    <RelationMomentPreview
                      target={target}
                      spaceId={spaceId}
                      mediaApis={mediaApis}
                    />
                  </label>
                </li>
              );
            })}
        </ul>
        {!activeQuery.isLoading &&
        !activeQuery.error &&
        !searchPending &&
        !availableTargets.length ? (
          <p className="planning-empty">
            {t(
              searchTerm || filter
                ? 'm5s3.relations.noMatch'
                : 'm5s3.relations.noMoreTargets',
            )}
          </p>
        ) : null}
        {activeQuery.hasNextPage ? (
          <AutoLoadMore
            query={activeQuery}
            className="tertiary relation-moment-more"
            blocked={activeQuery.isFetchingNextPage}
          >
            {activeQuery.isFetchingNextPage
              ? t('m5s3.common.loadingMore')
              : t('m5s3.common.loadMore')}
          </AutoLoadMore>
        ) : null}
      </ShortTaskSheet>

      {canManage && unlinkMutation.error ? (
        <ProblemState error={unlinkMutation.error} />
      ) : null}
    </section>
  );
}
