import { useEffect, useRef, useState } from 'react';
import type { EmailClaimView } from '../api/generated/models/EmailClaimView';
import { decideEmailClaim, inspectEmailClaim } from '../client/invitations';
import { ClientProblemError } from '../client/problemDetails';
import { useTranslation } from '../i18n';
import { ProblemState } from './ProblemState';
import { UiState } from './UiState';

type Outcome = 'confirmed' | 'declined';

/**
 * The mailbox owner decides whether the address belongs to the named Account.
 * Nothing happens by merely opening the link: a stranger could have typed it.
 */
export function EmailClaimEntry({
  apiBaseUrl,
  token,
  onClose,
}: {
  apiBaseUrl: string;
  token: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [claim, setClaim] = useState<EmailClaimView | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const [pending, setPending] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [attempt, setAttempt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt repeats the read after a retry
  useEffect(() => {
    let current = true;
    setProblem(null);
    inspectEmailClaim(apiBaseUrl, token).then(
      (view) => current && setClaim(view),
      (error) => current && setProblem(error),
    );
    return () => {
      current = false;
    };
  }, [apiBaseUrl, token, attempt]);

  useEffect(() => {
    if (claim || outcome) heading.current?.focus();
  }, [claim, outcome]);

  async function decide(accept: boolean) {
    if (pending) return;
    setPending(true);
    setProblem(null);
    try {
      await decideEmailClaim(apiBaseUrl, token, accept);
      setOutcome(accept ? 'confirmed' : 'declined');
    } catch (error) {
      setProblem(error);
    } finally {
      setPending(false);
    }
  }

  const close = (
    <button type="button" onClick={onClose}>
      {t('invitationEntry.claimClose')}
    </button>
  );

  if (outcome)
    return (
      <>
        <div className="entry-heading" role="status">
          <h2 ref={heading} tabIndex={-1}>
            {t(
              outcome === 'confirmed'
                ? 'invitationEntry.claimConfirmed'
                : 'invitationEntry.claimDeclined',
            )}
          </h2>
          <p className="muted">
            {t(
              outcome === 'confirmed'
                ? 'invitationEntry.claimConfirmedBody'
                : 'invitationEntry.claimDeclinedBody',
            )}
          </p>
        </div>
        {close}
      </>
    );

  if (problem instanceof ClientProblemError) {
    if (problem.status === 409)
      return (
        <>
          <UiState
            kind="error"
            title={t('invitationEntry.claimTaken')}
            body={t('invitationEntry.claimTakenBody')}
          />
          {close}
        </>
      );
    if (problem.status === 422)
      return (
        <>
          <UiState
            kind="error"
            title={t('invitationEntry.claimInvalid')}
            body={t('invitationEntry.claimInvalidBody')}
          />
          {close}
        </>
      );
  }
  if (problem && !claim)
    return (
      <ProblemState
        error={problem}
        onRetry={() => setAttempt((value) => value + 1)}
      />
    );
  if (!claim)
    return <UiState kind="loading" title={t('invitationEntry.claimLoading')} />;

  return (
    <>
      <div className="entry-heading">
        <h2 ref={heading} tabIndex={-1}>
          {t('invitationEntry.claimTitle')}
        </h2>
        <p>
          {claim.partnerName
            ? t('invitationEntry.claimBodyPartner', {
                name: claim.accountName,
                partner: claim.partnerName,
              })
            : t('invitationEntry.claimBody', { name: claim.accountName })}
        </p>
        <p className="muted">{t('invitationEntry.claimWarning')}</p>
      </div>
      {problem ? <ProblemState error={problem} /> : null}
      <div className="form-grid">
        <button
          type="button"
          disabled={pending}
          aria-busy={pending}
          onClick={() => void decide(true)}
        >
          {t('invitationEntry.claimConfirm')}
        </button>
        <button
          type="button"
          className="secondary"
          disabled={pending}
          onClick={() => void decide(false)}
        >
          {t('invitationEntry.claimDecline')}
        </button>
      </div>
    </>
  );
}
