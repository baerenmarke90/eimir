import { useQueryClient } from '@tanstack/react-query';
import { type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import { InvitationsApi } from '../api/generated/apis/InvitationsApi';
import type { IssuedInvitationView } from '../api/generated/models/IssuedInvitationView';
import { Configuration } from '../client/apiConfiguration';
import { isCapacitorNativePlatform } from '../client/config';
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
import { ShortTaskSheet, type ShortTaskSheetHandle } from './ShortTaskSheet';

type CopyState = 'idle' | 'copied' | 'failed';

/**
 * Creates one invitation link and hands it over. The plaintext token lives only
 * here: it is gone once the sheet closes or the Account or Space changes.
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
  const [issued, setIssued] = useState<IssuedInvitationView | null>(null);
  const [copyState, setCopyState] = useState<CopyState>('idle');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const field = useRef<HTMLInputElement>(null);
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
      setCopyState('idle');
      void queryClient.invalidateQueries({
        queryKey: spaceInvitationsQueryKey(spaceId),
      });
    } catch (caught) {
      setError(await normalizeClientError(caught));
    } finally {
      setPending(false);
    }
  }

  async function copy() {
    try {
      if (!navigator.clipboard?.writeText)
        throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(link);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
      field.current?.select();
    }
  }

  async function share() {
    try {
      await navigator.share({ url: link });
    } catch (caught) {
      // Closing the system sheet is no failure.
      if (!(caught instanceof DOMException && caught.name === 'AbortError'))
        await copy();
    }
  }

  if (!issued)
    return (
      <>
        <p>{t('partnerConnection.intro')}</p>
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

  const canShare = typeof navigator.share === 'function';
  return (
    <>
      <p role="status">{t('partnerConnection.issuedBody')}</p>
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
      <p className="field-help">
        {t('partnerConnection.expiresAt', {
          date: invitationDate(issued.expiresAt),
        })}
      </p>
      <div role="status">
        {copyState === 'copied' ? (
          <p>{t('partnerConnection.copied')}</p>
        ) : copyState === 'failed' ? (
          <p>{t('partnerConnection.copyFailed')}</p>
        ) : null}
      </div>
      <div className="form-actions">
        {canShare ? (
          <button type="button" onClick={() => void share()}>
            {t('partnerConnection.share')}
          </button>
        ) : null}
        <button
          type="button"
          className={canShare ? 'secondary' : undefined}
          onClick={() => void copy()}
        >
          {t('partnerConnection.copy')}
        </button>
        <button type="button" className="tertiary" onClick={onDone}>
          {t('common.done')}
        </button>
      </div>
    </>
  );
}
