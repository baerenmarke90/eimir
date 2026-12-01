import {
  lazy,
  type MouseEvent,
  Suspense,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  type ChapterRoute,
  chapterTone,
  connectionChoice,
  connectionsShown,
  mercator,
  takeFirstDrawing,
} from '../client/chapterMap';
import { isClientOnline } from '../client/connectivity';
import type { MemoryMapSession } from '../client/memoryMapSession';
import type { ReferenceApis } from '../client/referenceFlow';
import { chapterMapPath } from '../client/routes';
import type { SharedPlanningApis } from '../client/sharedPlanning';
import { useTaskOrigin } from '../client/taskOrigin';
import { useChapterMap } from '../client/useChapterMap';
import { useTranslation } from '../i18n';
import { AppErrorBoundary } from './AppErrorBoundary';
import { ChapterMomentPhoto, stationEntry } from './ChapterMapStations';
import { type ArcPoint, chapterArcPath } from './chapterArcs';
import './ChapterMap.css';

const MapCanvas = lazy(() => import('./PlaceMapCanvas'));

/** Keeps pins clear of the edges and of the link on the lower edge. */
const PADDING = { top: 40, right: 36, bottom: 96, left: 36 };
/** More pins than this would not be legible at this size. */
const MAX_PINS = 40;

/** Stations in the preview's own box, in true relative position. */
export function previewPoints(
  route: ChapterRoute,
  width: number,
  height: number,
): ArcPoint[] {
  const points = route.stations.map(mercator);
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  const [spanX, spanY] = [Math.max(...xs) - left, Math.max(...ys) - top];
  const innerWidth = Math.max(1, width - PADDING.left - PADDING.right);
  const innerHeight = Math.max(1, height - PADDING.top - PADDING.bottom);
  const scale = Math.min(
    spanX ? innerWidth / spanX : Number.POSITIVE_INFINITY,
    spanY ? innerHeight / spanY : Number.POSITIVE_INFINITY,
  );
  return points.map(({ x, y }) => ({
    x: PADDING.left + (innerWidth - spanX * scale) / 2 + (x - left) * scale,
    y: PADDING.top + (innerHeight - spanY * scale) / 2 + (y - top) * scale,
  }));
}

function Drawing({
  route,
  connections,
  drawIn,
  spaceId,
  mediaApis,
}: {
  route: ChapterRoute;
  connections: boolean;
  drawIn: boolean;
  spaceId: string;
  mediaApis: ReferenceApis | null;
}) {
  const maskId = useId();
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [drawing, setDrawing] = useState(drawIn);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () =>
      setSize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const points = useMemo(
    () => previewPoints(route, size.width, size.height),
    [route, size],
  );
  const { path } = chapterArcPath(
    route.visits.map((index) => points[index]),
    {
      left: -size.width,
      top: -size.height,
      right: 2 * size.width,
      bottom: 2 * size.height,
    },
  );
  return (
    <div ref={box} className="chapter-map-drawing">
      {size.width ? (
        <>
          {connections ? (
            <svg
              className={`chapter-arcs${drawing ? ' is-entering' : ''}`}
              aria-hidden="true"
              focusable="false"
            >
              {drawing ? (
                <mask
                  id={maskId}
                  maskUnits="userSpaceOnUse"
                  x="0"
                  y="0"
                  width="100%"
                  height="100%"
                >
                  <path
                    className="chapter-arcs-reveal"
                    pathLength="1"
                    d={path}
                    onAnimationEnd={() => setDrawing(false)}
                  />
                </mask>
              ) : null}
              <g mask={drawing ? `url(#${maskId})` : undefined}>
                <path className="chapter-arcs-casing" d={path} />
                <path className="chapter-arcs-dots" d={path} />
              </g>
            </svg>
          ) : null}
          {route.stations.slice(0, MAX_PINS).map((station, index) => (
            <span
              key={station.id}
              className="chapter-map-pin"
              style={{
                translate: `calc(${points[index].x}px - 50%) calc(${points[index].y}px - 50%)`,
              }}
            >
              <span className="chapter-map-pin-photo">
                <ChapterMomentPhoto
                  entry={stationEntry(station)}
                  spaceId={spaceId}
                  mediaApis={mediaApis}
                />
              </span>
              {station.entries.length > 1 ? (
                <span className="chapter-map-pin-count">
                  {station.entries.length}
                </span>
              ) : null}
            </span>
          ))}
        </>
      ) : null}
    </div>
  );
}

