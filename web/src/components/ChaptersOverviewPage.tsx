import { type MouseEvent, useEffect, useMemo, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import type { ChapterOverviewItem } from '../api/generated/models/ChapterOverviewItem';
import { useApiRuntime } from '../client/apiRuntimeContext';
import { formatChapterOverviewPeriod } from '../client/chapterPresentation';
import { chapterGroups, chaptersOverviewKey } from '../client/chaptersOverview';
import {
  type DeleteFocusTarget,
  PLANNING_DELETE_FOCUS_STATE_KEY,
} from '../client/deleteFocusTarget';
import { normalizeClientError } from '../client/problemDetails';
import { createReferenceApis } from '../client/referenceFlow';
import { CHAPTER_CREATE_ROUTE, chapterDetailPath } from '../client/routes';
import type { SharedPlanningApis } from '../client/sharedPlanning';
import { useTaskOrigin } from '../client/taskOrigin';
import { useTaskListReturn } from '../client/useTaskListReturn';
import { useWarmInfiniteQuery } from '../client/useWarmInfiniteQuery';
import { resolvedLocale, useTranslation } from '../i18n';
import { AddActionLink, TopbarCreateSlotContext } from './AddAction';
import { AutoLoadMore } from './AutoLoadMore';
import { EimirIcon } from './EimirIcon';
import { PageHeader } from './PageHeader';
import { PlacePhotoView } from './PlacePhotoView';
import { ProblemState } from './ProblemState';
import { UiState } from './UiState';
import './SharedPlanningPages.css';
import './ChapterExperience.css';
import { FirstVisitTipSlot } from './FirstVisitTip';

const PAGE_SIZE = 50;

async function apiCall<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    throw await normalizeClientError(error);
  }
}

function isModifiedClick(event: MouseEvent): boolean {
  return (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  );
}

