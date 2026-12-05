import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { ProfilesApi } from '../api/generated/apis/ProfilesApi';
import type { RecapsApi } from '../api/generated/apis/RecapsApi';
import { AttachmentReadRequestParentTypeEnum } from '../api/generated/models/AttachmentReadRequest';
import type { RecapView } from '../api/generated/models/RecapView';
import {
  type StoryPage,
  StoryPageFromJSON,
  StoryPageToJSON,
} from '../api/generated/models/StoryPage';
import type { StoryYearPhoto } from '../api/generated/models/StoryYearPhoto';
import { groupDiaryEntries, uniqueChapters } from '../client/diaryEntries';
import type { ObjectUrlSource } from '../client/objectUrlResource';
import { normalizeClientError } from '../client/problemDetails';
import {
  loadProductWithReadCache,
  type ProductReadResult,
  saveProductReadCacheEntry,
} from '../client/productReadCache';
import { filmPhoto, useRecapFilms } from '../client/recapFilms';
import { recapPeriodLabel } from '../client/recaps';
import type { ReferenceApis } from '../client/referenceFlow';
import {
  appRoutePath,
  MEMORY_CREATE_ROUTE,
  proPaywallPath,
  recapDetailPath,
  STORY_OURS_ROUTE,
  storyYearPath,
} from '../client/routes';
import { loadAuthorizedStoryImageResource } from '../client/storyMediaLoader';
import {
  aggregateStoryPages,
  parseStoryYear,
  storyFiltersToSearch,
  storyItemKey,
  storyYearCacheResourceId,
  storyYearFilters,
  storyYearPageRequest,
  storyYearsIndexRequest,
} from '../client/storyProduct';
import { useTaskOrigin } from '../client/taskOrigin';
import { useTaskListReturn } from '../client/useTaskListReturn';
import { resolvedLocale, useTranslation } from '../i18n';
import { AutoLoadMore } from './AutoLoadMore';
import { DiaryChapterEnds } from './DiaryChapterEnds';
import { DiaryChapterPeriods } from './DiaryChapterPeriods';
import { DiaryList } from './DiaryList';
import { EimirIcon } from './EimirIcon';
import {
  ItemMenuOption,
  ItemMenuSheet,
  ItemMenuTrigger,
  leaveItemMenu,
} from './ItemActions';
import { PageHeader } from './PageHeader';
import { PlacePhotoView } from './PlacePhotoView';
import { ProblemState } from './ProblemState';
import { ProMark } from './ProMark';
import { RecapCover } from './RecapMedia';
import type { ShortTaskSheetHandle } from './ShortTaskSheet';
import { TaskOriginLink } from './TodayDestinationLink';
import { UiState } from './UiState';
import './StoryYearsPage.css';
import { FirstVisitTipSlot } from './FirstVisitTip';

const INDEX_RESOURCE_ID = 'years:photos-v1';
const DIARY_PATH = `${appRoutePath('story')}?tab=timeline`;

