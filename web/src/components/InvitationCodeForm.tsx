import { type FormEvent, useEffect, useRef, useState } from 'react';
import type { ResolvedInvitationView } from '../api/generated/models/ResolvedInvitationView';
import { resolveInvitation } from '../client/invitations';
import { ClientProblemError } from '../client/problemDetails';
import { useInlineFieldError } from '../client/useInlineFieldError';
import { useTranslation } from '../i18n';
import { ProblemState } from './ProblemState';

/** Type a code received from the partner; continues like an opened link. */
export function InvitationCodeForm({
  apiBaseUrl,
  onResolved,
  onBack,
}: {
  apiBaseUrl: string;
  onResolved: (invitation: ResolvedInvitationView) => void;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<unknown>(null);
  const { error, errorId, fieldProps } = useInlineFieldError({
    missing: t('invitationEntry.codeMissing'),
  });
  useEffect(() => input.current?.focus(), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const code = String(new FormData(event.currentTarget).get('code')).trim();
    setPending(true);
    setProblem(null);
    try {
      onResolved(await resolveInvitation(apiBaseUrl, { code }));
    } catch (caught) {
      setProblem(caught);
      setPending(false);
      input.current?.focus();
    }
  }

  const status =
    problem instanceof ClientProblemError ? problem.status : undefined;
  return (
    <>
      <div className="entry-heading">
        <h2>{t('invitationEntry.enterCode')}</h2>
        <p className="muted">{t('invitationEntry.codeBody')}</p>
      </div>
      <form
        className="form-grid login-form"
        onSubmit={(event) => void submit(event)}
      >
        <div className="field-group">
          <label htmlFor="invitation-code">
            {t('invitationEntry.codeLabel')}
          </label>
          <input
            ref={input}
            id="invitation-code"
            name="code"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            enterKeyHint="go"
            required
            maxLength={24}
            placeholder={t('invitationEntry.codePlaceholder')}
            {...fieldProps}
          />
          {error ? (
            <p id={errorId} className="field-error" role="alert">
              {error}
            </p>
          ) : null}
        </div>
        <p className="login-hint">{t('invitationEntry.codeHelp')}</p>
        {status === 422 || status === 429 ? (
          <div className="inline-message inline-message-error" role="alert">
            <span>
              {t(
                status === 422
                  ? 'invitationEntry.codeInvalid'
                  : 'invitationEntry.codeLimited',
              )}
            </span>
          </div>
        ) : problem ? (
          <ProblemState error={problem} />
        ) : null}
        <button type="submit" disabled={pending} aria-busy={pending}>
          {t(
            pending
              ? 'invitationEntry.codeChecking'
              : 'invitationEntry.codeContinue',
          )}
        </button>
        <button type="button" className="tertiary" onClick={onBack}>
          {t('invitationEntry.back')}
        </button>
      </form>
    </>
  );
}