export function ChaptersOverviewPage({
  apis,
  spaceId,
}: {
  apis: SharedPlanningApis;
  spaceId: string;
}) {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const { captureOrigin } = useTaskOrigin();
  const createActionRef = useRef<HTMLAnchorElement>(null);
  const chapterRefs = useRef(new Map<string, HTMLAnchorElement>());
  const restoredDeleteFocusRef = useRef(false);
  const runtime = useApiRuntime();
  const mediaApis = useMemo(
    () =>
      runtime
        ? createReferenceApis(runtime.apiBaseUrl, runtime.accessToken)
        : null,
    [runtime],
  );

  const chapters = useWarmInfiniteQuery({
    queryKey: chaptersOverviewKey(spaceId),
    queryFn: ({ pageParam, signal }) =>
      apiCall(() =>
        apis.chapters.getChaptersOverview(
          { spaceId, cursor: pageParam ?? undefined, limit: PAGE_SIZE },
          { signal },
        ),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    retry: false,
  });
  const loadedPageCount = chapters.data?.pages.length ?? 1;

  useTaskListReturn({
    ready: Boolean(chapters.data),
    busy: chapters.isFetching,
    loadedPageCount,
    canLoadMore: Boolean(chapters.hasNextPage) && !chapters.isError,
    loadMore: chapters.fetchNextPage,
  });
  const items = chapters.data?.pages.flatMap((page) => page.items) ?? [];
  const deleteFocusTarget = (
    location.state as Record<string, unknown> | null
  )?.[PLANNING_DELETE_FOCUS_STATE_KEY] as DeleteFocusTarget | undefined;

  useEffect(() => {
    if (restoredDeleteFocusRef.current || !deleteFocusTarget) return;
    const requestedTarget =
      deleteFocusTarget.kind === 'item'
        ? chapterRefs.current.get(deleteFocusTarget.id)
        : createActionRef.current;
    if (!requestedTarget && chapters.isFetching) return;
    (requestedTarget ?? createActionRef.current)?.focus();
    restoredDeleteFocusRef.current = true;
  }, [chapters.isFetching, deleteFocusTarget]);

  function renderChapter(
    { chapter, section, year, momentCount, preview }: ChapterOverviewItem,
    Title: 'h2' | 'h3',
  ) {
    const period = formatChapterOverviewPeriod(
      chapter,
      year,
      t,
      resolvedLocale(),
    );
    const itemKey = `chapter-${chapter.id}`;
    return (
      <li key={chapter.id}>
        <Link
          ref={(element) => {
            if (element) chapterRefs.current.set(chapter.id, element);
            else chapterRefs.current.delete(chapter.id);
          }}
          className="chapter-entry"
          data-task-item-key={itemKey}
          to={chapterDetailPath(chapter.id)}
          onClick={(event) => {
            if (isModifiedClick(event)) return;
            const taskOriginKey = captureOrigin({
              selectedKey: itemKey,
              loadedPageCount,
            });
            if (!taskOriginKey) return;
            event.preventDefault();
            void navigate(chapterDetailPath(chapter.id), {
              state: { taskOriginKey },
            });
          }}
        >
          <span className="chapter-entry-photo">
            <PlacePhotoView
              photo={preview}
              spaceId={spaceId}
              mediaApis={mediaApis}
              // A running Chapter is shown large.
              original={section === 'NOW'}
              fallback={<EimirIcon name="kapitel" />}
            />
          </span>
          <span className="chapter-entry-copy">
            <Title>{chapter.title}</Title>
            <span className="chapter-period">
              {[
                period,
                momentCount
                  ? t('m5s3.place.moments', { count: momentCount })
                  : t('m5s3.chapter.noMoments'),
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
            {chapter.description?.trim() ? (
              <span className="chapter-excerpt">{chapter.description}</span>
            ) : null}
          </span>
        </Link>
      </li>
    );
  }

  const groups = chapterGroups(items);
  // A single undated group needs no heading to tell it apart.
  const plain = groups.length === 1 && groups[0].section === 'UNDATED';

  return (
    <div className="page planning-page chapter-page chapter-overview">
      {/* Without the top bar slot the action stays in this page's heading
          (Product Owner, 2026-11-30). */}
      <TopbarCreateSlotContext.Provider value={null}>
        <PageHeader
          eyebrow={t('navigation.story')}
          title={t('m5s3.chapter.heading')}
          action={
            <AddActionLink
              floating
              label={t('m5s3.chapter.create')}
              ref={createActionRef}
              to={CHAPTER_CREATE_ROUTE}
              onClick={(event) => {
                if (isModifiedClick(event)) return;
                const taskOriginKey = captureOrigin();
                if (!taskOriginKey) return;
                event.preventDefault();
                void navigate(CHAPTER_CREATE_ROUTE, {
                  state: { taskOriginKey },
                });
              }}
            />
          }
        />
        <FirstVisitTipSlot tip="chapters" />
      </TopbarCreateSlotContext.Provider>

      <section className="chapter-overview-content">
        {chapters.isLoading ? (
          <UiState kind="loading" title={t('states.loading.title')} />
        ) : null}
        {chapters.isPaused && !chapters.data ? (
          <UiState
            kind="offline"
            title={t('states.offline.title')}
            body={t('states.offline.body')}
          />
        ) : null}
        {chapters.error ? (
          <ProblemState
            error={chapters.error}
            onRetry={() => void chapters.refetch()}
          />
        ) : null}

        {chapters.data && items.length === 0 ? (
          <div className="chapter-empty">
            <EimirIcon name="kapitel" />
            <h2>{t('m5s3.chapter.emptyTitle')}</h2>
            <p>{t('m5s3.chapter.emptyBody')}</p>
          </div>
        ) : null}
        {groups.map(({ section, year, items: entries }) => (
          <section
            className="chapter-group"
            data-section={section}
            key={year ?? section}
          >
            {plain ? null : (
              <h2>{year ?? t(`m5s3.chapter.section.${section}`)}</h2>
            )}
            <ul>
              {entries.map((entry) =>
                renderChapter(entry, plain ? 'h2' : 'h3'),
              )}
            </ul>
          </section>
        ))}

        {chapters.hasNextPage ? (
          <AutoLoadMore
            query={chapters}
            className="tertiary compact-action"
            blocked={chapters.isFetchingNextPage}
          >
            {chapters.isFetchingNextPage
              ? t('m5s3.common.loadingMore')
              : t('m5s3.common.loadMore')}
          </AutoLoadMore>
        ) : null}
      </section>
    </div>
  );
}
