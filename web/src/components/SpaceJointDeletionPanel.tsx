import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, type KeyboardEvent, useRef, useState } from 'react';
import type { SpacesApi } from '../api/generated/apis/SpacesApi';
import { SpaceDeletionConfirmationConfirmationEnum } from '../api/generated/models/SpaceDeletionConfirmation';
import { normalizeClientError } from '../client/problemDetails';
import { openAppWithoutSpace } from '../client/spaceExit';
import {
  releaseEditorHistoryForDocumentNavigation,
  useEditorHistoryEntry,
} from '../client/useEditorHistoryEntry';
import { usePartnerText } from '../client/partnerNickname';
import { resolvedLocale, useTranslation } from '../i18n';
import { ProblemState } from './ProblemState';
import { containModalTabFocus, useModalLifecycle } from './useModalLifecycle';
import './SpaceOffboardingPanel.css';

const CONFIRMATION = {
  confirmation: SpaceDeletionConfirmationConfirmationEnum.DELETE_SPACE,
};

/** Both partners delete their shared Space together (#2405). */
export function SpaceJointDeletionPanel({
  spacesApi,
  spaceId,
  onSpaceDeleted = openAppWithoutSpace,
}: {
  spacesApi: SpacesApi;
  spaceId: string;
  /** Test override of the navigation out of the deleted Space. */
  onSpaceDeleted?: typeof openAppWithoutSpace;
}) {
  const { t } = useTranslation();
  const partnerText = usePartnerText();
  const queryClient = useQueryClient();
  const queryKey = ['space', spaceId, 'deletion-proposal'];
  const [dialog, setDialog] = useState<'propose' | 'agree' | null>(null);
  const [typed, setTyped] = useState('');
  const dialogRef = useRef<HTMLElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  const state = useQuery({
    queryKey,
    queryFn: () => spacesApi.getSpaceDeletionProposal({ spaceId }),
    retry: false,
  });

  const change = useMutation({
    mutationFn: async (action: 'propose' | 'agree' | 'end') => {
      try {
        if (action === 'agree') {
          await spacesApi.agreeToSpaceDeletion({
            spaceId,
            spaceDeletionConfirmation: CONFIRMATION,
          });
          return null;
        }
        return await (action === 'propose'
          ? spacesApi.proposeSpaceDeletion({
              spaceId,
              spaceDeletionConfirmation: CONFIRMATION,
            })
          : spacesApi.endSpaceDeletionProposal({ spaceId }));
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    onSuccess: async (next) => {
      if (next !== null) {
        queryClient.setQueryData(queryKey, next);
        setDialog(null);
        setTyped('');
        return;
      }
      // The dialog's history entry must not run a Back that competes with
      // the document navigation that follows.
      await releaseEditorHistoryForDocumentNavigation();
      setDialog(null);
      await onSpaceDeleted(queryClient);
    },
    // The partner may have answered or withdrawn meanwhile.
    onError: () => void queryClient.invalidateQueries({ queryKey }),
  });

  useModalLifecycle({ active: dialog !== null, initialFocusRef: cancelRef });
  useEditorHistoryEntry({
    isActive: dialog !== null,
    isDirty: false,
    isCloseBlocked: change.isPending,
    onClose: close,
    onDiscardRequested: close,
  });

  function open(next: 'propose' | 'agree') {
    change.reset();
    setTyped('');
    setDialog(next);
  }

  function close() {
    if (change.isPending) return;
    setDialog(null);
    setTyped('');
    change.reset();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    containModalTabFocus(event, dialogRef.current);
  }

  const phrase = t('spaceJointDeletion.confirmPhrase');

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (typed !== phrase || change.isPending || dialog === null) return;
    change.mutate(dialog);
  }

  const proposal = state.data?.proposal ?? null;
  // Without a partner there is nobody to decide with; leaving stays available.
  if (!state.data || (!proposal && !state.data.canPropose)) return null;

  const until = proposal
    ? new Intl.DateTimeFormat(resolvedLocale(), { dateStyle: 'long' }).format(
        proposal.expiresAt,
      )
    : '';
  const mine = proposal?.proposedByMe ?? false;

  return (
    <>
      <section
        className="form-card space-offboarding-panel"
        aria-labelledby="space-joint-deletion-title"
      >
        <div className="space-offboarding-copy">
          <h3 id="space-joint-deletion-title">
            {t('spaceJointDeletion.title')}
          </h3>
          <p>
            {proposal
              ? partnerText(
                  mine
                    ? 'spaceJointDeletion.waiting'
                    : 'spaceJointDeletion.asked',
                  { date: until },
                )
              : partnerText('spaceJointDeletion.intro')}
          </p>
        </div>
        {change.error && dialog === null ? (
          <ProblemState error={change.error} />
        ) : null}
        <div className="form-actions space-joint-deletion-actions">
          {proposal ? (
            <button
              type="button"
              className="secondary"
              disabled={change.isPending}
              onClick={() => change.mutate('end')}
            >
              {t(
                mine
                  ? 'spaceJointDeletion.withdraw'
                  : 'spaceJointDeletion.decline',
              )}
            </button>
          ) : null}
          {proposal && mine ? null : (
            <button
              type="button"
              className="space-exit-button"
              disabled={change.isPending}
              onClick={() => open(proposal ? 'agree' : 'propose')}
            >
              {t(
                proposal
                  ? 'spaceJointDeletion.agree'
                  : 'spaceJointDeletion.propose',
              )}
            </button>
          )}
        </div>
      </section>

      {dialog ? (
        <div className="space-offboarding-backdrop" role="presentation">
          <section
            ref={dialogRef}
            className="modal-card space-offboarding-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="space-joint-deletion-dialog-title"
            aria-describedby="space-joint-deletion-dialog-description"
            onKeyDown={handleKeyDown}
          >
            <form onSubmit={submit} className="form-grid">
              <div className="space-offboarding-dialog-head">
                <h2 id="space-joint-deletion-dialog-title">
                  {t(
                    dialog === 'agree'
                      ? 'spaceJointDeletion.agreeTitle'
                      : 'spaceJointDeletion.proposeTitle',
                  )}
                </h2>
              </div>
              <p id="space-joint-deletion-dialog-description">
                {(dialog === 'agree' ? t : partnerText)(
                  dialog === 'agree'
                    ? 'spaceJointDeletion.agreeIntro'
                    : 'spaceJointDeletion.proposeIntro',
                )}
              </p>
              <ul className="space-offboarding-consequences">
                <li>{partnerText('spaceJointDeletion.consequenceContent')}</li>
                <li>{t('spaceJointDeletion.consequenceAccounts')}</li>
                <li>{t('spaceJointDeletion.consequencePro')}</li>
                <li>{t('spaceJointDeletion.consequenceCopy')}</li>
              </ul>
              <p>{t('spaceJointDeletion.confirmInstruction', { phrase })}</p>
              <p className="space-confirmation-phrase" aria-hidden="true">
                <code>{phrase}</code>
              </p>
              <div className="field-group">
                <label htmlFor="space-joint-deletion-confirmation">
                  {t('spaceOffboarding.confirmLabel')}
                </label>
                <input
                  id="space-joint-deletion-confirmation"
                  value={typed}
                  onChange={(event) => setTyped(event.currentTarget.value)}
                  autoComplete="off"
                  spellCheck={false}
                  disabled={change.isPending}
                />
              </div>
              {change.error ? <ProblemState error={change.error} /> : null}
              <div className="form-actions space-offboarding-actions">
                <button
                  ref={cancelRef}
                  type="button"
                  className="secondary"
                  onClick={close}
                  disabled={change.isPending}
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  className="space-exit-button"
                  disabled={typed !== phrase || change.isPending}
                >
                  {t(
                    dialog === 'agree'
                      ? 'spaceJointDeletion.agreeSubmit'
                      : 'spaceJointDeletion.proposeSubmit',
                  )}
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : null}
    </>
  );
}
