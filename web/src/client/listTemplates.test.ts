import { describe, expect, it } from 'vitest';
import {
  freeListTitle,
  knownListKind,
  listKindIcon,
  requestListEntryFocus,
  takeListEntryFocus,
} from './listTemplates';

describe('list templates', () => {
  it('numbers a name that is in use and fills the first gap', () => {
    expect(freeListTitle('To-dos', [])).toBe('To-dos');
    expect(freeListTitle('To-dos', ['to-DOS '])).toBe('To-dos 2');
    expect(freeListTitle('To-dos', ['To-dos', 'To-dos 2'])).toBe('To-dos 3');
    expect(freeListTitle('To-dos', ['To-dos', 'To-dos 3'])).toBe('To-dos 2');
  });

  it('treats an unknown kind as a plain list', () => {
    expect(knownListKind('RECIPES')).toBe('GENERIC');
    expect(listKindIcon('RECIPES')).toBe('listen');
    expect(listKindIcon('PACKING')).toBe('suitcase');
  });

  it('hands the focus wish to the right list, once', () => {
    requestListEntryFocus('a');
    expect(takeListEntryFocus('b')).toBe(false);
    expect(takeListEntryFocus('a')).toBe(true);
    expect(takeListEntryFocus('a')).toBe(false);
  });
});
