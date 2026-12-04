/**
 * Fotobuch (#2283): the rediscovery selection as a premium layflat photo
 * book. A linen hardcover with a debossed photo window opens onto warm white
 * pages: every moment from old to new, full-bleed and precisely framed photos
 * in an editorial layout that changes from page to page, minimal season
 * chapter openers when the book spans several seasons, a page of its own for
 * the rediscovered moment, typographic pages for heart moments, milestones
 * and words, and an end page that shows the most recent photo as a print.
 *
 * Every page is a paper leaf bound at the spine. It turns over by folding:
 * the outer edge travels across the page to the spine and the folded part
 * shows the reverse of the paper, lifted a little in 3D, so the page stays in
 * view through the whole turn on a phone that shows one page. It follows the finger 1:1 while dragged sideways (Motion Contract 4.6; a
 * vertical swipe keeps scrolling, a drag captures the pointer only once it is
 * one, so a tap still reaches a photo's link) and turns by itself on a tap on
 * the paper (right half forward, left half back), a key or a button. The
 * first and last pages resist with a small lift. A released drag commits on
 * distance or a fling, the page index changes at release, and the leaf
 * settles with a spring from where it is; grabbing it mid-settle catches it. Only the open page and its
 * neighbours are mounted; a jump (Home, End, back to the start) mounts its
 * target as the neighbour on its side. The closed book invites once with a
 * small lift of the cover's edge when it is first seen.
 *
 * Keyboard and screen readers: the book is one focusable group (arrow keys
 * and PageUp/PageDown turn, Home/End jump), hidden previous/next buttons
 * turn for the virtual cursor, and a live region announces the page. With
 * reduced motion a tap, key or button changes the page behind a calm
 * crossfade; a drag still follows the finger and lands at once.
 *
 * The turn engine: `src/motion/photoAlbum.ts`; the invite keyframes and
 * timing roles: `src/motion/memory-worlds.css`.
 */
import type { TFunction } from 'i18next';
import {
  type AnimationEvent as ReactAnimationEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Link } from 'react-router-dom';
import { useContainerUnits } from '../../client/containerUnits';
import { resolvedLocale, useTranslation } from '../../i18n';
import { decideRelease } from '../../motion/gesture/follow';
import { settleValue } from '../../motion/gesture/spring';
import { VelocityTracker } from '../../motion/gesture/velocity';
import { type HapticKind, haptic } from '../../motion/haptics';
import {
  ALBUM_CURVES,
  ALBUM_TURN,
  type AlbumCurve,
  type AlbumDrag,
  type AlbumTurn,
  commitTravel,
  dragAngle,
  dragGrab,
  dragOffset,
  nudgeAngle,
  paintFade,
  paintTurn,
  releaseAngleVelocity,
  runAlbumTween,
} from '../../motion/photoAlbum';
import { observeVisibility } from '../../motion/visibility';
import { KeepsakeStampMark } from '../DiscoverKeepsakes';
import { MemoryPhoto } from './MemoryPhoto';
import {
  type LoadMemoryImage,
  type MemoryWorldEntry,
  type MemoryWorldProps,
  type OpenMemoryWorldItem,
  prefersReducedMotion,
  type SeasonKey,
  seasonOf,
  seasonSpan,
} from './model';
import '../HeartEmotionVisual.css';
import '../../motion/memory-worlds.css';
import './MemoryWorld.css';
import './PhotoAlbumWorld.css';
import { useWorldEntered } from './WorldEnter';
import { WorldHead } from './WorldHead';

/** Horizontal movement before a drag takes over (taps still reach links). */
const DRAG_START_PX = 8;
const VERTICAL_CANCEL_PX = 10;
/** A click right after a drag is not a tap. */
const CLICK_RESET_MS = 80;
/** The pixel-unit element of the book (see client/containerUnits.ts). */
const UNIT_SELECTOR = '.memory-album-book';
/** The name of the cover's invite keyframes (`memory-worlds.css`). */
const INVITE_ANIMATION = 'eimir-motion-memory-album-invite';

/* ---------- Pages ---------- */

export type AlbumPhotoLayout =
  | 'bleed'
  | 'framed'
  | 'feature'
  | 'stack'
  | 'pair'
  | 'mosaic'
  | 'mosaic-mirror';

const LAYOUT_SIZE: Record<AlbumPhotoLayout, number> = {
  bleed: 1,
  framed: 1,
  feature: 1,
  stack: 2,
  pair: 2,
  mosaic: 3,
  'mosaic-mirror': 3,
};

/** The editorial rhythm photo pages follow, so neighbouring pages differ. */
const PHOTO_RHYTHM: readonly AlbumPhotoLayout[] = [
  'bleed',
  'stack',
  'mosaic',
  'framed',
  'pair',
  'mosaic-mirror',
  'feature',
];
const SINGLE_LAYOUTS: readonly AlbumPhotoLayout[] = [
  'bleed',
  'framed',
  'feature',
];

function fitLayout(rhythm: number, available: number): AlbumPhotoLayout {
  const wanted = PHOTO_RHYTHM[rhythm % PHOTO_RHYTHM.length];
  if (LAYOUT_SIZE[wanted] <= available) return wanted;
  if (available >= 2) return rhythm % 2 === 0 ? 'stack' : 'pair';
  return SINGLE_LAYOUTS[rhythm % SINGLE_LAYOUTS.length];
}

type TextKind = 'heart' | 'milestone' | 'words';

