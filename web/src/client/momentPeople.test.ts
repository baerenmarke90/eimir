import { describe, expect, it } from 'vitest';
import type { RelatedPersonView } from '../api/generated/models/RelatedPersonView';
import {
  cleanPersonName,
  momentPeopleFields,
  momentPeopleOf,
  samePersonName,
} from './momentPeople';

describe('people of a moment', () => {
  it('separates existing people from names', () => {
    expect(
      momentPeopleFields([
        { id: 'a', name: 'Ada' },
        { name: 'Tom' },
        { name: 'Tom' },
      ]),
    ).toEqual({ personIds: ['a'], newPeople: ['Tom', 'Tom'] });
  });
  it('cleans and compares names', () => {
    expect(cleanPersonName('  Zoë   Weiß ')).toBe('Zoë Weiß');
    expect(samePersonName('zoe weiß', ' Zoë  Weiß')).toBe(true);
    expect(samePersonName('Zoe', 'Zoe W')).toBe(false);
  });
  it('leaves out someone who was removed meanwhile', () => {
    const people = [{ id: 'a', displayName: 'Ada' }] as RelatedPersonView[];
    expect(momentPeopleOf(['a', 'gone'], people)).toEqual([
      { id: 'a', name: 'Ada' },
    ]);
  });
});
