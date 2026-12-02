import { describe, expect, it } from 'vitest';
import type { CollectionDetail } from '../api/generated/models/CollectionDetail';
import { highlightParts, searchLoadedCollections } from './collectionSearch';

const marked = (text: string, query: string) =>
  highlightParts(text, query)
    .map((part) => (part.hit ? `[${part.text}]` : part.text))
    .join('');

describe('highlightParts', () => {
  it.each([
    ['Pegs for the tent', 'TENT', 'Pegs for the [tent]'],
    ['Tent in tent', 'tent', '[Tent] in [tent]'],
    ['Äpple', 'app', '[Äpp]le'],
    ['Äpple', 'äp', '[Äp]ple'],
    ['Straße', 'STRASSE', '[Straße]'],
    ['Straße', 'ras', 'St[raß]e'],
    ['100 % (new)', '% (', '100 [% (]new)'],
    ['Map', 'tent', 'Map'],
    ['Map', '  ', 'Map'],
    ['\u{1F3D5}tent', 'tent', '\u{1F3D5}[tent]'],
  ])('marks %j for %j', (text, query, expected) => {
    expect(marked(text, query)).toBe(expected);
  });
});

describe('searchLoadedCollections', () => {
  const list = (id: string, title: string, ...items: string[]) =>
    ({
      id,
      title,
      items: items.map((entry, position) => ({
        id: `${id}-${position}`,
        title: entry,
        position,
      })),
    }) as unknown as CollectionDetail;

  it('finds titles and entries and names the matching entries', () => {
    const results = searchLoadedCollections(
      [
        list('a', 'Camping', 'Tent', 'Map', 'Tent pegs'),
        list('b', 'Tent colours', 'Blue'),
        list('c', 'Films'),
      ],
      ' tent ',
    );
    expect(
      results.map((result) => [result.collection.id, result.matchedItemIds]),
    ).toEqual([
      ['a', ['a-0', 'a-2']],
      ['b', []],
    ]);
  });

  it('finds nothing without a query', () => {
    expect(searchLoadedCollections([list('a', 'Tent')], ' ')).toEqual([]);
  });
});