export type AlbumPage =
  | {
      kind: 'cover';
      key: string;
      photo?: MemoryWorldEntry;
      first: Date;
      last: Date;
      count: number;
    }
  | {
      kind: 'opener';
      key: string;
      season: SeasonKey;
      /** The year the season ends in (winter 2025/26 is 2026). */
      year: number;
      count: number;
    }
  | {
      kind: 'photos';
      key: string;
      layout: AlbumPhotoLayout;
      entries: MemoryWorldEntry[];
    }
  | { kind: TextKind; key: string; entry: MemoryWorldEntry }
  | { kind: 'end'; key: string; photo?: MemoryWorldEntry };

/**
 * The cover, then every moment from old to new. Several seasons get minimal
 * chapter openers; runs of photos are set in a changing editorial rhythm;
 * the rediscovered moment gets a page of its own; heart moments, milestones
 * and words each get a typographic page. The end page closes the book.
 */
export function buildAlbumPages(entries: readonly MemoryWorldEntry[]) {
  if (entries.length === 0) return [];
  const lead = entries.find((entry) => entry.isLead) ?? entries[0];
  const sorted = [...entries].sort(
    (a, b) => a.date.getTime() - b.date.getTime(),
  );
  const pages: AlbumPage[] = [
    {
      kind: 'cover',
      key: 'cover',
      photo:
        lead.kind === 'photo'
          ? lead
          : sorted.find((entry) => entry.kind === 'photo'),
      first: sorted[0].date,
      last: sorted[sorted.length - 1].date,
      count: entries.length,
    },
  ];

  const groups: {
    season: ReturnType<typeof seasonOf>;
    entries: MemoryWorldEntry[];
  }[] = [];
  for (const entry of sorted) {
    const season = seasonOf(entry.date);
    const last = groups[groups.length - 1];
    if (last && last.season.key === season.key) last.entries.push(entry);
    else groups.push({ season, entries: [entry] });
  }

  const chapters = groups.length > 1;
  let rhythm = 0;
  for (const group of groups) {
    if (chapters)
      pages.push({
        kind: 'opener',
        key: `season-${group.season.key}`,
        season: group.season.season,
        year: group.season.year,
        count: group.entries.length,
      });
    let run: MemoryWorldEntry[] = [];
    const flush = () => {
      let from = 0;
      while (from < run.length) {
        const layout = fitLayout(rhythm, run.length - from);
        const slice = run.slice(from, from + LAYOUT_SIZE[layout]);
        pages.push({
          kind: 'photos',
          key: `photos-${slice[0].key}`,
          layout,
          entries: slice,
        });
        from += slice.length;
        rhythm += 1;
      }
      run = [];
    };
    for (const entry of group.entries) {
      const kind = entry.kind;
      if (entry === lead && kind === 'photo') {
        flush();
        pages.push({
          kind: 'photos',
          key: `lead-${entry.key}`,
          layout: 'feature',
          entries: [entry],
        });
        continue;
      }
      if (kind === 'photo') {
        run.push(entry);
        continue;
      }
      flush();
      pages.push({ kind, key: `${kind}-${entry.key}`, entry });
    }
    flush();
  }

  // The closing page shows the most recent photo memory as a print.
  const lastPhoto = [...sorted]
    .reverse()
    .find((entry) => entry.kind === 'photo');
  pages.push({ kind: 'end', key: 'end', photo: lastPhoto });
  return pages;
}

/** "2026", or "2025/26" for a winter across the turn of the year. */
function yearLabel(season: SeasonKey, year: number, t: TFunction) {
  return season === 'winter'
    ? t('memoryWorlds.album.winterYear', {
        from: year - 1,
        to: String(year).slice(2),
      })
    : String(year);
}

/** What the live region says about a page. */
export function albumPageLabel(page: AlbumPage, t: TFunction): string {
  switch (page.kind) {
    case 'cover':
      return t('memoryWorlds.album.pageLabel.cover');
    case 'opener':
      return `${t(`rediscovery.season.${page.season}`)} ${yearLabel(page.season, page.year, t)}`;
    case 'photos':
      return page.entries.length === 1
        ? page.entries[0].title
        : t('memoryWorlds.album.pageLabel.photos', {
            count: page.entries.length,
          });
    case 'heart':
      return t('memoryWorlds.album.pageLabel.heart');
    case 'milestone':
      return t('memoryWorlds.album.pageLabel.milestone', {
        title: page.entry.title,
      });
    case 'words':
      return page.entry.title;
    case 'end':
      return t('memoryWorlds.album.pageLabel.end');
  }
}

function lengthClass(text: string) {
  return text.length > 150 ? 'long' : text.length > 60 ? 'medium' : 'short';
}

const monthFormatters = new Map<string, Intl.DateTimeFormat>();

/** The month and year under a milestone's large day, e.g. "Juni 2024". */
function monthYear(date: Date, locale: string) {
  if (Number.isNaN(date.getTime())) return '';
  let format = monthFormatters.get(locale);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, {
      month: 'long',
      year: 'numeric',
    });
    monthFormatters.set(locale, format);
  }
  return format.format(date);
}

/* ---------- Page pieces ---------- */

function Caption({
  entry,
  kicker,
}: {
  entry: MemoryWorldEntry;
  kicker?: string;
}) {
  return (
    <span className="memory-album-cap">
      {kicker ? (
        <span className="memory-album-cap-kicker">{kicker}</span>
      ) : null}
      <span className="memory-album-cap-title">{entry.title}</span>
      <time dateTime={entry.dateTime}>{entry.dateLabel}</time>
    </span>
  );
}