/**
 * The small map of a Chapter. It is drawn on the device from the couple's own
 * photos and positions; the tile provider is contacted only after the viewer
 * opened the map themself in this app session. Without Pro, on an older
 * server or with fewer than two places there is nothing here.
 */
export function ChapterMapPreview({
  apis,
  spaceId,
  accountId,
  apiBaseUrl,
  chapterId,
  mapSession,
  mediaApis,
}: {
  apis: SharedPlanningApis;
  spaceId: string;
  accountId?: string;
  apiBaseUrl?: string;
  chapterId: string;
  mapSession?: MemoryMapSession;
  mediaApis: ReferenceApis | null;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { captureOrigin } = useTaskOrigin();
  const { route } = useChapterMap(
    { apis, spaceId, accountId, apiBaseUrl },
    chapterId,
  );
  const opened = useRef(mapSession?.opened === true);
  const [online] = useState(isClientOnline);
  const [failed, setFailed] = useState(false);
  const [mapShown, setMapShown] = useState(false);
  const ready = Boolean(route && route.stations.length > 1);
  const live = opened.current && online && !failed;
  const firstDrawing = useRef<boolean | null>(null);
  if (ready && firstDrawing.current === null)
    firstDrawing.current = takeFirstDrawing(
      JSON.stringify([apiBaseUrl, accountId, spaceId, chapterId]),
    );
  const tone = chapterTone(chapterId);
  const connections = Boolean(
    route && connectionsShown(route, connectionChoice(accountId, chapterId)),
  );
  useEffect(() => {
    if (!live) setMapShown(false);
  }, [live]);
  const map = useMemo(
    () =>
      route && {
        frame: { key: chapterId, points: route.stations, padding: PADDING },
        locations: route.stations.slice(0, MAX_PINS).map((station) => ({
          id: station.id,
          latitude: station.latitude,
          longitude: station.longitude,
          label: station.placeName,
          count: station.entries.length,
          tone,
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
        route: connections
          ? {
              points: route.visits.map((index) => route.stations[index]),
              tone,
              drawKey: firstDrawing.current ? chapterId : undefined,
            }
          : undefined,
      },
    [route, chapterId, tone, connections, spaceId, mediaApis],
  );
  if (!route || !map || !ready) return null;
  const href = chapterMapPath(chapterId);
  function open(event: MouseEvent<HTMLAnchorElement>) {
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    const taskOriginKey = captureOrigin({
      selectedKey: `chapter-map:${chapterId}`,
    });
    if (!taskOriginKey) return;
    event.preventDefault();
    void navigate(href, { state: { taskOriginKey, mapFromMoment: true } });
  }
  return (
    <div
      className="chapter-map-preview"
      data-chapter-tone={tone}
      data-map={live && mapShown ? 'shown' : undefined}
    >
      {live && mapShown ? null : (
        <Drawing
          route={route}
          connections={connections}
          drawIn={Boolean(firstDrawing.current) && !live}
          spaceId={spaceId}
          mediaApis={mediaApis}
        />
      )}
      {live ? (
        <AppErrorBoundary resetKey={chapterId} fallback={null}>
          <Suspense fallback={null}>
            <MapCanvas
              interactive={false}
              revealWhenComplete
              onComplete={() => setMapShown(true)}
              onTileError={() => setFailed(true)}
              {...map}
            />
          </Suspense>
        </AppErrorBoundary>
      ) : null}
      <Link
        className="chapter-map-preview-link"
        to={href}
        data-task-item-key={`chapter-map:${chapterId}`}
        aria-label={t('memoryMap.openChapterLabel', {
          count: route.stations.length,
        })}
        onClick={open}
      >
        <span className="chapter-map-preview-action">
          {t('memoryMap.openChapter')}
        </span>
      </Link>
    </div>
  );
}
