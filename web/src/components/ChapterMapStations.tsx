import type { TFunction } from 'i18next';
import { type MouseEvent, useEffect, useId, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import type { ChapterMapEntry } from '../api/generated/models/ChapterMapEntry';
import type { ChapterRoute, ChapterStation } from '../client/chapterMap';
import type { ReferenceApis } from '../client/referenceFlow';
import {
  heartMomentDetailPath,
  memoryDetailPath,
  milestoneDetailPath,
} from '../client/routes';
import { resolvedLocale, useTranslation } from '../i18n';
import { EimirIcon, type EimirIconName } from './EimirIcon';
import { PlacePhotoView } from './PlacePhotoView';
import { useSnapStrip } from './useSnapStrip';
import './ChapterMap.css';

export const KIND_ICON: Record<ChapterMapEntry['kind'], EimirIconName> = {
  MEMORY: 'erinnerungen',
  HEART_MOMENT: 'momente',
  MILESTONE: 'meilensteine',
};

/** The detail page of a moment on the map, by its kind; a Memory without one. */
export function chapterMomentPath({
  kind,
  momentId,
}: {
  kind?: ChapterMapEntry['kind'];
  momentId: string;
}): string {
  if (kind === 'HEART_MOMENT') return heartMomentDetailPath(momentId);
  if (kind === 'MILESTONE') return milestoneDetailPath(momentId);
  return memoryDetailPath(momentId);
}

/** A moment's own photo, or its neutral symbol. */
export function ChapterMomentPhoto({
  entry,
  spaceId,
  mediaApis,
}: {
  entry: ChapterMapEntry;
  spaceId: string;
  mediaApis: ReferenceApis | null;
}) {
  return (
    <PlacePhotoView
      photo={entry.photo}
      spaceId={spaceId}
      mediaApis={mediaApis}
      fallback={<EimirIcon name={KIND_ICON[entry.kind]} variant="filled" />}
    />
  );
}

/** The photo a station's pin and card show: the first one its moments have. */
export function stationEntry({ entries }: ChapterStation): ChapterMapEntry {
  return entries.find(({ photo }) => photo) ?? entries[0];
}

/** Days without a year, unless the Chapter reaches over more than one. */
function useStationDays(all: readonly { from: Date; until: Date | null }[]) {
  const locale = resolvedLocale();
  const years = new Set(
    all.flatMap(({ from, until }) => [
      from.getUTCFullYear(),
      (until ?? from).getUTCFullYear(),
    ]),
  );
  const named = years.size > 1;
  return useMemo(() => {
    const format = new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'long',
      year: named ? 'numeric' : undefined,
      timeZone: 'UTC',
    });
    return ({ from, until }: { from: Date; until: Date | null }) =>
      until && until > from
        ? format.formatRange(from, until)
        : format.format(from);
  }, [locale, named]);
}

export function stationTitle(
  station: ChapterStation,
  journey: boolean,
  t: TFunction,
): string {
  return journey
    ? station.entries[0].title || t('memoryMap.untitledMoment')
    : station.placeName;
}

/**
 * The stations of a Chapter as cards on the lower edge of the map. This list
 * is the accessible path; pins and connections only illustrate it.
 */