function PhotoItem({
  entry,
  kicker,
  caption = true,
  loadMemoryImage,
  onOpen,
}: {
  entry: MemoryWorldEntry;
  kicker?: string;
  caption?: boolean;
  loadMemoryImage: LoadMemoryImage;
  onOpen: OpenMemoryWorldItem;
}) {
  const { t } = useTranslation();
  return (
    <Link
      to={entry.path}
      onClick={(event) => onOpen(event, entry.path, entry.key)}
      className="memory-album-item"
      aria-label={t('memoryWorlds.album.photo', {
        title: entry.title,
        date: entry.dateLabel,
      })}
      draggable={false}
    >
      <span className="memory-album-frame">
        <MemoryPhoto entry={entry} loadMemoryImage={loadMemoryImage} />
      </span>
      {caption ? <Caption entry={entry} kicker={kicker} /> : null}
    </Link>
  );
}

function TextLink({
  entry,
  kind,
  onOpen,
  label,
  children,
}: {
  entry: MemoryWorldEntry;
  kind: TextKind;
  onOpen: OpenMemoryWorldItem;
  label: string;
  children: ReactNode;
}) {
  return (
    <Link
      to={entry.path}
      onClick={(event) => onOpen(event, entry.path, entry.key)}
      className="memory-album-text"
      data-kind={kind}
      // Heart pages take the diary's emotion colours (HeartEmotionVisual.css).
      data-heart-emotion={kind === 'heart' ? entry.emotion : undefined}
      aria-label={label}
      draggable={false}
    >
      {children}
    </Link>
  );
}

const HEART_PATH =
  'M12 21C5 15.5 2 12 2 8A5 5 0 0 1 12 6A5 5 0 0 1 22 8C22 12 19 15.5 12 21Z';

/** A small printed vignette for a book without photos: a pen that has just drawn a heart. */
function EndVignette() {
  return (
    <svg
      className="memory-album-end-vignette"
      viewBox="0 0 120 84"
      aria-hidden="true"
      focusable="false"
    >
      <path
        className="memory-album-end-vignette-line"
        d="M10 70C24 71 32 66 40 62S54 58 60 62"
      />
      <path
        className="memory-album-end-vignette-heart"
        d="M60 62C49 53 44 47 44 41A8.5 8.5 0 0 1 60 37A8.5 8.5 0 0 1 76 41C76 47 71 53 60 62Z"
      />
      <g
        className="memory-album-end-vignette-line"
        transform="rotate(34 92 40)"
      >
        <rect x="88" y="4" width="8" height="40" rx="2" />
        <path d="M88 44H96L92 56Z" />
        <path d="M92 47V52" />
      </g>
    </svg>
  );
}

