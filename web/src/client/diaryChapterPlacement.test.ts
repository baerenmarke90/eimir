import { describe, expect, it } from 'vitest';
import type { ChapterPeriodSummary } from '../api/generated/models/ChapterPeriodSummary';
import type { ChapterTimelineMarker } from '../api/generated/models/ChapterTimelineMarker';
import type { StoryItem } from '../api/generated/models/StoryItem';
import { chapterEndings, groupDiaryEntries } from './diaryEntries';
import {
  diaryMonthIndex,
  monthPickerYears,
  uniqueChapters,
} from './diaryMonthIndex';

const day = (value: string) => new Date(`${value}T00:00:00Z`);

function memory(id: string, on: string): StoryItem {
  return {
    kind: 'MEMORY',
    effectiveDate: day(on),
    memory: { id, createdAt: day(on) },
  } as StoryItem;
}

function period(
  id: string,
  startOn: string,
  endOn: string | null,
): ChapterPeriodSummary {
  return {
    id,
    title: id,
    startOn: day(startOn),
    endOn: endOn ? day(endOn) : null,
  };
}

function marker(
  chapter: ChapterPeriodSummary,
  position: number,
): ChapterTimelineMarker {
  return { ...chapter, position };
}

/** Which chapters start (band) and end (marker) in every rendered month. */
function placement(
  items: StoryItem[],
  periods: ChapterPeriodSummary[],
  markers: ChapterTimelineMarker[],
) {
  return Object.fromEntries(
    groupDiaryEntries(items, markers, 'en-GB', periods).map((group) => [
      group.key,
      {
        starts: group.entries.flatMap((entry) =>
          entry.type === 'chapter' ? [entry.chapter.id] : [],
        ),
        ends: group.endings.map((chapter) => chapter.id),
      },
    ]),
  );
}

describe('chapter band placement in the diary', () => {
  it('names a chapter once where it starts and marks where it ends, nothing between', () => {
    const summer = period('summer', '2026-05-05', '2026-10-03');
    // Newest first, like the diary: Oct, Aug, Jul, May (chapter start).
    const items = [
      memory('oct', '2026-10-19'),
      memory('aug', '2026-08-14'),
      memory('jul', '2026-07-22'),
      memory('may', '2026-05-16'),
    ];
    expect(placement(items, [summer], [marker(summer, 4)])).toEqual({
      '2026-10': { starts: [], ends: ['summer'] },
      '2026-08': { starts: [], ends: [] },
      '2026-07': { starts: [], ends: [] },
      '2026-05': { starts: ['summer'], ends: [] },
    });
  });

  it('shows the band and the end marker for a chapter within one month', () => {
    const weekend = period('weekend', '2026-08-01', '2026-08-03');
    const items = [memory('aug', '2026-08-02')];
    expect(placement(items, [weekend], [marker(weekend, 1)])).toEqual({
      '2026-08': { starts: ['weekend'], ends: ['weekend'] },
    });
  });

  it('keeps a running chapter to its start band only', () => {
    const cooking = period('cooking', '2026-06-05', null);
    const items = [memory('dec', '2026-12-01'), memory('jun', '2026-06-05')];
    expect(placement(items, [cooking], [marker(cooking, 2)])).toEqual({
      '2026-12': { starts: [], ends: [] },
      '2026-06': { starts: ['cooking'], ends: [] },
    });
  });

  it('carries a chapter across a year boundary without bands in between', () => {
    const winter = period('winter', '2025-11-20', '2026-02-10');
    const items = [
      memory('feb', '2026-02-14'),
      memory('jan', '2026-01-03'),
      memory('dec', '2025-12-24'),
      memory('nov', '2025-11-22'),
    ];
    expect(placement(items, [winter], [marker(winter, 4)])).toEqual({
      '2026-02': { starts: [], ends: ['winter'] },
      '2026-01': { starts: [], ends: [] },
      '2025-12': { starts: [], ends: [] },
      '2025-11': { starts: ['winter'], ends: [] },
    });
  });

  it('orders several endings in one month by their start', () => {
    const late = period('late', '2026-09-01', '2026-11-20');
    const early = period('early', '2026-05-26', '2026-11-02');
    expect(
      chapterEndings([late, early], '2026-11').map((chapter) => chapter.id),
    ).toEqual(['early', 'late']);
    expect(chapterEndings([late, early], '2026-10')).toEqual([]);
  });
});

describe('month picker index', () => {
  it('lays out twelve months per year, newest year first, with counts', () => {
    const years = monthPickerYears({
      months: [
        { month: '2026-12', count: 1 },
        { month: '2026-05', count: 3 },
        { month: '2025-11', count: 2 },
      ],
      chapters: [],
    });
    expect(years.map((year) => year.year)).toEqual([2026, 2025]);
    expect(years[0].months).toHaveLength(12);
    expect(years[0].months[4]).toEqual({ key: '2026-05', month: 4, count: 3 });
    expect(years[0].months[0].count).toBe(0);
    expect(years[1].months[10]).toEqual({
      key: '2025-11',
      month: 10,
      count: 2,
    });
  });

  it('prefers the server index and otherwise counts the loaded entries', () => {
    const summer = period('summer', '2026-05-05', null);
    const groups = groupDiaryEntries(
      [memory('jun', '2026-06-01'), memory('may', '2026-05-16')],
      [marker(summer, 2)],
      'en-GB',
      [summer],
    );
    const server = { months: [{ month: '2020-01', count: 9 }], chapters: [] };
    expect(diaryMonthIndex(server, groups, [summer])).toBe(server);
    expect(diaryMonthIndex(null, groups, [summer])).toEqual({
      months: [
        { month: '2026-06', count: 1 },
        { month: '2026-05', count: 1 },
      ],
      chapters: [summer],
    });
  });

  it('keeps the first copy of each chapter when merging lists', () => {
    const a = period('a', '2026-01-01', null);
    const b = period('b', '2026-02-01', null);
    expect(
      uniqueChapters([a], [{ ...a, title: 'other' }, b]).map((c) => c.title),
    ).toEqual(['a', 'b']);
  });
});
