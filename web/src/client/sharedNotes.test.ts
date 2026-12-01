import { describe, expect, it } from 'vitest';
import {
  changedLook,
  EMPTY_NOTE,
  noteDraftsEqual,
  noteDisplayTitle,
  noteExcerpt,
  noteMatchesQuery,
  rebaseDraft,
  splitPinned,
  withPinnedNotes,
} from './sharedNotes';

describe('shared note text', () => {
  it('names an untitled note by its first line and leaves that line out of the excerpt', () => {
    const note = {
      title: '',
      body: 'Door code 4172\n• bins on Monday\nQuiet hours',
    };
    expect(noteDisplayTitle(note, 'Untitled')).toBe('Door code 4172');
    expect(noteExcerpt(note)).toBe('bins on Monday · Quiet hours');
  });

  it('shortens a long first line and then keeps all text in the excerpt', () => {
    const long = 'x'.repeat(60);
    const note = { title: '', body: `${long}\nsecond` };
    expect(noteDisplayTitle(note, 'Untitled')).toBe(`${'x'.repeat(40)}…`);
    expect(noteExcerpt(note)).toBe(`${long} · second`);
  });

  it('prefers the written title and shows every line in the excerpt', () => {
    const note = { title: ' Flat ', body: '• a\n• b' };
    expect(noteDisplayTitle(note, 'Untitled')).toBe('Flat');
    expect(noteExcerpt(note)).toBe('a · b');
  });

  it('falls back to the localized label for an empty note', () => {
    expect(noteDisplayTitle({ title: ' ', body: '' }, 'Untitled')).toBe(
      'Untitled',
    );
  });

  it('matches a search over title and text without regard to case', () => {
    const note = { title: 'Holiday Flat', body: 'Key box left of the door' };
    expect(noteMatchesQuery(note, 'flat')).toBe(true);
    expect(noteMatchesQuery(note, 'KEY BOX')).toBe(true);
    expect(noteMatchesQuery(note, 'garden')).toBe(false);
    expect(noteMatchesQuery(note, '  ')).toBe(true);
  });

  it('keeps the recency order inside the pinned and the other group', () => {
    const notes = [
      { id: 'a', pinned: false },
      { id: 'b', pinned: true },
      { id: 'c', pinned: false },
      { id: 'd', pinned: true },
    ];
    const { pinned, rest } = splitPinned(notes);
    expect(pinned.map((note) => note.id)).toEqual(['b', 'd']);
    expect(rest.map((note) => note.id)).toEqual(['a', 'c']);
  });
});

describe('pinned notes beyond the loaded pages', () => {
  const at = (iso: string) => new Date(iso);

  it('adds a pinned note the loaded pages do not hold in recency order', () => {
    const paged = [
      { id: 'n3', pinned: false, editedAt: at('2026-11-12T10:00:00Z') },
      { id: 'n1', pinned: false, editedAt: at('2026-11-01T10:00:00Z') },
    ];
    const old = {
      id: 'n0',
      pinned: true,
      editedAt: at('2026-06-01T10:00:00Z'),
    };
    const mid = {
      id: 'n2',
      pinned: true,
      editedAt: at('2026-11-05T10:00:00Z'),
    };
    expect(withPinnedNotes(paged, [old, mid]).map((note) => note.id)).toEqual([
      'n3',
      'n2',
      'n1',
      'n0',
    ]);
  });

  it('keeps the loaded copy of a note that is on both lists and ignores unpinned ones', () => {
    const loaded = {
      id: 'a',
      pinned: true,
      editedAt: at('2026-11-12T10:00:00Z'),
      title: 'loaded',
    };
    const stale = { ...loaded, title: 'stale' };
    const unpinned = {
      id: 'b',
      pinned: false,
      editedAt: at('2026-11-13T10:00:00Z'),
    };
    const merged = withPinnedNotes([loaded], [stale, unpinned as typeof stale]);
    expect(merged).toEqual([loaded]);
  });

  it('breaks an equal edit time by the newer id first', () => {
    const time = at('2026-11-12T10:00:00Z');
    const merged = withPinnedNotes(
      [{ id: 'a', pinned: false, editedAt: time }],
      [{ id: 'b', pinned: true, editedAt: time }],
    );
    expect(merged.map((note) => note.id)).toEqual(['b', 'a']);
  });
});

describe('excerpts of formatted notes', () => {
  const note = {
    title: 'Flat',
    body: 'Arrival\n☐ book train',
    blocks: [
      { kind: 'HEADING' as const, runs: [{ text: 'Arrival' }] },
      { kind: 'CHECK' as const, id: 'a', runs: [{ text: 'book train' }] },
    ],
  };

  it('shows the words without any marker', () => {
    expect(noteExcerpt(note)).toBe('Arrival · book train');
    expect(noteMatchesQuery(note, '☐')).toBe(false);
  });
});

describe('edit conflicts', () => {
  const box = (checked: boolean) => ({
    kind: 'CHECK' as const,
    id: 'a',
    checked,
    runs: [{ text: 'book train' }],
  });
  const line = (text: string) => ({
    kind: 'PARAGRAPH' as const,
    runs: [{ text }],
  });
  const base = {
    ...EMPTY_NOTE,
    title: 'Flat',
    blocks: [line('Code'), box(false)],
  };
  const draft = {
    ...EMPTY_NOTE,
    title: 'Flat',
    blocks: [line('Code 1'), box(false)],
  };
  const latest = { title: 'Flat', body: '', blocks: [line('Code'), box(true)] };

  it('saves the words together with a tick made meanwhile', () => {
    expect(rebaseDraft(base, latest, draft)).toEqual({
      ...EMPTY_NOTE,
      title: 'Flat',
      blocks: [line('Code 1'), box(true)],
    });
  });

  it('keeps a box the writer changed themselves', () => {
    const ticked = {
      ...EMPTY_NOTE,
      title: 'Flat',
      blocks: [line('Code'), box(true)],
    };
    const unticked = {
      title: 'Flat',
      body: '',
      blocks: [line('Code'), box(false)],
    };
    expect(rebaseDraft(base, unticked, ticked)?.blocks[1].checked).toBe(true);
  });

  it('asks the writer when the words, their format or the title changed', () => {
    expect(rebaseDraft(base, { ...latest, title: 'Flats' }, draft)).toBeNull();
    expect(
      rebaseDraft(
        base,
        { ...latest, blocks: [line('Other'), box(false)] },
        draft,
      ),
    ).toBeNull();
    expect(
      rebaseDraft(
        base,
        {
          ...latest,
          blocks: [{ ...line('Code'), kind: 'HEADING' }, box(false)],
        },
        draft,
      ),
    ).toBeNull();
  });
});

describe('colour and tags', () => {
  const base = { ...EMPTY_NOTE, title: 'Flat', tags: ['a', 'b'] };

  it('sends only what the writer changed', () => {
    expect(changedLook(base, { ...base, tags: ['b', 'a'] })).toEqual({});
    expect(changedLook(base, { ...base, color: 'SAGE' })).toEqual({
      color: 'SAGE',
    });
    expect(changedLook(base, { ...base, tags: [] })).toEqual({ tags: [] });
  });

  it('counts a changed look as a draft worth keeping', () => {
    expect(noteDraftsEqual(base, { ...base, color: 'SKY' })).toBe(false);
  });

  it('finds a note by its tag', () => {
    const note = { title: 'Flat', body: 'x', tags: ['Holiday'] };
    expect(noteMatchesQuery(note, 'holi')).toBe(true);
  });
});
