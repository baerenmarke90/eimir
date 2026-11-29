import { useEffect, useRef, useState } from 'react';
import { acceptInvitation } from '../client/invitations';
import { ClientProblemError } from '../client/problemDetails';
import { useTranslation } from '../i18n';
import { haptic } from '../motion/haptics';
import { ProblemState } from './ProblemState';

/** One tap for a signed-in person. Opening a link never joins by itself. */
export function InvitationConfirm({
  apiBaseUrl,
  accessToken,
  accountName,
  inviterName,
  token,
  onJoined,
  onClose,
}: {
  apiBaseUrl: string;
  accessToken: string;
  accountName: string;
  inviterName: string;
  token: string;
  onJoined: (spaceId: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<unknown>(null);

  // Another link or an ended session may have replaced this question.
  const asked = useRef(true);
  useEffect(() => {
    asked.current = true;
    return () => {
      asked.current = false;
    };
  }, []);

  async function join() {
    if (pending) return;
    setPending(true);
    setProblem(null);
    try {
      const membership = await acceptInvitation(apiBaseUrl, accessToken, token);
      if (!asked.current) return;
      haptic('success');
      onJoined(membership.spaceId);
    } catch (error) {
      if (!asked.current) return;
      setProblem(error);
      setPending(false);
    }
  }

  const code = problem instanceof ClientProblemError ? problem.code : null;
  const message =
    code === 'CANNOT_ACCEPT_OWN_INVITATION'
      ? t('invitationEntry.ownInvitation')
      : code === 'ACCOUNT_ALREADY_MEMBER'
        ? t('invitationEntry.alreadyMember')
        : code === 'INVITATION_INVALID' || code === 'SPACE_FULL'
          ? `${t('invitationEntry.invalidTitle')}. ${t('invitationEntry.invalidBody')}`
          : null;

  return (
    <>
      <div className="entry-heading">
        <h2 id="identity-entry-heading">
          {t('invitationEntry.title', { name: inviterName })}
        </h2>
        <p>{t('invitationEntry.signedInAs', { name: accountName })}</p>
        <p className="muted">{t('invitationEntry.confirmBody')}</p>
      </div>
      {message ? (
        <div className="inline-message inline-message-error" role="alert">
          <span>{message}</span>
        </div>
      ) : problem ? (
        <ProblemState error={problem} />
      ) : null}
      <div className="form-grid">
        {message ? null : (
          <button
            type="button"
            disabled={pending}
            aria-busy={pending}
            onClick={() => void join()}
          >
            {t(pending ? 'invitationEntry.joining' : 'invitationEntry.join')}
          </button>
        )}
        <button
          type="button"
          className="secondary"
          disabled={pending}
          onClick={onClose}
        >
          {t('invitationEntry.notNow')}
        </button>
      </div>
    </>
  );
}
