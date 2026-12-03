import {
  type InfiniteData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  type FormEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import type { CollectionScope } from '../api/generated/models/CollectionScope';
import type { CollectionDetail } from '../api/generated/models/CollectionDetail';
import type { CollectionItemDetail } from '../api/generated/models/CollectionItemDetail';
import {
  authorSummaryQueryKeys,
  invalidateCollectionConsumers,
} from '../client/authorSummaryConsumers';
import {
  COLLECTION_SEARCH_MAX_LENGTH,
  patchSearchedItem,
  rereadCollectionSearch,
  useCollectionSearch,
} from '../client/collectionSearch';
import { assertOnlineWrite } from '../client/connectivity';
import {
  type DeleteFocusTarget,
  PLANNING_DELETE_FOCUS_STATE_KEY,
} from '../client/deleteFocusTarget';
import {
  clientProblemKind,
  normalizeClientError,
} from '../client/problemDetails';
import {
  freeListTitle,
  type ListTemplate,
  requestListEntryFocus,
} from '../client/listTemplates';
import { captureQueryIdentity } from '../client/queryIdentity';
import { collectionDetailPath, MORE_COLLECTIONS_ROUTE } from '../client/routes';
import {
  planningIfMatch,
  type SharedPlanningApis,
} from '../client/sharedPlanning';
import { useRootTabIntro } from '../client/rootTabIntro';
import { useTaskOrigin } from '../client/taskOrigin';
import { useWarmInfiniteQuery } from '../client/useWarmInfiniteQuery';
import { useTranslation } from '../i18n';
import { AddActionButton } from './AddAction';
import { AutoLoadMore } from './AutoLoadMore';
import { CollapsibleSearch } from './CollapsibleSearch';
import { CollectionCardHeading, CollectionCardItems } from './CollectionCard';
import { CollectionSearchResults } from './CollectionSearchResults';
import { ListTemplates } from './ListTemplates';
import { SharedContentTabs } from './SharedContentTabs';
import { PageHeader } from './PageHeader';
import { ProblemState } from './ProblemState';
import { SharedContentSheet } from './SharedContentSheet';
import type { ShortTaskSheetHandle } from './ShortTaskSheet';
import { UiState } from './UiState';
import { StatusScope } from './StatusScope';
import './SharedPlanningPages.css';
import './SharedContentPages.css';
import { FirstVisitTipSlot } from './FirstVisitTip';

const PAGE_SIZE = 20;

type PageShape<T> = { items: T[]; nextCursor: string | null };

async function apiCall<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    throw await normalizeClientError(error);
  }
}

/** Every name in use, so a template can take the first free one. */
async function allListTitles(
  apis: SharedPlanningApis,
  spaceId: string,
): Promise<string[]> {
  const titles: string[] = [];
  let cursor: string | null = null;
  do {
    const page: PageShape<CollectionDetail> =
      await apis.collections.listCollections({
        spaceId,
        scope: 'ALL',
        cursor: cursor ?? undefined,
        limit: 100,
      });
    titles.push(...page.items.map((entry) => entry.title));
    cursor = page.nextCursor === cursor ? null : page.nextCursor;
  } while (cursor);
  return titles;
}

const PREVIEW_ITEM_LIMIT = 4;

type PreviewItem = CollectionItemDetail;

function previewHiddenCount(items: readonly PreviewItem[]): number {
  return Math.max(0, items.length - PREVIEW_ITEM_LIMIT);
}

/** The first entries of a card, open ones first; an expanded card shows all. */
function previewItems(
  items: readonly PreviewItem[],
  expanded: boolean,
): PreviewItem[] {
  const ordered = [...items].sort(
    (a, b) =>
      Number(a.completed) - Number(b.completed) || a.position - b.position,
  );
  return expanded ? ordered : ordered.slice(0, PREVIEW_ITEM_LIMIT);
}

function nextCursor<T>(page: PageShape<T>): string | undefined {
  return page.nextCursor ?? undefined;
}

