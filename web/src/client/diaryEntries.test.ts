import { describe, expect, it } from 'vitest';
import type { ChapterTimelineMarker } from '../api/generated/models/ChapterTimelineMarker';
import type { StoryItem } from '../api/generated/models/StoryItem';
import { i18n } from '../i18n';
import { formatChapterPeriod } from './chapterPresentation';
import { diaryRevealRevision, groupDiaryEntries } from './diaryEntries';
import {
  aggregateStoryPages,
  DEFAULT_STORY_FILTERS,
  storyRequest,
} from './storyProduct';

const date = new Date('2026-06-01T00:00:00Z');
const chapter: ChapterTimelineMarker = {
  id: 'chapter-a',
  title: 'Our summer',
  startOn: date,
  endOn: new Date('2027-02-01T00:00:00Z'),
  position: 2,
};
const memory = {
  kind: 'MEMORY',
  effectiveDate: date,
  memory: { id: 'memory-a', createdAt: date },
} as StoryItem;
const milestone = {
  kind: 'MILESTONE',
  effectiveDate: date,
  milestone: { id: 'milestone-a', createdAt: date },
} as StoryItem;

describe('chapter diary projection', () => {
  it('preserves the authoritative combined position in either server direction', () => {
    const otherChapter = { ...chapter, id: 'chapter-b', position: 3 };
    const ascending = groupDiaryEntries(
      [memory, milestone],
      [chapter, otherChapter],
      'en-GB',
    );
    expect(ascending).toHaveLength(1);
    const entries = ascending[0].entries;
    expect(entries).toEqual([
      { type: 'story', item: memory },
      { type: 'story', item: milestone },
      { type: 'chapter', chapter },
      { type: 'chapter', chapter: otherChapter },
    ]);
    expect(
      groupDiaryEntries(
        [milestone, memory],
        [
          { ...otherChapter, position: 0 },
          { ...chapter, position: 1 },
        ],
        'en-GB',
      )[0].entries,
    ).toEqual([
      { type: 'chapter', chapter: { ...otherChapter, position: 0 } },
      { type: 'chapter', chapter: { ...chapter, position: 1 } },
      { type: 'story', item: milestone },
      { type: 'story', item: memory },
    ]);
    expect(ascending[0].key).toBe('2026-06');
  });

  it('retains marker-only pages and deduplicates independent sources and chapters', () => {
    const page = {
      items: [memory],
      chapterMarkers: [chapter],
      availableYears: [2026],
      hasMore: true,
      nextCursor: 'next',
    };
    const combined = aggregateStoryPages([
      page,
      { ...page, items: [], hasMore: false, nextCursor: null },
    ]);
    expect(combined.items).toEqual([memory]);
    expect(combined.chapterMarkers).toEqual([{ ...chapter, position: 1 }]);
    expect(combined.hasMore).toBe(false);
    expect(combined.nextCursor).toBeNull();
    expect(groupDiaryEntries([], [chapter], 'en-GB')[0].entries).toEqual([
      { type: 'chapter', chapter },
    ]);
  });

  it('opts the unfiltered diary into markers and keeps type-filtered content separate', () => {
    expect(
      storyRequest('space', DEFAULT_STORY_FILTERS, null).includeChapters,
    ).toBe(true);
    expect(
      storyRequest('space', { ...DEFAULT_STORY_FILTERS, kind: 'MEMORY' }, null)
        .includeChapters,
    ).toBeUndefined();
  });

  it('formats authored complete, open and absent calendar periods without timezone shifts', () => {
    expect(
      formatChapterPeriod(chapter, i18n.t.bind(i18n), 'de-DE')?.replace(
        /\s/g,
        ' ',
      ),
    ).toBe('1. Juni 2026 – 1. Februar 2027');
    expect(
      formatChapterPeriod({ startOn: date }, i18n.t.bind(i18n), 'de-DE'),
    ).toBe('Seit 1. Juni 2026');
    expect(
      formatChapterPeriod({ endOn: date }, i18n.t.bind(i18n), 'de-DE'),
    ).toBe('Bis 1. Juni 2026');
    expect(formatChapterPeriod({}, i18n.t.bind(i18n), 'de-DE')).toBeNull();
  });
});

it('shows continuing periods beside later months without duplicating start events', () => {
  const later = { ...memory, effectiveDate: new Date('2027-02-01T00:00:00Z') };
  const groups = groupDiaryEntries([later, memory], [chapter], 'en-GB', [
    chapter,
  ]);
  expect(groups.find((group) => group.key === '2027-02')?.periods).toEqual([
    chapter,
  ]);
  expect(groups.find((group) => group.key === '2026-06')?.periods).toEqual([]);
  expect(
    groups
      .flatMap((group) => group.entries)
      .filter((entry) => entry.type === 'chapter'),
  ).toHaveLength(1);
  const emptyYear = groupDiaryEntries([], [], 'en-GB', [chapter], 2027);
  expect(emptyYear[0].key).toBe('2027-01');
  expect(emptyYear[0].entries).toEqual([]);
  expect(emptyYear[0].periods).toEqual([chapter]);
});

it('changes the reveal revision when a same-length page gains a newer entry', () => {
  // The first Timeline page has a fixed size: a new entry pushes the oldest
  // one off and the count stays the same.
  const newer = {
    kind: 'HEART_MOMENT',
    effectiveDate: date,
    heartMoment: { id: 'heart-new', createdAt: date },
  } as StoryItem;
  const before = groupDiaryEntries([memory, milestone], [], 'en-GB');
  const after = groupDiaryEntries([newer, memory], [], 'en-GB');
  expect(after.flatMap((group) => group.entries)).toHaveLength(2);
  expect(diaryRevealRevision(after)).not.toBe(diaryRevealRevision(before));
  expect(
    diaryRevealRevision(groupDiaryEntries([memory, milestone], [], 'en-GB')),
  ).toBe(diaryRevealRevision(before));
  expect(diaryRevealRevision([])).toBe('');
});