/** Every month film of the year in one row to swipe, oldest month first. */
function MonthFilmStrip({
  films,
  apis,
  accountId,
  spaceId,
  loadedPageCount,
}: {
  films: readonly RecapView[];
  apis: ReferenceApis;
  accountId: string;
  spaceId: string;
  loadedPageCount: number;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { captureOrigin } = useTaskOrigin();
  if (films.length === 0) return null;
  const locale = resolvedLocale();
  const monthName = new Intl.DateTimeFormat(locale, {
    month: 'long',
    timeZone: 'UTC',
  });
  return (
    <section
      className="story-month-films"
      aria-labelledby="story-month-films-title"
    >
      <h2 id="story-month-films-title">{t('storyYears.months')}</h2>
      <ul>
        {films.map((film) => {
          const to = recapDetailPath(film.id);
          const selectedKey = `recap-${film.id}`;
          const photo = filmPhoto(film);
          return (
            <li key={film.id}>
              <Link
                to={to}
                className="story-month-film"
                data-task-item-key={selectedKey}
                aria-label={t('storyYears.openMonthFilm', {
                  month: recapPeriodLabel(film, locale),
                })}
                onClick={(event) => {
                  if (
                    event.button !== 0 ||
                    event.metaKey ||
                    event.ctrlKey ||
                    event.shiftKey ||
                    event.altKey
                  )
                    return;
                  const taskOriginKey = captureOrigin({
                    selectedKey,
                    selectedOffset:
                      event.currentTarget.getBoundingClientRect().top,
                    loadedPageCount,
                  });
                  if (!taskOriginKey) return;
                  event.preventDefault();
                  void navigate(to, { state: { taskOriginKey } });
                }}
              >
                <span className="story-month-film-picture" aria-hidden="true">
                  {photo ? (
                    <RecapCover
                      source={photo}
                      mediaApis={apis}
                      spaceId={spaceId}
                      account={{ id: accountId }}
                    />
                  ) : (
                    <EimirIcon name="photo-library" />
                  )}
                  <span className="story-month-film-play">
                    <PlayGlyph />
                  </span>
                </span>
                <span className="story-month-film-name" aria-hidden="true">
                  {monthName.format(
                    new Date(Date.UTC(film.year, (film.month ?? 1) - 1, 1)),
                  )}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

interface StoryYearsProps {
  apis: ReferenceApis;
  accountId: string;
  spaceId: string;
  loadMemoryImage: (
    memoryId: string,
    attachmentId: string,
    signal?: AbortSignal,
  ) => Promise<ObjectUrlSource>;
  profilesApi?: ProfilesApi;
  recapsApi?: RecapsApi;
  startupRead?: () => Promise<StoryPage> | undefined;
}

/** Actions on the years live in the shared header menu. */
function YearsMenu({ title, diary }: { title: string; diary: string }) {
  const { t } = useTranslation();
  const openTaskPath = useNavigate();
  const { captureOrigin } = useTaskOrigin();
  const [open, setOpen] = useState(false);
  const [about, setAbout] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const sheet = useRef<ShortTaskSheetHandle>(null);
  const leave = (to: string) =>
    leaveItemMenu(
      sheet,
      () =>
        void openTaskPath(to, { state: { taskOriginKey: captureOrigin() } }),
      () => setOpen(false),
    );
  return (
    <>
      <ItemMenuTrigger
        triggerRef={trigger}
        label={t('storyYears.menu')}
        open={open}
        onOpen={() => {
          setAbout(false);
          setOpen(true);
        }}
      />
      <ItemMenuSheet
        open={open}
        title={about ? t('recaps.about') : title}
        onClose={() => setOpen(false)}
        restoreFocusRef={trigger}
        sheetRef={sheet}
      >
        {about ? (
          <p className="story-years-about">{t('recaps.aboutBody')}</p>
        ) : (
          <>
            <ItemMenuOption
              icon="gemeinsam"
              title={t('relationshipReflections.passport.title')}
              onClick={() => leave(STORY_OURS_ROUTE)}
            />
            <ItemMenuOption
              icon="momente"
              title={t('storyYears.diary')}
              onClick={() => leave(diary)}
            />
            <ItemMenuOption
              icon="highlights"
              title={t('recaps.about')}
              onClick={() => setAbout(true)}
            />
          </>
        )}
      </ItemMenuSheet>
    </>
  );
}

function PlayGlyph() {
  return (
    <svg
      className="story-film-play-glyph"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M8 5v14l11-7z" />
    </svg>
  );
}

/**
 * One film as a card: its highlight's photo, or the period's photo while the
 * film has none of its own, its name and whether it is still growing.
 */
function FilmCard({
  film,
  title,
  fallbackPhoto,
  apis,
  accountId,
  spaceId,
}: {
  film: RecapView;
  title: string;
  fallbackPhoto: StoryYearPhoto | undefined;
  apis: ReferenceApis;
  accountId: string;
  spaceId: string;
}) {
  const { t } = useTranslation();
  const photo = filmPhoto(film);
  const growing = film.isPartial && !film.savedAt;
  return (
    <TaskOriginLink
      to={recapDetailPath(film.id)}
      className="story-film-card"
      selectedKey={`recap-${film.id}`}
    >
      <span className="story-film-picture" aria-hidden="true">
        {photo ? (
          <RecapCover
            source={photo}
            mediaApis={apis}
            spaceId={spaceId}
            account={{ id: accountId }}
          />
        ) : (
          <PlacePhotoView
            photo={fallbackPhoto ?? null}
            spaceId={spaceId}
            mediaApis={apis}
            fallback={<EimirIcon name="photo-library" />}
          />
        )}
        <span className="story-film-play">
          <PlayGlyph />
        </span>
      </span>
      <span className="story-film-copy">
        <strong>{title}</strong>
        {growing ? <span>{t('storyYears.growing')}</span> : null}
      </span>
    </TaskOriginLink>
  );
}

/** What the films add, or why they are missing; the moments never depend on it. */
function FilmsNotice({ films }: { films: ReturnType<typeof useRecapFilms> }) {
  const { t } = useTranslation();
  if (films.isError)
    return (
      <div className="story-films-notice" role="status">
        <span>{t('storyYears.filmsUnavailable')}</span>
        <button type="button" className="secondary" onClick={films.retry}>
          {t('common.retry')}
        </button>
      </div>
    );
  const text = films.data?.paused
    ? t('recaps.generationPaused')
    : films.data?.preparing
      ? t('storyYears.preparing', { count: films.data.preparing })
      : null;
  return text ? (
    <p className="story-films-notice" role="status">
      {text}
    </p>
  ) : null;
}

/** The one place on these pages that speaks about Pro. */
function FilmsPitch({
  kept,
  photo,
  apis,
  spaceId,
}: {
  kept: boolean;
  photo: StoryYearPhoto | undefined;
  apis: ReferenceApis;
  spaceId: string;
}) {
  const { t } = useTranslation();
  return (
    <section
      className="story-films-pitch"
      aria-labelledby="story-films-pitch-title"
    >
      {!kept && photo ? (
        <span className="story-film-picture" aria-hidden="true">
          <PlacePhotoView photo={photo} spaceId={spaceId} mediaApis={apis} />
        </span>
      ) : null}
      <div>
        <ProMark label={t('recaps.pro')} />
        <h2 id="story-films-pitch-title">
          {t(kept ? 'storyYears.keptTitle' : 'storyYears.pitchTitle')}
        </h2>
        <p>{t(kept ? 'storyYears.keptBody' : 'storyYears.pitchBody')}</p>
        <TaskOriginLink className="button-link" to={proPaywallPath('recaps')}>
          {t('storyYears.pitchAction')}
        </TaskOriginLink>
      </div>
    </section>
  );
}

/**
 * Moments per year from the whole-diary month index, or none when the read
 * did not carry it (an older offline copy): no number is shown then.
 */
export function momentsPerYear(
  index: StoryPage['monthIndex'],
): Map<number, number> {
  const years = new Map<number, number>();
  for (const { month, count } of index?.months ?? []) {
    const year = Number(month.slice(0, 4));
    years.set(year, (years.get(year) ?? 0) + count);
  }
  return years;
}

/** One year: its photo fills the card, its number and size stand over it. */
function YearCard({
  year,
  photo,
  moments,
  film,
  apis,
  spaceId,
}: {
  year: number;
  photo: StoryYearPhoto | undefined;
  moments: number | undefined;
  film: boolean;
  apis: ReferenceApis;
  spaceId: string;
}) {
  const { t } = useTranslation();
  return (
    <TaskOriginLink
      to={storyYearPath(year)}
      className={
        photo ? 'story-year-link' : 'story-year-link story-year-link-plain'
      }
      ariaLabel={t(
        film ? 'storyYears.openYearWithFilm' : 'storyYears.openYear',
        {
          year,
        },
      )}
      ariaDescribedBy={moments ? `story-year-moments-${year}` : undefined}
      selectedKey={`year-${year}`}
    >
      {photo ? (
        <span className="story-year-picture" aria-hidden="true">
          <PlacePhotoView photo={photo} spaceId={spaceId} mediaApis={apis} />
        </span>
      ) : null}
      <span className="story-year-copy">
        <span>
          <span className="story-year-number">{year}</span>
          {moments ? (
            <span
              className="story-year-moments"
              id={`story-year-moments-${year}`}
            >
              {t('storyYears.moments', { count: moments })}
            </span>
          ) : null}
        </span>
        {film ? (
          <span className="story-year-film" aria-hidden="true">
            <PlayGlyph />
            {t('storyYears.film')}
          </span>
        ) : null}
      </span>
    </TaskOriginLink>
  );
}

function EmptyYearsState() {
  const { t } = useTranslation();
  return (
    <section
      className="story-years-empty"
      aria-labelledby="story-years-empty-title"
    >
      <h2 id="story-years-empty-title">{t('storyYears.emptyTitle')}</h2>
      <p>{t('storyYears.emptyBody')}</p>
      <TaskOriginLink className="button-link" to={MEMORY_CREATE_ROUTE}>
        {t('storyYears.emptyAction')}
      </TaskOriginLink>
    </section>
  );
}

export function StoryYearsIndexPage({
  apis,
  accountId,
  spaceId,
  recapsApi,
  startupRead,
}: StoryYearsProps) {
  const { t } = useTranslation();
  const yearsQuery = useQuery({
    queryKey: ['story-years', spaceId],
    queryFn: async (): Promise<
      ProductReadResult<ReturnType<typeof StoryPageFromJSON>>
    > =>
      loadProductWithReadCache({
        accountId,
        spaceId,
        kind: 'story',
        resourceId: INDEX_RESOURCE_ID,
        load: () =>
          startupRead?.() ??
          apis.story.getStoryTimeline(storyYearsIndexRequest(spaceId)),
        serialize: StoryPageToJSON,
        deserialize: StoryPageFromJSON,
      }),
    retry: false,
  });

  useEffect(() => {
    const result = yearsQuery.data;
    if (result?.source !== 'network') return;
    void saveProductReadCacheEntry({
      accountId,
      spaceId,
      kind: 'story',
      resourceId: INDEX_RESOURCE_ID,
      value: result.value,
      serialize: StoryPageToJSON,
    });
  }, [accountId, spaceId, yearsQuery.data]);

  const availableYears = yearsQuery.data?.value.availableYears ?? [];
  const offline = yearsQuery.data?.source === 'cache';

  const photos = new Map(
    (yearsQuery.data?.value.yearPhotos ?? []).map((photo) => [
      photo.year,
      photo,
    ]),
  );
  const films = useRecapFilms({ api: recapsApi, accountId, spaceId });
  const months = films.data?.films.filter((film) => film.kind === 'MONTH');
  const newest = months?.[0];
  const filmYears = new Set(films.data?.films.map((film) => film.year));
  // Years come from the moments; a film may outlive the moments it was made of.
  const years = [...new Set([...availableYears, ...filmYears])].sort(
    (a, b) => b - a,
  );
  const loaded = Boolean(yearsQuery.data) && films.settled;
  const newestPhoto = years
    .map((year) => photos.get(year))
    .find((photo) => photo !== undefined);
  const moments = momentsPerYear(yearsQuery.data?.value.monthIndex);
  useTaskListReturn({
    ready: loaded,
    busy: yearsQuery.isFetching || (films.isFetching && !films.data),
    loadedPageCount: 1,
    canLoadMore: false,
    loadMore: async () => undefined,
  });

  return (
    <div className="page page-reading story-years-page">
      <PageHeader
        title={t('storyYears.title')}
        titleAction={
          <YearsMenu title={t('storyYears.title')} diary={DIARY_PATH} />
        }
      />
      <FirstVisitTipSlot tip="years" />

      {yearsQuery.error ? (
        <ProblemState
          error={yearsQuery.error}
          onRetry={() => void yearsQuery.refetch()}
        />
      ) : !loaded ? (
        <UiState kind="loading" title={t('story.loadingAria')} />
      ) : (
        <>
          {newest ? (
            <FilmCard
              film={newest}
              title={recapPeriodLabel(newest, resolvedLocale())}
              fallbackPhoto={photos.get(newest.year)}
              apis={apis}
              accountId={accountId}
              spaceId={spaceId}
            />
          ) : null}
          {offline && !films.isError ? (
            <p className="story-films-notice" role="status">
              {t('storyYears.offline')}
            </p>
          ) : null}
          {years.length === 0 ? <EmptyYearsState /> : null}
          {years.length > 0 ? (
            <ol
              className="story-years-list"
              aria-label={t('storyYears.listAria')}
            >
              {years.map((year) => (
                <li key={year}>
                  <YearCard
                    year={year}
                    photo={photos.get(year)}
                    moments={moments.get(year)}
                    film={filmYears.has(year)}
                    apis={apis}
                    spaceId={spaceId}
                  />
                </li>
              ))}
            </ol>
          ) : null}
          <FilmsNotice films={films} />
          {films.data?.canCompose === false && years.length > 0 ? (
            <FilmsPitch
              kept={films.data.films.length > 0}
              photo={newestPhoto}
              apis={apis}
              spaceId={spaceId}
            />
          ) : null}
        </>
      )}
    </div>
  );
}

export function StoryYearDetailPage({
  apis,
  accountId,
  spaceId,
  loadMemoryImage,
  profilesApi,
  recapsApi,
  startupRead,
}: StoryYearsProps) {
  const { t } = useTranslation();
  const { year: yearParam } = useParams<{ year: string }>();
  const navigate = useNavigate();
  const { captureOrigin } = useTaskOrigin();
  const year = parseStoryYear(yearParam);
  const films = useRecapFilms({ api: recapsApi, accountId, spaceId, year });
  const yearFilm = films.data?.films.find((film) => film.kind === 'YEAR');
  // Oldest month first, the way the year reads below.
  const monthFilms = (films.data?.films ?? [])
    .filter((film) => film.kind === 'MONTH')
    .reverse();
  const filters = useMemo(() => storyYearFilters(year), [year]);
  const cacheResourceId = year === null ? '' : storyYearCacheResourceId(year);

  const storyQuery = useInfiniteQuery({
    queryKey: ['story-year', spaceId, cacheResourceId],
    initialPageParam: null as string | null,
    enabled: year !== null,
    queryFn: async ({
      pageParam,
    }): Promise<ProductReadResult<ReturnType<typeof StoryPageFromJSON>>> => {
      if (pageParam === null) {
        return loadProductWithReadCache({
          accountId,
          spaceId,
          kind: 'story',
          resourceId: cacheResourceId,
          load: () =>
            startupRead?.() ??
            apis.story.getStoryTimeline(
              storyYearPageRequest(spaceId, year ?? 0, null),
            ),
          serialize: StoryPageToJSON,
          deserialize: StoryPageFromJSON,
        });
      }
      try {
        const value = await apis.story.getStoryTimeline(
          storyYearPageRequest(spaceId, year ?? 0, pageParam),
        );
        return { value, source: 'network' };
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    getNextPageParam: (lastPage) => {
      if (lastPage.source !== 'network') return undefined;
      return lastPage.value.hasMore && lastPage.value.nextCursor
        ? lastPage.value.nextCursor
        : undefined;
    },
    retry: false,
  });

  const combinedStory = useMemo(() => {
    if (!storyQuery.data) return null;
    return aggregateStoryPages(storyQuery.data.pages.map((page) => page.value));
  }, [storyQuery.data]);
  const allPagesFromNetwork =
    storyQuery.data?.pages.every((page) => page.source === 'network') ?? false;
  const offline = storyQuery.data?.pages[0]?.source === 'cache';

  useEffect(() => {
    if (!combinedStory || !allPagesFromNetwork || year === null) return;
    void saveProductReadCacheEntry({
      accountId,
      spaceId,
      kind: 'story',
      resourceId: cacheResourceId,
      value: combinedStory,
      serialize: StoryPageToJSON,
    });
  }, [
    accountId,
    allPagesFromNetwork,
    cacheResourceId,
    combinedStory,
    spaceId,
    year,
  ]);

  const loadHeartMomentImage = useCallback(
    (
      heartMomentId: string,
      attachmentId: string,
      signal?: AbortSignal,
      variant?: 'original' | 'thumbnail',
      persist?: boolean,
    ) =>
      loadAuthorizedStoryImageResource(
        apis,
        spaceId,
        AttachmentReadRequestParentTypeEnum.HEART_MOMENT,
        heartMomentId,
        attachmentId,
        { signal, variant, persist },
      ),
    [apis, spaceId],
  );

  useTaskListReturn({
    ready: Boolean(combinedStory) && films.settled,
    busy: storyQuery.isFetching || (films.isFetching && !films.data),
    loadedPageCount: storyQuery.data?.pages.length ?? 1,
    canLoadMore:
      Boolean(storyQuery.hasNextPage) && !storyQuery.isError && !offline,
    loadMore: storyQuery.fetchNextPage,
  });
  const items = useMemo(() => combinedStory?.items ?? [], [combinedStory]);
  const locale = resolvedLocale();
  // As in the diary: the whole-year index knows every chapter end, also one
  // whose period the loaded pages have not reached yet.
  const monthGroups = useMemo(
    () =>
      groupDiaryEntries(
        items,
        combinedStory?.chapterMarkers ?? [],
        locale,
        uniqueChapters(
          combinedStory?.chapterPeriods ?? [],
          combinedStory?.monthIndex?.chapters ?? [],
        ),
        year,
      ),
    [items, combinedStory, locale, year],
  );
  const yearPhoto = combinedStory?.yearPhotos?.find(
    (photo) => photo.year === year,
  );
  const entryCount =
    items.length + (combinedStory?.chapterMarkers?.length ?? 0);
  const title = year === null ? t('storyYears.invalidTitle') : String(year);
  const empty =
    year !== null &&
    combinedStory !== null &&
    entryCount === 0 &&
    monthGroups.length === 0;
  const groups = monthGroups;
  const loadedPageCount = storyQuery.data?.pages.length ?? 1;

  return (
    <div className="page page-reading story-year-page">
      <PageHeader
        title={title}
        className="story-year-header"
        titleAction={
          year === null ? undefined : (
            <YearsMenu
              title={title}
              diary={`${DIARY_PATH}&${storyFiltersToSearch(filters)}`}
            />
          )
        }
      />

      {year === null ? (
        <section
          className="story-years-empty"
          aria-labelledby="story-year-invalid-title"
        >
          <h2 id="story-year-invalid-title">{t('storyYears.invalidTitle')}</h2>
          <p>{t('storyYears.invalidBody')}</p>
        </section>
      ) : null}

      {offline && !films.isError ? (
        <p className="story-films-notice" role="status">
          {t('storyYears.offline')}
        </p>
      ) : null}
      {year !== null &&
      !storyQuery.error &&
      (storyQuery.isLoading || !films.settled) ? (
        <UiState kind="loading" title={t('story.loadingAria')} />
      ) : null}
      {year !== null && storyQuery.error ? (
        <ProblemState
          error={storyQuery.error}
          onRetry={() => void storyQuery.refetch()}
        />
      ) : null}

      {films.settled && yearFilm ? (
        <FilmCard
          film={yearFilm}
          title={t('recaps.film.coverFallbackYear', { year: yearFilm.year })}
          fallbackPhoto={yearPhoto}
          apis={apis}
          accountId={accountId}
          spaceId={spaceId}
        />
      ) : null}
      {films.settled ? (
        <MonthFilmStrip
          films={monthFilms}
          apis={apis}
          accountId={accountId}
          spaceId={spaceId}
          loadedPageCount={loadedPageCount}
        />
      ) : null}
      {films.settled && combinedStory ? <FilmsNotice films={films} /> : null}

      {films.settled &&
      empty &&
      groups.length === 0 &&
      !yearFilm &&
      monthFilms.length === 0 ? (
        <section
          className="story-years-empty"
          aria-labelledby="story-year-unavailable-title"
        >
          <h2 id="story-year-unavailable-title">
            {t('storyYears.unavailableTitle')}
          </h2>
          <p>{t('storyYears.unavailableBody', { year })}</p>
        </section>
      ) : null}

      {year !== null && films.settled && groups.length > 0 ? (
        <div className="story-year-months">
          {groups.map((group) => (
            <section
              key={group.key}
              className="story-year-month"
              aria-labelledby={`story-year-month-${group.key}`}
            >
              <header className="story-year-month-header">
                <h2 id={`story-year-month-${group.key}`}>{group.label}</h2>
              </header>
              {entryCount === 0 ? (
                // A year inside a running chapter, with no entries of its
                // own: the chapter is the only thing to say, said once.
                <DiaryChapterPeriods
                  chapters={group.periods}
                  month={group.key}
                  loadedPageCount={loadedPageCount}
                />
              ) : null}
              <DiaryList
                entries={group.entries}
                onOpenChapter={(event, chapter, to) => {
                  if (
                    event.button !== 0 ||
                    event.metaKey ||
                    event.ctrlKey ||
                    event.shiftKey ||
                    event.altKey
                  )
                    return;
                  const taskOriginKey = captureOrigin({
                    selectedKey: `chapter-${chapter.id}`,
                    selectedOffset:
                      event.currentTarget.getBoundingClientRect().top,
                    loadedPageCount,
                  });
                  if (!taskOriginKey) return;
                  event.preventDefault();
                  void navigate(to, { state: { taskOriginKey } });
                }}
                onOpenItem={(event, item, to) => {
                  if (
                    event.button !== 0 ||
                    event.metaKey ||
                    event.ctrlKey ||
                    event.shiftKey ||
                    event.altKey
                  )
                    return;
                  const taskOriginKey = captureOrigin({
                    selectedKey: storyItemKey(item),
                    selectedOffset:
                      event.currentTarget.getBoundingClientRect().top,
                    loadedPageCount,
                  });
                  if (!taskOriginKey) return;
                  event.preventDefault();
                  void navigate(to, { state: { taskOriginKey } });
                }}
                loadMemoryImage={loadMemoryImage}
                loadHeartMomentImage={loadHeartMomentImage}
                profilesApi={profilesApi}
                spaceId={spaceId}
                currentAccountId={accountId}
              />
              <DiaryChapterEnds chapters={group.endings} />
            </section>
          ))}

          {storyQuery.hasNextPage ? (
            <div className="story-year-pagination">
              <AutoLoadMore
                query={storyQuery}
                className="secondary"
                blocked={storyQuery.isFetchingNextPage}
              >
                {storyQuery.isFetchingNextPage
                  ? t('storyYears.loadingMore')
                  : t('storyYears.loadMore')}
              </AutoLoadMore>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
