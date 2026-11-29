import {
  useInfiniteQuery,
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  type FormEvent,
  type MouseEvent,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from 'react-router-dom';
import type { ProfilesApi } from '../api/generated/apis/ProfilesApi';
import type { SearchKind } from '../api/generated/models/SearchKind';
import type { SearchResult } from '../api/generated/models/SearchResult';
import {
  readableActivityItems,
  useActivityQuery,
} from '../client/activityQueries';
import { concealedTitle } from '../client/discreetPlans';
import {
  type M4ProductApis,
  opaqueNextCursor,
  searchResultPath,
} from '../client/m4Product';
import { memoryPreviewTitle } from '../client/memoryProduct';
import {
  ClientProblemError,
  normalizeClientError,
} from '../client/problemDetails';
import { captureAuthorizedQuery } from '../client/queryIdentity';
import { SEARCH_ROUTE } from '../client/routes';
import { handleTabKeyDown } from '../client/tabKeyboard';
import { taskOriginPath, useTaskOrigin } from '../client/taskOrigin';
import { optionalDeferredComponent } from '../deferredModules';
import { resolvedLocale, useTranslation } from '../i18n';
import { ActivityCard } from './ActivityCard';
import { AutoLoadMore } from './AutoLoadMore';
import { DestinationIcon } from './DestinationIcon';
import { DiscreetLock, DiscreetPlaceholderLines } from './DiscreetPlan';
import { HEART_MOMENT_TAGS } from './HeartMomentTagChoices';
import { MEMORY_TAGS } from './MemoryTagChoices';
import { PageHeader } from './PageHeader';
import { AuthorAvatar } from './PersonIdentity';
import { ProblemState } from './ProblemState';
import { UiState } from './UiState';
import './M4ProductPages.css';

/**
 * The reply body of a `SUPPORT_REPLY` notice, in its own chunk with its client
 * and styles. Until it has loaded, or when it cannot load, the notice shows
 * its title alone; the list never waits for it.
 */
const SupportReplyNotice = optionalDeferredComponent(() =>
  import('./SupportReplyNotice').then((module) => module.SupportReplyNotice),
);

const PAGE_SIZE = 20;

const SEARCH_KINDS: readonly SearchKind[] = [
  'MEMORY',
  'HEART_MOMENT',
  'MILESTONE',
  'WISH',
  'PLAN',
  'PLACE',
  'CHAPTER',
  'COLLECTION',
  'COLLECTION_ITEM',
  'SHARED_NOTE',
  'PRIVATE_NOTE',
  'GIFT_IDEA',
  'PRIVATE_COLLECTION',
  'PRIVATE_COLLECTION_ITEM',
];

async function apiCall<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    throw await normalizeClientError(error);
  }
}

function formatDate(value: Date | null): string | null {
  if (!value) return null;
  return new Intl.DateTimeFormat(resolvedLocale(), {
    dateStyle: 'medium',
  }).format(value);
}

