/*
 * Shared Notes (#1969): pure helpers for text both partners read and edit. The
 * format of that text lives in `noteText.ts`; excerpts here are always plain words.
 */
import type { NoteColor } from '../api/generated/models/NoteColor';
import type { SharedNoteDetail } from '../api/generated/models/SharedNoteDetail';
import {
  blocksEqual,
  canonicalBlocks,
  mergeTicks,
  type NoteBlock,
  noteBlocks,
  noteTextLines,
  sameTextApartFromTicks,
} from './noteText';
import { normalizeClientError } from './problemDetails';

/** The overview loads this many notes per request and filters them locally. */
export const SHARED_NOTE_PAGE_SIZE = 100;
/** The Wir module shows at most this many pinned notes (Product Owner decision). */
export const WIR_NOTE_LIMIT = 5;
/** The server's limits after trimming (`TITLE_MAX_LENGTH`, `BODY_MAX_LENGTH`). */
export const SHARED_NOTE_TITLE_MAX = 200;
export const SHARED_NOTE_BODY_MAX = 20_000;

export async function sharedNoteApiCall<T>(
  request: () => Promise<T>,
): Promise<T> {
  try {
    return await request();
  } catch (error) {
    throw await normalizeClientError(error);
  }
}

/** The words of any note, shared or private. */
type NoteText = Pick<SharedNoteDetail, 'title' | 'body' | 'blocks'>;
type NoteWords = NoteText & Pick<SharedNoteDetail, 'tags'>;

const UNTITLED_PREVIEW = 40;

/**
 * One calm line for rows, tiles and sheets: bullets and breaks become dots. A
 * note without a title is named by its first line, which the excerpt then
 * leaves out so the same words are not shown twice.
 */
export function noteExcerpt(note: NoteWords): string {
  const lines = noteTextLines(note);
  const named =
    !note.title.trim() && lines[0] && lines[0].length <= UNTITLED_PREVIEW;
  return (named ? lines.slice(1) : lines).join(' · ');
}

/**
 * A note may have no title. Its first line then names it; a note without
 * either (the server rejects that) falls back to the localized label.
 */
export function noteDisplayTitle(note: NoteText, untitled: string): string {
  const title = note.title.trim();
  if (title) return title;
  const first = noteTextLines(note)[0];
  if (!first) return untitled;
  return first.length > UNTITLED_PREVIEW
    ? `${first.slice(0, UNTITLED_PREVIEW)}…`
    : first;
}

export function noteMatchesQuery(note: NoteWords, query: string): boolean {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return true;
  return [note.title, ...noteTextLines(note), ...(note.tags ?? [])]
    .join('\n')
    .toLocaleLowerCase()
    .includes(needle);
}

export interface NoteDraft {
  title: string;
  blocks: NoteBlock[];
  color: NoteColor;
  tags: string[];
}

/** In the order the writer sees them. */
export const NOTE_COLORS: readonly NoteColor[] = [
  'WHITE',
  'SAND',
  'SAGE',
  'SKY',
  'ROSE',
  'LILAC',
];

export const EMPTY_NOTE: NoteDraft = {
  title: '',
  blocks: [],
  color: 'WHITE',
  tags: [],
};

const tagsKey = (tags: readonly string[]) => JSON.stringify([...tags].sort());

/** Only the look the writer changed: the other person's choice stays otherwise. */
export function changedLook(
  baseline: NoteDraft,
  draft: NoteDraft,
): { color?: NoteColor; tags?: string[] } {
  return {
    ...(draft.color === baseline.color ? {} : { color: draft.color }),
    ...(tagsKey(draft.tags) === tagsKey(baseline.tags)
      ? {}
      : { tags: draft.tags }),
  };
}

/** A note needs a title or text; the same rule the server enforces. */
export function noteHasContent(draft: NoteDraft): boolean {
  return Boolean(
    draft.title.trim() || canonicalBlocks(draft.blocks).length > 0,
  );
}

export function noteDraftOf(
  note: NoteWords & Pick<SharedNoteDetail, 'color'>,
): NoteDraft {
  return {
    title: note.title,
    blocks: noteBlocks(note),
    color: note.color ?? 'WHITE',
    tags: [...(note.tags ?? [])],
  };
}

export function noteDraftsEqual(left: NoteDraft, right: NoteDraft): boolean {
  return (
    left.title === right.title &&
    blocksEqual(left.blocks, right.blocks) &&
    Object.keys(changedLook(left, right)).length === 0
  );
}

/**
 * After a 409 the editor refetches the note. When only ticks, the look (colour,
 * tags) or presentation (pinned, title only on Wir) or the version moved, the writer's text can be saved on the new
 * version together with those ticks, without asking. Any change to the words or their
 * format is a real conflict the writer decides; then this returns null.
 */
export function rebaseDraft(
  baseline: NoteDraft,
  latest: NoteWords,
  draft: NoteDraft,
): NoteDraft | null {
  const current = { title: latest.title, blocks: noteBlocks(latest) };
  if (
    current.title !== baseline.title ||
    !sameTextApartFromTicks(baseline.blocks, current.blocks)
  )
    return null;
  return {
    ...draft,
    blocks: mergeTicks(baseline.blocks, current.blocks, draft.blocks),
  };
}

/** Pinned notes first, each group keeps the server's recency order. */
export function splitPinned<T extends Pick<SharedNoteDetail, 'pinned'>>(
  notes: readonly T[],
): { pinned: T[]; rest: T[] } {
  return {
    pinned: notes.filter((note) => note.pinned),
    rest: notes.filter((note) => !note.pinned),
  };
}

/**
 * Add the pinned notes whose page is not loaded yet to the loaded pages, keeping
 * the server's recency order (last edit first, newer id first on a tie). A note
 * already on a loaded page wins, because that copy is the fresher one.
 */
export function withPinnedNotes<
  T extends Pick<SharedNoteDetail, 'id' | 'pinned' | 'editedAt'>,
>(paged: readonly T[], pinned: readonly T[]): T[] {
  const loaded = new Set(paged.map((note) => note.id));
  const missing = pinned.filter((note) => note.pinned && !loaded.has(note.id));
  if (missing.length === 0) return [...paged];
  return [...paged, ...missing].sort(
    (left, right) =>
      right.editedAt.getTime() - left.editedAt.getTime() ||
      (left.id < right.id ? 1 : left.id > right.id ? -1 : 0),
  );
}

/** The trimmed title to send; the server stores an empty title as no title. */
export function normalizedTitle(title: string): string {
  return title.trim();
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days until a trashed note goes for good; its last hours still count as one. */
export function trashDaysLeft(purgeAt: Date, now = Date.now()): number {
  return Math.max(1, Math.ceil((purgeAt.getTime() - now) / DAY_MS));
}
