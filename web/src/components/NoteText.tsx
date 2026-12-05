import type { ReactNode } from 'react';
import { authoredLinks } from '../client/authoredLinks';
import {
  blockText,
  type NoteBlock,
  type NoteRun,
  type NoteTextSource,
  noteBlocks,
} from '../client/noteText';
import { useTranslation } from '../i18n';
import './NoteText.css';

/** The part of each run between two offsets of the line. */
function sliceRuns(
  runs: readonly NoteRun[],
  start: number,
  end: number,
): NoteRun[] {
  const result: NoteRun[] = [];
  let offset = 0;
  for (const run of runs) {
    const text = run.text.slice(
      Math.max(0, start - offset),
      Math.max(0, end - offset),
    );
    if (text) result.push({ ...run, text });
    offset += run.text.length;
  }
  return result;
}

function Runs({
  runs,
  partnerName,
}: {
  runs: readonly NoteRun[];
  partnerName: string;
}) {
  const { t } = useTranslation();
  return runs.map((run, index) => {
    const text = run.bold ? <strong key="bold">{run.text}</strong> : run.text;
    const own = run.highlight === 'OWN';
    return run.highlight ? (
      <mark
        // biome-ignore lint/suspicious/noArrayIndexKey: static render of positional text
        key={index}
        className={`note-mark person-role-${own ? 'own' : 'partner'}`}
      >
        <span className="sr-only">
          {own
            ? t('noteText.highlightOwn')
            : t('noteText.highlightPartner', { name: partnerName })}{' '}
        </span>
        {text}
      </mark>
    ) : (
      // biome-ignore lint/suspicious/noArrayIndexKey: static render of positional text
      <span key={index}>{text}</span>
    );
  });
}

/** Text stays inert: only recognised web links become anchors. */
function Line({
  block,
  partnerName,
}: {
  block: NoteBlock;
  partnerName: string;
}) {
  const { t } = useTranslation();
  const text = blockText(block);
  const parts: ReactNode[] = [];
  let offset = 0;
  const plain = (until: number) => (
    <Runs
      key={`text-${offset}`}
      runs={sliceRuns(block.runs, offset, until)}
      partnerName={partnerName}
    />
  );
  for (const link of authoredLinks(text)) {
    parts.push(plain(link.start));
    parts.push(
      <a
        key={link.start}
        href={link.url}
        target="_blank"
        rel="noopener noreferrer external"
      >
        <Runs
          runs={sliceRuns(block.runs, link.start, link.end)}
          partnerName={partnerName}
        />
        <span className="sr-only">{t('authoredLinks.external')}</span>
      </a>,
    );
    offset = link.end;
  }
  parts.push(plain(text.length));
  return <>{parts}</>;
}

/** Consecutive bullets or checkboxes form one list; blank lines only separate. */
function grouped(blocks: readonly NoteBlock[]): NoteBlock[][] {
  const groups: NoteBlock[][] = [];
  let previous: NoteBlock | null = null;
  for (const block of blocks) {
    const isEntry = block.kind === 'BULLET' || block.kind === 'CHECK';
    if (!isEntry && !blockText(block).trim()) {
      previous = null;
      continue;
    }
    const open = groups.at(-1);
    if (isEntry && open && previous?.kind === block.kind) open.push(block);
    else groups.push([block]);
    previous = block;
  }
  return groups;
}

/**
 * The reading rendering of a note. With `onToggle` its boxes can be ticked; without,
 * they only show their state.
 */
export function NoteText({
  note,
  partnerName,
  checked,
  onToggle,
}: {
  note: NoteTextSource;
  partnerName: string;
  /** A box's state while its tick is still on the way. */
  checked?: (block: NoteBlock) => boolean;
  onToggle?: (block: NoteBlock, checked: boolean) => void;
}) {
  const isChecked = (block: NoteBlock) =>
    checked ? checked(block) : Boolean(block.checked);
  return (
    <div className="note-text">
      {grouped(noteBlocks(note)).map((group, index) => {
        const [first] = group;
        // The text is positional; there is no stable id per line.
        const key = index;
        if (first.kind === 'PARAGRAPH')
          return (
            <p key={key}>
              <Line block={first} partnerName={partnerName} />
            </p>
          );
        if (first.kind === 'HEADING')
          return (
            <h2 key={key}>
              <Line block={first} partnerName={partnerName} />
            </h2>
          );
        if (first.kind === 'BULLET')
          return (
            <ul key={key}>
              {group.map((block, item) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: static render of positional text
                <li key={item}>
                  <Line block={block} partnerName={partnerName} />
                </li>
              ))}
            </ul>
          );
        return (
          <ul key={key} className="note-checks">
            {group.map((block, item) => (
              <li key={block.id ?? item}>
                <label
                  className="note-check-line"
                  data-checked={isChecked(block)}
                >
                  <input
                    type="checkbox"
                    className="note-check-box"
                    checked={isChecked(block)}
                    disabled={!onToggle || !block.id}
                    onChange={(event) =>
                      onToggle?.(block, event.target.checked)
                    }
                  />
                  <span className="note-check-text">
                    <Line block={block} partnerName={partnerName} />
                  </span>
                </label>
              </li>
            ))}
          </ul>
        );
      })}
    </div>
  );
}
