import { useMutation } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { noteEmailAddress } from '../client/invitations';
import { useInlineFieldError } from '../client/useInlineFieldError';
import { useTranslation } from '../i18n';
import { MailMark } from './ProviderChoices';

/** The address noted while joining: send its link again or correct it. */
export function PendingEmail({
  apiBaseUrl,
  accessToken,
  email,
  onChanged,
}: {
  apiBaseUrl: string;
  accessToken: string;
  /** Null when there is none yet, or its owner refused it. */
  email: string | null;
  onChanged: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const [changing, setEditing] = useState(false);
  const editing = changing || email === null;
  const { error, errorId, fieldProps } = useInlineFieldError({
    missing: t('login.emailMissing'),
    mismatch: t('login.emailInvalid'),
  });
  const send = useMutation({
    mutationFn: (address: string) =>
      noteEmailAddress(apiBaseUrl, accessToken, address),
    onSuccess: () => setEditing(false),
    // Confirmed in the meantime or changed: show what the server knows now.
    onSettled: () => onChanged(),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    send.mutate(String(new FormData(event.currentTarget).get('email')));
  }

  return (
    <li className="sign-in-method">
      <span className="sign-in-method-icon">
        <MailMark />
      </span>
      <span className="sign-in-method-copy">
        <strong>{t('invitationEntry.pendingTitle')}</strong>
        <span>
          {email === null
            ? t('invitationEntry.pendingNone')
            : t('invitationEntry.pendingNote', { email })}
        </span>
        {send.isSuccess ? (
          <span role="status">{t('invitationEntry.pendingSent')}</span>
        ) : null}
        {send.isError ? (
          <span role="alert">{t('invitationEntry.pendingFailed')}</span>
        ) : null}
      </span>
      {editing ? (
        <form className="form-grid" onSubmit={submit}>
          <div className="field-group">
            <label htmlFor="pending-email">{t('login.email')}</label>
            <input
              id="pending-email"
              name="email"
              type="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              defaultValue={email ?? ''}
              required
              {...fieldProps}
            />
            {error ? (
              <p id={errorId} className="field-error" role="alert">
                {error}
              </p>
            ) : null}
          </div>
          <button
            type="submit"
            disabled={send.isPending}
            aria-busy={send.isPending}
          >
            {t(
              send.isPending
                ? 'invitationEntry.pendingSending'
                : 'invitationEntry.pendingSave',
            )}
          </button>
          {email !== null ? (
            <button
              type="button"
              className="tertiary"
              onClick={() => setEditing(false)}
            >
              {t('common.cancel')}
            </button>
          ) : null}
        </form>
      ) : (
        <>
          <button
            type="button"
            className="secondary sign-in-method-action"
            disabled={send.isPending}
            onClick={() => email !== null && send.mutate(email)}
          >
            {t('invitationEntry.pendingResend')}
          </button>
          <button
            type="button"
            className="tertiary sign-in-method-action"
            disabled={send.isPending}
            onClick={() => setEditing(true)}
          >
            {t('invitationEntry.pendingChange')}
          </button>
        </>
      )}
    </li>
  );
}
