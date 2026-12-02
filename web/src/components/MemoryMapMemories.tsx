import { type MouseEvent, type ReactNode, useId, useMemo } from 'react';
import { Link } from 'react-router-dom';
import type { MemoryMapEntry } from '../api/generated/models/MemoryMapEntry';
import { useTranslation } from '../i18n';
import { chapterMomentPath, KIND_ICON } from './ChapterMapStations';
import { EimirIcon } from './EimirIcon';
import { useSnapStrip } from './useSnapStrip';

/** A Memory's cover or a HeartMoment's photo; a Milestone has none on the map. */
export function mapEntryHasPhoto(entry: MemoryMapEntry): boolean {
  return Boolean(entry.previewAttachmentId || entry.photo);
}

/** The neutral symbol of an entry's kind; older answers carry Memories only. */
export function mapEntryIcon(entry?: MemoryMapEntry) {
  return KIND_ICON[entry?.kind ?? 'MEMORY'];
}

/** A finite collection of source moments, not a looping media/lightbox gallery. */
export function MemoryMapMemories({
  placeName,
  items,
  activeMemoryId,
  initialMemoryId,
  onSelect,
  onOpen,
  onReset,
  preview,
  formatDate,
  reveal,
}: {
  placeName: string;
  items: readonly MemoryMapEntry[];
  activeMemoryId?: string;
  initialMemoryId?: string;
  onSelect: (memoryId: string) => void;
  onOpen: (event: MouseEvent<HTMLAnchorElement>, entry: MemoryMapEntry) => void;
  onReset: () => void;
  preview: (entry: MemoryMapEntry) => ReactNode;
  formatDate: (entry: MemoryMapEntry) => string;
  reveal: boolean;
}) {
  const { t } = useTranslation();
  const headingId = useId();
  const activeIndex = Math.max(
    0,
    items.findIndex((entry) => entry.momentId === activeMemoryId),
  );
  const ids = useMemo(() => items.map(({ momentId }) => momentId), [items]);
  const { track, step, takeScrollOwnership, trackProps } = useSnapStrip({
    ids,
    activeIndex,
    initialId: initialMemoryId,
    onSelect: (index) => onSelect(items[index].momentId),
  });

  return (
    <section aria-labelledby={headingId} className="memory-map-selection">
      <div className="memory-map-selection-heading">
        <div className="memory-map-selection-place">
          <h2 id={headingId}>
            <EimirIcon name="orte" />
            {placeName}
          </h2>
          <span>{t('memoryMap.memoryCount', { count: items.length })}</span>
        </div>
        <button
          type="button"
          className="tertiary"
          onClick={onReset}
          aria-label={t('memoryMap.allPlaces')}
          title={t('memoryMap.allPlaces')}
        >
          <EimirIcon name="close" />
        </button>
      </div>
      {items.length > 1 ? (
        <div className="memory-map-strip-controls">
          <button
            type="button"
            className="secondary memory-map-previous"
            aria-label={t('memoryMap.previousMemory')}
            disabled={activeIndex === 0}
            onClick={() => step(-1)}
          >
            <EimirIcon name="chevron-right" />
          </button>
          <span role="status" aria-live="polite" aria-atomic="true">
            {t('memoryMap.position', {
              position: activeIndex + 1,
              count: items.length,
            })}
          </span>
          <button
            type="button"
            className="secondary memory-map-next"
            aria-label={t('memoryMap.nextMemory')}
            disabled={activeIndex === items.length - 1}
            onClick={() => step(1)}
          >
            <EimirIcon name="chevron-right" />
          </button>
        </div>
      ) : null}
      <ul
        ref={track}
        className={`memory-map-strip${reveal ? ' eimir-motion-disclosure' : ''}`}
        aria-label={t('memoryMap.memoriesAtPlace', { name: placeName })}
        {...trackProps}
      >
        {items.map((entry) => (
          <li key={entry.momentId}>
            <Link
              className={`memory-map-memory${mapEntryHasPhoto(entry) ? ' has-photo' : ''}`}
              to={chapterMomentPath(entry)}
              data-task-item-key={`map-memory:${entry.momentId}`}
              aria-current={
                entry.momentId === items[activeIndex]?.momentId
                  ? 'true'
                  : undefined
              }
              onClick={(event) => onOpen(event, entry)}
              onFocus={() => {
                takeScrollOwnership();
                onSelect(entry.momentId);
              }}
            >
              {mapEntryHasPhoto(entry) ? (
                <span className="memory-map-thumbnail" aria-hidden="true">
                  {preview(entry)}
                </span>
              ) : (
                <EimirIcon name={mapEntryIcon(entry)} />
              )}
              <span className="memory-map-memory-copy">
                <strong>{entry.title || t('memoryMap.untitled')}</strong>
                <time dateTime={entry.happenedOn.toISOString().slice(0, 10)}>
                  {formatDate(entry)}
                </time>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function MemoryMapPhotoStack({
  entries,
  activeMemoryId,
  expanded,
  preview,
}: {
  entries: readonly MemoryMapEntry[];
  activeMemoryId?: string;
  expanded: boolean;
  preview: (entry: MemoryMapEntry) => ReactNode;
}) {
  const active =
    entries.find((entry) => entry.momentId === activeMemoryId) ??
    entries.find(mapEntryHasPhoto) ??
    entries[0];
  const remaining = entries.filter((entry) => entry !== active);
  const visible = [
    active,
    ...remaining.filter(mapEntryHasPhoto),
    ...remaining.filter((entry) => !mapEntryHasPhoto(entry)),
  ]
    .filter(Boolean)
    .slice(0, 3);
  return (
    <span
      className="memory-map-photo-stack"
      data-expanded={expanded}
      data-active-memory={active?.momentId}
      aria-hidden="true"
    >
      {visible.map((entry, index) => (
        <span
          className="memory-map-stack-photo"
          data-slot={index}
          key={entry.momentId}
        >
          {preview(entry)}
        </span>
      ))}
    </span>
  );
}
