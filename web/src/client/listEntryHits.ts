import type { CollectionItemDetail } from '../api/generated/models/CollectionItemDetail';
import type { CollectionSuggestion } from '../api/generated/models/CollectionSuggestion';
import { suggestionKey } from './shoppingSuggestions';

/** How many hits are offered under the entry field at once. */
export const LIST_HITS_SHOWN = 5;

type Entry = Pick<
  CollectionItemDetail,
  'id' | 'title' | 'quantity' | 'completed'
>;

export type ListEntryHit<Item extends Entry = Entry> = { exact: boolean } & (
  | { kind: 'open' | 'done'; item: Item }
  | { kind: 'suggestion'; suggestion: CollectionSuggestion }
);

/** The entry that already says the same thing; an open one wins over the cart. */
export function findExactEntry<Item extends Entry>(
  title: string,
  items: readonly Item[],
): Item | undefined {
  const key = suggestionKey(title);
  const same = items.filter((item) => suggestionKey(item.title) === key);
  return same.find((item) => !item.completed) ?? same[0];
}

/**
 * What the typed text may already mean: entries still open, entries in the
 * cart, then things bought on earlier trips. An exact match comes first.
 */
export function listEntryHits<Item extends Entry>(
  text: string,
  items: readonly Item[],
  suggestions: readonly CollectionSuggestion[],
): ListEntryHit<Item>[] {
  const key = suggestionKey(text);
  if (!key) return [];
  const matches = (title: string) => {
    const candidate = suggestionKey(title);
    return candidate.startsWith(key) || candidate.includes(` ${key}`);
  };
  const exact = (title: string) => suggestionKey(title) === key;
  const found = items.filter((item) => matches(item.title));
  const onList = new Set(items.map((item) => suggestionKey(item.title)));
  const hits: ListEntryHit<Item>[] = [
    ...found
      .filter((item) => !item.completed)
      .map((item) => ({
        kind: 'open' as const,
        exact: exact(item.title),
        item,
      })),
    ...found
      .filter((item) => item.completed)
      .map((item) => ({
        kind: 'done' as const,
        exact: exact(item.title),
        item,
      })),
    ...suggestions
      .filter(
        (entry) =>
          matches(entry.title) && !onList.has(suggestionKey(entry.title)),
      )
      .map((suggestion) => ({
        kind: 'suggestion' as const,
        exact: exact(suggestion.title),
        suggestion,
      })),
  ];
  return hits
    .sort((left, right) => Number(right.exact) - Number(left.exact))
    .slice(0, LIST_HITS_SHOWN);
}
