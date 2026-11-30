import { describe, expect, it } from 'vitest';
import { ContentVisibility } from '../api/generated/models/ContentVisibility';
import { DateRepeat } from '../api/generated/models/DateRepeat';
import { ImportantDateType } from '../api/generated/models/ImportantDateType';
import type { ImportantDateView } from '../api/generated/models/ImportantDateView';
import { PersonRelationship } from '../api/generated/models/PersonRelationship';
import type { RelatedPersonView } from '../api/generated/models/RelatedPersonView';
import {
  comingBirthdays,
  linkedOccasions,
  matchesPerson,
  nextBirthday,
  orderedPeople,
  personGroup,
} from './peopleOverview';

const day = (value: string) => new Date(`${value}T00:00:00Z`);
const person = (
  displayName: string,
  birthday: string | null = null,
  extra: Partial<RelatedPersonView> = {},
): RelatedPersonView => ({
  id: displayName,
  displayName,
  birthday: birthday ? day(birthday) : null,
  birthdayYearKnown: true,
  relationship: PersonRelationship.FRIEND,
  visibility: ContentVisibility.SHARED,
  showBirthdayOnDashboard: false,
  version: 1,
  createdAt: day('2026-01-01'),
  updatedAt: day('2026-01-01'),
  ...extra,
});

describe('nextBirthday', () => {
  it.each([
    ['2026-05-12', '2026-05-12', 0, 31],
    ['2026-05-11', '2026-05-12', 1, 31],
    ['2026-05-13', '2027-05-12', 364, 32],
  ])('seen on %s falls on %s', (today, expected, days, age) => {
    expect(nextBirthday(person('A', '1995-05-12'), day(today))).toEqual({
      date: day(expected),
      days,
      age,
    });
  });
  it('places a leap day on 28 February in other years', () => {
    const leap = person('A', '2000-02-29');
    expect(nextBirthday(leap, day('2027-02-28'))?.date).toEqual(
      day('2027-02-28'),
    );
    expect(nextBirthday(leap, day('2027-03-01'))?.date).toEqual(
      day('2028-02-29'),
    );
    expect(nextBirthday(leap, day('2028-02-28'))?.days).toBe(1);
  });
  it('never derives an age from an unknown year or before the first birthday', () => {
    const today = day('2026-05-01');
    expect(
      nextBirthday(
        person('A', '1904-05-12', { birthdayYearKnown: false }),
        today,
      )?.age,
    ).toBeNull();
    expect(nextBirthday(person('A', '2026-05-12'), today)?.age).toBeNull();
    expect(nextBirthday(person('A', '2026-04-12'), today)?.age).toBe(1);
  });
  it('is absent without a birthday', () => {
    expect(nextBirthday(person('A'), day('2026-05-01'))).toBeNull();
  });
});

describe('comingBirthdays', () => {
  const names = (people: RelatedPersonView[], today: string) =>
    comingBirthdays(people, day(today)).map((entry) => entry.person.id);
  it('includes day 60, excludes day 61 and crosses the year', () => {
    expect(
      names(
        [person('60', '1990-01-30'), person('61', '1990-01-31')],
        '2026-12-01',
      ),
    ).toEqual(['60']);
  });
  it('shows two, soonest first', () => {
    expect(
      names(
        [
          person('C', '1990-05-20'),
          person('A', '1990-05-01'),
          person('none'),
          person('B', '1990-05-10'),
        ],
        '2026-05-01',
      ),
    ).toEqual(['A', 'B']);
  });
});

describe('orderedPeople', () => {
  const many = ['H', 'G', 'F', 'E', 'D', 'C', 'B', 'A'].map((name, index) =>
    person(name, null, {
      relationship:
        index % 2 ? PersonRelationship.OTHER : PersonRelationship.MOTHER,
    }),
  );
  it('is alphabetical below eight people and grouped from eight', () => {
    expect(
      orderedPeople(many.slice(1), 'de')
        .map((p) => p.id)
        .join(''),
    ).toBe('ABCDEFG');
    expect(
      orderedPeople(many, 'de')
        .map((p) => p.id)
        .join(''),
    ).toBe('BDFHACEG');
  });
  it('knows a group for every relationship', () => {
    const groups = Object.values(PersonRelationship).map((relationship) =>
      personGroup(person('A', null, { relationship })),
    );
    expect(groups.filter((group) => group === 'friends')).toHaveLength(1);
    expect(groups.filter((group) => group === 'others')).toHaveLength(3);
  });
});

describe('matchesPerson', () => {
  it('ignores case, accents and word order', () => {
    expect(matchesPerson(' weiß  ZOE', ['Zoë Weiß', 'Friend'])).toBe(true);
    expect(matchesPerson('friend', ['Zoë', 'Friend'])).toBe(true);
    expect(matchesPerson('zoe max', ['Zoë', 'Friend'])).toBe(false);
  });
});

describe('linkedOccasions', () => {
  const occasion = (
    id: string,
    date: string,
    extra: Partial<ImportantDateView> = {},
  ): ImportantDateView => ({
    id,
    label: id,
    date: day(date),
    relatedPersonId: 'A',
    repeats: DateRepeat.NONE,
    type: ImportantDateType.CUSTOM,
    visibility: ContentVisibility.SHARED,
    version: 1,
    createdAt: day('2026-01-01'),
    updatedAt: day('2026-01-01'),
    ...extra,
  });
  const annual = { repeats: DateRepeat.ANNUALLY };
  const birthday = { ...annual, type: ImportantDateType.BIRTHDAY };
  it('lists coming occasions first and the latest past one after them', () => {
    expect(
      linkedOccasions(
        [
          occasion('past', '2020-01-01'),
          occasion('recent', '2026-04-01'),
          occasion('later', '2026-09-01'),
          occasion('annual', '2019-06-01', annual),
          occasion('foreign', '2026-06-01', { relatedPersonId: 'B' }),
        ],
        person('A'),
        day('2026-05-01'),
      ).map(({ occasion: { id }, date }) => [id, date]),
    ).toEqual([
      ['annual', day('2026-06-01')],
      ['later', day('2026-09-01')],
      ['recent', day('2026-04-01')],
      ['past', day('2020-01-01')],
    ]);
  });
  it('does not repeat the own birthday but keeps a private or different one', () => {
    expect(
      linkedOccasions(
        [
          occasion('same', '1995-05-12', birthday),
          occasion('other', '1995-05-13', birthday),
          occasion('private', '1995-05-12', {
            ...birthday,
            visibility: ContentVisibility.PRIVATE,
          }),
        ],
        person('A', '1995-05-12'),
        day('2026-05-01'),
      ).map(({ occasion: { id } }) => id),
    ).toEqual(['private', 'other']);
  });
});
