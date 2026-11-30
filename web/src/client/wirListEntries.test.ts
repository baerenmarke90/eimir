import { describe, expect, it } from 'vitest';
import type { CollectionItemDetail } from '../api/generated/models/CollectionItemDetail';
import { applyEntryMarks, wirListRows } from './wirListEntries';

const me = { id: 'lea', displayName: 'Lea' };

function items(count: number): CollectionItemDetail[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `e${index}`,
    collectionId: 'list',
    createdBy: 'lea',
    title: `Entry ${index}`,
    quantity: null,
    completed: false,
    completedBy: null,
    completedAt: null,
    position: index,
    version: 1,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    creator: me,
    completer: null,
    capabilities: { canEdit: true, canDelete: true, canComment: false },
  }));
}

describe('the rows of a list card on Wir (#1808)', () => {
  const rowsOf = (count: number) => wirListRows(items(count), new Map());

  it('shows up to six open entries and five from seven on', () => {
    expect(rowsOf(6).rows).toHaveLength(6);
    expect(rowsOf(6).more).toBe(false);
    expect(rowsOf(7).rows).toHaveLength(5);
    expect(rowsOf(7).more).toBe(true);
    expect(rowsOf(100).rows.map((row) => row.id)).toEqual(
      rowsOf(7).rows.map((row) => row.id),
    );
  });

  it('follows the list order, whatever order the read has', () => {
    const { rows } = wirListRows(items(3).reverse(), new Map());
    expect(rows.map((row) => row.id)).toEqual(['e0', 'e1', 'e2']);
  });

  it('keeps a just checked entry in its place and lets others go', () => {
    const list = items(3).map((item) =>
      item.id === 'e2' ? { ...item, completed: true } : item,
    );
    const marks = new Map([
      ['e1', { completed: true, version: 1, sent: true }],
    ]);
    const { rows } = wirListRows(applyEntryMarks(list, marks, me), marks);
    expect(rows.map((row) => [row.id, row.completed])).toEqual([
      ['e0', false],
      ['e1', true],
    ]);
  });

  it('does not let an older read revive a checked entry', () => {
    const marks = new Map([
      ['e0', { completed: true, version: 1, sent: true }],
    ]);
    const [entry] = applyEntryMarks(items(1), marks, me);
    expect(entry.completed).toBe(true);
    expect(entry.completer).toEqual(me);
  });

  it('lets a change that still waits its turn count over an earlier one', () => {
    const marks = new Map([
      ['e0', { completed: false, version: 1, sent: false }],
    ]);
    const confirmed = items(1).map((item) => ({
      ...item,
      completed: true,
      version: 2,
    }));
    expect(applyEntryMarks(confirmed, marks, me)[0].completed).toBe(false);
  });

  it('believes what anyone did after the tap', () => {
    const marks = new Map([
      ['e0', { completed: true, version: 1, sent: true }],
    ]);
    const later = items(1).map((item) => ({ ...item, version: 3 }));
    expect(applyEntryMarks(later, marks, me)[0].completed).toBe(false);
  });
});
