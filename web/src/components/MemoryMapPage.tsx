import {
  lazy,
  type MouseEvent,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from 'react-router-dom';
import type { ChapterMapEntry } from '../api/generated/models/ChapterMapEntry';
import type { MemoryMapEntry } from '../api/generated/models/MemoryMapEntry';
import { useApiRuntime } from '../client/apiRuntimeContext';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import {
  type MemoryMapSession,
  momentMapOriginKey,
} from '../client/memoryMapSession';
import type { ObjectUrlSource } from '../client/objectUrlResource';
import { parseMapPlace } from '../client/photoPlaces';
import {
  type ChapterStation,
  chapterTone,
  connectionChoice,
  connectionsShown,
  rememberConnectionChoice,
} from '../client/chapterMap';
import { usePrimaryTabActive } from '../client/primaryTabActive';
import { usePrimaryTabPrepared } from '../client/primaryTabPrepared';
import {
  ClientProblemError,
  normalizeClientError,
} from '../client/problemDetails';
import { sortByProductLabel } from '../client/productLabelOrder';
import { createReferenceApis } from '../client/referenceFlow';
import { chapterDetailPath, proPaywallPath } from '../client/routes';
import type { SharedPlanningApis } from '../client/sharedPlanning';
import {
  parseStoryFilters,
  storyFiltersToSearch,
} from '../client/storyProduct';
import { taskOriginPath, useTaskOrigin } from '../client/taskOrigin';
import { useDiaryLayout } from '../client/useDiaryLayout';
import { useChapterMap, useMappedChapters } from '../client/useChapterMap';
import { useTaskListReturn } from '../client/useTaskListReturn';
import { useWarmInfiniteQuery } from '../client/useWarmInfiniteQuery';
import { resolvedLocale, useTranslation } from '../i18n';
import { AppErrorBoundary } from './AppErrorBoundary';
import { AutoLoadMore } from './AutoLoadMore';
import {
  ChapterMapBar,
  ChapterMapChoices,
  ChapterMapTools,
  chapterMapFrame,
  useChapterLocations,
  useChapterTitle,
} from './ChapterMapMode';
import {
  ChapterMapStations,
  ChapterStationMoments,
  chapterMomentPath,
  stationTitle,
} from './ChapterMapStations';
import { EimirIcon } from './EimirIcon';
import {
  mapEntryHasPhoto,
  mapEntryIcon,
  MemoryMapMemories,
  MemoryMapPhotoStack,
} from './MemoryMapMemories';
import { MemoryPreview } from './MemoryPreview';
import { useAppLayout } from '../client/wirDesign';
import { PageHeader } from './PageHeader';
import type { MapLocation, MapViewport } from './PlaceMapCanvas';
import { PlacePhotoView } from './PlacePhotoView';
import { ProblemState } from './ProblemState';
import { ShortTaskSheet, type ShortTaskSheetHandle } from './ShortTaskSheet';
import { type StoryView, StoryViewTabs } from './StoryViewTabs';
import { TaskBackButton } from './TaskBackButton';
import { UiState } from './UiState';
import './MemoryMapPage.css';
import './MemoryMapAlbum.css';
import { FirstVisitTipSlot } from './FirstVisitTip';

const MapCanvas = lazy(() => import('./PlaceMapCanvas'));

/**
 * A map that could not start keeps the map's own place and size, with its
 * notice in the middle: the map's tool buttons sit in the top corner and
 * never cover it (Compact and Expanded, inline and full screen).
 */
function MapUnavailable() {
  const { t } = useTranslation();
  return (
    <div className="memory-map-loading memory-map-unavailable" role="alert">
      <p>{t('m5s3.map.tileError')}</p>
    </div>
  );
}

export function MemoryMapPage({
  apis,
  spaceId,
  accountId,
  apiBaseUrl,
  loadMemoryImage,
  sessionViewport,
}: {
  apis: SharedPlanningApis;
  spaceId: string;
  accountId: string;
  apiBaseUrl?: string;
  sessionViewport?: MemoryMapSession;
  loadMemoryImage?: (
    memoryId: string,
    attachmentId: string,
    signal?: AbortSignal,
  ) => Promise<ObjectUrlSource>;
}) {
  const { t } = useTranslation();
  const layout = useAppLayout();
  const [diaryLayout] = useDiaryLayout();
  const locale = resolvedLocale();
  const {
    captureOrigin,
    resolveOrigin,
    requestReturn,
    registerOriginMetadata,
  } = useTaskOrigin();
  const location = useLocation();
  const navigate = useNavigate();
  const captureOriginRef = useRef(captureOrigin);
  captureOriginRef.current = captureOrigin;
  const returnKey = (location.state as { taskReturnKey?: unknown } | null)
    ?.taskReturnKey;
  const returnOrigin = resolveOrigin(returnKey);
  const returnContext =
    returnOrigin?.to === taskOriginPath(location.pathname, location.search)
      ? returnOrigin?.memoryMap
      : undefined;
  const [params, setParams] = useSearchParams();
  const placeParam = params.get('place');
  const originKey = momentMapOriginKey(location.state, resolveOrigin);
  const chapterId = params.get('chapter') || null;
  const stationParam = params.get('station');
  const active = usePrimaryTabActive();
  // Only the viewer's own choice moves the camera; arriving on a Chapter
  // opens on its whole view.
  const [chapterRequests, setChapterRequests] = useState({
    journey: false,
    frame: 0,
    draw: 0,
  });
  useEffect(() => {
    // Opening the map is the explicit load of its tiles; a map prepared in
    // the background is not.
    if (active && sessionViewport) sessionViewport.opened = true;
    // A later visit opens on the whole view again, without a journey.
    if (!active)
      setChapterRequests((value) =>
        value.journey ? { ...value, journey: false } : value,
      );
  }, [active, sessionViewport]);
  const runtime = useApiRuntime();
  const mediaApis = useMemo(
    () =>
      runtime
        ? createReferenceApis(runtime.apiBaseUrl, runtime.accessToken)
        : null,
    [runtime],
  );
  const chapterScope = { apis, spaceId, accountId, apiBaseUrl };
  const { query: chapterQuery, route: chapterStations } = useChapterMap(
    chapterScope,
    chapterId,
  );
  const chapterTitle = useChapterTitle(apis, spaceId, chapterId);
  const [choiceChange, setChoiceChange] = useState(0);
  const chapterRef = useRef(chapterId);
  chapterRef.current = chapterId;
  // A pin tapped again flies there again, also after a tap stopped the flight.
  const [stationRequest, setStationRequest] = useState(0);
  const [openStation, setOpenStation] = useState<ChapterStation | null>(null);
  const stationSheet = useRef<ShortTaskSheetHandle>(null);
  const stationTrigger = useRef<HTMLElement | null>(null);
  const [revealedPlaceId, setRevealedPlaceId] = useState<string | null>(null);
  const fullscreenScope = JSON.stringify([apiBaseUrl, accountId, spaceId]);
  const [fullscreen, setFullscreen] = useState({
    scope: fullscreenScope,
    open: returnContext?.fullscreen ?? false,
    placeId: returnContext?.placeId ?? placeParam,
  });
  const expanded = fullscreen.scope === fullscreenScope && fullscreen.open;
  const setExpanded = (open: boolean) =>
    setFullscreen({ scope: fullscreenScope, open, placeId: placeParam });
  const [activeMemory, setActiveMemory] = useState({
    scope: fullscreenScope,
    placeId: returnContext?.placeId ?? placeParam,
    memoryId: returnContext?.memoryId,
  });
  const viewport = useRef<{ scope: string; value?: MapViewport }>({
    scope: fullscreenScope,
    value:
      returnContext?.viewport ??
      (placeParam ? undefined : sessionViewport?.current),
  });
  if (viewport.current.scope !== fullscreenScope)
    viewport.current = { scope: fullscreenScope };
  // The map stays mounted between visits (#2063), so a later task return
  // (Back from a memory) restores its context here instead of on mount.
  const appliedReturn = useRef(returnKey);
  useLayoutEffect(() => {
    if (!returnContext || appliedReturn.current === returnKey) return;
    appliedReturn.current = returnKey;
    setFullscreen({
      scope: fullscreenScope,
      open: returnContext.fullscreen ?? false,
      placeId: returnContext.placeId ?? placeParam,
    });
    setActiveMemory({
      scope: fullscreenScope,
      placeId: returnContext.placeId ?? placeParam,
      memoryId: returnContext.memoryId,
    });
    if (returnContext.viewport) viewport.current.value = returnContext.viewport;
  }, [returnKey, returnContext, fullscreenScope, placeParam]);
  const rememberViewport = useCallback(
    (value: MapViewport) => {
      if (viewport.current.scope === fullscreenScope)
        viewport.current.value = value;
      if (!originKey && !chapterRef.current && sessionViewport)
        sessionViewport.current = value;
    },
    [fullscreenScope, originKey, sessionViewport],
  );
  // The Karte segment reopens the Place last selected here (#2078). The map
  // panel stays mounted and sees its own last location while hidden, so only
  // a selection made on the map changes it.
  useEffect(() => {
    if (sessionViewport && !chapterId)
      sessionViewport.place = placeParam ?? undefined;
  }, [placeParam, chapterId, sessionViewport]);
  const fullscreenTrigger = useRef<HTMLButtonElement>(null);
  const fullscreenSheet = useRef<ShortTaskSheetHandle>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  // Overlaid tools step aside while the viewer pans or zooms the map.
  const [mapMoving, setMapMoving] = useState(false);
  const filterTrigger = useRef<HTMLButtonElement>(null);
  const fullscreenFilterTrigger = useRef<HTMLButtonElement>(null);
  const filterSheet = useRef<ShortTaskSheetHandle>(null);
  useLayoutEffect(() => {
    setFullscreen((current) =>
      current.scope === fullscreenScope
        ? current
        : { scope: fullscreenScope, open: false, placeId: null },
    );
  }, [fullscreenScope]);
  const scopedPlace = chapterId
    ? null
    : expanded
      ? fullscreen.placeId
      : placeParam;
  const focusPoint = useMemo(() => parseMapPlace(scopedPlace), [scopedPlace]);
  const selectedId = focusPoint ? scopedPlace : null;
  const activeMemoryId =
    activeMemory.scope === fullscreenScope &&
    activeMemory.placeId === selectedId
      ? activeMemory.memoryId
      : undefined;
  const selectMemory = useCallback(
    (memoryId: string) => {
      setActiveMemory({
        scope: fullscreenScope,
        placeId: selectedId,
        memoryId,
      });
    },
    [fullscreenScope, selectedId],
  );
  useEffect(
    () =>
      registerOriginMetadata({
        memoryMap: {
          placeId: selectedId,
          memoryId: activeMemoryId,
          fullscreen: expanded,
          viewport: viewport.current.value,
        },
      }),
    [registerOriginMetadata, selectedId, activeMemoryId, expanded],
  );
  const selectPlace = useCallback(
    (id: string) => {
      setRevealedPlaceId(id);
      if (expanded) {
        setFullscreen((current) => ({ ...current, placeId: id }));
        return;
      }
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.set('place', id);
          return next;
        },
        { replace: true, state: location.state },
      );
    },
    [setParams, location.state, expanded],
  );
  function resetPlace() {
    setRevealedPlaceId(null);
    if (expanded) {
      setFullscreen((current) => ({ ...current, placeId: null }));
      return;
    }
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('place');
        return next;
      },
      { replace: true, state: location.state },
    );
  }
  function closeFullscreen() {
    const selectedPlace = fullscreen.placeId;
    setExpanded(false);
    // The modal owns a native history entry. Publish its final local scope only
    // after that entry is closed, preserving the shared Back/Close contract.
    if (selectedPlace === placeParam) return;
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (selectedPlace) next.set('place', selectedPlace);
        else next.delete('place');
        return next;
      },
      { replace: true, state: location.state },
    );
  }
  const query = useWarmInfiniteQuery({
    queryKey: [
      ...authorSummaryQueryKeys.memoryMap(spaceId),
      accountId,
      apiBaseUrl,
    ],
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam, signal }) => {
      try {
        return await apis.places.listMemoryMap(
          { spaceId, cursor: pageParam, limit: 100 },
          { signal },
        );
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    retry: false,
    staleTime: 60_000,
    gcTime: 30 * 60_000,
  });
  useTaskListReturn({
    ready: Boolean(query.data) || query.isError,
    busy: query.isFetching,
    loadedPageCount: query.data?.pages.length ?? 1,
    canLoadMore: Boolean(query.hasNextPage) && !query.isError,
    loadMore: query.fetchNextPage,
  });
  const locations = useMemo(() => {
    const grouped = new Map<
      string,
      { point: MapLocation; memories: Map<string, MemoryMapEntry> }
    >();
    for (const entry of query.data?.pages.flatMap((page) => page.items) ?? []) {
      const id = `${entry.latitude}:${entry.longitude}`;
      let group = grouped.get(id);
      if (!group) {
        group = {
          point: {
            id,
            latitude: entry.latitude,
            longitude: entry.longitude,
            label: entry.placeName,
            count: 0,
          },
          memories: new Map(),
        };
        grouped.set(id, group);
      }
      group.memories.set(entry.momentId, entry);
      group.point.count = group.memories.size;
    }
    return sortByProductLabel(
      [...grouped.values()],
      (group) => group.point.label,
      locale,
    );
  }, [query.data, locale]);
  const thumbnail = useCallback(
    (entry?: MemoryMapEntry) =>
      entry?.photo ? (
        <PlacePhotoView
          photo={entry.photo}
          spaceId={spaceId}
          mediaApis={mediaApis}
          fallback={<EimirIcon name={mapEntryIcon(entry)} />}
        />
      ) : entry?.previewAttachmentId && loadMemoryImage ? (
        <MemoryPreview
          memoryId={entry.momentId}
          attachmentId={entry.previewAttachmentId}
          isSensitive={entry.previewIsSensitive}
          hasThumbnail={entry.previewHasThumbnail}
          loadImage={loadMemoryImage}
          resourceScopeKey={`memory-map:${apiBaseUrl}:${accountId}:${spaceId}`}
          loadingMode="near-viewport"
          fallback={<EimirIcon name="erinnerungen" />}
        />
      ) : (
        <EimirIcon name={mapEntryIcon(entry)} />
      ),
    [loadMemoryImage, apiBaseUrl, accountId, spaceId, mediaApis],
  );
  const selected = useMemo(
    () => locations.find(({ point }) => point.id === selectedId),
    [locations, selectedId],
  );
  const selectedItems = useMemo(
    () => [...(selected?.memories.values() ?? [])],
    [selected],
  );
  const currentMemoryId =
    activeMemoryId && selected?.memories.has(activeMemoryId)
      ? activeMemoryId
      : selectedItems[0]?.momentId;
  const visibleLocations = useMemo(
    () => (selected ? [selected] : selectedId ? [] : locations),
    [locations, selected, selectedId],
  );
  const visiblePoints = useMemo(
    () =>
      visibleLocations.map(({ point, memories }) => ({
        ...point,
        preview: (
          <MemoryMapPhotoStack
            entries={
              point.id === selectedId ? selectedItems : [...memories.values()]
            }
            activeMemoryId={
              point.id === selectedId ? currentMemoryId : undefined
            }
            expanded={point.id === selectedId}
            preview={thumbnail}
          />
        ),
        label: t('memoryMap.locationCount', {
          name: point.label,
          count: point.count,
        }),
      })),
    [
      visibleLocations,
      t,
      thumbnail,
      selectedId,
      selectedItems,
      currentMemoryId,
    ],
  );
  useEffect(() => {
    if (
      selectedId &&
      (!selected ||
        (activeMemoryId && !selected.memories.has(activeMemoryId))) &&
      query.hasNextPage &&
      !query.isFetching &&
      !query.error
    )
      void query.fetchNextPage();
  }, [
    selectedId,
    selected,
    activeMemoryId,
    query.hasNextPage,
    query.isFetching,
    query.error,
    query.fetchNextPage,
  ]);
  const tone = chapterId ? chapterTone(chapterId) : undefined;
  const station =
    chapterStations?.stations.find(({ id }) => id === stationParam) ?? null;
  const stationFocus = useMemo(
    () =>
      station
        ? {
            latitude: station.latitude,
            longitude: station.longitude,
            inFrame: true,
            request: stationRequest,
          }
        : undefined,
    [station, stationRequest],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: A remembered choice is read again after it changed.
  const connections = useMemo(
    () =>
      Boolean(
        chapterId &&
          chapterStations &&
          connectionsShown(
            chapterStations,
            connectionChoice(accountId, chapterId),
          ),
      ),
    [chapterId, chapterStations, accountId, choiceChange],
  );
  const frame = useMemo(
    () =>
      chapterId && chapterStations?.stations.length
        ? chapterMapFrame(chapterId, chapterStations, chapterRequests.frame)
        : undefined,
    [chapterId, chapterStations, chapterRequests.frame],
  );
  const mapRoute = useMemo(
    () =>
      connections && tone && chapterStations
        ? {
            points: chapterStations.visits.map(
              (index) => chapterStations.stations[index],
            ),
            tone,
            drawKey: `${chapterId}:${chapterRequests.draw}`,
          }
        : undefined,
    [connections, tone, chapterId, chapterStations, chapterRequests.draw],
  );
  const chapterLocations = useChapterLocations({
    route: chapterId ? chapterStations : null,
    tone,
    stationId: station?.id ?? null,
    others: visiblePoints,
    spaceId,
    mediaApis,
  });
  const selectStation = useCallback(
    (id: string | null) => {
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          if (id) next.set('station', id);
          else next.delete('station');
          return next;
        },
        { replace: true, state: location.state },
      );
    },
    [setParams, location.state],
  );
  const selectPin = useCallback(
    (id: string) => {
      setStationRequest((value) => value + 1);
      selectStation(id);
    },
    [selectStation],
  );
  function chooseChapter(id: string | null) {
    setChapterRequests((value) => ({ ...value, journey: true }));
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('station');
        next.delete('place');
        if (id) next.set('chapter', id);
        else next.delete('chapter');
        return next;
      },
      // All moments and a chosen Chapter are views of the same map; what the
      // map was opened from stays the way back only for its own Chapter.
      { replace: true },
    );
  }
  function showWholeChapter() {
    setChapterRequests(({ frame: request, draw }) => ({
      journey: true,
      frame: request + 1,
      draw,
    }));
    selectStation(null);
  }
  function toggleConnections() {
    if (!chapterId) return;
    rememberConnectionChoice(accountId, chapterId, !connections);
    setChoiceChange((value) => value + 1);
    if (!connections)
      setChapterRequests((value) => ({ ...value, draw: value.draw + 1 }));
  }
  function openChapterMoment(
    event: MouseEvent<HTMLAnchorElement>,
    entry: ChapterMapEntry,
  ) {
    if (
      event.button ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    const id = `${entry.latitude}:${entry.longitude}`;
    const open = () => {
      const taskOriginKey = captureOriginRef.current({
        selectedKey: `chapter-map:${id}`,
      });
      void navigate(chapterMomentPath(entry), { state: { taskOriginKey } });
    };
    // Back returns to this station, also when its card was not centred.
    if (stationParam !== id) selectStation(id);
    if (openStation)
      stationSheet.current?.closeForNavigation(() => {
        setOpenStation(null);
        open();
      });
    else window.queueMicrotask(open);
  }
  const dateFormats = useMemo(
    () => ({
      full: new Intl.DateTimeFormat(locale, {
        dateStyle: 'medium',
        timeZone: 'UTC',
      }),
      day: new Intl.DateTimeFormat(locale, {
        day: 'numeric',
        timeZone: 'UTC',
      }),
      month: new Intl.DateTimeFormat(locale, {
        month: 'short',
        timeZone: 'UTC',
      }),
    }),
    [locale],
  );
  const mappedChapters = useMappedChapters(
    chapterScope,
    filtersOpen && Boolean(query.data),
  );
  const gated = [query.error, chapterId ? chapterQuery.error : null].some(
    (error) =>
      error instanceof ClientProblemError &&
      error.code === 'PREMIUM_ENTITLEMENT_REQUIRED',
  );
  // A preparation before the first visit (#2063) is done once the map has
  // drawn its opening view, or at once when there is no map to draw.
  const prepared = usePrimaryTabPrepared();
  const nothingToDraw =
    Boolean(query.error) ||
    (!query.isPending &&
      locations.length === 0 &&
      !query.hasNextPage &&
      !focusPoint &&
      !chapterId);
  useEffect(() => {
    if (nothingToDraw) prepared();
  }, [nothingToDraw, prepared]);
  function openMemory(
    event: MouseEvent<HTMLAnchorElement>,
    entry: MemoryMapEntry,
  ) {
    if (
      event.button ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    selectMemory(entry.momentId);
    const context = {
      placeId: selectedId,
      memoryId: entry.momentId,
      viewport: viewport.current.value,
      fullscreen: expanded,
    };
    const open = () => {
      const taskOriginKey = captureOriginRef.current({
        selectedKey: `map-memory:${entry.momentId}`,
        memoryMap: context,
      });
      void navigate(chapterMomentPath(entry), {
        state: { taskOriginKey },
      });
    };
    if (expanded) fullscreenSheet.current?.closeForNavigation(open);
    else open();
  }
  const memoryStrip = selected ? (
    <MemoryMapMemories
      key={`${fullscreenScope}:${selectedId}`}
      placeName={selected.point.label}
      items={selectedItems}
      activeMemoryId={currentMemoryId}
      initialMemoryId={activeMemoryId}
      onSelect={selectMemory}
      onOpen={openMemory}
      onReset={resetPlace}
      preview={thumbnail}
      formatDate={(entry) =>
        entry.happenedUntil
          ? dateFormats.full.formatRange(entry.happenedOn, entry.happenedUntil)
          : dateFormats.full.format(entry.happenedOn)
      }
      reveal={revealedPlaceId === selected.point.id}
    />
  ) : null;
  const chapterMode = chapterId !== null && !gated && !query.error;
  // Only while the map is shown: a kept panel must not change another page.
  useLayoutEffect(() => {
    if (!chapterMode || !active) return;
    const root = document.documentElement;
    root.dataset.chapterMap = '';
    return () => {
      delete root.dataset.chapterMap;
    };
  }, [chapterMode, active]);
  const chapterMissing =
    (chapterQuery.error instanceof ClientProblemError &&
      chapterQuery.error.status === 404) ||
    chapterStations?.stations.length === 0;
  function setView(view: StoryView) {
    if (view === 'map') return;
    const search = storyFiltersToSearch(parseStoryFilters(params));
    search.set('tab', view);
    void navigate(`/story?${search}`, {
      state: { ...location.state, focusStoryView: true },
    });
  }
  return (
    <div
      className="page memory-map-page"
      data-chapter={chapterMode || undefined}
      data-chapter-tone={chapterMode ? tone : undefined}
    >
      {chapterMode ? null : (
        <PageHeader
          variant="root"
          className="content-overview-heading"
          title={t(
            layout === 'rooms'
              ? 'wirDesign.homeRooms.remember'
              : layout === 'chapters'
                ? 'wirDesign.rhythm.history'
                : 'story.timelineTitle',
          )}
          before={
            originKey ? (
              <TaskBackButton
                onClick={() => requestReturn(originKey, '/story')}
              />
            ) : undefined
          }
        />
      )}
      {chapterMode ? null : (
        <StoryViewTabs activeView="map" onSelect={setView} />
      )}
      <FirstVisitTipSlot tip="memoryMap" eligible={!chapterMode} />
      <div
        id="momente-panel-map"
        {...(chapterMode
          ? {}
          : { role: 'tabpanel', 'aria-labelledby': 'momente-tab-map' })}
      >
        {gated ? (
          <UiState
            kind="empty"
            title={t('memoryMap.proTitle')}
            body={t('memoryMap.proBody')}
            action={
              <Link
                className="button-link secondary-link"
                to={proPaywallPath('memoryMap')}
              >
                {t('proPaywall.contextAction')}
              </Link>
            }
          />
        ) : query.error ? (
          <ProblemState
            error={query.error}
            onRetry={() => void query.refetch()}
          />
        ) : query.isPending ? (
          <UiState kind="loading" title={t('states.loading.title')} />
        ) : locations.length === 0 &&
          !query.hasNextPage &&
          !focusPoint &&
          !chapterId ? (
          <UiState
            kind="empty"
            title={t('memoryMap.emptyTitle')}
            body={t('memoryMap.emptyBody')}
          />
        ) : (
          <>
            {locations.length || focusPoint || chapterId ? (
              <div
                className="memory-map-surface"
                data-diary-layout={diaryLayout}
                data-map-moving={mapMoving || undefined}
              >
                {chapterMode ? (
                  <ChapterMapBar
                    title={chapterTitle.title}
                    onBack={() =>
                      originKey
                        ? requestReturn(originKey, chapterDetailPath(chapterId))
                        : chooseChapter(null)
                    }
                  />
                ) : null}
                <div className="memory-map-tools">
                  <button
                    ref={filterTrigger}
                    type="button"
                    className={`secondary memory-map-filter${selectedId ? ' is-active' : ''}`}
                    aria-haspopup="dialog"
                    aria-expanded={filtersOpen}
                    aria-label={t('memoryMap.filter')}
                    title={t('memoryMap.filter')}
                    onClick={() => setFiltersOpen(true)}
                  >
                    <EimirIcon name="filter" />
                    {selectedId ? <span aria-hidden="true">1</span> : null}
                  </button>
                  {chapterMode ? (
                    <ChapterMapTools
                      connectable={Boolean(chapterStations?.connectable)}
                      connections={connections}
                      onConnections={toggleConnections}
                      onShowAll={showWholeChapter}
                    />
                  ) : (
                    <button
                      ref={fullscreenTrigger}
                      type="button"
                      className="secondary memory-map-expand"
                      aria-label={t('memoryMap.fullscreen')}
                      title={t('memoryMap.fullscreen')}
                      onClick={() => setExpanded(true)}
                    >
                      <EimirIcon name="expand" />
                    </button>
                  )}
                </div>
                <AppErrorBoundary
                  resetKey={`${spaceId}:${accountId}`}
                  fallback={<MapUnavailable />}
                >
                  <Suspense
                    fallback={
                      <div className="memory-map-loading" role="status">
                        {t('states.loading.title')}
                      </div>
                    }
                  >
                    {expanded ? (
                      <div
                        className="memory-map-placeholder"
                        aria-hidden="true"
                      />
                    ) : (
                      <MapCanvas
                        key={`${fullscreenScope}:inline`}
                        revealWhenComplete
                        onComplete={prepared}
                        initialViewport={viewport.current.value}
                        onViewportChange={rememberViewport}
                        onUserMotionChange={setMapMoving}
                        locations={chapterId ? chapterLocations : visiblePoints}
                        focus={chapterId ? stationFocus : focusPoint}
                        value={selectedId && !selected ? focusPoint : undefined}
                        onLocationSelect={chapterId ? selectPin : selectPlace}
                        frame={frame}
                        frameJourney={chapterRequests.journey}
                        route={mapRoute}
                      />
                    )}
                  </Suspense>
                </AppErrorBoundary>
                {!expanded ? memoryStrip : null}
                {chapterMode && chapterStations?.stations.length ? (
                  <ChapterMapStations
                    key={chapterId}
                    route={chapterStations}
                    title={chapterTitle.title ?? ''}
                    activeId={station?.id ?? null}
                    spaceId={spaceId}
                    mediaApis={mediaApis}
                    onSelect={selectStation}
                    onOpen={openChapterMoment}
                    onOpenList={(chosen) => {
                      stationTrigger.current =
                        document.activeElement as HTMLElement | null;
                      if (stationParam !== chosen.id) selectStation(chosen.id);
                      setOpenStation(chosen);
                    }}
                  />
                ) : null}
                {chapterMode && chapterMissing ? (
                  <div className="chapter-map-notice">
                    <UiState
                      kind="empty"
                      title={t('memoryMap.chapterEmptyTitle')}
                      body={t('memoryMap.chapterEmptyBody')}
                      action={
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => chooseChapter(null)}
                        >
                          {t('memoryMap.allMoments')}
                        </button>
                      }
                    />
                  </div>
                ) : chapterMode && chapterQuery.error ? (
                  <div className="chapter-map-notice">
                    <ProblemState
                      error={chapterQuery.error}
                      onRetry={() => void chapterQuery.refetch()}
                    />
                  </div>
                ) : null}
                <ShortTaskSheet
                  ref={stationSheet}
                  open={openStation !== null}
                  title={
                    openStation
                      ? stationTitle(openStation, false, t)
                      : t('memoryMap.title')
                  }
                  onClose={() => setOpenStation(null)}
                  restoreFocusRef={stationTrigger}
                >
                  {openStation ? (
                    <ChapterStationMoments
                      station={openStation}
                      spaceId={spaceId}
                      mediaApis={mediaApis}
                      onOpen={openChapterMoment}
                    />
                  ) : null}
                </ShortTaskSheet>
                <ShortTaskSheet
                  ref={fullscreenSheet}
                  open={expanded}
                  title={t('memoryMap.title')}
                  closeLabel={t('memoryMap.closeFullscreen')}
                  onClose={closeFullscreen}
                  restoreFocusRef={fullscreenTrigger}
                  className="memory-map-fullscreen"
                >
                  <div
                    className="memory-map-fullscreen-surface"
                    data-diary-layout={diaryLayout}
                    data-map-moving={mapMoving || undefined}
                  >
                    {expanded ? (
                      <div className="memory-map-fullscreen-tools">
                        <button
                          ref={fullscreenFilterTrigger}
                          type="button"
                          className={`secondary memory-map-filter${selectedId ? ' is-active' : ''}`}
                          aria-label={t('memoryMap.filter')}
                          aria-haspopup="dialog"
                          aria-expanded={filtersOpen}
                          onClick={() => setFiltersOpen(true)}
                        >
                          <EimirIcon name="filter" />
                          {selectedId ? (
                            <span aria-hidden="true">1</span>
                          ) : null}
                        </button>
                      </div>
                    ) : null}
                    <AppErrorBoundary
                      resetKey={`${spaceId}:${accountId}:fullscreen`}
                      fallback={<MapUnavailable />}
                    >
                      <Suspense
                        fallback={
                          <div className="memory-map-loading" role="status">
                            {t('states.loading.title')}
                          </div>
                        }
                      >
                        {expanded ? (
                          <MapCanvas
                            key={`${fullscreenScope}:fullscreen`}
                            initialViewport={viewport.current.value}
                            onViewportChange={rememberViewport}
                            onUserMotionChange={setMapMoving}
                            locations={visiblePoints}
                            focus={focusPoint}
                            value={
                              selectedId && !selected ? focusPoint : undefined
                            }
                            onLocationSelect={selectPlace}
                          />
                        ) : null}
                      </Suspense>
                    </AppErrorBoundary>
                  </div>
                  {expanded ? memoryStrip : null}
                </ShortTaskSheet>
                <ShortTaskSheet
                  ref={filterSheet}
                  open={filtersOpen}
                  title={t('memoryMap.filter')}
                  onClose={() => setFiltersOpen(false)}
                  restoreFocusRef={
                    expanded ? fullscreenFilterTrigger : filterTrigger
                  }
                >
                  <ChapterMapChoices
                    chapters={mappedChapters.data ?? []}
                    chapterId={chapterId}
                    spaceId={spaceId}
                    mediaApis={mediaApis}
                    onChoose={(id) =>
                      filterSheet.current?.closeForNavigation(() => {
                        setFiltersOpen(false);
                        if (id === chapterId) return;
                        // A Chapter already fills the page; full screen ends.
                        if (expanded)
                          fullscreenSheet.current?.closeForNavigation(() => {
                            setExpanded(false);
                            chooseChapter(id);
                          });
                        else chooseChapter(id);
                      })
                    }
                  />
                  {chapterMode ? null : (
                    <fieldset className="memory-map-filter-choices">
                      <legend>{t('memoryMap.places')}</legend>
                      <label>
                        <input
                          type="radio"
                          name="map-place-filter"
                          checked={!selectedId}
                          onChange={() =>
                            filterSheet.current?.closeForNavigation(resetPlace)
                          }
                        />
                        {t('memoryMap.allPlaces')}
                      </label>
                      {locations.map(({ point }) => (
                        <label key={point.id}>
                          <input
                            type="radio"
                            name="map-place-filter"
                            checked={selectedId === point.id}
                            onChange={() =>
                              filterSheet.current?.closeForNavigation(() =>
                                selectPlace(point.id),
                              )
                            }
                          />
                          <span>{point.label}</span>
                        </label>
                      ))}
                    </fieldset>
                  )}
                  {query.hasNextPage ? (
                    <AutoLoadMore
                      query={query}
                      className="tertiary"
                      blocked={query.isFetchingNextPage}
                    >
                      {t('memoryMap.loadMore')}
                    </AutoLoadMore>
                  ) : null}
                </ShortTaskSheet>
              </div>
            ) : null}
            {query.hasNextPage ? (
              <AutoLoadMore
                query={query}
                className="secondary"
                blocked={query.isFetchingNextPage}
              >
                {t(
                  query.isFetchingNextPage
                    ? 'states.loading.title'
                    : 'memoryMap.loadMore',
                )}
              </AutoLoadMore>
            ) : null}
            {!selected && !chapterMode ? (
              <ul
                className="memory-map-places"
                data-diary-layout={diaryLayout}
                aria-label={t('memoryMap.places')}
              >
                {locations.map(({ point, memories }) => (
                  <li key={point.id}>
                    <button
                      type="button"
                      className="memory-map-place"
                      aria-label={t('memoryMap.locationCount', {
                        name: point.label,
                        count: point.count,
                      })}
                      onClick={() => selectPlace(point.id)}
                    >
                      <span className="memory-map-thumbnail" aria-hidden="true">
                        {thumbnail(
                          [...memories.values()].find(mapEntryHasPhoto) ??
                            memories.values().next().value,
                        )}
                      </span>
                      <span className="memory-map-place-copy">
                        <strong>{point.label}</strong>
                        <span>
                          {t('memoryMap.memoryCount', { count: point.count })}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
