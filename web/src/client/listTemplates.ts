import type { CollectionKind } from '../api/generated/models/CollectionKind';
import type { EimirIconName } from '../components/EimirIcon';
import { suggestionKey } from './shoppingSuggestions';

/** What a couple can start a list with. `own` is the one that asks for a name. */
export type ListTemplate = Exclude<CollectionKind, 'GENERIC'> | 'own';

export const LIST_TEMPLATES: readonly ListTemplate[] = [
  'SHOPPING',
  'TODO',
  'PACKING',
  'own',
];

export const LIST_TEMPLATE_ICONS: Record<ListTemplate, EimirIconName> = {
  SHOPPING: 'cart',
  TODO: 'checklist',
  PACKING: 'suitcase',
  own: 'pen',
};

export type KnownListKind = CollectionKind;

/** A kind this version does not know yet is shown as a plain list. */
export function knownListKind(kind: string | undefined): KnownListKind {
  return kind === 'SHOPPING' || kind === 'TODO' || kind === 'PACKING'
    ? kind
    : 'GENERIC';
}

export function listKindIcon(kind: string | undefined): EimirIconName {
  const known = knownListKind(kind);
  return known === 'GENERIC' ? 'listen' : LIST_TEMPLATE_ICONS[known];
}

/** The default name, with the first free number when it is already in use. */
export function freeListTitle(
  title: string,
  existing: readonly string[],
): string {
  const taken = new Set(existing.map(suggestionKey));
  let candidate = title;
  for (let number = 2; taken.has(suggestionKey(candidate)); number += 1)
    candidate = `${title} ${number}`;
  return candidate;
}

/** Keys of `m5s3.collection.packingIdeas`: common things, nothing personal. */
export const PACKING_IDEAS = [
  'documents',
  'charger',
  'toothbrushes',
  'headphones',
  'medicine',
  'pillow',
] as const;

// A one-time wish, not router state: Back, Forward or a reload must not raise
// the keyboard again.
let entryFocusListId: string | null = null;

/** The list was just created: its page starts in the entry field, once. */
export function requestListEntryFocus(listId: string): void {
  entryFocusListId = listId;
}

export function wantsListEntryFocus(listId: string | undefined): boolean {
  return listId !== undefined && entryFocusListId === listId;
}

export function takeListEntryFocus(listId: string): boolean {
  const wanted = wantsListEntryFocus(listId);
  if (wanted) entryFocusListId = null;
  return wanted;
}
