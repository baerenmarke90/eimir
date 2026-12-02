import type { ChapterPeriodSummary } from '../api/generated/models/ChapterPeriodSummary';
import type { StoryMonthIndex } from '../api/generated/models/StoryMonthIndex';
import { monthKey, type DiaryEntry } from './diaryEntries';

export type DiaryMonthIndex = StoryMonthIndex;

export type MonthPickerYear = {
  year: number;
  months: { key: string; month: number; count: number }[];
};

/**
 * The index the month picker reads.
 *
 * The server sends the whole diary's months with the first page. A cached
 * page from an older server has none; the loaded months then stand in, so
 * the picker still jumps within what is on the page.
 */
export function diaryMonthIndex(
  server: StoryMonthIndex | null | undefined,
  groups: readonly { key: string; entries: readonly DiaryEntry[] }[],
  periods: readonly ChapterPeriodSummary[],
): DiaryMonthIndex {
  if (server) return server;
  const months = groups
    .map((group) => ({
      month: group.key,
      count: group.entries.filter((entry) => entry.type === 'story').length,
    }))
    .filter((month) => month.count > 0)
    .sort((a, b) => b.month.localeCompare(a.month));
  const loaded = new Set(groups.map((group) => group.key));
  const chapters = periods
    .filter((chapter) => loaded.has(monthKey(chapter.startOn)))
    .sort((a, b) => b.startOn.getTime() - a.startOn.getTime());
  return { months, chapters };
}

/** One grid of all twelve months per year with entries, newest year first. */
export function monthPickerYears(index: DiaryMonthIndex): MonthPickerYear[] {
  const counts = new Map(index.months.map((m) => [m.month, m.count]));
  const years = [
    ...new Set(index.months.map((m) => Number(m.month.slice(0, 4)))),
  ].sort((a, b) => b - a);
  return years.map((year) => ({
    year,
    months: Array.from({ length: 12 }, (_, offset) => {
      const key = `${year}-${String(offset + 1).padStart(2, '0')}`;
      return { key, month: offset, count: counts.get(key) ?? 0 };
    }),
  }));
}

/** Merge chapter lists by id, keeping the first copy of each. */
export function uniqueChapters(
  ...lists: readonly (readonly ChapterPeriodSummary[])[]
): ChapterPeriodSummary[] {
  const seen = new Set<string>();
  return lists.flat().filter((chapter) => {
    if (seen.has(chapter.id)) return false;
    seen.add(chapter.id);
    return true;
  });
}
