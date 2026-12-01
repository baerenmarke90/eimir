import type { WishDetail } from '../api/generated/models/WishDetail';
import { resolvedLocale } from '../i18n';
import { sortByProductLabel } from './productLabelOrder';
import { withoutHiddenWishes } from './wishConcealment';
import type { WishSeriesRow } from './wishSeries';

/** How the open wishes are ordered; newest first unless the reader asks. */
export type WishSort = 'newest' | 'title';

const DAY = 24 * 60 * 60 * 1000;
/** After this many days a wish names its month instead of counting weeks. */
const WEEKS_UNTIL = 28;

function searchText(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase(resolvedLocale())
    .replace(/ß/g, 'ss');
}

export function matchesPlanningSearch(
  query: string,
  ...content: (string | null)[]
): boolean {
  const text = searchText(content.filter(Boolean).join(' '));
  return searchText(query)
    .trim()
    .split(/\s+/u)
    .every((word) => text.includes(word));
}

function tagKey(tag: string, locale: string): string {
  return tag.trim().toLocaleLowerCase(locale);
}

export function hasWishTag(
  wish: Pick<WishDetail, 'tags'>,
  tag: string,
  locale = resolvedLocale(),
): boolean {
  return (wish.tags ?? []).some(
    (candidate) => tagKey(candidate, locale) === tagKey(tag, locale),
  );
}

/**
 * The tags the filter row offers. A wish an open game hides never adds one,
 * even if an answer still carried its tags (#2158 H).
 */
export function wishTags(
  wishes: readonly WishDetail[],
  locale = resolvedLocale(),
): string[] {
  return offeredTags(withoutHiddenWishes(wishes), locale);
}

/** Each tag once, in the spelling first met, in reading order. */
export function offeredTags(
  items: readonly Pick<WishDetail, 'tags'>[],
  locale = resolvedLocale(),
): string[] {
  const tags = new Map<string, string>();
  for (const item of items)
    for (const tag of item.tags ?? []) {
      const key = tagKey(tag, locale);
      if (!tags.has(key)) tags.set(key, tag);
    }
  return sortByProductLabel([...tags.values()], (tag) => tag, locale);
}

/** Newest first in the server's own stable order, or by localized title. */
export function sortOpenWishes(
  wishes: readonly WishDetail[],
  sort: WishSort,
  locale = resolvedLocale(),
): WishDetail[] {
  if (sort === 'title')
    return sortByProductLabel(wishes, (wish) => wish.title, locale);
  return [...wishes].sort(
    (left, right) => right.createdAt.getTime() - left.createdAt.getTime(),
  );
}

function localDay(date: Date): number {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
  ).getTime();
}

/** How long ago a wish was made: days and weeks first, then the month. */
export function wishAge(
  createdAt: Date,
  locale = resolvedLocale(),
  now: Date = new Date(),
): { kind: 'ago'; text: string } | { kind: 'month'; month: string } {
  const days = Math.max(
    0,
    Math.round((localDay(now) - localDay(createdAt)) / DAY),
  );
  if (days < WEEKS_UNTIL) {
    const format = new Intl.RelativeTimeFormat(locale, {
      numeric: days < 2 ? 'auto' : 'always',
    });
    return {
      kind: 'ago',
      text:
        days < 7
          ? format.format(-days, 'day')
          : format.format(-Math.floor(days / 7), 'week'),
    };
  }
  return {
    kind: 'month',
    month: new Intl.DateTimeFormat(locale, {
      month: 'long',
      ...(createdAt.getFullYear() === now.getFullYear()
        ? {}
        : { year: 'numeric' }),
    }).format(createdAt),
  };
}

/**
 * The calendar day a completed wish counts for. A wish completed without a
 * Plan has no recorded day; its last change only places it, and is never shown.
 */
function completedDay(wish: WishDetail): Date {
  const { updatedAt } = wish;
  return (
    wish.plan?.experiencedOn ??
    new Date(
      Date.UTC(
        updatedAt.getFullYear(),
        updatedAt.getMonth(),
        updatedAt.getDate(),
      ),
    )
  );
}

/** Completed rows by year, newest first; a series counts by its latest time. */
export function completedYears(
  rows: readonly WishSeriesRow[],
): { year: number; rows: WishSeriesRow[] }[] {
  const years = new Map<number, WishSeriesRow[]>();
  const sorted = [...rows].sort(
    (left, right) =>
      completedDay(right.latest).getTime() -
      completedDay(left.latest).getTime(),
  );
  for (const row of sorted) {
    const year = completedDay(row.latest).getUTCFullYear();
    years.set(year, [...(years.get(year) ?? []), row]);
  }
  return [...years].map(([year, items]) => ({ year, rows: items }));
}
