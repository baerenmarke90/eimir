import { useQueryClient } from '@tanstack/react-query';
import { type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import { InvitationsApi } from '../api/generated/apis/InvitationsApi';
import type { IssuedInvitationView } from '../api/generated/models/IssuedInvitationView';
import { Configuration } from '../client/apiConfiguration';
import { isCapacitorNativePlatform } from '../client/config';
import { canShare, shareInvitation } from '../client/invitationShare';
import { buildInvitationLink } from '../client/invitationLink';
import {
  type InvitationOwner,
  invitationDate,
  spaceInvitationsQueryKey,
} from '../client/partnerInvitations';
import { normalizeClientError } from '../client/problemDetails';
import { useTranslation } from '../i18n';
import { haptic } from '../motion/haptics';
import { ProblemState } from './ProblemState';
import './PartnerInvitationSheet.css';
import { ShortTaskSheet, type ShortTaskSheetHandle } from './ShortTaskSheet';

/**
 * Creates one invitation and hands over its link and code. Both plaintext values
 * live only here: they are gone once the sheet closes or the Account or Space changes.
 */
export function PartnerInvitationSheet({
  open,
  onClose,
  restoreFocusRef,
  ...owner
}: InvitationOwner & {
  open: boolean;
  onClose: () => void;
  restoreFocusRef?: RefObject<HTMLElement | null>;
}) {
  const { t } = useTranslation();
  const sheet = useRef<ShortTaskSheetHandle>(null);
  // The link of a creation in flight exists only here: it must arrive first.
  const [pending, setPending] = useState(false);
  return (
    <ShortTaskSheet
      ref={sheet}
      open={open}
      title={t('partnerConnection.title')}
      restoreFocusRef={restoreFocusRef}
      isCloseBlocked={pending}
      onClose={onClose}
    >
      {open ? (
        <InvitationTask
          key={`${owner.accountId}:${owner.spaceId}`}
          {...owner}
          onPending={setPending}
          onDone={() => sheet.current?.requestClose()}
        />
      ) : null}
    </ShortTaskSheet>
  );
}

function InvitationTask({
  apiBaseUrl,
  accessToken,
  spaceId,
  onPending,
  onDone,
}: InvitationOwner & {
  onPending: (pending: boolean) => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [replaces] = useState(
    () =>
      (queryClient.getQueryData<unknown[]>(spaceInvitationsQueryKey(spaceId))
        ?.length ?? 0) > 0,
  );
  const [issued, setIssued] = useState<IssuedInvitationView | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState<'link' | 'code' | 'failed' | null>(null);
  useEffect(() => {
    if (copied === 'failed') field.current?.focus();
  }, [copied]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    onPending(pending);
    return () => onPending(false);
  }, [pending, onPending]);
  const invitationsApi = useMemo(
    () =>
      new InvitationsApi(
        new Configuration({
          basePath: apiBaseUrl,
          headers: { Authorization: `Bearer ${accessToken}` },
        }),
      ),
    [accessToken, apiBaseUrl],
  );
  const link = issued
    ? buildInvitationLink(
        isCapacitorNativePlatform() ? apiBaseUrl : window.location.origin,
        issued.token,
      )
    : '';

  async function create() {
    setPending(true);
    setError(null);
    try {
      setIssued(
        await invitationsApi.createInvitationApiV1SpacesSpaceIdInvitationsPost({
          spaceId,
        }),
      );
      // Sending an invitation is Feedback `success` after the server issued
      // it (Motion Contract 4.10, 4.12).
      haptic('success');
      setCopied(null);
      void queryClient.invalidateQueries({
        queryKey: spaceInvitationsQueryKey(spaceId),
      });
    } catch (caught) {
      setError(await normalizeClientError(caught));
    } finally {
      setPending(false);
    }
  }

  async function copy(what: 'link' | 'code', text: string) {
    try {
      if (!navigator.clipboard?.writeText)
        throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(text);
      setCopied(what);
    } catch {
      setCopied('failed');
    }
  }

  async function share() {
    try {
      await shareInvitation(link);
    } catch {
      await copy('link', link);
    }
  }

  if (!issued)
    return (
      <>
        <p>
          {t(
            replaces
              ? 'partnerConnection.introReplace'
              : 'partnerConnection.intro',
          )}
        </p>
        {error ? <ProblemState error={error} /> : null}
        <div className="form-actions">
          <button
            type="button"
            onClick={() => void create()}
            disabled={pending}
            aria-busy={pending}
          >
            {t(
              pending
                ? 'partnerConnection.creating'
                : 'partnerConnection.create',
            )}
          </button>
        </div>
      </>
    );

  return (
    <>
      <p>{t('partnerConnection.issuedBody')}</p>
      <div className="form-actions">
        {canShare() ? (
          <button type="button" onClick={() => void share()}>
            {t('partnerConnection.share')}
          </button>
        ) : null}
        <button
          type="button"
          className={canShare() ? 'secondary' : undefined}
          onClick={() => void copy('link', link)}
        >
          {t('partnerConnection.copy')}
        </button>
      </div>
      <div className="partner-invitation-code">
        <p id="partner-invitation-code">{t('partnerConnection.codeLabel')}</p>
        <output aria-labelledby="partner-invitation-code">{issued.code}</output>
        <button
          type="button"
          className="tertiary"
          onClick={() => void copy('code', issued.code)}
        >
          {t('partnerConnection.copyCode')}
        </button>
      </div>
      <p className="field-help">
        {t('partnerConnection.codeHelp', {
          date: invitationDate(issued.expiresAt),
        })}
      </p>
      <div role="status">
        {copied === 'failed' ? (
          <p>{t('partnerConnection.copyFailed')}</p>
        ) : copied ? (
          <p>
            {t(
              copied === 'link'
                ? 'partnerConnection.copied'
                : 'partnerConnection.codeCopied',
            )}
          </p>
        ) : null}
      </div>
      {copied === 'failed' ? (
        <div className="field-group">
          <label htmlFor="partner-invitation-link">
            {t('partnerConnection.linkLabel')}
          </label>
          <input
            ref={field}
            id="partner-invitation-link"
            value={link}
            readOnly
            onFocus={(event) => event.currentTarget.select()}
          />
        </div>
      ) : null}
      <div className="form-actions">
        <button type="button" className="tertiary" onClick={onDone}>
          {t('common.done')}
        </button>
      </div>
    </>
  );
}
