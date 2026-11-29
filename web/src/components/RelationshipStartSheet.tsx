import { type FormEvent, type RefObject, useState } from 'react';
import { localDateInputValue } from '../client/dateInput';
import {
  type RelationshipStart,
  relationshipStartOf,
  useRelationshipStart,
} from '../client/relationshipStart';
import { useTranslation } from '../i18n';
import { NativeDateField } from './NativeDateField';
import { PreferenceSwitch } from './PreferenceSwitch';
import { ProblemState } from './ProblemState';
import { ShortTaskSheet } from './ShortTaskSheet';
import { UiState } from './UiState';

/** Since when the two are together: the date and whether it is shown. */
export function RelationshipStartSheet({
  open,
  onClose,
  restoreFocusRef,
  ...owner
}: {
  open: boolean;
  onClose: () => void;
  restoreFocusRef?: RefObject<HTMLElement | null>;
  apiBaseUrl: string;
  accessToken: string;
  spaceId: string;
}) {
  const { t } = useTranslation();
  const { query, save } = useRelationshipStart(owner);
  return (
    <ShortTaskSheet
      open={open}
      title={t('profiles.relationshipStartLabel')}
      restoreFocusRef={restoreFocusRef}
      isCloseBlocked={save.isPending}
      onClose={() => {
        save.reset();
        onClose();
      }}
    >
      {!open ? null : query.data ? (
        <StartForm
          start={relationshipStartOf(query.data)}
          pending={save.isPending}
          error={save.error}
          onSave={(next) => save.mutate(next, { onSuccess: onClose })}
        />
      ) : query.error ? (
        <ProblemState
          error={query.error}
          onRetry={() => void query.refetch()}
        />
      ) : (
        <UiState kind="loading" title={t('profiles.loading')} />
      )}
    </ShortTaskSheet>
  );
}

function StartForm({
  start,
  pending,
  error,
  onSave,
}: {
  start: RelationshipStart;
  pending: boolean;
  error: unknown;
  onSave: (next: RelationshipStart) => void;
}) {
  const { t } = useTranslation();
  // Taken once: a save of the other person must not replace what is typed here.
  const [draft, setDraft] = useState(start);
  return (
    <form
      className="form-grid"
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (!pending) onSave(draft);
      }}
    >
      <NativeDateField
        id="relationship-started-on"
        name="relationshipStartedOn"
        label={t('profiles.startDate')}
        value={draft.startedOn}
        max={localDateInputValue()}
        disabled={pending}
        onChange={(event) => {
          const startedOn = event.target.value;
          setDraft((current) => ({ ...current, startedOn }));
        }}
      />
      <PreferenceSwitch
        label={t('profiles.relationshipDurationLabel')}
        description={t('profiles.relationshipDurationHelp')}
        checked={draft.showDuration}
        disabled={pending}
        onCheckedChange={(showDuration) =>
          setDraft((current) => ({ ...current, showDuration }))
        }
      />
      {error ? <ProblemState error={error as Error} /> : null}
      <div className="form-actions">
        <button type="submit" disabled={pending} aria-busy={pending}>
          {t(pending ? 'common.saving' : 'common.done')}
        </button>
      </div>
    </form>
  );
}
