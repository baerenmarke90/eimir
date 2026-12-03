import { useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useId, useMemo } from 'react';
import type { NotificationsApi } from '../api/generated/apis/NotificationsApi';
import type { DashboardItem } from '../api/generated/models/DashboardItem';
import type { WirNotice } from '../api/generated/models/WirNotice';
import type { WirNotices } from '../api/generated/models/WirNotices';
import { engagementTargetPath, notificationPath } from '../client/m4Product';
import {
  notificationsListQueryKey,
  notificationUnreadCountQueryKey,
  wirNoticesQueryKey,
} from '../client/notificationQueries';
import { usePrimaryTabReturn } from '../client/primaryTabActive';
import { MORE_NOTIFICATIONS_ROUTE } from '../client/routes';
import { cardArrivalClass, useCardArrivals } from '../client/useCardArrivals';
import { FOLDED_NOTICE_KINDS, todayPlans } from '../client/wirNotices';
import { useWirReelStyleId } from '../client/wirReelStyleContext';
import { resolvedLocale, type TranslateText, useTranslation } from '../i18n';
import { EimirIcon, type EimirIconName } from './EimirIcon';
import { PHOTO_REACTIONS } from './MemoryPhotoGallery';
import { MemoryPreview } from './MemoryPreview';
import { TodayDestinationLink } from './TodayDestinationLink';
import { useWirReveal } from './useWirReveal';
import type { MomentImageLoader } from './WirMomentGallery';
import { WirNoticeTileBody } from './WirNoticeTile';
import './WirCardArrival.css';
import './WirLists.css';
import './WirNewForYouModule.css';
import './WirReelChips.css';
import './WirReelText.css';

type Art =
  | 'today'
  | 'date'
  | 'selection'
  | 'list'
  | 'note'
  | 'picture'
  | 'heart'
  | 'bubble'
  | 'reaction';

export interface Tile {
  key: string;
  ids: string[];
  path: string;
  tone: 'brand' | 'warm' | 'cool' | 'deep-warm' | 'deep-cool' | 'paper';
  art: Art;
  kind: string;
  title: string;
  line: string;
  time?: string;
  weekday?: string;
  day?: string;
  items?: string[];
  moreItems?: string;
  moreCount?: number;
  /** The tiles style (#2345) previews up to three entries; the rest joins this count. */
  previewItems?: string[];
  previewMoreItems?: string;
  quote?: string;
  reaction?: string;
  /** Comments: the circle shows the speech bubble, or the Moment's cover. */
  comment?: boolean;
  /** The open cover picture of the Moment a comment is on (never sensitive). */
  cover?: { memoryId: string; attachmentId: string; hasThumbnail: boolean };
}

/** Entries a list circle previews; more would outgrow the small circle. */
const LIST_PREVIEW_ITEMS = 1;
/** Entries a list tile previews: all the server sends (`PREVIEW_ITEMS`). */
const LIST_TILE_PREVIEW_ITEMS = 3;

/** Today's plans from the dashboard read, in the person's own day. */
export function todayPlanTiles(
  upcoming: readonly DashboardItem[],
  viewerLocalDate: Date | null | undefined,
  t: TranslateText,
  locale: string,
): Tile[] {
  const time = new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
  });
  return todayPlans(upcoming, viewerLocalDate).map((item) => ({
    key: `today:${item.id}`,
    ids: [],
    path: engagementTargetPath('PLAN', item.id) ?? '/plan',
    tone: 'brand',
    art: 'today',
    kind: t('wirNotices.kinds.today'),
    title: item.titleOrText.trim(),
    ...(item.scheduledAt
      ? {
          line: t('wirNotices.lines.plan'),
          time: time.format(item.scheduledAt),
        }
      : { line: t('wirNotices.lines.allDay') }),
  }));
}

function reactionSymbol(code: string | null | undefined): string | undefined {
  return PHOTO_REACTIONS.find((reaction) => reaction.value === code)?.emoji;
}

