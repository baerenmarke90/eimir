import type { RelatedPersonView } from '../api/generated/models/RelatedPersonView';

/** The server's limits (`eimir.people.moments`). */
export const MAX_MOMENT_PEOPLE = 20;
export const MAX_PERSON_NAME = 120;

/** Someone who was there: an existing person, or a name that becomes one on save. */
export interface MomentPerson {
  id?: string;
  name: string;
}

export const peopleQueryKeys = {
  list: (spaceId: string) => ['related-people', spaceId] as const,
  overview: (spaceId: string, query?: string) =>
    [
      'people-overview',
      spaceId,
      ...(query === undefined ? [] : [query]),
    ] as const,
  moments: (spaceId: string, personId: string) =>
    ['person-moments', spaceId, personId] as const,
};

export const cleanPersonName = (name: string) =>
  name.trim().replace(/\s+/g, ' ');

export const foldPersonText = (text: string) =>
  text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim();

/** Same name regardless of case and accents; a suggestion, never a merge. */
export const samePersonName = (a: string, b: string) =>
  foldPersonText(cleanPersonName(a)) === foldPersonText(cleanPersonName(b));

export function momentPeopleFields(value: readonly MomentPerson[]): {
  personIds: string[];
  newPeople: string[];
} {
  return {
    personIds: value.flatMap((person) => (person.id ? [person.id] : [])),
    newPeople: value.flatMap((person) => (person.id ? [] : [person.name])),
  };
}

/** Resolves saved links by name; someone removed meanwhile is simply absent. */
export function momentPeopleOf(
  ids: readonly string[],
  people: readonly RelatedPersonView[],
): MomentPerson[] {
  return people
    .filter((person) => ids.includes(person.id))
    .map(({ id, displayName }) => ({ id, name: displayName }));
}