export function ChapterMapStations({
  route,
  title,
  activeId,
  spaceId,
  mediaApis,
  onSelect,
  onOpen,
  onOpenList,
}: {
  route: ChapterRoute;
  title: string;
  /** The chosen station; null while the whole Chapter is shown. */
  activeId: string | null;
  spaceId: string;
  mediaApis: ReferenceApis | null;
  onSelect: (stationId: string) => void;
  onOpen: (
    event: MouseEvent<HTMLAnchorElement>,
    entry: ChapterMapEntry,
  ) => void;
  onOpenList: (station: ChapterStation) => void;
}) {
  const { t } = useTranslation();
  const positionId = useId();
  const { stations, journey } = route;
  const days = useStationDays(stations);
  const ids = useMemo(() => stations.map(({ id }) => id), [stations]);
  const shown = useRef(0);
  const activeIndex = activeId
    ? Math.max(0, ids.indexOf(activeId))
    : shown.current;
  const reported = useRef(activeId);
  const { track, step, show, takeScrollOwnership, trackProps } = useSnapStrip({
    ids,
    activeIndex,
    initialId: activeId ?? undefined,
    onSelect: (index) => select(index),
  });
  function select(index: number) {
    const id = ids[index];
    if (!id) return;
    shown.current = index;
    reported.current = id;
    onSelect(id);
  }
  // A pin, a deep link or a return chose another station: bring its card.
  useEffect(() => {
    if (!activeId || reported.current === activeId) return;
    reported.current = activeId;
    const index = ids.indexOf(activeId);
    if (index < 0) return;
    shown.current = index;
    show(index);
  }, [activeId, ids, show]);

  return (
    <section
      className="chapter-map-stations"
      aria-label={t(
        journey ? 'memoryMap.stationsOf' : 'memoryMap.placesOfChapter',
        { name: title },
      )}
    >
      {stations.length > 1 ? (
        <div className="chapter-map-steps">
          <button
            type="button"
            className="secondary memory-map-previous"
            aria-label={t('memoryMap.previousStation')}
            disabled={activeIndex === 0}
            onClick={() => step(-1)}
          >
            <EimirIcon name="chevron-right" />
          </button>
          <span
            id={positionId}
            className="sr-only"
            role="status"
            aria-live="polite"
            aria-atomic="true"
          >
            {activeId
              ? t(journey ? 'memoryMap.station' : 'memoryMap.chapterPlace', {
                  position: activeIndex + 1,
                  count: stations.length,
                })
              : null}
          </span>
          <button
            type="button"
            className="secondary memory-map-next"
            aria-label={t('memoryMap.nextStation')}
            disabled={activeIndex === stations.length - 1}
            onClick={() => step(1)}
          >
            <EimirIcon name="chevron-right" />
          </button>
        </div>
      ) : null}
      <ul ref={track} className="chapter-map-rail" {...trackProps}>
        {stations.map((station, index) => {
          const entry = stationEntry(station);
          const several = station.entries.length > 1;
          const when = days(station);
          const body = (
            <>
              <span className="chapter-map-card-photo" aria-hidden="true">
                <ChapterMomentPhoto
                  entry={entry}
                  spaceId={spaceId}
                  mediaApis={mediaApis}
                />
              </span>
              <span className="chapter-map-card-copy">
                <span className="chapter-map-card-position">
                  {t(journey ? 'memoryMap.station' : 'memoryMap.chapterPlace', {
                    position: index + 1,
                    count: stations.length,
                  })}
                </span>
                <strong>{stationTitle(station, journey, t)}</strong>
                <span className="chapter-map-card-meta">
                  {[
                    several
                      ? t('memoryMap.momentCount', {
                          count: station.entries.length,
                        })
                      : null,
                    journey || !several ? when : null,
                    journey ? station.placeName : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
            </>
          );
          const common = {
            className: 'chapter-map-card',
            'data-task-item-key': `chapter-map:${station.id}`,
            'aria-current':
              station.id === activeId ? ('step' as const) : undefined,
            onFocus: () => {
              if (index === activeIndex) return;
              takeScrollOwnership();
              select(index);
            },
          };
          return (
            <li key={station.id}>
              {several ? (
                <button
                  type="button"
                  aria-haspopup="dialog"
                  onClick={() => onOpenList(station)}
                  {...common}
                >
                  {body}
                </button>
              ) : (
                <Link
                  to={chapterMomentPath(station.entries[0])}
                  onClick={(event) => onOpen(event, station.entries[0])}
                  {...common}
                >
                  {body}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The moments of one station, as a short list to choose from. */
export function ChapterStationMoments({
  station,
  spaceId,
  mediaApis,
  onOpen,
}: {
  station: ChapterStation;
  spaceId: string;
  mediaApis: ReferenceApis | null;
  onOpen: (
    event: MouseEvent<HTMLAnchorElement>,
    entry: ChapterMapEntry,
  ) => void;
}) {
  const { t } = useTranslation();
  const days = useStationDays(
    station.entries.map(({ happenedOn, happenedUntil }) => ({
      from: happenedOn,
      until: happenedUntil,
    })),
  );
  return (
    <ul className="chapter-map-choices">
      {station.entries.map((entry) => (
        <li key={entry.momentId}>
          <Link
            className="chapter-map-choice"
            to={chapterMomentPath(entry)}
            onClick={(event) => onOpen(event, entry)}
          >
            <span className="chapter-map-choice-photo" aria-hidden="true">
              <ChapterMomentPhoto
                entry={entry}
                spaceId={spaceId}
                mediaApis={mediaApis}
              />
            </span>
            <span className="chapter-map-choice-copy">
              <strong>{entry.title || t('memoryMap.untitledMoment')}</strong>
              <span>
                {days({ from: entry.happenedOn, until: entry.happenedUntil })}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
