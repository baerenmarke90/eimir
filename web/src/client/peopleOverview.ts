import { ContentVisibility } from '../api/generated/models/ContentVisibility';
import { DateRepeat } from '../api/generated/models/DateRepeat';
import { ImportantDateType } from '../api/generated/models/ImportantDateType';
import type { ImportantDateView } from '../api/generated/models/ImportantDateView';
import { PersonRelationship } from '../api/generated/models/PersonRelationship';
import type { RelatedPersonView } from '../api/generated/models/RelatedPersonView';
import { annualOccurrence } from './occasionMatches';

/** From here on, people are compact rows in groups instead of portraits. */
export const PEOPLE_ROWS_THRESHOLD = 8;
export const PEOPLE_SEARCH_THRESHOLD = 10;
const COMING_DAYS = 60;
const COMING_COUNT = 2;
const DAY_MS = 86_400_000;

export interface ComingBirthday {
  date: Date;
  days: number;
  /** The age this birthday brings; only with a known year. */
  age: number | null;
}

/** The next birthday on or after `today`; both are date-only UTC values. */
export function nextBirthday(
  person: RelatedPersonView,
  today: Date,
): ComingBirthday | null {
  if (!person.birthday) return null;
  const year = today.getUTCFullYear();
  const thisYear = annualOccurrence(person.birthday, year);
  const date =
    thisYear < today ? annualOccurrence(person.birthday, year + 1) : thisYear;
  const age = date.getUTCFullYear() - person.birthday.getUTCFullYear();
  return {
    date,
    days: Math.round((date.getTime() - today.getTime()) / DAY_MS),
    age: person.birthdayYearKnown && age > 0 ? age : null,
  };
}

/** At most two birthdays within the next 60 days, soonest first. */
export function comingBirthdays(
  people: RelatedPersonView[],
  today: Date,
): { person: RelatedPersonView; birthday: ComingBirthday }[] {
  return people
    .flatMap((person) => {
      const birthday = nextBirthday(person, today);
      return birthday && birthday.days <= COMING_DAYS
        ? [{ person, birthday }]
        : [];
    })
    .sort((a, b) => a.birthday.days - b.birthday.days)
    .slice(0, COMING_COUNT);
}

export type PeopleGroupKey = 'family' | 'friends' | 'others';
export const PEOPLE_GROUPS: PeopleGroupKey[] = ['family', 'friends', 'others'];

export function personGroup(person: RelatedPersonView): PeopleGroupKey {
  switch (person.relationship) {
    case PersonRelationship.FRIEND:
      return 'friends';
    case PersonRelationship.OTHER:
    case PersonRelationship.ACQUAINTANCE:
    case PersonRelationship.COLLEAGUE:
      return 'others';
    default:
      return 'family';
  }
}

/** People as the overview shows them: alphabetical, from eight in groups. */
export function orderedPeople(
  people: RelatedPersonView[],
  locale: string,
): RelatedPersonView[] {
  const sorted = [...people].sort((a, b) =>
    a.displayName.localeCompare(b.displayName, locale, { numeric: true }),
  );
  if (people.length < PEOPLE_ROWS_THRESHOLD) return sorted;
  return PEOPLE_GROUPS.flatMap((group) =>
    sorted.filter((person) => personGroup(person) === group),
  );
}

const fold = (text: string) =>
  text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim();

/** Every word of the query must appear in one of the texts. */
export function matchesPerson(query: string, texts: string[]): boolean {
  const text = fold(texts.join(' '));
  return fold(query)
    .split(/\s+/)
    .every((word) => text.includes(word));
}

/** The shared annual record of a birthday the profile already names. */
function isOwnBirthday(
  occasion: ImportantDateView,
  person: RelatedPersonView,
): boolean {
  return Boolean(
    person.birthday &&
      occasion.visibility === ContentVisibility.SHARED &&
      occasion.type === ImportantDateType.BIRTHDAY &&
      occasion.repeats === DateRepeat.ANNUALLY &&
      occasion.date.getUTCMonth() === person.birthday.getUTCMonth() &&
      occasion.date.getUTCDate() === person.birthday.getUTCDate(),
  );
}

/** Linked occasions, coming ones first; annual ones on their next day. */
export function linkedOccasions(
  occasions: ImportantDateView[],
  person: RelatedPersonView,
  today: Date,
): { occasion: ImportantDateView; date: Date }[] {
  return occasions
    .filter(
      (occasion) =>
        occasion.relatedPersonId === person.id &&
        !isOwnBirthday(occasion, person),
    )
    .map((occasion) => {
      if (occasion.repeats !== DateRepeat.ANNUALLY || occasion.date >= today)
        return { occasion, date: occasion.date };
      const year = today.getUTCFullYear();
      const thisYear = annualOccurrence(occasion.date, year);
      return {
        occasion,
        date:
          thisYear < today
            ? annualOccurrence(occasion.date, year + 1)
            : thisYear,
      };
    })
    .sort((a, b) => {
      const past = Number(a.date < today) - Number(b.date < today);
      const order = a.date.getTime() - b.date.getTime();
      return past || (a.date < today ? -order : order);
    });
}
