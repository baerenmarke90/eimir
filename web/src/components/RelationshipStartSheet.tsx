import { type FormEvent, type RefObject, useEffect, useState } from 'react';
import type { SpaceProfileView } from '../api/generated/models/SpaceProfileView';
import { localDateInputValue } from '../client/dateInput';
import { clientProblemKind } from '../client/problemDetails';
import {
  formatStart,
  type RelationshipStart,
  relationshipStartOf,
  useRelationshipStart,
} from '../client/relationshipStart';
import { useTranslation } from '../i18n';
import { NativeDateField } from './NativeDateField';
import { PreferenceSwitch } from './PreferenceSwitch';
import { ProblemState } from './ProblemState';
import { SharedContentSheet } from './SharedContentSheet';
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
  const { query, save, current: latest } = useRelationshipStart(owner);
  // What the person sees, and only what they changed in it. A newer state of the
  // other person moves in silently as long as nothing was changed here.
  const [base, setBase] = useState<SpaceProfileView | null>(null);
  const [changes, setChanges] = useState<Partial<RelationshipStart>>({});
  const [conflict, setConflict] = useState(false);
  const { data } = query;
  const touched = Object.keys(changes).length > 0;
  const { reset } = save;
  useEffect(() => {
    if (!open) {
      setBase(null);
      setChanges({});
      setConflict(false);
      reset();
    } else if (data && !touched) setBase(data);
  }, [open, data, touched, reset]);

  const start = base ? relationshipStartOf(base) : null;
  const draft = start ? { ...start, ...changes } : null;
  const dirty =
    start !== null &&
    draft !== null &&
    (draft.startedOn !== start.startedOn ||
      draft.showDuration !== start.showDuration);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!base || !draft || save.isPending) return;
    setConflict(false);
    save.mutate(
      { next: draft, base },
      {
        onSuccess: onClose,
        onError: (error) => {
          if (clientProblemKind(error) !== 'conflict') return;
          // Show theirs; the next save is a decision with both in sight.
          setConflict(true);
          setBase((shown) => latest() ?? shown);
        },
      },
    );
  }

  return (
    <SharedContentSheet
      open={open}
      title={t('profiles.relationshipStartLabel')}
      isDirty={dirty}
      isPending={save.isPending}
      restoreFocusRef={restoreFocusRef}
      onClose={onClose}
    >
      {() =>
        !open ? null : draft ? (
          <form className="form-grid" onSubmit={submit}>
            <NativeDateField
              id="relationship-started-on"
              name="relationshipStartedOn"
              label={t('profiles.startDate')}
              value={draft.startedOn}
              max={localDateInputValue()}
              disabled={save.isPending}
              onChange={(event) => {
                const startedOn = event.target.value;
                setChanges((current) => ({ ...current, startedOn }));
              }}
            />
            <PreferenceSwitch
              label={t('profiles.relationshipDurationLabel')}
              description={t('profiles.relationshipDurationHelp')}
              checked={draft.showDuration}
              disabled={save.isPending}
              onCheckedChange={(showDuration) =>
                setChanges((current) => ({ ...current, showDuration }))
              }
            />
            {conflict ? (
              <div role="alert">
                <p>{t('profiles.startConflict')}</p>
                {start?.startedOn && start.startedOn !== draft.startedOn ? (
                  <p>
                    {t('profiles.startConflictDate', {
                      date: formatStart(start.startedOn),
                    })}
                  </p>
                ) : null}
              </div>
            ) : save.error ? (
              <ProblemState error={save.error} />
            ) : null}
            <div className="form-actions">
              <button
                type="submit"
                disabled={save.isPending}
                aria-busy={save.isPending}
              >
                {t(save.isPending ? 'common.saving' : 'common.done')}
              </button>
            </div>
          </form>
        ) : query.error ? (
          <ProblemState
            error={query.error}
            onRetry={() => void query.refetch()}
          />
        ) : (
          <UiState kind="loading" title={t('profiles.loading')} />
        )
      }
    </SharedContentSheet>
  );
}
