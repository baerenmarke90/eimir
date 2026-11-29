import { type RefObject, useEffect, useRef, useState } from 'react';
import { useTranslation } from '../i18n';
import { ProblemState } from './ProblemState';
import { SharedContentSheet } from './SharedContentSheet';
import type { ShortTaskSheetHandle } from './ShortTaskSheet';

/** The shared note of a Place: one field, with the usual draft protection. */
export function PlaceNoteSheet({
  open,
  note,
  isPending,
  error,
  restoreFocusRef,
  onSave,
  onClose,
}: {
  open: boolean;
  note: string | null;
  isPending: boolean;
  error: unknown;
  restoreFocusRef: RefObject<HTMLElement | null>;
  onSave: (note: string | null) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(note ?? '');
  const field = useRef<HTMLTextAreaElement>(null);
  const sheet = useRef<ShortTaskSheetHandle>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    // A refresh behind the open sheet never replaces what is being written.
    if (open && !wasOpen.current) setDraft(note ?? '');
    wasOpen.current = open;
  }, [open, note]);
  return (
    <SharedContentSheet
      open={open}
      title={t('m5s3.place.goodToKnow')}
      isDirty={draft.trim() !== (note ?? '').trim()}
      isPending={isPending}
      initialFocusRef={field}
      restoreFocusRef={restoreFocusRef}
      sheetRef={sheet}
      onClose={onClose}
    >
      {(requestClose) => (
        <form
          className="form-grid free-composer"
          onSubmit={(event) => {
            event.preventDefault();
            if (!isPending) onSave(draft.trim() || null);
          }}
        >
          <label className="sr-only" htmlFor="place-note">
            {t('m5s3.place.goodToKnow')}
          </label>
          <textarea
            ref={field}
            id="place-note"
            rows={5}
            value={draft}
            disabled={isPending}
            placeholder={t('m5s3.place.notePlaceholder')}
            onChange={(event) => setDraft(event.target.value)}
          />
          {error ? <ProblemState error={error as Error} /> : null}
          <button type="submit" disabled={isPending}>
            {t(isPending ? 'common.saving' : 'common.save')}
          </button>
          <button
            type="button"
            className="tertiary"
            disabled={isPending}
            onClick={requestClose}
          >
            {t('common.cancel')}
          </button>
        </form>
      )}
    </SharedContentSheet>
  );
}
