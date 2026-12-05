import type { CollectionItemDetail } from '../api/generated/models/CollectionItemDetail';

/** Up to this many open entries a card on Wir shows them all (#1808). */
export const WIR_LIST_ALL = 6;
/** A longer list shows this many, so 7 and 100 entries look the same. */
export const WIR_LIST_SHORT = 5;

/** The person's own last word on an entry, until the list itself says it. */
export interface EntryMark {
  completed: boolean;
  /** The entry's version when it was tapped; a newer one overrules the mark. */
  version: number;
  /** The change was kept; from then on a newer version overrules the mark. */
  sent: boolean;
}

/**
 * The entries with the person's own taps applied. A read that was on its way
 * before the tap must not revive a checked entry; what anyone did after it
 * (a newer version) counts.
 */
export function applyEntryMarks(
  items: readonly CollectionItemDetail[],
  marks: ReadonlyMap<string, EntryMark>,
  me: { id: string; displayName: string },
): CollectionItemDetail[] {
  return items.map((item) => {
    const mark = marks.get(item.id);
    if (!mark || (mark.sent && item.version > mark.version)) return item;
    return {
      ...item,
      completed: mark.completed,
      completer: mark.completed ? (item.completer ?? me) : null,
    };
  });
}

/**
 * The rows of a card in list order: what is open, and what was just checked
 * here and keeps its place for a moment.
 */
export function wirListRows(
  items: readonly CollectionItemDetail[],
  marks: ReadonlyMap<string, EntryMark>,
): { rows: CollectionItemDetail[]; more: boolean } {
  const kept = [...items]
    .sort((left, right) => left.position - right.position)
    .filter((item) => !item.completed || marks.has(item.id));
  const more = kept.length > WIR_LIST_ALL;
  return { rows: more ? kept.slice(0, WIR_LIST_SHORT) : kept, more };
}
