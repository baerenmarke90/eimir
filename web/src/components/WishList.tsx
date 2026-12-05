import {
  type ComponentProps,
  type ReactNode,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Link } from 'react-router-dom';
import type { WishDetail } from '../api/generated/models/WishDetail';
import { useApiRuntime } from '../client/apiRuntimeContext';
import { authorDisplayName } from '../client/authorPresentation';
import { formatCompactCalendarRange } from '../client/formatRecency';
import { usePartnerNickname } from '../client/partnerNickname';
import { createReferenceApis } from '../client/referenceFlow';
import { wishDetailPath } from '../client/routes';
import { completedYears, type WishSort, wishAge } from '../client/wishList';
import { groupCompletedSeries, type WishSeriesRow } from '../client/wishSeries';
import { resolvedLocale, useTranslation } from '../i18n';
import { EimirIcon } from './EimirIcon';
import { ItemMenuOption, ItemMenuSheet, ItemMenuTrigger } from './ItemActions';
import { PlacePhotoView } from './PlacePhotoView';
import type { ShortTaskSheetHandle } from './ShortTaskSheet';
import { WishOriginMark } from './WishJourney';
import './WishList.css';

/** Opens a wish with the page's return context. */
type WishLink = (
  to: string,
  selectedKey: string,
) => ComponentProps<typeof Link>;

interface WishListProps {
  wishes: readonly WishDetail[];
  link: WishLink;
}

function WishRow({
  wish,
  link,
  lead,
  children,
}: {
  wish: WishDetail;
  link: WishLink;
  lead?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Link
      className="planen-wish-link"
      {...link(wishDetailPath(wish.id), wish.id)}
    >
      {lead}
      <span className="planen-wish-copy">
        <strong>{wish.title}</strong>
        {children}
      </span>
    </Link>
  );
}

/** The open wishes as one calm surface: the wish, then from whom and when. */
export function OpenWishList({
  wishes,
  link,
  accountId,
  after,
  label,
}: WishListProps & {
  accountId?: string;
  /** Content below a row, outside its link (#2593: the one-tap fill). */
  after?: (wish: WishDetail) => ReactNode;
  label?: string;
}) {
  const { t } = useTranslation();
  const { relationshipLabel } = usePartnerNickname();

  function origin(wish: WishDetail): string {
    if (accountId && wish.creator.id === accountId)
      return t('m5s3.overview.wishFromYou');
    return t('m5s3.overview.wishFrom', {
      name: wish.creator.isFormerMember
        ? authorDisplayName(wish.creator)
        : relationshipLabel(
            wish.creator.id,
            wish.creator.displayName,
            t('couplePresencePartnerFallback'),
          ),
    });
  }
  function age(wish: WishDetail): string {
    const value = wishAge(wish.createdAt, resolvedLocale());
    return value.kind === 'ago'
      ? value.text
      : t('m5s3.overview.wishInMonth', { month: value.month });
  }

  return (
    <ul className="planen-wish-list wish-surface" aria-label={label}>
      {wishes.map((wish) => (
        <li key={wish.id}>
          <WishRow wish={wish} link={link}>
            {wish.seriesPosition > 1 ? (
              <WishOriginMark>
                {t('wishRepeat.series.nthTime', {
                  position: wish.seriesPosition,
                })}
              </WishOriginMark>
            ) : null}
            <small>
              {origin(wish)} · {age(wish)}
            </small>
          </WishRow>
          {after?.(wish)}
        </li>
      ))}
    </ul>
  );
}

/** When a planned wish happens: its day in front, the rest below its title. */
function plannedParts(
  { plan }: WishDetail,
  locale: string,
): { day: string; month: string; iso: string; line: string } | null {
  const date = plan?.plannedOn ?? plan?.plannedStart;
  if (!plan || !date) return null;
  // A date-only plan keeps its encoded day; an instant is local to the reader.
  const timeZone = plan.plannedOn ? 'UTC' : undefined;
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { ...options, timeZone }).format(date);
  const thisYear =
    format({ year: 'numeric' }) ===
    new Intl.DateTimeFormat(locale, { year: 'numeric' }).format(new Date());
  return {
    day: new Intl.DateTimeFormat(locale, { day: 'numeric', timeZone })
      .formatToParts(date)
      .filter(({ type }) => type === 'day')
      .map(({ value }) => value)
      .join(''),
    month: format({ month: 'short' }),
    iso: plan.plannedOn ? date.toISOString().slice(0, 10) : date.toISOString(),
    line:
      plan.plannedOn && plan.plannedUntil && plan.plannedUntil > plan.plannedOn
        ? formatCompactCalendarRange(plan.plannedOn, plan.plannedUntil, locale)
        : format({
            weekday: 'long',
            ...(thisYear
              ? {}
              : { year: 'numeric', month: 'long', day: 'numeric' }),
            ...(plan.plannedOn ? {} : { hour: 'numeric', minute: '2-digit' }),
          }),
  };
}

/** The planned wishes in the order they will happen, the date in front. */
export function PlannedWishList({ wishes, link }: WishListProps) {
  const { t } = useTranslation();
  return (
    <ul className="planen-wish-list wish-surface">
      {wishes.map((wish) => {
        const planned = plannedParts(wish, resolvedLocale());
        return (
          <li key={wish.id} className="planen-wish-journey-card">
            <WishRow
              wish={wish}
              link={link}
              lead={
                planned ? (
                  <time className="wish-date" dateTime={planned.iso}>
                    <b>{planned.day}</b> <span>{planned.month}</span>
                  </time>
                ) : (
                  <span className="wish-date" aria-hidden="true">
                    <b>?</b>
                  </span>
                )
              }
            >
              <small>{planned?.line ?? t('wishJourney.plannedUndated')}</small>
            </WishRow>
          </li>
        );
      })}
    </ul>
  );
}

