import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { MappedChapter } from '../api/generated/models/MappedChapter';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import type { ChapterRoute } from '../client/chapterMap';
import { normalizeClientError } from '../client/problemDetails';
import type { ReferenceApis } from '../client/referenceFlow';
import type { SharedPlanningApis } from '../client/sharedPlanning';
import { useTranslation } from '../i18n';
import {
  ChapterMomentPhoto,
  stationEntry,
  stationTitle,
} from './ChapterMapStations';
import { EimirIcon } from './EimirIcon';
import type { MapFrame, MapLocation } from './PlaceMapCanvas';
import { PlacePhotoView } from './PlacePhotoView';
import { TaskBackButton } from './TaskBackButton';
import './ChapterMap.css';

/** Keeps the whole Chapter clear of the title, the tools and the cards. */
const FRAME_PADDING = { top: 144, right: 76, bottom: 196, left: 52 };

export function chapterMapFrame(
  chapterId: string,
  route: ChapterRoute,
  request: number,
): MapFrame {
  return {
    key: chapterId,
    points: route.stations,
    padding: FRAME_PADDING,
    request,
  };
}

export function useChapterTitle(
  apis: SharedPlanningApis,
  spaceId: string,
  chapterId: string | null,
): { title?: string } {
  const query = useQuery({
    queryKey: authorSummaryQueryKeys.chapterDetail(
      spaceId,
      chapterId ?? undefined,
    ),
    queryFn: async ({ signal }) => {
      try {
        return await apis.chapters.getChapter(
          { spaceId, chapterId: chapterId as string },
          { signal },
        );
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    enabled: Boolean(chapterId),
    staleTime: 60_000,
    retry: false,
  });
  return { title: query.data?.title };
}

/** The Chapter's own pins in its colour; every other pin steps back. */
export function useChapterLocations({
  route,
  tone,
  stationId,
  others,
  spaceId,
  mediaApis,
}: {
  route: ChapterRoute | null;
  tone?: string;
  stationId: string | null;
  others: readonly MapLocation[];
  spaceId: string;
  mediaApis: ReferenceApis | null;
}): MapLocation[] {
  const { t } = useTranslation();
  return useMemo(() => {
    if (!route) return others.map((other) => ({ ...other, dimmed: true }));
    const own = new Set(route.stations.map(({ id }) => id));
    return [
      ...others
        .filter(({ id }) => !own.has(id))
        .map((other) => ({ ...other, dimmed: true })),
      ...route.stations.map((station, index) => ({
        id: station.id,
        latitude: station.latitude,
        longitude: station.longitude,
        count: station.entries.length,
        tone,
        selected: station.id === stationId,
        label: `${t(
          route.journey ? 'memoryMap.station' : 'memoryMap.chapterPlace',
          { position: index + 1, count: route.stations.length },
        )} · ${stationTitle(station, route.journey, t)}`,
        preview: (
          <span className="chapter-map-pin-photo">
            <ChapterMomentPhoto
              entry={stationEntry(station)}
              spaceId={spaceId}
              mediaApis={mediaApis}
            />
          </span>
        ),
      })),
    ];
  }, [route, tone, stationId, others, spaceId, mediaApis, t]);
}

export function ChapterMapBar({
  title,
  onBack,
}: {
  title?: string;
  onBack: () => void;
}) {
  return (
    <div className="chapter-map-bar">
      <TaskBackButton inline onClick={onBack} />
      {title ? (
        <h1 className="chapter-map-title">
          <span>{title}</span>
        </h1>
      ) : null}
    </div>
  );
}

export function ChapterMapTools({
  connectable,
  connections,
  onConnections,
  onShowAll,
}: {
  connectable: boolean;
  connections: boolean;
  onConnections: () => void;
  onShowAll: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="chapter-map-tools">
      {connectable ? (
        <button
          type="button"
          className="secondary chapter-map-tool"
          aria-pressed={connections}
          aria-label={t('memoryMap.connections')}
          title={t('memoryMap.connections')}
          onClick={onConnections}
        >
          <svg
            className="eimir-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
            focusable="false"
          >
            <circle cx="5" cy="18" r="2" />
            <circle cx="19" cy="6" r="2" />
            <path d="M6.5 16C9 8 13 14 17.5 7.5" strokeDasharray="0.1 3.6" />
          </svg>
        </button>
      ) : null}
      <button
        type="button"
        className="secondary chapter-map-tool"
        aria-label={t('memoryMap.showAll')}
        title={t('memoryMap.showAll')}
        onClick={onShowAll}
      >
        <EimirIcon name="rotate" />
      </button>
    </div>
  );
}

/** All moments, or one Chapter: the first choice of the map's filter. */
export function ChapterMapChoices({
  chapters,
  chapterId,
  spaceId,
  mediaApis,
  onChoose,
}: {
  chapters: readonly MappedChapter[];
  chapterId: string | null;
  spaceId: string;
  mediaApis: ReferenceApis | null;
  onChoose: (chapterId: string | null) => void;
}) {
  const { t } = useTranslation();
  if (!chapters.length && !chapterId) return null;
  return (
    <fieldset className="chapter-map-filter">
      <legend className="sr-only">{t('memoryMap.showOnMap')}</legend>
      <label className="chapter-map-option">
        <input
          type="radio"
          name="map-chapter-filter"
          className="sr-only"
          checked={!chapterId}
          onChange={() => onChoose(null)}
        />
        <span className="chapter-map-option-photo">
          <EimirIcon name="momente" />
        </span>
        <span className="chapter-map-option-copy">
          <strong>{t('memoryMap.allMoments')}</strong>
        </span>
      </label>
      {chapters.map((chapter) => (
        <label key={chapter.chapterId} className="chapter-map-option">
          <input
            type="radio"
            name="map-chapter-filter"
            className="sr-only"
            checked={chapter.chapterId === chapterId}
            onChange={() => onChoose(chapter.chapterId)}
          />
          <span className="chapter-map-option-photo">
            <PlacePhotoView
              photo={chapter.photo}
              spaceId={spaceId}
              mediaApis={mediaApis}
              fallback={<EimirIcon name="kapitel" />}
            />
          </span>
          <span className="chapter-map-option-copy">
            <strong>{chapter.title}</strong>
            <span>
              {t('memoryMap.chapterPlaces', { count: chapter.placeCount })}
            </span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
