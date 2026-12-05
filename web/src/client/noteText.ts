/*
 * The formatted text of a note as pure data: one block per line with its runs.
 *
 * A note without formatting has no blocks on the wire; its body is read into the
 * same shape here. Nothing in this module parses or produces HTML.
 */
import type { NoteBlockView } from '../api/generated/models/NoteBlockView';
import type { NoteRunView } from '../api/generated/models/NoteRunView';

export type NoteBlock = NoteBlockView;
export type NoteRun = NoteRunView;

export interface NoteTextSource {
  body: string;
  blocks?: readonly NoteBlock[] | null;
}

const BULLET_LINE = /^•\s+/;

/** The lines of a note, whether it is formatted or plain. */
export function noteBlocks(note: NoteTextSource): NoteBlock[] {
  if (note.blocks) return [...note.blocks];
  return note.body.split('\n').map((line) =>
    BULLET_LINE.test(line)
      ? {
          kind: 'BULLET',
          runs: textRuns(line.replace(BULLET_LINE, '')),
        }
      : { kind: 'PARAGRAPH', runs: textRuns(line) },
  );
}

function textRuns(text: string): NoteRun[] {
  return text ? [{ text }] : [];
}

export function blockText(block: Pick<NoteBlock, 'runs'>): string {
  return block.runs.map((run) => run.text).join('');
}

const PREFIX_LENGTH = 2;

/** The length the server counts: every line with its marker, joined by breaks. */
export function noteTextLength(blocks: readonly NoteBlock[]): number {
  return blocks.reduce(
    (sum, block) =>
      sum +
      blockText(block).length +
      (block.kind === 'BULLET' || block.kind === 'CHECK' ? PREFIX_LENGTH : 0),
    Math.max(0, blocks.length - 1),
  );
}

/** The words of every line that has some, without markers. */
export function noteTextLines(note: NoteTextSource): string[] {
  return noteBlocks(note)
    .map((block) => blockText(block).trim())
    .filter(Boolean);
}

export function noteProgress(
  note: NoteTextSource,
): { done: number; total: number } | null {
  const boxes = (note.blocks ?? []).filter((block) => block.kind === 'CHECK');
  if (boxes.length === 0) return null;
  return {
    done: boxes.filter((block) => block.checked).length,
    total: boxes.length,
  };
}

/** Merged runs, no blank lines at the edges: what saving would keep. */
export function canonicalBlocks(blocks: readonly NoteBlock[]): NoteBlock[] {
  const lines: NoteBlock[] = blocks.map((block) => {
    const runs: NoteRun[] = [];
    for (const { text, bold, highlight } of block.runs) {
      if (!text) continue;
      const last = runs.at(-1);
      if (
        last &&
        Boolean(last.bold) === Boolean(bold) &&
        (last.highlight ?? null) === (highlight ?? null)
      )
        last.text += text;
      else
        runs.push({
          text,
          ...(bold ? { bold: true } : {}),
          ...(highlight ? { highlight } : {}),
        });
    }
    return {
      kind: block.kind,
      runs,
      ...(block.kind === 'CHECK'
        ? { id: block.id ?? null, checked: Boolean(block.checked) }
        : {}),
    };
  });
  while (lines[0] && !blockText(lines[0]).trim()) lines.shift();
  while (lines.length && !blockText(lines[lines.length - 1]).trim())
    lines.pop();
  return lines;
}

export function blocksEqual(
  left: readonly NoteBlock[],
  right: readonly NoteBlock[],
): boolean {
  return (
    JSON.stringify(canonicalBlocks(left)) ===
    JSON.stringify(canonicalBlocks(right))
  );
}

function withoutTicks(blocks: readonly NoteBlock[]): NoteBlock[] {
  return blocks.map((block) => ({ ...block, checked: false }));
}

/** Whether two versions hold the same words and format, ticks aside. */
export function sameTextApartFromTicks(
  left: readonly NoteBlock[],
  right: readonly NoteBlock[],
): boolean {
  return blocksEqual(withoutTicks(left), withoutTicks(right));
}

/**
 * Boxes that were ticked elsewhere while this text was being written. A box the
 * writer changed as well keeps the writer's state; everything else follows.
 */
export function mergeTicks(
  baseline: readonly NoteBlock[],
  latest: readonly NoteBlock[],
  draft: readonly NoteBlock[],
): NoteBlock[] {
  const before = new Map(baseline.map((block) => [block.id, block.checked]));
  const now = new Map(latest.map((block) => [block.id, block.checked]));
  return draft.map((block) =>
    block.kind === 'CHECK' &&
    block.id &&
    now.has(block.id) &&
    Boolean(block.checked) === Boolean(before.get(block.id))
      ? { ...block, checked: Boolean(now.get(block.id)) }
      : block,
  );
}

/** The most lines the server takes as blocks; longer text can only be plain. */
export const NOTE_MAX_BLOCKS = 2000;

const LINE_PREFIX = { PARAGRAPH: '', HEADING: '', BULLET: '• ' } as const;

/** The plain text of a note, as the server derives it. */
export function noteBodyText(blocks: readonly NoteBlock[]): string {
  return blocks
    .map(
      (block) =>
        (block.kind === 'CHECK'
          ? block.checked
            ? '☑ '
            : '☐ '
          : LINE_PREFIX[block.kind]) + blockText(block),
    )
    .join('\n');
}

/** Whether plain text would lose something. */
export function hasFormat(blocks: readonly NoteBlock[]): boolean {
  return blocks.some(
    (block) =>
      block.kind === 'HEADING' ||
      block.kind === 'CHECK' ||
      block.runs.some((run) => run.bold || run.highlight),
  );
}

/**
 * The text field of a write. Blocks are how formatting is kept or removed; text that
 * neither has nor had any goes out as the plain body it always was.
 */
export function noteTextWrite(
  blocks: readonly NoteBlock[],
  wasFormatted: boolean,
): { blocks: NoteBlock[] } | { body: string } {
  const lines = canonicalBlocks(blocks);
  return lines.length <= NOTE_MAX_BLOCKS && (wasFormatted || hasFormat(lines))
    ? { blocks: lines }
    : { body: noteBodyText(lines) };
}
