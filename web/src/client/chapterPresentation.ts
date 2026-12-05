import type { TFunction } from 'i18next';

type Period = { startOn?: Date | null; endOn?: Date | null };

const DAY_MS = 86_400_000;
/** Up to this length a Chapter is told in days, beyond it in months. */
const SHORT_PERIOD_DAYS = 62;

function formatter(locale: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' });
}

/** Both days count; null while the period is open. */
export function chapterDays({ startOn, endOn }: Period): number | null {
  if (!startOn || !endOn) return null;
  return Math.round((endOn.getTime() - startOn.getTime()) / DAY_MS) + 1;
}

/** Authored calendar dates only; an open period never acquires a fabricated end. */
export function formatChapterPeriod(
  { startOn, endOn }: Period,
  t: TFunction,
  locale: string,
): string | null {
  const format = formatter(locale, { dateStyle: 'long' });
  if (startOn && endOn) return format.formatRange(startOn, endOn);
  if (startOn) return t('m5s3.chapter.since', { date: format.format(startOn) });
  if (endOn) return t('m5s3.chapter.until', { date: format.format(endOn) });
  return null;
}

/** The period beside a heading that already names the year of a past Chapter. */
export function formatChapterOverviewPeriod(
  period: Period,
  year: number | null,
  t: TFunction,
  locale: string,
): string | null {
  const { startOn, endOn } = period;
  if (startOn && !endOn)
    return t('m5s3.chapter.since', {
      date: formatter(locale, { month: 'long', year: 'numeric' }).format(
        startOn,
      ),
    });
  const days = chapterDays(period);
  if (!startOn || !endOn || days === null)
    return formatChapterPeriod(period, t, locale);
  const named =
    year !== null &&
    startOn.getUTCFullYear() === year &&
    endOn.getUTCFullYear() === year;
  return formatter(locale, {
    month: 'long',
    day: days <= SHORT_PERIOD_DAYS ? 'numeric' : undefined,
    year: named ? undefined : 'numeric',
  }).formatRange(startOn, endOn);
}