/** One tile per notice; comments and reactions fold into the newest one. */
export function noticeTiles(
  notices: readonly WirNotice[],
  t: TranslateText,
  locale: string,
): Tile[] {
  const tiles: Tile[] = [];
  let folded: Tile | null = null;
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short' });
  const day = new Intl.DateTimeFormat(locale, { day: 'numeric' });
  const time = new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
  });
  for (const notice of notices) {
    const title = notice.target?.title?.trim() || null;
    const path = notificationPath(notice) ?? MORE_NOTIFICATIONS_ROUTE;
    const base = { key: notice.id, ids: [notice.id], path };
    if (FOLDED_NOTICE_KINDS.has(notice.kind)) {
      if (folded) {
        folded.ids.push(notice.id);
        continue;
      }
      const isComment = notice.kind === 'COMMENT_CREATED';
      const coverId = notice.preview?.coverAttachmentId;
      folded = {
        ...base,
        tone: 'deep-cool',
        art: isComment && notice.preview?.text ? 'bubble' : 'reaction',
        kind: t(
          isComment ? 'wirNotices.kinds.comment' : 'wirNotices.kinds.reaction',
        ),
        title: title ?? t('wirNotices.titles.moment'),
        line: title
          ? t('wirNotices.lines.on', { title })
          : t('wirNotices.titles.moment'),
        quote: isComment ? (notice.preview?.text ?? undefined) : undefined,
        reaction: isComment
          ? undefined
          : reactionSymbol(notice.preview?.reaction),
        comment: isComment,
        cover:
          isComment &&
          coverId &&
          notice.targetType === 'MEMORY' &&
          notice.targetId
            ? {
                memoryId: notice.targetId,
                attachmentId: coverId,
                hasThumbnail: notice.preview?.coverHasThumbnail ?? false,
              }
            : undefined,
      };
      tiles.push(folded);
      continue;
    }
    switch (notice.kind) {
      case 'WISH_DATE_PROPOSED':
      case 'WISH_DATE_COUNTERED': {
        const start = notice.appointmentStart ?? null;
        tiles.push({
          ...base,
          tone: 'warm',
          art: 'date',
          kind: t(
            notice.kind === 'WISH_DATE_COUNTERED'
              ? 'wirNotices.kinds.counter'
              : 'wirNotices.kinds.date',
          ),
          title: title ?? t('wirNotices.titles.wish'),
          line: t('wirNotices.lines.date'),
          weekday: start ? weekday.format(start) : undefined,
          day: start ? day.format(start) : undefined,
          time: start ? time.format(start) : undefined,
        });
        break;
      }
      case 'WISH_SELECTION_SHARED':
      case 'WISH_SELECTION_READY':
      case 'WISH_SELECTION_RANDOM_REQUESTED':
        tiles.push({
          ...base,
          tone: 'warm',
          art: 'selection',
          kind: t('wirNotices.kinds.selection'),
          title: title ?? t('wirNotices.titles.selection'),
          line:
            notice.kind === 'WISH_SELECTION_READY'
              ? t('wirNotices.lines.selectionReady')
              : notice.kind === 'WISH_SELECTION_RANDOM_REQUESTED'
                ? t('wirNotices.lines.selectionRandom')
                : notice.selectionSize
                  ? t('wirNotices.lines.selectionShared', {
                      count: notice.selectionSize,
                    })
                  : t('wirNotices.lines.selectionShared'),
        });
        break;
      case 'COLLECTION_SENT': {
        // The small circle shows one entry; the rest joins the count.
        const previewItems = notice.preview?.items ?? [];
        const items = previewItems.slice(0, LIST_PREVIEW_ITEMS);
        const more =
          (notice.preview?.moreItems ?? 0) + previewItems.length - items.length;
        const tileItems = previewItems.slice(0, LIST_TILE_PREVIEW_ITEMS);
        const tileMore =
          (notice.preview?.moreItems ?? 0) +
          previewItems.length -
          tileItems.length;
        tiles.push({
          ...base,
          tone: 'cool',
          art: 'list',
          kind: t('wirNotices.kinds.list'),
          title: title ?? t('wirNotices.titles.list'),
          line: t('wirNotices.lines.shared'),
          items,
          moreCount: more,
          moreItems:
            more > 0
              ? t('wirNotices.lines.moreItems', { count: more })
              : undefined,
          previewItems: tileItems,
          previewMoreItems:
            tileMore > 0
              ? t('wirNotices.lines.moreItems', { count: tileMore })
              : undefined,
        });
        break;
      }
      case 'SHARED_NOTE_CREATED':
        tiles.push({
          ...base,
          tone: 'paper',
          art: 'note',
          kind: t('wirNotices.kinds.note'),
          title: title ?? t('wirNotices.titles.note'),
          line: t('wirNotices.lines.shared'),
          quote: notice.preview?.text ?? undefined,
        });
        break;
      case 'PICTURE_PING_PONG_FINISHED':
        tiles.push({
          ...base,
          tone: 'cool',
          art: 'picture',
          kind: t('wirNotices.kinds.picture'),
          title: t('wirNotices.titles.picture'),
          line: t('wirNotices.lines.picture'),
        });
        break;
      case 'HEART_HUNT_FOUND':
        tiles.push({
          ...base,
          tone: 'deep-warm',
          art: 'heart',
          kind: t('wirNotices.kinds.heart'),
          title: t('wirNotices.titles.heart'),
          line: t('wirNotices.lines.heart'),
        });
        break;
      default:
        break;
    }
  }
  if (folded && folded.ids.length > 1)
    folded.line = `${folded.line} · ${t('wirNotices.lines.more', {
      count: folded.ids.length - 1,
    })}`;
  return tiles;
}