function PageContent({
  page,
  kicker,
  leadKey,
  loadMemoryImage,
  onOpen,
  onRestart,
}: {
  page: AlbumPage;
  kicker: string;
  leadKey: string;
  loadMemoryImage: LoadMemoryImage;
  onOpen: OpenMemoryWorldItem;
  onRestart: () => void;
}) {
  const { t } = useTranslation();
  const locale = resolvedLocale();
  const moments = (count: number) => t('memoryWorlds.album.moments', { count });
  switch (page.kind) {
    case 'cover':
      // A linen hardcover with a debossed photo window. A tap anywhere opens
      // the book (handled by the book); keyboard users turn with the keys.
      return (
        <div className="memory-album-cover">
          <span
            className="memory-album-cover-window"
            data-empty={page.photo ? undefined : 'true'}
          >
            {page.photo ? (
              <MemoryPhoto
                entry={page.photo}
                loadMemoryImage={loadMemoryImage}
              />
            ) : (
              <span className="memory-album-cover-mark" aria-hidden="true">
                {t('memoryWorlds.album.coverMark')}
              </span>
            )}
          </span>
          <span className="memory-album-cover-title">
            {seasonSpan(page.first, page.last, t)}
          </span>
          <span className="memory-album-cover-meta">{moments(page.count)}</span>
        </div>
      );
    case 'opener':
      return (
        <div className="memory-album-opener">
          <span className="memory-album-small">{moments(page.count)}</span>
          <span className="memory-album-opener-words">
            <h3 className="memory-album-season">
              {t(`rediscovery.season.${page.season}`)}
            </h3>
            <span className="memory-album-rule" aria-hidden="true" />
            <span className="memory-album-year">
              {yearLabel(page.season, page.year, t)}
            </span>
          </span>
        </div>
      );
    case 'photos': {
      const first = page.entries[0];
      const last = page.entries[page.entries.length - 1];
      return (
        <div className="memory-album-spread" data-layout={page.layout}>
          {page.layout.startsWith('mosaic') ? (
            <>
              <span className="memory-album-tiles">
                {page.entries.map((entry) => (
                  <PhotoItem
                    key={entry.key}
                    entry={entry}
                    caption={false}
                    loadMemoryImage={loadMemoryImage}
                    onOpen={onOpen}
                  />
                ))}
              </span>
              <span className="memory-album-mosaic-cap" aria-hidden="true">
                <span className="memory-album-cap-title">
                  {page.entries
                    .map((entry) => entry.title)
                    .join(t('memoryWorlds.album.separator'))}
                </span>
                <span className="memory-album-small">
                  {first.dateLabel === last.dateLabel
                    ? first.dateLabel
                    : t('memoryWorlds.album.dateRange', {
                        from: first.dateLabel,
                        to: last.dateLabel,
                      })}
                </span>
              </span>
            </>
          ) : (
            page.entries.map((entry) => (
              <PhotoItem
                key={entry.key}
                entry={entry}
                kicker={entry.key === leadKey ? kicker : undefined}
                loadMemoryImage={loadMemoryImage}
                onOpen={onOpen}
              />
            ))
          )}
        </div>
      );
    }
    case 'heart': {
      const entry = page.entry;
      return (
        <TextLink
          entry={entry}
          kind="heart"
          onOpen={onOpen}
          label={t('memoryWorlds.album.heart', {
            name: entry.author,
            title: entry.title,
          })}
        >
          {entry.key === leadKey ? (
            <span className="memory-album-small">{kicker}</span>
          ) : null}
          <svg
            className="memory-album-heart"
            viewBox="0 0 24 22"
            aria-hidden="true"
            focusable="false"
          >
            <path d={HEART_PATH} />
          </svg>
          <q
            className="memory-album-quote"
            data-length={lengthClass(entry.title)}
          >
            {entry.title}
          </q>
          <span className="memory-album-sign">
            <span>{t('memoryWorlds.album.sign', { name: entry.author })}</span>
            <time dateTime={entry.dateTime}>{entry.dateLabel}</time>
          </span>
        </TextLink>
      );
    }
    case 'milestone': {
      const entry = page.entry;
      return (
        <TextLink
          entry={entry}
          kind="milestone"
          onOpen={onOpen}
          label={t('memoryWorlds.album.milestone', {
            title: entry.title,
            date: entry.dateLabel,
          })}
        >
          <span className="memory-album-mark-head">
            <span className="memory-album-small">
              {entry.key === leadKey
                ? kicker
                : t('memoryWorlds.album.milestoneKicker')}
            </span>
            <KeepsakeStampMark className="memory-album-stamp" />
          </span>
          <span className="memory-album-mark">
            <time className="memory-album-mark-day" dateTime={entry.dateTime}>
              {entry.date.getDate()}
            </time>
            <span className="memory-album-mark-month">
              {monthYear(entry.date, locale)}
            </span>
            <span className="memory-album-rule" aria-hidden="true" />
            <strong className="memory-album-mark-title">{entry.title}</strong>
          </span>
        </TextLink>
      );
    }
    case 'words': {
      const entry = page.entry;
      return (
        <TextLink
          entry={entry}
          kind="words"
          onOpen={onOpen}
          label={t('memoryWorlds.album.words', {
            title: entry.title,
            date: entry.dateLabel,
          })}
        >
          <span className="memory-album-small">
            {entry.key === leadKey ? (
              <>
                {kicker}
                {t('memoryWorlds.album.separator')}
              </>
            ) : null}
            <time dateTime={entry.dateTime}>{entry.dateLabel}</time>
          </span>
          <span
            className="memory-album-words"
            data-length={lengthClass(entry.title)}
          >
            {entry.title}
          </span>
          <span className="memory-album-sign">
            <span>{t('memoryWorlds.album.sign', { name: entry.author })}</span>
          </span>
        </TextLink>
      );
    }
    case 'end': {
      const photo = page.photo;
      return (
        <div className="memory-album-end">
          {photo ? (
            // The most recent photo memory, laid in as a framed print.
            <Link
              to={photo.path}
              onClick={(event) => onOpen(event, photo.path, photo.key)}
              className="memory-album-end-print"
              aria-label={t('memoryWorlds.album.latest', {
                title: photo.title,
                date: photo.dateLabel,
              })}
              draggable={false}
            >
              <span className="memory-album-end-photo">
                <MemoryPhoto entry={photo} loadMemoryImage={loadMemoryImage} />
              </span>
            </Link>
          ) : (
            <EndVignette />
          )}
          <h3 className="memory-album-end-title">
            {t('memoryWorlds.album.endTitle')}
          </h3>
          <p className="memory-album-end-text">
            {t('memoryWorlds.album.endText')}
          </p>
          <button
            type="button"
            className="memory-album-end-action"
            onClick={onRestart}
          >
            {t('memoryWorlds.album.restart')}
          </button>
        </div>
      );
    }
  }
}

/* ---------- The book ---------- */

/** Where a mounted leaf lies: -1 turned over (left), 0 the open page, 1 beneath it. */
interface Slot {
  index: number;
  key: string;
  slot: number;
}

/** A non-adjacent target (Home/End, back to the start, a new book) turns in as a neighbour. */
interface Jump {
  target: number;
  forward: boolean;
}

/** A turn waiting for the render that mounts its target as a neighbour. */
interface PendingTurn extends Jump {
  press: boolean;
}

/** How a leaf lies for a drag: the open page turns forward, a turned-over one back. */
interface LeafPose {
  turn: AlbumTurn;
  /** Forward when the leaf is the open page, back when it is the one before. */
  forward: boolean;
  /** A refusing page at the book's end, which only lifts. */
  rubber: boolean;
}

/** A leaf that turns by itself (a drag's settle, a tap, key or nudge), so a grab can catch it. */
interface LeafMotion extends LeafPose {
  /** The angle painted last. */
  angle: number;
  /** Where it comes to rest: 0 lying on the right, 180 turned over. */
  target: number;
  /** Runs when it arrives (not when it is caught). */
  arrive: () => void;
  /** Stops it where it is. */
  stop: () => void;
}

interface Gesture {
  id: number;
  x: number;
  y: number;
  /** Finger x relative to the spine when it went down. */
  fromSpine: number;
  width: number;
  velocity: VelocityTracker;
  started: boolean;
  /** A leaf caught mid-turn: the drag continues it from where it stopped. */
  caught?: LeafMotion;
  forward?: boolean;
  rubber?: boolean;
  /** Distance from the spine of the leaf point the finger holds. */
  grab: number;
  /** The finger offset that matches the leaf's pose when the drag started. */
  origin: number;
  /** Travel in the turn's direction now and at its furthest, px. */
  travel: number;
  peak: number;
  /** The travel that commits the turn, px. */
  threshold: number;
  angle: number;
  turn?: AlbumTurn | null;
  crossed?: boolean;
}

