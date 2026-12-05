import { type RefObject, useMemo, useRef } from 'react';
import type { ChapterPeriodSummary } from '../api/generated/models/ChapterPeriodSummary';
import type { StoryMonthIndex } from '../api/generated/models/StoryMonthIndex';
import { type DiaryEntry, monthKey } from '../client/diaryEntries';
import {
  type DiaryMonthIndex,
  diaryMonthIndex,
  monthPickerYears,
} from '../client/diaryMonthIndex';
import { useTranslation } from '../i18n';
import { ShortTaskSheet, type ShortTaskSheetHandle } from './ShortTaskSheet';
import './DiaryMonthSheet.css';

function utcFormatter(locale: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' });
}

/** A chapter's months, with the year only where it differs from the year shown. */
export function chapterMonthSpan(
  chapter: ChapterPeriodSummary,
  shownYear: number,
  t: ReturnType<typeof useTranslation>['t'],
  locale: string,
): string {
  const month = (date: Date) =>
    utcFormatter(locale, {
      month: 'long',
      year: date.getUTCFullYear() === shownYear ? undefined : 'numeric',
    }).format(date);
  if (!chapter.endOn)
    return t('diaryMonths.chapterRunning', { month: month(chapter.startOn) });
  // A chapter within one month is told by that month alone.
  if (monthKey(chapter.endOn) === monthKey(chapter.startOn))
    return month(chapter.startOn);
  return t('diaryMonths.chapterRange', {
    start: month(chapter.startOn),
    end: month(chapter.endOn),
  });
}

/**
 * "Jump to month": every month of the diary with its entry count, then every
 * chapter once. Choosing one closes the sheet and hands the month to the page,
 * which scrolls there and loads older pages first when needed.
 */
export function DiaryMonthSheet({
  open,
  index,
  currentMonth,
  locale,
  restoreFocusRef,
  onClose,
  onJump,
}: {
  open: boolean;
  index: DiaryMonthIndex;
  currentMonth: string | null;
  locale: string;
  restoreFocusRef?: RefObject<HTMLElement | null>;
  onClose: () => void;
  onJump: (month: string) => void;
}) {
  const { t } = useTranslation();
  const sheetRef = useRef<ShortTaskSheetHandle>(null);
  const currentRef = useRef<HTMLButtonElement>(null);
  const years = useMemo(() => monthPickerYears(index), [index]);
  const shownYear = Number(
    (currentMonth ?? years[0]?.months[0]?.key ?? '').slice(0, 4),
  );
  const shortFormat = utcFormatter(locale, { month: 'short' });
  // "Aug." would not be part of the spoken "August 2026"; drop the dot.
  const shortMonth = (date: Date) =>
    shortFormat.format(date).replace(/\.$/, '');
  const longMonth = utcFormatter(locale, { month: 'long', year: 'numeric' });
  const jump = (month: string) =>
    sheetRef.current?.closeForNavigation(() => onJump(month));

  return (
    <ShortTaskSheet
      ref={sheetRef}
      open={open}
      title={t('diaryMonths.jumpTitle')}
      className="diary-month-sheet"
      initialFocusRef={currentRef}
      restoreFocusRef={restoreFocusRef}
      onClose={onClose}
    >
      {years.map(({ year, months }) => (
        <section
          key={year}
          className="diary-month-year"
          aria-labelledby={`diary-month-year-${year}`}
        >
          <h3 id={`diary-month-year-${year}`}>{year}</h3>
          <ul className="diary-month-grid">
            {months.map(({ key, month, count }) => {
              const date = new Date(Date.UTC(year, month, 1));
              const entries = count
                ? t('diaryMonths.entries', { count })
                : t('diaryMonths.noEntries');
              const current = key === currentMonth;
              return (
                <li key={key}>
                  <button
                    type="button"
                    ref={current ? currentRef : undefined}
                    className={current ? 'is-current' : undefined}
                    aria-current={current ? 'date' : undefined}
                    aria-label={t('diaryMonths.monthButton', {
                      month: longMonth.format(date),
                      entries,
                    })}
                    disabled={count === 0}
                    onClick={() => jump(key)}
                  >
                    <span>{shortMonth(date)}</span>
                    <small aria-hidden="true">{count ? entries : '–'}</small>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {index.chapters.length ? (
        <section
          className="diary-month-chapters"
          aria-labelledby="diary-month-chapters"
        >
          <h3 id="diary-month-chapters">{t('diaryMonths.chapters')}</h3>
          <ul>
            {index.chapters.map((chapter) => (
              <li key={chapter.id}>
                <button
                  type="button"
                  onClick={() => jump(monthKey(chapter.startOn))}
                >
                  <strong>{chapter.title}</strong>
                  <small>
                    {chapterMonthSpan(chapter, shownYear, t, locale)}
                  </small>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </ShortTaskSheet>
  );
}

/**
 * The page's entry to the month picker. It builds the month index here, in
 * the lazily loaded chunk, so neither the index nor the picker weighs on the
 * app's first load (the entry budget in scripts/check-entry-size.mjs).
 */
export function DiaryMonthSheetFromDiary({
  serverIndex,
  groups,
  periods,
  ...sheet
}: {
  serverIndex: StoryMonthIndex | null | undefined;
  groups: readonly { key: string; entries: readonly DiaryEntry[] }[];
  periods: readonly ChapterPeriodSummary[];
} & Omit<Parameters<typeof DiaryMonthSheet>[0], 'index'>) {
  const index = useMemo(
    () => diaryMonthIndex(serverIndex, groups, periods),
    [serverIndex, groups, periods],
  );
  return <DiaryMonthSheet index={index} {...sheet} />;
}