export function CollectionsOverviewPage({
  apis,
  spaceId,
  initialCreate = false,
}: {
  apis: SharedPlanningApis;
  spaceId: string;
  initialCreate?: boolean;
}) {
  const { t } = useTranslation();
  const rootIntro = useRootTabIntro<HTMLDivElement>('shared');
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const scope: CollectionScope =
    searchParams.get('scope') === 'COMPLETED'
      ? 'COMPLETED'
      : searchParams.get('scope') === 'ALL'
        ? 'ALL'
        : 'OPEN';
  // Cards whose entries are all shown; the rest show the first few.
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const createInFlightRef = useRef(false);
  const openingCreatedRef = useRef(false);
  const [createOpen, setCreateOpen] = useState(initialCreate);
  const {
    requestReturn,
    captureOrigin,
    registerOriginMetadata,
    resolveOrigin,
  } = useTaskOrigin();
  const returnKey = (location.state as { taskReturnKey?: unknown } | null)
    ?.taskReturnKey;
  const [searchText, setSearchText] = useState(
    () => resolveOrigin(returnKey)?.collectionsSearch ?? '',
  );
  const originKey = (location.state as { taskOriginKey?: unknown } | null)
    ?.taskOriginKey;
  const [createDirty, setCreateDirty] = useState(false);
  // The second step of the sheet: only the own list asks for a name.
  const [ownOpen, setOwnOpen] = useState(false);
  const createSheetRef = useRef<ShortTaskSheetHandle>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();
  const createActionRef = useRef<HTMLButtonElement>(null);
  const restoreFocusRef = useRef<HTMLElement>(null);
  const starterRef = useRef<HTMLElement>(null);
  const collectionRefs = useRef(new Map<string, HTMLAnchorElement>());
  const restoredDeleteFocusRef = useRef(false);
  const restoredSearchRef = useRef<unknown>(null);

  const collections = useWarmInfiniteQuery({
    queryKey: authorSummaryQueryKeys.collectionOverview(spaceId, scope),
    queryFn: ({ pageParam }) =>
      apiCall(() =>
        apis.collections.listCollections({
          spaceId,
          scope,
          cursor: pageParam,
          limit: PAGE_SIZE,
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: nextCursor<CollectionDetail>,
    retry: false,
  });

  const createCollection = useMutation({
    onSettled: () => {
      createInFlightRef.current = false;
    },
    networkMode: 'always',
    mutationFn: ({
      template,
      ownTitle,
    }: {
      template: ListTemplate;
      ownTitle?: string;
    }) =>
      apiCall(async () => {
        assertOnlineWrite();
        return apis.collections.createCollection({
          spaceId,
          // The own list is a plain list and sends no kind.
          collectionCreate:
            template === 'own'
              ? { title: ownTitle ?? '' }
              : {
                  title: freeListTitle(
                    t(`m5s3.collection.templates.${template}.title`),
                    await allListTitles(apis, spaceId),
                  ),
                  kind: template,
                },
        });
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['m5-s3', 'collections', spaceId],
      });
    },
  });

  // Ticking an entry on its card saves at once and shows the change first.
  const toggleItem = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: ({
      collection,
      item,
    }: {
      collection: CollectionDetail;
      item: CollectionItemDetail;
    }) =>
      apiCall(() => {
        assertOnlineWrite();
        return apis.collections.updateCollectionItem({
          spaceId,
          collectionId: collection.id,
          itemId: item.id,
          ifMatch: planningIfMatch(item),
          collectionItemUpdate: { completed: !item.completed },
        });
      }),
    onMutate: async ({ collection, item }) => {
      patchSearchedItem(queryClient, spaceId, collection.id, item.id, {
        completed: !item.completed,
      });
      const key = ['m5-s3', 'collections', spaceId];
      await queryClient.cancelQueries({ queryKey: key });
      const snapshots = queryClient.getQueriesData<
        InfiniteData<PageShape<CollectionDetail>>
      >({ queryKey: key });
      queryClient.setQueriesData<InfiniteData<PageShape<CollectionDetail>>>(
        { queryKey: key },
        // Other queries share this key prefix (for example the default
        // shopping list); only the paged overviews are patched.
        (data) =>
          !data || !Array.isArray(data.pages)
            ? data
            : {
                ...data,
                pages: data.pages.map((page) => ({
                  ...page,
                  items: page.items.map((entry) =>
                    entry.id === collection.id
                      ? {
                          ...entry,
                          items: entry.items.map((row) =>
                            row.id === item.id
                              ? { ...row, completed: !row.completed }
                              : row,
                          ),
                        }
                      : entry,
                  ),
                })),
              },
      );
      return { snapshots };
    },
    onSuccess: (saved, { collection, item }) => {
      patchSearchedItem(queryClient, spaceId, collection.id, item.id, saved);
      // An answer still on its way may have been read before this change.
      rereadCollectionSearch(queryClient, spaceId, true);
    },
    onError: (error, { collection, item }, context) => {
      patchSearchedItem(queryClient, spaceId, collection.id, item.id, {
        completed: item.completed,
      });
      if (clientProblemKind(error) !== 'offline')
        rereadCollectionSearch(queryClient, spaceId);
      for (const [key, data] of context?.snapshots ?? [])
        queryClient.setQueryData(key, data);
    },
    onSettled: () => invalidateCollectionConsumers(queryClient, spaceId),
  });

  const collectionItems =
    collections.data?.pages.flatMap((page) => page.items) ?? [];
  const deleteFocusTarget = (
    location.state as Record<string, unknown> | null
  )?.[PLANNING_DELETE_FOCUS_STATE_KEY] as DeleteFocusTarget | undefined;

  useEffect(() => {
    if (restoredDeleteFocusRef.current || !deleteFocusTarget) return;
    const requestedTarget =
      deleteFocusTarget.kind === 'item'
        ? collectionRefs.current.get(deleteFocusTarget.id)
        : createActionRef.current;
    if (!requestedTarget && collections.isFetching) return;
    (requestedTarget ?? createActionRef.current ?? starterRef.current)?.focus();
    restoredDeleteFocusRef.current = true;
  }, [collections.isFetching, deleteFocusTarget]);

  // Only the server can say that the couple has no list in any state. While
  // that is unknown the overview keeps its own message.
  const overviewEmpty = collections.isSuccess && collectionItems.length === 0;
  const anyList = useQuery({
    queryKey: [...authorSummaryQueryKeys.collections(spaceId), 'any-list'],
    queryFn: () =>
      apiCall(() =>
        apis.collections.listCollections({ spaceId, scope: 'ALL', limit: 1 }),
      ),
    enabled: overviewEmpty,
    retry: false,
  });
  const noListAtAll =
    overviewEmpty && anyList.isSuccess && anyList.data.items.length === 0;

  // Only the couple without any list has nothing to search.
  const search = useCollectionSearch({
    apis,
    spaceId,
    scope,
    query: noListAtAll ? '' : searchText.trim(),
    loaded: collectionItems,
  });

  useEffect(
    () =>
      registerOriginMetadata({ collectionsSearch: searchText || undefined }),
    [searchText, registerOriginMetadata],
  );

  // Back from a list restores the place and focus of its result.
  const searchShown = Boolean(search && search.results.length > 0);
  useLayoutEffect(() => {
    if (!searchShown || restoredSearchRef.current === returnKey) return;
    restoredSearchRef.current = returnKey;
    const origin = resolveOrigin(returnKey);
    if (!origin?.collectionsSearch || deleteFocusTarget) return;
    window.requestAnimationFrame(() => {
      window.scrollTo({ top: origin.scrollY });
      if (origin.selectedKey)
        collectionRefs.current
          .get(origin.selectedKey)
          ?.focus({ preventScroll: true });
    });
  }, [searchShown, returnKey, resolveOrigin, deleteFocusTarget]);

  function openSheet(own: boolean, from: HTMLElement | null) {
    createCollection.reset();
    restoreFocusRef.current = from;
    setOwnOpen(own);
    setCreateOpen(true);
  }

  function pick(template: ListTemplate) {
    if (createInFlightRef.current) return;
    if (template === 'own') {
      if (createOpen) {
        createCollection.reset();
        setOwnOpen(true);
      } else
        openSheet(
          true,
          document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null,
        );
      return;
    }
    create(template);
  }

  function submitCollection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    create('own', String(data.get('title')).trim());
  }

  function create(template: ListTemplate, ownTitle?: string) {
    if (createInFlightRef.current) return;
    const isCurrentQuery = captureQueryIdentity(
      queryClient,
      authorSummaryQueryKeys.collectionOverview(spaceId, scope),
    );
    createInFlightRef.current = true;
    createCollection.mutate(
      { template, ownTitle },
      {
        onSuccess: (created) => {
          if (
            !isCurrentQuery() ||
            ['unauthorized', 'permission', 'notFound'].includes(
              clientProblemKind(
                queryClient.getQueryState(
                  authorSummaryQueryKeys.collectionOverview(spaceId, scope),
                )?.error,
              ),
            )
          )
            return;
          setCreateDirty(false);
          queryClient.setQueryData(
            authorSummaryQueryKeys.collectionDetail(spaceId, created.id),
            created,
          );
          openingCreatedRef.current = true;
          requestListEntryFocus(created.id);
          const open = () =>
            navigate(collectionDetailPath(created.id), {
              state: initialCreate
                ? location.state
                : { taskOriginKey: captureOrigin() },
              replace: initialCreate,
            });
          if (createSheetRef.current && createOpen)
            createSheetRef.current.closeForNavigation(open);
          else void open();
        },
      },
    );
  }

  // The step that opened by a tap inside the sheet starts in its field.
  useEffect(() => {
    if (createOpen && ownOpen) nameInputRef.current?.focus();
  }, [createOpen, ownOpen]);

  const pendingItemId = toggleItem.isPending
    ? (toggleItem.variables?.item.id ?? null)
    : null;

  function cardRef(id: string, element: HTMLAnchorElement | null) {
    if (element) collectionRefs.current.set(id, element);
    else collectionRefs.current.delete(id);
  }

  function openList(collectionId: string) {
    void navigate(collectionDetailPath(collectionId), {
      state: { taskOriginKey: captureOrigin({ selectedKey: collectionId }) },
    });
  }

  function changeScope(next: CollectionScope) {
    setSearchParams(
      (previous) => {
        const params = new URLSearchParams(previous);
        if (next === 'OPEN') params.delete('scope');
        else params.set('scope', next);
        return params;
      },
      // The entry keeps its return key, and with it the search.
      { replace: true, state: location.state },
    );
  }

  const template = createCollection.variables?.template ?? null;
  const templateState = {
    busy: createCollection.isPending ? template : null,
    failed: createCollection.isError ? template : null,
    error: createCollection.error,
  };

  return (
    <div className="page shared-content-page shared-root-page" ref={rootIntro}>
      <PageHeader
        variant="root"
        className="content-overview-heading"
        title={t('navigation.sharedHeading')}
        action={
          noListAtAll ? undefined : (
            <AddActionButton
              floating
              label={t('m5s3.collection.create')}
              icon="listen"
              ref={createActionRef}
              id="collection-title"
              onClick={() => openSheet(false, createActionRef.current)}
            />
          )
        }
      />
      <FirstVisitTipSlot tip="lists" />

      <SharedContentTabs activeView="lists" />

      {noListAtAll ? (
        <section
          ref={starterRef}
          tabIndex={-1}
          className="list-starter"
          aria-labelledby="list-starter-heading"
        >
          <h2 id="list-starter-heading">
            {t('m5s3.collection.templates.heading')}
          </h2>
          <p>{t('m5s3.collection.templates.body')}</p>
          <ListTemplates {...templateState} onPick={pick} />
        </section>
      ) : (
        <div className="planen-panel">
          <CollapsibleSearch
            label={t('m5s3.collection.search.label')}
            clearLabel={t('m5s3.collection.search.clear')}
            value={searchText}
            onChange={setSearchText}
            maxLength={COLLECTION_SEARCH_MAX_LENGTH}
          />
          <StatusScope<CollectionScope>
            label={t('m5s3.collection.scopeLabel')}
            value={scope}
            options={(['OPEN', 'COMPLETED', 'ALL'] as const).map((value) => ({
              value,
              label: t(`m5s3.collection.scope.${value}`),
            }))}
            onChange={changeScope}
          />
        </div>
      )}

      <section className="planning-subsection">
        {!search && collections.isLoading ? (
          <UiState kind="loading" title={t('states.loading.title')} />
        ) : null}
        {!search && collections.error ? (
          <ProblemState
            error={collections.error}
            onRetry={() => void collections.refetch()}
          />
        ) : null}
        {toggleItem.error ? <ProblemState error={toggleItem.error} /> : null}

        {search ? (
          <CollectionSearchResults
            search={search}
            scope={scope}
            pendingItemId={pendingItemId}
            creating={createCollection.isPending}
            createError={
              createOpen ||
              createCollection.variables?.ownTitle !== search.query
                ? null
                : createCollection.error
            }
            cardRef={cardRef}
            onToggle={(collection, item) =>
              toggleItem.mutate({ collection, item })
            }
            onOpen={openList}
            onShowAll={() => changeScope('ALL')}
            onCreate={(title) => create('own', title)}
          />
        ) : collectionItems.length === 0 &&
          !collections.isLoading &&
          !collections.error ? (
          noListAtAll || (overviewEmpty && anyList.isLoading) ? null : (
            <p className="planning-empty">{t('m5s3.collection.emptyScope')}</p>
          )
        ) : (
          <ul className="content-overview-list content-overview-lists">
            {collectionItems.map((collection) => {
              const hiddenCount = previewHiddenCount(collection.items);
              const expanded = expandedIds.has(collection.id);
              return (
                <li className="planning-card-item" key={collection.id}>
                  <CollectionCardHeading
                    collection={collection}
                    linkRef={(element) => cardRef(collection.id, element)}
                    onOpen={() => openList(collection.id)}
                  />
                  <CollectionCardItems
                    items={previewItems(collection.items, expanded)}
                    canEdit={collection.capabilities.canEdit}
                    pendingItemId={pendingItemId}
                    onToggle={(item) => toggleItem.mutate({ collection, item })}
                  />
                  {hiddenCount > 0 ? (
                    <button
                      type="button"
                      className="collection-card-toggle tertiary"
                      aria-expanded={expanded}
                      onClick={() =>
                        setExpandedIds((current) => {
                          const next = new Set(current);
                          if (next.has(collection.id))
                            next.delete(collection.id);
                          else next.add(collection.id);
                          return next;
                        })
                      }
                    >
                      {expanded
                        ? t('m5s3.collection.previewLess')
                        : t('m5s3.collection.previewMore', {
                            count: hiddenCount,
                          })}
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}

        {!search && collections.hasNextPage ? (
          <AutoLoadMore
            query={collections}
            className="tertiary compact-action"
            blocked={collections.isFetchingNextPage}
          >
            {collections.isFetchingNextPage
              ? t('m5s3.common.loadingMore')
              : t('m5s3.common.loadMore')}
          </AutoLoadMore>
        ) : null}

        <SharedContentSheet
          open={createOpen}
          title={t(
            ownOpen
              ? 'm5s3.collection.templates.ownHeading'
              : 'm5s3.collection.templates.sheet',
          )}
          isDirty={createDirty}
          isPending={createCollection.isPending}
          initialFocusRef={nameInputRef}
          restoreFocusRef={restoreFocusRef}
          sheetRef={createSheetRef}
          onClose={() => {
            setCreateOpen(false);
            setOwnOpen(false);
            setCreateDirty(false);
            if (initialCreate && !openingCreatedRef.current)
              requestReturn(originKey, MORE_COLLECTIONS_ROUTE);
          }}
        >
          {(requestClose) =>
            !ownOpen ? (
              <ListTemplates {...templateState} onPick={pick} />
            ) : (
              <form
                onSubmit={submitCollection}
                className="form-grid planning-create-form free-composer"
                onChange={(event) =>
                  setCreateDirty(
                    Array.from(new FormData(event.currentTarget).values()).some(
                      (value) => String(value).length > 0,
                    ),
                  )
                }
              >
                <fieldset
                  className="form-grid shared-content-fields"
                  disabled={createCollection.isPending}
                >
                  <label className="sr-only" htmlFor="create-collection-title">
                    {t('m5s3.collection.templates.ownName')}
                  </label>
                  <input
                    ref={nameInputRef}
                    id="create-collection-title"
                    name="title"
                    required
                    maxLength={200}
                    autoComplete="off"
                    placeholder={t('m5s3.collection.templates.ownPlaceholder')}
                  />
                  <button type="submit" disabled={createCollection.isPending}>
                    {createCollection.isPending
                      ? t('common.saving')
                      : t('m5s3.collection.templates.ownAction')}
                  </button>
                  {createCollection.error ? (
                    <ProblemState error={createCollection.error} />
                  ) : null}
                  <button
                    type="button"
                    className="tertiary"
                    disabled={createCollection.isPending}
                    onClick={requestClose}
                  >
                    {t('common.cancel')}
                  </button>
                </fieldset>
              </form>
            )
          }
        </SharedContentSheet>
      </section>
    </div>
  );
}