/** The completed wishes by year, with the photo of what came of each. */
export function CompletedWishList({
  wishes,
  link,
  spaceId,
  captureLink,
}: WishListProps & {
  spaceId: string;
  /** Leads to capturing the moment of a wish that has no memory yet. */
  captureLink: (wish: WishDetail) => ReactNode;
}) {
  const { t } = useTranslation();
  const runtime = useApiRuntime();
  const mediaApis = useMemo(
    () =>
      runtime
        ? createReferenceApis(runtime.apiBaseUrl, runtime.accessToken)
        : null,
    [runtime],
  );

  function format(date: Date, options: Intl.DateTimeFormatOptions): string {
    return new Intl.DateTimeFormat(resolvedLocale(), {
      ...options,
      timeZone: 'UTC',
    }).format(date);
  }
  function timeLabel(wish: WishDetail): string {
    const experiencedOn = wish.plan?.experiencedOn;
    return experiencedOn
      ? t('wishRepeat.series.timeOn', {
          position: wish.seriesPosition,
          date: format(experiencedOn, { month: 'long', year: 'numeric' }),
        })
      : t('wishRepeat.series.nthTime', { position: wish.seriesPosition });
  }

  function renderRow({ seriesId, latest, times }: WishSeriesRow) {
    const experiencedOn = latest.plan?.experiencedOn;
    const photo = latest.memoryPhoto;
    const repeated = times.length > 1;
    return (
      <li key={seriesId} className="planen-wish-journey-card">
        <WishRow
          wish={latest}
          link={link}
          lead={
            <span className="wish-picture">
              <PlacePhotoView
                spaceId={spaceId}
                mediaApis={mediaApis}
                photo={
                  photo
                    ? {
                        ...photo,
                        kind: 'MEMORY',
                        title: '',
                        occurredOn: latest.updatedAt,
                      }
                    : null
                }
                fallback={<EimirIcon name="wuensche" variant="duotone" />}
              />
            </span>
          }
        >
          {repeated ? (
            <WishOriginMark>
              {t('wishRepeat.series.experienced', { count: times.length })}
            </WishOriginMark>
          ) : null}
          {experiencedOn ? (
            <small>{format(experiencedOn, { dateStyle: 'long' })}</small>
          ) : null}
        </WishRow>
        {latest.hasMemory ? null : captureLink(latest)}
        {repeated ? (
          <details className="planen-wish-series">
            <summary>{t('wishRepeat.series.showAll')}</summary>
            <ul aria-label={t('wishRepeat.series.timesLabel')}>
              {times.map((time) => (
                <li key={time.id}>
                  <Link {...link(wishDetailPath(time.id), time.id)}>
                    {timeLabel(time)}
                  </Link>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </li>
    );
  }

  return completedYears(groupCompletedSeries([...wishes])).map(
    ({ year, rows }) => (
      <section
        key={year}
        className="planen-wish-year"
        aria-labelledby={`wish-year-${year}`}
      >
        <h2 id={`wish-year-${year}`}>{year}</h2>
        <ul className="planen-wish-list wish-surface">{rows.map(renderRow)}</ul>
      </section>
    ),
  );
}

/** The tags of the open wishes as a row of choices; one at a time, or all. */
export function WishTagFilter({
  tags,
  value,
  onChange,
}: {
  tags: readonly string[];
  value: string | null;
  onChange: (tag: string | null) => void;
}) {
  const { t } = useTranslation();
  if (tags.length === 0) return null;
  return (
    <fieldset className="wish-tags">
      <legend className="sr-only">{t('m5s3.overview.wishTags')}</legend>
      {[null, ...tags].map((tag) => (
        <button
          key={tag ?? ''}
          type="button"
          aria-pressed={value === tag}
          data-wish-tag-all={tag === null || undefined}
          onClick={() => onChange(tag)}
        >
          {tag ?? t('m5s3.overview.wishTagsAll')}
        </button>
      ))}
    </fieldset>
  );
}

/** The order of the open wishes, in the overflow menu beside the search. */
export function WishSortMenu({
  value,
  onChange,
}: {
  value: WishSort;
  onChange: (sort: WishSort) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<ShortTaskSheetHandle>(null);
  return (
    <div className="wish-sort">
      <ItemMenuTrigger
        triggerRef={triggerRef}
        label={t('m5s3.overview.wishMenu')}
        open={open}
        onOpen={() => setOpen(true)}
      />
      <ItemMenuSheet
        open={open}
        title={t('m5s3.overview.wishSort')}
        restoreFocusRef={triggerRef}
        sheetRef={sheetRef}
        onClose={() => setOpen(false)}
      >
        {(['newest', 'title'] as const).map((sort) => (
          <ItemMenuOption
            key={sort}
            icon={sort === 'newest' ? 'kalender' : 'listen'}
            title={t(
              sort === 'newest'
                ? 'm5s3.overview.wishSortNewest'
                : 'm5s3.overview.wishSortTitle',
            )}
            selected={value === sort}
            onClick={() => {
              onChange(sort);
              if (!sheetRef.current?.requestClose()) setOpen(false);
            }}
          />
        ))}
      </ItemMenuSheet>
    </div>
  );
}
