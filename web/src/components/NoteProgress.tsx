import { type NoteTextSource, noteProgress } from '../client/noteText';
import { useTranslation } from '../i18n';
import './NoteColors.css';

/** How many boxes are ticked, as a bar; the numbers are said, not drawn. */
export function NoteProgress({ note }: { note: NoteTextSource }) {
  const { t } = useTranslation();
  const progress = noteProgress(note);
  if (!progress) return null;
  return (
    <span
      className="note-progress"
      role="img"
      aria-label={t('noteText.progress', {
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
