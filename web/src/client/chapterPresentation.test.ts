import { describe, expect, it } from 'vitest';
import type { ChapterOverviewItem } from '../api/generated/models/ChapterOverviewItem';
import { i18n } from '../i18n';
import {
  chapterDays,
  formatChapterOverviewPeriod,
  formatChapterPeriod,
} from './chapterPresentation';
import { chapterGroups } from './chaptersOverview';

const t = i18n.t.bind(i18n);
const day = (value: string) => new Date(`${value}T00:00:00Z`);
// Intl separates ranges with typographic spaces that differ between versions.
const plain = (value: string | null) => value?.replace(/[   ]/g, ' ') ?? null;

describe('Chapter periods', () => {
  it('names months and keeps shared parts once', () => {
    const week = { startOn: day('2026-07-04'), endOn: day('2026-07-12') };
    expect(plain(formatChapterPeriod(week, t, 'en-US'))).toBe(
      'July 4 – 12, 2026',
    );
    expect(chapterDays(week)).toBe(9);
    expect(plain(formatChapterOverviewPeriod(week, 2026, t, 'en-US'))).toBe(
      'July 4 – 12',
    );
  });

  it('tells a long Chapter in months and keeps a foreign year', () => {
    const summer = { startOn: day('2023-06-17'), endOn: day('2023-09-30') };
    expect(plain(formatChapterOverviewPeriod(summer, 2023, t, 'en-US'))).toBe(
      'June – September',
    );
    const turn = { startOn: day('2023-12-29'), endOn: day('2024-01-02') };
    expect(plain(formatChapterOverviewPeriod(turn, 2023, t, 'en-US'))).toBe(
      'December 29, 2023 – January 2, 2024',
    );
  });

  it('shows one day once and never invents an end', () => {
    const one = { startOn: day('2026-07-04'), endOn: day('2026-07-04') };
    expect(formatChapterPeriod(one, t, 'en-US')).toBe('July 4, 2026');
    expect(chapterDays({ startOn: day('2026-07-04'), endOn: null })).toBeNull();
    expect(
      formatChapterOverviewPeriod(
        { startOn: day('2026-09-03') },
        null,
        t,
        'en-US',
      ),
    ).toBe(i18n.t('m5s3.chapter.since', { date: 'September 2026' }));
    expect(formatChapterPeriod({}, t, 'en-US')).toBeNull();
  });
});

describe('Chapter groups', () => {
  it('splits the arriving order into sections and years', () => {
    const entry = (id: string, section: string, year: number | null = null) =>
      ({ chapter: { id }, section, year }) as unknown as ChapterOverviewItem;
    expect(
      chapterGroups([
        entry('a', 'NOW'),
        entry('b', 'PAST', 2026),
        entry('c', 'PAST', 2026),
        entry('d', 'PAST', 2023),
        entry('e', 'UNDATED'),
      ]).map(({ section, year, items }) => [
        section,
        year,
        items.map((item) => item.chapter.id),
      ]),
    ).toEqual([
      ['NOW', null, ['a']],
      ['PAST', 2026, ['b', 'c']],
      ['PAST', 2023, ['d']],
      ['UNDATED', null, ['e']],
    ]);
  });
});