function formatDateTime(value: Date): string {
  return new Intl.DateTimeFormat(resolvedLocale(), {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(value);
}

function isPlainPrimaryClick(event: MouseEvent<HTMLAnchorElement>): boolean {
  return (
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

function SearchResultCard({
  item,
  onOpen,
}: {
  item: SearchResult;
  onOpen?: (event: MouseEvent<HTMLAnchorElement>, path: string) => void;
}) {
  const { t } = useTranslation();
  const path = searchResultPath(item.type, item.id, item.parentId);
  const date = formatDate(item.occurredOn);
  const presentation =
    item.type === 'MEMORY'
      ? memoryPreviewTitle(item.title, item.occurredOn, t)
      : {
          title: item.concealed
            ? concealedTitle(item.title, t)
            : item.title || t('m5s5.search.resultFallback'),
          titleIsDate: false,
        };

  const inner = (
    <div
      className={`search-result-card search-result-${item.type.toLowerCase()} eimir-motion-lift`}
    >
      <div className="search-result-content">
        <span className="search-result-kind">
          {t(`m5s5.kind.${item.type}`)}
          {item.scope !== 'SHARED' && ` · ${t(`m5s5.scope.${item.scope}`)}`}
        </span>
        {item.concealed ? (
          <div className="discreet-title-row">
            <h3 className="search-result-title">{presentation.title}</h3>
            <DiscreetLock />
          </div>
        ) : (
          <h3 className="search-result-title">{presentation.title}</h3>
        )}
        {item.concealed ? (
          <DiscreetPlaceholderLines />
        ) : (
          item.excerpt && (
            <p className="search-result-excerpt">{item.excerpt}</p>
          )
        )}
        {date && !presentation.titleIsDate && (
          <span className="search-result-date">{date}</span>
        )}
      </div>
    </div>
  );

  return (
    <li className="search-result-wrapper">
      {path ? (
        <Link
          className="search-result-link"
          to={path}
          onClick={(event) => onOpen?.(event, path)}
        >
          {inner}
        </Link>
      ) : (
        inner
      )}
    </li>
  );
}

export function SearchProductPage({
  apis,
  spaceId,
}: {
  apis: M4ProductApis;
  spaceId: string;
}) {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const { captureOrigin, resolveOrigin, registerOriginMetadata } =
    useTaskOrigin();
  const [draftQuery, setDraftQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [kind, setKind] = useState<SearchKind | ''>('');
  const locationTag = (location.state as { selectedTag?: unknown } | null)
    ?.selectedTag;
  const directTag =
    typeof locationTag === 'string' && locationTag.trim().length <= 40
      ? locationTag.trim()
      : '';
  const [selectedTag, setSelectedTag] = useState(directTag);
  const tagLabel = (MEMORY_TAGS as readonly string[]).includes(selectedTag)
    ? t(`memory.tagLabels.${selectedTag}`)
    : (HEART_MOMENT_TAGS as readonly string[]).includes(selectedTag)
      ? t(`heartMomentProduct.tagLabels.${selectedTag}`)
      : selectedTag;
  const effectiveQuery = selectedTag ? `tag:${selectedTag}` : submittedQuery;
  const effectiveKind = selectedTag ? '' : kind;

  const returnKey = (location.state as { taskReturnKey?: unknown } | null)
    ?.taskReturnKey;
  const restoredKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (restoredKeyRef.current === location.key) return;
    restoredKeyRef.current = location.key;
    const candidateOrigin = resolveOrigin(returnKey);
    const returnOrigin =
      candidateOrigin?.to === taskOriginPath(location.pathname, location.search)
        ? candidateOrigin
        : null;
    if (directTag) {
      setSelectedTag(directTag);
      setKind('');
      return;
    }
    if (returnOrigin?.searchQuery?.startsWith('tag:')) {
      setSelectedTag(returnOrigin.searchQuery.slice(4));
      setKind('');
      return;
    }
    setSelectedTag('');
    if (returnOrigin?.searchQuery) {
      setDraftQuery(returnOrigin.searchQuery);
      setSubmittedQuery(returnOrigin.searchQuery);
      setKind((returnOrigin.searchKind as SearchKind | undefined) ?? '');
    } else {
      setDraftQuery('');
      setSubmittedQuery('');
      setKind('');
    }
  }, [
    directTag,
    location.key,
    location.pathname,
    location.search,
    resolveOrigin,
    returnKey,
  ]);

  useEffect(
    () =>
      registerOriginMetadata({
        searchQuery: effectiveQuery || undefined,
        searchKind: effectiveKind || undefined,
      }),
    [effectiveQuery, effectiveKind, registerOriginMetadata],
  );

  const searchQuery = useInfiniteQuery({
    queryKey: ['m5-s5', 'search', spaceId, effectiveQuery, effectiveKind],
    queryFn: ({ pageParam }) =>
      apiCall(() =>
        apis.search.searchSpaceContent({
          spaceId,
          q: effectiveQuery,
          type: effectiveKind ? [effectiveKind] : undefined,
          cursor: pageParam,
          limit: PAGE_SIZE,
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: opaqueNextCursor,
    enabled: effectiveQuery.length > 0,
    retry: false,
  });

  const items = searchQuery.data?.pages.flatMap((page) => page.items) ?? [];

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmittedQuery(draftQuery.trim());
  }

  return (
    <div className="page m4-product-page">
      <PageHeader
        title={
          selectedTag
            ? t('contextTags.resultsTitle', { tag: tagLabel })
            : t('m5s5.search.title')
        }
        description={
          selectedTag
            ? t('contextTags.resultsDescription')
            : t('m5s5.search.intro')
        }
      />

      {selectedTag ? (
        <div className="m4-tag-navigation">
          <span className="m4-tag-label">{tagLabel}</span>
          <Link to={SEARCH_ROUTE} state={null} className="m4-tag-back">
            {t('contextTags.searchAll')}
          </Link>
        </div>
      ) : (
        <form className="layout-panel m4-toolbar" onSubmit={submit}>
          <div className="m4-toolbar-row">
            <div className="field-group m4-search-field">
              <label htmlFor="m4-search-query">{t('m5s5.search.label')}</label>
              <div className="m4-search-input-shell">
                <span className="m4-search-input-icon" aria-hidden="true">
                  <DestinationIcon icon="search" />
                </span>
                <input
                  id="m4-search-query"
                  type="search"
                  value={draftQuery}
                  onChange={(event) => setDraftQuery(event.currentTarget.value)}
                  placeholder={t('m5s5.search.placeholder')}
                  autoComplete="off"
                />
              </div>
            </div>
            <div className="field-group">
              <label htmlFor="m4-search-kind">
                {t('m5s5.search.typeLabel')}
              </label>
              <select
                id="m4-search-kind"
                value={kind}
                onChange={(event) =>
                  setKind(event.currentTarget.value as SearchKind | '')
                }
              >
                <option value="">{t('m5s5.search.allTypes')}</option>
                {SEARCH_KINDS.map((candidate) => (
                  <option key={candidate} value={candidate}>
                    {t(`m5s5.kind.${candidate}`)}
                  </option>
                ))}
              </select>
            </div>
            <div className="m4-toolbar-submit">
              <button
                type="submit"
                disabled={!draftQuery.trim() || searchQuery.isFetching}
              >
                {searchQuery.isFetching && !searchQuery.isFetchingNextPage
                  ? t('m5s5.search.searching')
                  : t('m5s5.search.submit')}
              </button>
            </div>
          </div>
        </form>
      )}

      {!effectiveQuery ? (
        <UiState
          kind="empty"
          title={t('m5s5.search.startTitle')}
          body={t('m5s5.search.startBody')}
        />
      ) : null}
      {searchQuery.isLoading ? (
        <UiState kind="loading" title={t('m5s5.search.searching')} />
      ) : null}
      {searchQuery.error ? (
        <ProblemState
          error={searchQuery.error}
          onRetry={() => void searchQuery.refetch()}
        />
      ) : null}
      {effectiveQuery && searchQuery.data && items.length === 0 ? (
        <UiState
          kind="empty"
          title={t('m5s5.search.emptyTitle')}
          body={
            selectedTag
              ? t('contextTags.noMatches')
              : t('m5s5.search.emptyBody')
          }
        />
      ) : null}
      {items.length > 0 ? (
        <section className="m4-results" aria-live="polite">
          <h2 className="m4-results-heading">
            {t('m5s5.search.resultsHeading')}
          </h2>
          <ul className="m4-list layout-columns layout-columns-dense">
            {items.map((item) => (
              <SearchResultCard
                key={`${item.type}:${item.id}`}
                item={item}
                onOpen={(event, path) => {
                  if (!isPlainPrimaryClick(event)) return;
                  const taskOriginKey = captureOrigin();
                  if (!taskOriginKey) return;
                  event.preventDefault();
                  void navigate(path, { state: { taskOriginKey } });
                }}
              />
            ))}
          </ul>
          {searchQuery.hasNextPage ? (
            <AutoLoadMore
              query={searchQuery}
              className="secondary"
              blocked={searchQuery.isFetchingNextPage}
            >
              {searchQuery.isFetchingNextPage
                ? t('m5s5.search.loadingMore')
                : t('m5s5.search.loadMore')}
            </AutoLoadMore>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

export function ActivityProductPage({
  apis,
  spaceId,
  profilesApi,
  currentAccountId,
}: {
  apis: M4ProductApis;
  spaceId: string;
  profilesApi?: ProfilesApi | null;
  currentAccountId?: string;
}) {
  const { t } = useTranslation();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const scope = searchParams.get('scope') === 'own' ? 'own' : 'shared';
  function setScope(next: 'own' | 'shared') {
    const search = new URLSearchParams(searchParams);
    if (next === 'own') search.set('scope', next);
    else search.delete('scope');
    // A scope switch is not a Back step, and the entry keeps its task origin
    // so the shell Back still returns to where Activity was opened (#1907 A2).
    setSearchParams(search, { replace: true, state: location.state });
  }
  const activityQuery = useActivityQuery(
    apis.activity,
    spaceId,
    currentAccountId,
    scope,
  );
  const items = readableActivityItems(activityQuery);

  return (
    <div className="page m4-product-page m4-feed-page">
      <PageHeader title={t('m5s5.activity.title')} />
      <div
        className="planen-segmented"
        role="tablist"
        aria-label={t('m5s5.activity.scopeLabel')}
        onKeyDown={(event) =>
          handleTabKeyDown(event, (tab) =>
            setScope(tab.id === 'activity-own' ? 'own' : 'shared'),
          )
        }
      >
        {(['shared', 'own'] as const).map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            id={`activity-${value}`}
            aria-selected={scope === value}
            tabIndex={scope === value ? 0 : -1}
            aria-controls={scope === value ? 'activity-results' : undefined}
            className={`planen-segment${scope === value ? ' is-active' : ''}`}
            onClick={() => setScope(value)}
          >
            {t(`m5s5.activity.${value}`)}
          </button>
        ))}
      </div>
      <div
        id="activity-results"
        role="tabpanel"
        aria-labelledby={`activity-${scope}`}
      >
        {activityQuery.isLoading ? (
          <UiState kind="loading" title={t('states.loading.title')} />
        ) : null}
        {activityQuery.error ? (
          <ProblemState
            error={activityQuery.error}
            onRetry={() => void activityQuery.refetch()}
          />
        ) : null}
        {activityQuery.data && items.length === 0 ? (
          <UiState
            kind="empty"
            title={t(
              scope === 'own'
                ? 'm5s5.activity.ownEmptyTitle'
                : 'm5s5.activity.emptyTitle',
            )}
            body={t(
              scope === 'own'
                ? 'm5s5.activity.ownEmptyBody'
                : 'm5s5.activity.emptyBody',
            )}
          />
        ) : null}
        {items.length > 0 ? (
          <section className="m4-results" aria-live="polite">
            <ul className="m4-list layout-columns layout-columns-dense">
              {items.map((item) => (
                <ActivityCard
                  key={item.id}
                  item={item}
                  profilesApi={profilesApi}
                  spaceId={spaceId}
                  currentAccountId={currentAccountId}
                />
              ))}
            </ul>
            {activityQuery.hasNextPage ? (
              <AutoLoadMore
                query={activityQuery}
                className="secondary"
                blocked={activityQuery.isFetchingNextPage}
              >
                {activityQuery.isFetchingNextPage
                  ? t('m5s5.activity.loadingMore')
                  : t('m5s5.activity.loadMore')}
              </AutoLoadMore>
            ) : null}
          </section>
        ) : null}
      </div>
    </div>
  );
}
