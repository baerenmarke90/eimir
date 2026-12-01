import type { ComponentProps } from 'react';
import type { SharedNoteDetail } from '../api/generated/models/SharedNoteDetail';
import { authorFirstName } from '../client/authorPresentation';
import { formatRelativeTime } from '../client/formatRecency';
import { noteProgress } from '../client/noteText';
import { personRoleResolver } from '../client/personColours';
import { useTranslation } from '../i18n';
import { NoteText } from './NoteText';
import { PartnerMarker } from './PartnerMarker';
import './SharedNotes.css';

/** The other person in a note's words, for highlights read aloud. */
export function notePartnerName(
  note: Pick<SharedNoteDetail, 'creator' | 'editor'>,
  accountId: string,
  fallback: string,
): string {
  const isPartner = personRoleResolver(accountId);
  const person = [note.creator, note.editor].find(
    (candidate) => candidate && isPartner(candidate.id) === 'partner',
  );
  return person ? authorFirstName(person) : fallback;
}

/** The reading rendering of a shared note. */
export function NoteBody({
  note,
  accountId,
  ...boxes
}: {
  note: Pick<SharedNoteDetail, 'body' | 'blocks' | 'creator' | 'editor'>;
  accountId: string;
} & Pick<ComponentProps<typeof NoteText>, 'checked' | 'onToggle'>) {
  const { t } = useTranslation();
  return (
    <div className="shared-note-body">
      <NoteText
        note={note}
        partnerName={notePartnerName(
          note,
          accountId,
          t('m5s5.today.relationshipSignal.partnerFallback'),
        )}
        {...boxes}
      />
    </div>
  );
}

/** Who changed the note last and when, with the person's own colour. */
export function NoteEditorLine({
  note,
  accountId,
  variant = 'edited',
}: {
  note: Pick<SharedNoteDetail, 'creator' | 'editor' | 'editedAt'>;
  accountId: string;
  variant?: 'edited' | 'changed' | 'card';
}) {
  const { t } = useTranslation();
  const person = note.editor ?? note.creator;
  const role = personRoleResolver(accountId)(person.id);
  const when = formatRelativeTime(note.editedAt, t);
  const own = role === 'own';
  // Your own edits are quiet: only when. The name and marker appear when the
  // partner changed the note, so what is new from them stands out.
  return (
    <p className="shared-note-meta">
      {own ? null : <PartnerMarker name={person.displayName} role={role} />}
      <span>
        {own
          ? variant === 'changed'
            ? t('sharedNotes.changedAt', { when })
            : when
          : t(
              variant === 'card'
                ? 'sharedNotes.cardBy'
                : variant === 'edited'
                  ? 'sharedNotes.editedBy'
                  : 'sharedNotes.changedBy',
              { name: authorFirstName(person), when },
            )}
      </span>
    </p>
  );
}

/**
 * Who wrote the note matters only once someone else changed it; while the
 * author is also the last editor the editor line already says everything.
 */
export function NoteCreatorLine({
  note,
  accountId,
}: {
  note: Pick<SharedNoteDetail, 'creator' | 'editor'>;
  accountId: string;
}) {
  const { t } = useTranslation();
  if (!note.editor || note.editor.id === note.creator.id) return null;
  const role = personRoleResolver(accountId)(note.creator.id);
  return (
    <p className="shared-note-meta">
      {role === 'own' ? null : (
        <PartnerMarker name={note.creator.displayName} role={role} />
      )}
      <span>
        {role === 'own'
          ? t('sharedNotes.writtenByYou')
          : t('sharedNotes.writtenBy', {
              name: authorFirstName(note.creator),
            })}
      </span>
    </p>
  );
}

/** How many boxes are ticked, as a bar; the numbers are said, not drawn. */
export function NoteProgress({
  note,
}: {
  note: Pick<SharedNoteDetail, 'body' | 'blocks'>;
}) {
  const { t } = useTranslation();
  const progress = noteProgress(note);
  if (!progress) return null;
  return (
    <span
      className="shared-note-progress"
      role="img"
      aria-label={t('sharedNotes.progress', {
        done: progress.done,
        total: progress.total,
      })}
    >
      <span
        style={{ inlineSize: `${(progress.done / progress.total) * 100}%` }}
      />
    </span>
  );
}
