import { describe, expect, it } from 'vitest';
import {
  LIST_HITS_SHOWN,
  findExactEntry,
  listEntryHits,
} from './listEntryHits';

const entry = (title: string, completed = false, quantity?: string) => ({
  id: title,
  title,
  completed,
  quantity: quantity ?? null,
});
const bought = (title: string) => ({
  id: `s-${title}`,
  title,
  quantity: '2 l',
  lastBoughtAt: new Date(0),
  timesBought: 1,
});

describe('listEntryHits', () => {
  it('finds nothing without text', () => {
    expect(listEntryHits('  ', [entry('Milk')], [bought('Malt')])).toEqual([]);
  });

  it('lists open entries, the cart and earlier purchases, in that order', () => {
    const hits = listEntryHits(
      'mi',
      [entry('Mint', true), entry('Milk')],
      [bought('Mineral water')],
    );
    expect(hits.map((hit) => hit.kind)).toEqual(['open', 'done', 'suggestion']);
  });

  it('puts an exact match first, whatever its case and spacing', () => {
    const hits = listEntryHits(
      ' oat  MILK ',
      [entry('Oat milk foam'), entry('Oat Milk', true)],
      [],
    );
    expect(hits[0]).toMatchObject({ kind: 'done', exact: true });
  });

  it('matches the beginning of every word', () => {
    expect(listEntryHits('milk', [entry('Oat milk')], [])).toHaveLength(1);
    expect(listEntryHits('ilk', [entry('Oat milk')], [])).toHaveLength(0);
  });

  it('does not offer an earlier purchase that is on the list', () => {
    const hits = listEntryHits('milk', [entry('Milk', true)], [bought('milk')]);
    expect(hits.map((hit) => hit.kind)).toEqual(['done']);
  });

  it('limits the number of hits', () => {
    const many = Array.from({ length: 20 }, (_, i) => entry(`Milk ${i}`));
    expect(listEntryHits('milk', many, [])).toHaveLength(LIST_HITS_SHOWN);
  });

  it('prefers the open entry when the same thing is open and in the cart', () => {
    expect(
      findExactEntry('milk', [entry('Milk', true), entry('milk')])?.completed,
    ).toBe(false);
  });
});
