import { describe, expect, it } from 'vitest';
import type { WishDetail } from '../api/generated/models/WishDetail';
import { groupCompletedSeries } from './wishSeries';
import {
  completedYears,
  matchesPlanningSearch,
  sortOpenWishes,
  wishAge,
  wishTags,
} from './wishList';

const LEA = { id: 'lea', displayName: 'Lea', isFormerMember: false };

function wish(
  id: string,
  title: string,
  overrides: Partial<WishDetail> = {},
): WishDetail {
  return {
    id,
    title,
    capabilities: { canComment: false, canDelete: true, canEdit: true },
    createdAt: new Date('2026-08-01T10:00:00Z'),
    updatedAt: new Date('2026-08-01T10:00:00Z'),
    createdBy: LEA.id,
    creator: LEA,
    spaceId: 'space-1',
    status: 'OPEN',
    version: 1,
    tags: [],
    followedFromWishId: null,
    seriesId: id,
    seriesPosition: 1,
    plan: null,
    hasMemory: false,
    ...overrides,
  };
}

const hidden = (id: string, tags: string[] = []) =>
  wish(id, '', { tags, hiddenDuringGame: true });

describe('sortOpenWishes', () => {
  const wishes = [
    wish('old', 'Ägypten', { createdAt: new Date('2025-01-01T10:00:00Z') }),
    wish('new', 'Zoo', { createdAt: new Date('2026-11-01T10:00:00Z') }),
    wish('mid-a', 'Berg 10', { createdAt: new Date('2026-05-01T10:00:00Z') }),
    wish('mid-b', 'berg 2', { createdAt: new Date('2026-05-01T10:00:00Z') }),
  ];
  const ids = (sort: 'newest' | 'title') =>
    sortOpenWishes(wishes, sort, 'de').map(({ id }) => id);

  it('puts the newest first, in the order of the server for ties', () => {
    expect(ids('newest')).toEqual(['new', 'mid-a', 'mid-b', 'old']);
  });
  it('can sort by localized title instead', () => {
    expect(ids('title')).toEqual(['old', 'mid-b', 'mid-a', 'new']);
  });
});

describe('wishTags', () => {
  it('lists each tag once, whatever its case, in localized order', () => {
    expect(
      wishTags(
        [
          wish('a', 'A', { tags: ['Reisen', 'Essen'] }),
          wish('b', 'B', { tags: ['essen', 'Ärger'] }),
        ],
        'de',
      ),
    ).toEqual(['Ärger', 'Essen', 'Reisen']);
  });
  it('is empty without tags', () => {
    expect(wishTags([wish('a', 'A')], 'de')).toEqual([]);
  });
  it('never offers a tag of a wish an open game hides', () => {
    expect(
      wishTags(
        [wish('a', 'A', { tags: ['Essen'] }), hidden('h', ['Geheim'])],
        'de',
      ),
    ).toEqual(['Essen']);
    expect(wishTags([hidden('h', ['Geheim'])], 'de')).toEqual([]);
  });
});

describe('matchesPlanningSearch', () => {
  it('matches words without accents and case, in title and tags', () => {
    expect(matchesPlanningSearch('agypten', 'Ägypten')).toBe(true);
    expect(matchesPlanningSearch('reisen agy', 'Ägypten', 'Reisen')).toBe(true);
    expect(matchesPlanningSearch('see', 'Ägypten')).toBe(false);
    expect(matchesPlanningSearch('  ', 'Ägypten')).toBe(true);
  });
});

describe('wishAge', () => {
  const now = new Date(2026, 10, 30, 12);
  const age = (date: Date, locale = 'en') => wishAge(date, locale, now);
  const month = (name: string) => ({ kind: 'month', month: name });

  it('names days and weeks while they are recent', () => {
    expect(age(new Date(2026, 10, 30, 1))).toEqual(past('today'));
    expect(age(new Date(2026, 10, 29, 23))).toEqual(past('yesterday'));
    expect(age(new Date(2026, 10, 28))).toEqual(past('2 days ago'));
    expect(age(new Date(2026, 10, 9))).toEqual(past('3 weeks ago'));
    expect(age(new Date(2026, 10, 23))).toEqual(past('1 week ago'));
    expect(age(new Date(2026, 10, 28), 'de')).toEqual(past('vor 2 Tagen'));
  });
  it('never places a wish in the future when clocks differ', () => {
    expect(age(new Date(2026, 11, 1))).toEqual(past('today'));
  });
  it('names the month, and the year once it is another one', () => {
    expect(age(new Date(2026, 9, 20))).toEqual(month('October'));
    expect(age(new Date(2025, 5, 2))).toEqual(month('June 2025'));
  });
  function past(text: string) {
    return { kind: 'ago', text };
  }
});

describe('completedYears', () => {
  const done = (id: string, experiencedOn: string | null, updated: string) =>
    wish(id, id, {
      status: 'COMPLETED',
      updatedAt: new Date(updated),
      plan: experiencedOn
        ? {
            id: `plan-${id}`,
            status: 'COMPLETED',
            plannedOn: null,
            plannedStart: null,
            experiencedOn: new Date(`${experiencedOn}T00:00:00Z`),
          }
        : null,
    });

  it('groups by the year it was experienced, newest first', () => {
    const rows = groupCompletedSeries([
      done('old', '2025-03-01', '2026-11-01T10:00:00Z'),
      done('new', '2026-10-12', '2026-10-12T10:00:00Z'),
      done('new-year', '2026-01-01', '2026-01-01T10:00:00Z'),
    ]);
    expect(
      completedYears(rows).map(({ year, rows: items }) => [
        year,
        items.map(({ latest }) => latest.id),
      ]),
    ).toEqual([
      [2026, ['new', 'new-year']],
      [2025, ['old']],
    ]);
  });
  it('places a wish completed without a plan by its last change', () => {
    const rows = groupCompletedSeries([
      done('direct', null, '2026-05-05T10:00:00Z'),
      done('planned', '2026-06-06', '2026-06-06T10:00:00Z'),
    ]);
    expect(
      completedYears(rows).flatMap(({ rows: items }) =>
        items.map(({ latest }) => latest.id),
      ),
    ).toEqual(['planned', 'direct']);
  });
  it('keeps a series as one row, placed by its latest time', () => {
    const rows = groupCompletedSeries([
      {
        ...done('sea-1', '2025-05-12', '2025-05-12T10:00:00Z'),
        seriesId: 'sea',
      },
      {
        ...done('sea-2', '2026-10-03', '2026-10-03T10:00:00Z'),
        seriesId: 'sea',
        seriesPosition: 2,
      },
    ]);
    const years = completedYears(rows);
    expect(years).toHaveLength(1);
    expect(years[0].year).toBe(2026);
    expect(years[0].rows[0].times).toHaveLength(2);
  });
});
