import type { NoteColor } from '../api/generated/models/NoteColor';
import { NOTE_COLORS } from '../client/sharedNotes';
import { useTranslation } from '../i18n';
import './NoteColors.css';

/** Six calm paper colours; a native radio group, so arrow keys and readers work. */
export function NoteColorPicker({
  value,
  disabled,
  onChange,
}: {
  value: NoteColor;
  disabled?: boolean;
  onChange: (color: NoteColor) => void;
}) {
  const { t } = useTranslation();
  return (
    <fieldset className="note-colors" disabled={disabled}>
      <legend className="sr-only">{t('noteText.color.label')}</legend>
      {NOTE_COLORS.map((color) => (
        <label key={color} className="note-color" data-note-color={color}>
          <input
            type="radio"
            name="note-color"
            className="sr-only"
            value={color}
            checked={value === color}
            onChange={() => onChange(color)}
          />
          <span className="note-color-dot" aria-hidden="true" />
          <span className="sr-only">{t(`noteText.color.${color}`)}</span>
        </label>
      ))}
    </fieldset>
  );
}