type Invite = 'waiting' | 'on' | 'off';

/** Euer Fotobuch: the cover first, then every moment from old to new. */
export function PhotoAlbumWorld({
  entries,
  kicker,
  loadMemoryImage,
  onOpen,
}: MemoryWorldProps) {
  const { t } = useTranslation();
  const rootRef = useRef<HTMLDivElement>(null);
  // The book's type and margins get pixel units (see client/containerUnits.ts).
  useContainerUnits(rootRef, UNIT_SELECTOR);
  const pages = useMemo(() => buildAlbumPages(entries), [entries]);
  const leadKey = useMemo(
    () => (entries.find((entry) => entry.isLead) ?? entries[0])?.key ?? '',
    [entries],
  );
  const [index, setIndex] = useState(0);
  const [jump, setJump] = useState<Jump | null>(null);
  const [invite, setInvite] = useState<Invite>(() =>
    prefersReducedMotion() ? 'off' : 'waiting',
  );
  const hintId = useId();

  const bookRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const leafEls = useRef(new Map<string, HTMLDivElement>());
  const cancelTween = useRef<(() => void) | null>(null);
  const tweenRun = useRef(0);
  const dragFrame = useRef<number | undefined>(undefined);
  const animating = useRef(false);
  const leafMotion = useRef<LeafMotion | null>(null);
  const pending = useRef<PendingTurn | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);
  const clickTimer = useRef<number | undefined>(undefined);

  useEffect(
    () => () => {
      leafMotion.current?.stop();
      cancelTween.current?.();
      if (dragFrame.current !== undefined)
        cancelAnimationFrame(dragFrame.current);
      window.clearTimeout(clickTimer.current);
    },
    [],
  );

  // The closed book invites once, when it is first seen.
  const hasPages = pages.length > 1;
  const entered = useWorldEntered();
  useEffect(() => {
    const book = bookRef.current;
    if (invite !== 'waiting' || !book || !hasPages || !entered) return;
    let stop: (() => void) | null = null;
    let seen = false;
    stop = observeVisibility(book, (state) => {
      if (!state.visible || seen) return;
      seen = true;
      setInvite((previous) => (previous === 'waiting' ? 'on' : previous));
    });
    return () => stop?.();
  }, [invite, hasPages, entered]);

  const count = pages.length;
  const at = Math.min(index, Math.max(0, count - 1));

  // Only the open page and its two neighbours are mounted; a jump target
  // takes the place of the neighbour on its side.
  const slots: Slot[] = [];
  const used = new Set<number>();
  const mount = (i: number, slot: number) => {
    if (i < 0 || i >= count || used.has(i)) return;
    used.add(i);
    slots.push({ index: i, key: pages[i].key, slot });
  };
  mount(at, 0);
  mount(jump?.forward ? jump.target : at + 1, 1);
  mount(jump && !jump.forward ? jump.target : at - 1, -1);
  // Stable document order, so a landed turn never moves DOM nodes.
  slots.sort((a, b) => a.index - b.index);

  /** A finger owns a leaf: it drags it, or holds one it caught mid-turn. */
  const held = () =>
    Boolean(gesture.current?.started || gesture.current?.caught);

  /** Back to rest: every inline style a turn wrote is removed; CSS places the leaves by role. */
  const settle = () => {
    for (const element of stageRef.current?.querySelectorAll<HTMLElement>(
      '[data-album-fx]',
    ) ?? [])
      element.removeAttribute('style');
    bookRef.current?.removeAttribute('data-turning');
  };

  const bindTurn = (
    leafIndex: number,
    underIndex?: number,
  ): AlbumTurn | null => {
    const leaf = pages[leafIndex]
      ? leafEls.current.get(pages[leafIndex].key)
      : undefined;
    if (!leaf) return null;
    const under =
      underIndex !== undefined && pages[underIndex]
        ? leafEls.current.get(pages[underIndex].key)
        : undefined;
    const pick = (root: HTMLElement | undefined, name: string) =>
      root?.querySelector<HTMLElement>(`[data-album-fx="${name}"]`) ?? null;
    leaf.style.visibility = 'visible';
    bookRef.current?.setAttribute('data-turning', 'true');
    const turn: AlbumTurn = {
      leaf,
      front: pick(leaf, 'front'),
      fold: pick(leaf, 'fold'),
      flap: pick(leaf, 'flap'),
      back: pick(leaf, 'back'),
      curl: pick(leaf, 'curl'),
      lip: pick(leaf, 'lip'),
      cast: pick(under, 'cast'),
      width: stageRef.current?.clientWidth || 320,
    };
    // The moving parts get their own layers, so a frame only composites.
    for (const part of [turn.fold, turn.front, turn.flap])
      if (part) part.style.willChange = 'transform';
    return turn;
  };

  /** One frame-driven value from `from` to `to`, painted every frame. */
  const animate = (
    from: number,
    to: number,
    ms: number,
    curve: AlbumCurve,
    paint: (value: number) => void,
    done: () => void,
  ) => {
    cancelTween.current?.();
    const run = tweenRun.current + 1;
    tweenRun.current = run;
    animating.current = true;
    const cancel = runAlbumTween(from, to, ms, curve, paint, () => {
      if (tweenRun.current !== run) return;
      animating.current = false;
      cancelTween.current = null;
      done();
    });
    if (tweenRun.current === run && animating.current)
      cancelTween.current = cancel;
  };

  const keepFocus = () => {
    // Focus inside a page that turned away would be lost in a hidden leaf.
    if (stageRef.current?.contains(document.activeElement))
      bookRef.current?.focus({ preventScroll: true });
  };

  /** The page has landed (or a drag committed): a tick, and the book is open at `target`. */
  const land = (target: number, feedback: HapticKind = 'threshold') => {
    keepFocus();
    haptic(feedback);
    if (target === at) settle();
    setIndex(target);
    setJump(null);
  };

  /** A complete turn to a mounted neighbour, by itself (tap, button, key, reduced-motion swipe). */
  const startTurn = (target: number, forward: boolean, press: boolean) => {
    const turn = forward ? bindTurn(at, target) : bindTurn(target, at);
    if (!turn) {
      land(target);
      return;
    }
    if (press) haptic('press');
    if (prefersReducedMotion()) {
      paintFade(turn, forward, 0);
      animate(
        0,
        1,
        ALBUM_TURN.reducedFade,
        ALBUM_CURVES.steady,
        (progress) => paintFade(turn, forward, progress),
        () => land(target),
      );
      return;
    }
    const from = forward ? 0 : 180;
    paintTurn(turn, from);
    // An adjacent turn can be caught by a grab; a jump runs to its end.
    const adjacent = Math.abs(target - at) === 1;
    trackLeaf(
      { turn, forward, rubber: false },
      from,
      180 - from,
      () => land(target),
      adjacent,
      (paint, arrive) => {
        animate(
          from,
          180 - from,
          ALBUM_TURN.auto,
          ALBUM_CURVES.turn,
          paint,
          arrive,
        );
        // The tween is stopped through `cancelTween`.
        return undefined;
      },
    );
  };

  /**
   * Runs a leaf's own motion through `run` (which paints and then arrives)
   * and, when `catchable`, registers it so a grab can stop it where it is.
   */
  const trackLeaf = (
    pose: LeafPose,
    from: number,
    target: number,
    arrive: () => void,
    catchable: boolean,
    run: (
      paint: (angle: number) => void,
      arrive: () => void,
    ) => (() => void) | undefined,
  ) => {
    leafMotion.current?.stop();
    const motion: LeafMotion = {
      ...pose,
      angle: from,
      target,
      arrive,
      stop: () => undefined,
    };
    if (catchable) leafMotion.current = motion;
    const stopRun = run(
      (angle) => {
        motion.angle = angle;
        paintTurn(pose.turn, angle);
      },
      () => {
        if (leafMotion.current === motion) leafMotion.current = null;
        arrive();
      },
    );
    motion.stop = () => {
      if (leafMotion.current === motion) leafMotion.current = null;
      stopRun?.();
      cancelTween.current?.();
      cancelTween.current = null;
      animating.current = false;
    };
  };

  /**
   * A leaf settles by itself from `from` to `target` with the settle spring,
   * seeded with `velocity` (deg/ms); at once with reduced motion.
   */
  const settleLeaf = (
    pose: LeafPose,
    from: number,
    target: number,
    velocity: number,
    arrive: () => void,
  ) => {
    cancelTween.current?.();
    cancelTween.current = null;
    paintTurn(pose.turn, from);
    trackLeaf(pose, from, target, arrive, true, (paint, done) => {
      animating.current = true;
      const spring = settleValue(from, target, velocity, paint, {
        clamp: true,
        reducedMotion: prefersReducedMotion(),
        onDone: () => {
          animating.current = false;
          done();
        },
      });
      return () => {
        spring.stop();
      };
    });
  };

  /** A caught leaf that was let go without a drag goes on to where it was going. */
  const resumeLeaf = (motion: LeafMotion) =>
    settleLeaf(motion, motion.angle, motion.target, 0, motion.arrive);

  /** A refused tap or key: the page lifts a little and falls back. */
  const nudge = () => {
    haptic('refuse');
    if (prefersReducedMotion()) return;
    const turn = bindTurn(at, at + 1 < count ? at + 1 : undefined);
    if (!turn) return;
    trackLeaf(
      { turn, forward: true, rubber: at + 1 >= count },
      0,
      0,
      settle,
      true,
      (paint, arrive) => {
        animate(
          0,
          1,
          ALBUM_TURN.nudgeDuration,
          ALBUM_CURVES.steady,
          (progress) => paint(nudgeAngle(progress)),
          arrive,
        );
        return undefined;
      },
    );
  };

  // Every commit puts the leaves back to rest, unless a turn or drag owns
  // them. A turn that needed a new neighbour starts right here.
  useLayoutEffect(() => {
    const turn = pending.current;
    if (turn) {
      pending.current = null;
      startTurn(turn.target, turn.forward, turn.press);
      return;
    }
    if (!animating.current && !held()) settle();
  });

  // A new book (other memories, e.g. after renewing the selection): the open
  // page turns over onto the new cover, or the cover shows at once.
  const signature = pages.map((page) => page.key).join('|');
  const signatureRef = useRef(signature);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new set of pages starts the turn onto the new cover.
  useLayoutEffect(() => {
    if (signatureRef.current === signature) return;
    signatureRef.current = signature;
    leafMotion.current?.stop();
    cancelTween.current?.();
    cancelTween.current = null;
    animating.current = false;
    gesture.current = null;
    pending.current = null;
    settle();
    if (prefersReducedMotion() || count < 2) {
      setIndex(0);
      setJump(null);
      return;
    }
    setIndex(count - 1);
    pending.current = { target: 0, forward: true, press: false };
    setJump({ target: 0, forward: true });
  }, [signature]);

  if (count === 0) return null;

  const busy = () => animating.current || held();

  const turnTo = (target: number) => {
    if (busy() || target === at) return;
    if (target < 0 || target >= count) {
      nudge();
      return;
    }
    setInvite('off');
    const forward = target > at;
    if (Math.abs(target - at) === 1) {
      startTurn(target, forward, true);
      return;
    }
    pending.current = { target, forward, press: true };
    setJump({ target, forward });
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || gesture.current?.started) return;
    // A reduced-motion crossfade or a jump runs to its end; every other
    // turning leaf is caught where it is (Motion Contract 4.6).
    if (animating.current && !leafMotion.current) return;
    const caught = leafMotion.current ?? gesture.current?.caught;
    leafMotion.current?.stop();
    const rect = stageRef.current?.getBoundingClientRect();
    const width = rect?.width || 320;
    const velocity = new VelocityTracker();
    velocity.addEvent(event.nativeEvent, 'x');
    gesture.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      fromSpine: event.clientX - (rect?.left ?? 0),
      width,
      velocity,
      started: false,
      caught,
      grab: width,
      origin: 0,
      travel: 0,
      peak: 0,
      threshold: Number.POSITIVE_INFINITY,
      angle: caught?.angle ?? 0,
    };
    // A grab that catches a turning leaf is not a tap on the paper.
    suppressClick.current = Boolean(caught);
  };

  const dragOf = (g: Gesture): AlbumDrag => ({
    forward: g.forward === true,
    rubber: g.rubber === true,
    grab: g.grab,
  });

  /** Moves the dragged leaf to finger offset `dx` (painted on the next frame). */
  const follow = (g: Gesture, dx: number) => {
    const offset = g.origin + dx;
    g.angle = dragAngle(dragOf(g), offset);
    g.travel = g.forward ? -offset : offset;
    g.peak = Math.max(g.peak, g.travel);
    if (!g.rubber) {
      const crossed = g.travel >= g.threshold;
      if (crossed !== Boolean(g.crossed)) {
        g.crossed = crossed;
        haptic('threshold');
      }
    }
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g || g.id !== event.pointerId) return;
    g.velocity.addEvent(event.nativeEvent, 'x');
    const dx = event.clientX - g.x;
    const dy = event.clientY - g.y;
    if (!g.started) {
      if (Math.abs(dy) > VERTICAL_CANCEL_PX && Math.abs(dy) > Math.abs(dx)) {
        // Vertical: the page scrolls, the book stays (a caught leaf goes on).
        gesture.current = null;
        if (g.caught) resumeLeaf(g.caught);
        return;
      }
      if (Math.abs(dx) < DRAG_START_PX || Math.abs(dx) < Math.abs(dy)) return;
      g.started = true;
      suppressClick.current = true;
      setInvite('off');
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // The pointer may already be gone (e.g. a cancelled touch).
      }
      if (g.caught) {
        // Continue the caught leaf from its pose, without a jump.
        g.forward = g.caught.forward;
        g.rubber = g.caught.rubber;
        g.turn = g.caught.turn;
        g.grab = dragGrab(g.forward, g.rubber, g.fromSpine, g.width);
        g.origin = dragOffset(dragOf(g), g.angle) - dx;
      } else {
        g.forward = dx < 0;
        g.rubber = g.forward ? at + 1 >= count : at - 1 < 0;
        g.grab = dragGrab(g.forward, g.rubber, g.fromSpine, g.width);
        if (g.rubber) {
          g.turn = bindTurn(at, at + 1 < count ? at + 1 : undefined);
          haptic('refuse');
        } else if (g.forward) {
          g.turn = bindTurn(at, at + 1);
        } else {
          g.turn = bindTurn(at - 1, at);
        }
      }
      g.threshold = g.rubber
        ? Number.POSITIVE_INFINITY
        : commitTravel(g.forward, g.grab);
      follow(g, dx);
      g.peak = g.travel;
      g.crossed = g.travel >= g.threshold;
      // Paint the first pose at once, before the leaf is first seen.
      if (g.turn) paintTurn(g.turn, g.angle);
      return;
    }
    if (!g.turn) return;
    follow(g, dx);
    // One write per frame, however often the finger reports.
    if (dragFrame.current === undefined)
      dragFrame.current = requestAnimationFrame(() => {
        dragFrame.current = undefined;
        const live = gesture.current;
        if (live?.turn) paintTurn(live.turn, live.angle);
      });
  };

  const release = (
    event: ReactPointerEvent<HTMLDivElement>,
    cancel = false,
  ) => {
    const g = gesture.current;
    if (!g || g.id !== event.pointerId) return;
    gesture.current = null;
    if (!g.started) {
      if (g.caught) resumeLeaf(g.caught);
      return;
    }
    if (dragFrame.current !== undefined) {
      cancelAnimationFrame(dragFrame.current);
      dragFrame.current = undefined;
    }
    // Swallow only the click that belongs to this drag, never a later tap.
    window.clearTimeout(clickTimer.current);
    clickTimer.current = window.setTimeout(() => {
      suppressClick.current = false;
    }, CLICK_RESET_MS);

    const turn = g.turn;
    if (!turn) {
      settle();
      return;
    }
    const dx = event.clientX - g.x;
    follow(g, dx);
    const drag = dragOf(g);
    const vx = g.velocity.velocity({
      t: event.nativeEvent.timeStamp,
      p: event.clientX,
    });
    const velocity = releaseAngleVelocity(drag, g.origin + dx, vx);
    if (drag.rubber) {
      settleLeaf({ turn, ...drag }, g.angle, 0, velocity, settle);
      return;
    }
    const commit =
      !cancel &&
      decideRelease({
        travel: g.travel,
        peak: g.peak,
        velocity: drag.forward ? -vx : vx,
        threshold: g.threshold,
      }) === 'commit';
    const target = commit === drag.forward ? 180 : 0;
    // The leaf lies right of the spine at rest (the open page) or over it.
    settleLeaf(
      { turn, forward: target === 0, rubber: false },
      g.angle,
      target,
      velocity,
      settle,
    );
    // The page index changes at release; the settle never delays it (M10).
    if (commit) land(drag.forward ? at + 1 : at - 1, 'commit');
  };

  /** A tap on the paper (not on a photo, text or control): right half forward, left half back. */
  const onBookClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (event.defaultPrevented) return;
    if (
      event.target instanceof Element &&
      event.target.closest('a, button, input, select, textarea')
    )
      return;
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect?.width) return;
    const right = event.clientX >= rect.left + rect.width / 2;
    // The closed book opens from either half.
    turnTo(right || at === 0 ? at + 1 : at - 1);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const keys: Record<string, number> = {
      ArrowRight: at + 1,
      ArrowLeft: at - 1,
      PageDown: at + 1,
      PageUp: at - 1,
      Home: 0,
      End: count - 1,
    };
    const target = keys[event.key];
    if (target === undefined) return;
    event.preventDefault();
    turnTo(target);
  };

  const onLeafAnimationEnd = (event: ReactAnimationEvent<HTMLDivElement>) => {
    if (event.animationName === INVITE_ANIMATION) setInvite('off');
  };

  const current = pages[at];
  const inviting = invite === 'on' && at === 0 && !jump && count > 1;

  return (
    <div ref={rootRef} className="memory-album-world">
      <WorldHead heading={t('memoryWorlds.album.heading')} />

      {/* biome-ignore lint/a11y/useSemanticElements: the book is a named group of pages, not a form fieldset. */}
      <div
        ref={bookRef}
        className="memory-album-book"
        data-primary-tab-swipe-block
        role="group"
        aria-roledescription={t('memoryWorlds.album.roleDescription')}
        aria-label={t('memoryWorlds.album.label', { page: at + 1, count })}
        aria-describedby={hintId}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the book itself turns its pages with the arrow keys.
        tabIndex={0}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(event) => release(event)}
        onPointerCancel={(event) => release(event, true)}
        onClickCapture={(event) => {
          if (!suppressClick.current) return;
          suppressClick.current = false;
          event.preventDefault();
          event.stopPropagation();
        }}
        onClick={onBookClick}
      >
        <div className="memory-album-block" data-at={current.kind}>
          <div
            ref={stageRef}
            className="memory-album-stage"
            style={{ perspective: `${ALBUM_TURN.perspective}px` }}
          >
            {slots.map(({ index: i, key, slot }) => {
              const page = pages[i];
              const hidden = slot !== 0;
              return (
                <div
                  key={key}
                  ref={(element) => {
                    if (element) leafEls.current.set(key, element);
                    else leafEls.current.delete(key);
                  }}
                  className="memory-album-leaf"
                  data-album-fx="leaf"
                  data-role={slot < 0 ? 'prev' : slot > 0 ? 'next' : 'current'}
                  data-page={page.kind}
                  data-invite={slot === 0 && inviting ? 'true' : undefined}
                  onAnimationEnd={onLeafAnimationEnd}
                  aria-hidden={hidden || undefined}
                  inert={hidden || undefined}
                >
                  <div className="memory-album-fold" data-album-fx="fold">
                    <div
                      className="memory-album-face memory-album-sheet"
                      data-album-fx="front"
                      data-page={page.kind}
                    >
                      <PageContent
                        page={page}
                        kicker={kicker}
                        leadKey={leadKey}
                        loadMemoryImage={loadMemoryImage}
                        onOpen={onOpen}
                        onRestart={() => turnTo(0)}
                      />
                      {page.kind === 'cover' ? null : (
                        // The printed folio in the outer corner, like a real book's page number.
                        <span
                          className="memory-album-folio"
                          data-on-photo={
                            page.kind === 'photos' && page.layout === 'bleed'
                              ? 'true'
                              : undefined
                          }
                          aria-hidden="true"
                        >
                          {i + 1}
                        </span>
                      )}
                      <span
                        className="memory-album-cast"
                        data-album-fx="cast"
                        aria-hidden="true"
                      />
                      <span
                        className="memory-album-shade"
                        data-album-fx="shade"
                        aria-hidden="true"
                      />
                    </div>
                  </div>
                  <span
                    className="memory-album-lip"
                    data-album-fx="lip"
                    aria-hidden="true"
                  />
                  <div
                    className="memory-album-flap"
                    data-album-fx="flap"
                    aria-hidden="true"
                  >
                    <div className="memory-album-back" data-album-fx="back" />
                    <span className="memory-album-curl" data-album-fx="curl" />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* The virtual cursor of a screen reader turns with these; keyboard
          users turn with the keys on the focusable book. */}
      <div className="sr-only">
        <button
          type="button"
          tabIndex={-1}
          onClick={() => turnTo(at - 1)}
          disabled={at === 0}
        >
          {t('memoryWorlds.album.previous')}
        </button>
        <button
          type="button"
          tabIndex={-1}
          onClick={() => turnTo(at + 1)}
          disabled={at >= count - 1}
        >
          {t('memoryWorlds.album.next')}
        </button>
      </div>
      <p id={hintId} className="sr-only">
        {t('memoryWorlds.album.hint')}
      </p>
      <p className="sr-only" aria-live="polite">
        {t('memoryWorlds.album.page', {
          page: at + 1,
          count,
          label: albumPageLabel(current, t),
        })}
      </p>
    </div>
  );
}