const SECTION_CLASS = 'today-section today-section-new-for-you';

/**
 * The heading and the reel enter as one module, like every Wir section. Its
 * own component, so the reveal starts when the section is first rendered.
 */
function NewForYouSection({
  headingId,
  children,
}: {
  headingId: string;
  children: ReactNode;
}) {
  const { ref, revealProps } = useWirReveal<HTMLElement>(SECTION_CLASS);
  return (
    <section
      ref={ref}
      className={SECTION_CLASS}
      aria-labelledby={headingId}
      {...revealProps}
    >
      {children}
    </section>
  );
}

/**
 * The `wirNotices` reel (#2345 B): today's plans first, then what is new, newest
 * first, as one swipeable reel of small circles that show real content (Product
 * Owner 2026-11-27). Opening a circle
 * marks its notices read, so they leave Wir, the inbox, the badge and every
 * device tray. It renders nothing while nothing is new and nothing is planned
 * today, and nothing at all while hidden in Settings.
 */
export function WirNewForYouModule({
  notificationsApi,
  accountId,
  spaceId,
  notices,
  upcoming,
  viewerLocalDate,
  visible,
  loadMemoryImage,
}: {
  notificationsApi: Pick<NotificationsApi, 'markNotificationRead'>;
  accountId: string;
  spaceId: string;
  /** Read by the Wir page (`useWirNotices`), which shares them. */
  notices: readonly WirNotice[];
  upcoming: readonly DashboardItem[];
  viewerLocalDate: Date | null | undefined;
  visible: boolean;
  /** Reads a comment's Moment cover; without it the circle shows the bubble. */
  loadMemoryImage?: MomentImageLoader;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const headingId = useId();
  const locale = resolvedLocale();
  // Wir stays mounted while another page is open; each return reads the
  // count and the notices again, so a notice opened elsewhere (a circle, the
  // inbox, a push) has left when Wir shows again (#2345).
  usePrimaryTabReturn(() => {
    if (!visible) return;
    void queryClient.invalidateQueries({
      queryKey: notificationUnreadCountQueryKey(spaceId),
      exact: true,
    });
    void queryClient.invalidateQueries({
      queryKey: wirNoticesQueryKey(spaceId),
      exact: true,
    });
  });
  const tiles = useMemo(
    () => [
      ...todayPlanTiles(upcoming, viewerLocalDate, t, locale),
      ...noticeTiles(notices, t, locale),
    ],
    [upcoming, viewerLocalDate, notices, t, locale],
  );
  const arrivals = useCardArrivals(
    `${accountId}:${spaceId}:notices`,
    tiles.map((tile) => tile.key),
  );
  // Outside a signed-in Space the style is unknown on purpose: circles.
  const reel = useWirReelStyleId();
  const reelStyle = reel?.style ?? 'circles';
  // The reel appears once, complete, in the chosen style (#2345).
  if (!visible || tiles.length === 0 || reel?.pending) return null;

  const open = (tile: Tile) => {
    if (tile.ids.length === 0) return;
    const read = new Set(tile.ids);
    // Leaves Wir at once; the server read follows and refreshes the rest.
    queryClient.setQueryData<WirNotices>(wirNoticesQueryKey(spaceId), (data) =>
      data
        ? { ...data, items: data.items.filter((item) => !read.has(item.id)) }
        : data,
    );
    void Promise.allSettled(
      tile.ids.map((notificationId) =>
        notificationsApi.markNotificationRead({ spaceId, notificationId }),
      ),
    ).then(() =>
      Promise.all([
        queryClient.invalidateQueries({
          queryKey: notificationUnreadCountQueryKey(spaceId),
        }),
        queryClient.invalidateQueries({
          queryKey: notificationsListQueryKey(spaceId),
        }),
      ]),
    );
  };

  return (
    <NewForYouSection headingId={headingId}>
      <div className="today-section-header">
        <h2 id={headingId} className="today-section-title">
          {t('wirNotices.title')}
        </h2>
        <TodayDestinationLink
          to={MORE_NOTIFICATIONS_ROUTE}
          className="today-section-link"
          ariaLabel={t('m5s5.news.allAriaLabel')}
        >
          {t('m5s5.news.allAction')}
        </TodayDestinationLink>
      </div>
      <ul
        className={`wir-lists-row wir-tile-reel wir-notice-tiles wir-reel-${reelStyle}`}
      >
        {tiles.map((tile) => (
          <li
            key={tile.key}
            className={`wir-notice-item${cardArrivalClass(arrivals.get(tile.key))}`}
          >
            {reelStyle === 'chips' ? (
              <TodayDestinationLink
                to={tile.path}
                className={`wir-nchip wir-nchip-${tile.tone} wir-notice-tone-${tile.tone}`}
                selectedKey={`wir-notice-${tile.key}`}
                onFollow={() => open(tile)}
              >
                <span
                  className="wir-notice-face wir-nchip-face"
                  aria-hidden="true"
                >
                  <TileFace tile={tile} />
                </span>
                <span className="wir-nchip-text" aria-hidden="true">
                  {chipText(tile, t)}
                </span>
                <span className="sr-only">
                  {[
                    tile.title,
                    tile.kind,
                    tile.quote,
                    tile.line,
                    tile.moreItems,
                  ]
                    .filter(Boolean)
                    .join(': ')}
                </span>
              </TodayDestinationLink>
            ) : reelStyle === 'tiles' ? (
              <TodayDestinationLink
                to={tile.path}
                className={`wir-ntile wir-ntile-${tile.tone}`}
                selectedKey={`wir-notice-${tile.key}`}
                onFollow={() => open(tile)}
              >
                <span className="wir-ntile-kind">{tile.kind}</span>
                <WirNoticeTileBody tile={tile} />
                <span className="wir-ntile-line">{tile.line}</span>
              </TodayDestinationLink>
            ) : (
              <TodayDestinationLink
                to={tile.path}
                className={`wir-notice-tile wir-notice-tone-${tile.tone}`}
                selectedKey={`wir-notice-${tile.key}`}
                onFollow={() => open(tile)}
              >
                <CircleFace tile={tile} loadMemoryImage={loadMemoryImage} />
                <span className="wir-notice-label">{tile.title}</span>
                <span className="sr-only">
                  {[tile.kind, tile.quote, tile.line, tile.moreItems]
                    .filter(Boolean)
                    .join(': ')}
                </span>
              </TodayDestinationLink>
            )}
          </li>
        ))}
      </ul>
    </NewForYouSection>
  );
}

/** The one line a chip shows (#2345, draft C); the link reads the full text. */
function chipText(tile: Tile, t: TranslateText): string {
  if (tile.art === 'today' && tile.time)
    return t('wirNotices.chip.timed', { time: tile.time, title: tile.title });
  if (tile.art === 'bubble' && tile.quote)
    return t('wirNotices.chip.quoteOn', {
      quote: tile.quote,
      title: tile.title,
    });
  if (tile.art === 'date' && tile.weekday && tile.day)
    return t('wirNotices.chip.dated', {
      title: tile.title,
      weekday: tile.weekday,
      day: tile.day,
    });
  return tile.title;
}

/** The kind icon a circle shows where its content would be shrunken text. */
const CIRCLE_ICONS: Partial<Record<Art, EimirIconName>> = {
  today: 'kalender',
  date: 'kalender',
  list: 'checklist',
  note: 'notes',
  bubble: 'comment',
  reaction: 'smile-plus',
};

/**
 * A circle of the default Circles reel: never shrunken text inside it
 * (Product Owner, review item 15). Text kinds show their kind icon, a comment
 * its Moment's cover with a small bubble badge; a plan's time, the date leaf,
 * a reaction's symbol and the drawn faces stay. Decorative; the link reads the
 * full text.
 */
function CircleFace({
  tile,
  loadMemoryImage,
}: {
  tile: Tile;
  loadMemoryImage?: MomentImageLoader;
}) {
  if (tile.comment && tile.cover && loadMemoryImage) {
    return (
      <span className="wir-notice-face-frame" aria-hidden="true">
        <span className="wir-notice-face wir-notice-face-photo">
          <MemoryPreview
            memoryId={tile.cover.memoryId}
            attachmentId={tile.cover.attachmentId}
            hasThumbnail={tile.cover.hasThumbnail}
            isSensitive={false}
            loadImage={loadMemoryImage}
            resourceScopeKey={`wir-notice-cover:${tile.cover.memoryId}`}
            fallback={<CircleIcon name="comment" />}
          />
        </span>
        <span className="wir-notice-badge">
          <EimirIcon name="comment" />
        </span>
      </span>
    );
  }
  const icon = tile.comment ? 'comment' : CIRCLE_ICONS[tile.art];
  // A plan's time and a date's leaf are information at full size, not
  // shrunken text: only the small kind word gives way to the icon.
  const keepsFace =
    (tile.art === 'today' && tile.time) ||
    (tile.art === 'date' && tile.day) ||
    (tile.art === 'reaction' && tile.reaction && !tile.comment);
  return (
    <span className="wir-notice-face" aria-hidden="true">
      {icon && !keepsFace ? (
        <CircleIcon name={icon} />
      ) : (
        <TileFace tile={tile} />
      )}
    </span>
  );
}

function CircleIcon({ name }: { name: EimirIconName }) {
  return <EimirIcon name={name} className="wir-notice-icon" />;
}

/**
 * What a chip's small circle shows: a real piece of the content, never only a
 * symbol (Product Owner 2026-11-27). Decorative; the link reads the full text.
 */
export function TileFace({ tile }: { tile: Tile }) {
  switch (tile.art) {
    case 'today':
      return tile.time ? (
        <span className="wir-notice-face-time">{tile.time}</span>
      ) : (
        <span className="wir-notice-face-word">{tile.kind}</span>
      );
    case 'date':
      return tile.day ? (
        <span className="wir-notice-leaf">
          <span className="wir-notice-leaf-weekday">{tile.weekday}</span>
          <span className="wir-notice-leaf-day">{tile.day}</span>
        </span>
      ) : (
        <span className="wir-notice-face-word">{tile.kind}</span>
      );
    case 'list':
      return (
        <span className="wir-notice-paper">
          {tile.items?.map((item) => (
            <span key={item} className="wir-notice-check">
              <span className="wir-notice-box" />
              <span className="wir-notice-check-text">{item}</span>
            </span>
          ))}
          {tile.moreCount ? (
            <span className="wir-notice-more">{`+${tile.moreCount}`}</span>
          ) : null}
        </span>
      );
    case 'note':
      return tile.quote ? (
        <span className="wir-notice-paper wir-notice-paper-note">
          {tile.quote}
        </span>
      ) : (
        <span className="wir-notice-face-word">{tile.kind}</span>
      );
    case 'bubble':
      return <span className="wir-notice-bubble">{tile.quote}</span>;
    case 'reaction':
      return tile.reaction ? (
        <span className="wir-notice-reaction">{tile.reaction}</span>
      ) : (
        <span className="wir-notice-face-word">{tile.kind}</span>
      );
    case 'heart':
      return (
        <svg
          aria-hidden="true"
          className="wir-notice-heart"
          viewBox="0 0 24 24"
          focusable="false"
        >
          <path d="M12 20.5s-8-4.9-8-10.6A4.5 4.5 0 0 1 12 7.3a4.5 4.5 0 0 1 8 2.6c0 5.7-8 10.6-8 10.6z" />
        </svg>
      );
    case 'picture':
      return (
        <svg
          className="wir-notice-canvas"
          viewBox="0 0 104 64"
          focusable="false"
          aria-hidden="true"
        >
          <path
            className="wir-notice-stroke-cool"
            d="M12 46c10-24 22-28 28-13s13 17 21 2"
          />
          <path
            className="wir-notice-stroke-accent"
            d="M58 37c6-15 15-22 25-18s8 17-2 23"
          />
        </svg>
      );
    case 'selection':
      return (
        <svg
          aria-hidden="true"
          className="wir-notice-cards"
          viewBox="0 0 40 40"
          focusable="false"
        >
          <rect x="6" y="10" width="18" height="24" rx="4" />
          <rect x="16" y="6" width="18" height="24" rx="4" />
        </svg>
      );
    default:
      return <span className="wir-notice-face-word">{tile.kind}</span>;
  }
}
