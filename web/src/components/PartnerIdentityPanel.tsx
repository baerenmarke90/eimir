import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { SpacesApi } from '../api/generated/apis/SpacesApi';
import type { AccountView } from '../api/generated/models/AccountView';
import { Configuration } from '../client/apiConfiguration';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import { ProfilesApi } from '../client/mediaApis';
import { partnerNicknameQueryKey } from '../client/partnerNickname';
import { firstNameFromDisplayName } from '../client/personalName';
import { normalizeClientError } from '../client/problemDetails';
import { useTranslation } from '../i18n';
import { ProblemState } from './ProblemState';
import { ProfileFacts } from './ProfileFacts';

export function PartnerIdentityPanel({
  apiBaseUrl,
  accessToken,
  account,
  spaceId,
  nicknameRequest = 0,
}: {
  apiBaseUrl: string;
  accessToken: string;
  account: AccountView;
  spaceId: string;
  /** Raised by the page's actions menu: opens the nickname form once per change. */
  nicknameRequest?: number;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const nicknameInputRef = useRef<HTMLInputElement>(null);
  const [editingNickname, setEditingNickname] = useState(false);
  const [nicknameDraft, setNicknameDraft] = useState('');
  const [nicknameStatus, setNicknameStatus] = useState<
    'saved' | 'removed' | null
  >(null);
  const configuration = useMemo(
    () =>
      new Configuration({
        basePath: apiBaseUrl,
        headers: { Authorization: `Bearer ${accessToken}` },
      }),
    [accessToken, apiBaseUrl],
  );
  const spacesApi = useMemo(
    () => new SpacesApi(configuration),
    [configuration],
  );
  const profilesApi = useMemo(
    () => new ProfilesApi(configuration),
    [configuration],
  );

  const spaceQuery = useQuery({
    queryKey: authorSummaryQueryKeys.space(spaceId),
    queryFn: async () => {
      try {
        return await spacesApi.getSpaceApiV1SpacesSpaceIdGet({ spaceId });
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    retry: false,
  });

  const partner =
    spaceQuery.data?.partners.find(
      (candidate) => candidate.id !== account.id,
    ) ?? null;
  const partnerId = partner?.id ?? '';
  const profileQuery = useQuery({
    queryKey: authorSummaryQueryKeys.partnerProfile(spaceId, partnerId),
    queryFn: async () => {
      try {
        return await profilesApi.getPartnerProfileApiV1SpacesSpaceIdProfilesAccountIdGet(
          {
            accountId: partnerId,
            spaceId,
          },
        );
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    enabled: partnerId.length > 0,
    retry: false,
  });
  const nicknameQuery = useQuery({
    queryKey: partnerNicknameQueryKey(spaceId, account.id),
    queryFn: async () => {
      try {
        return await profilesApi.getPartnerNickname({ spaceId });
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    enabled: partnerId.length > 0,
    retry: false,
  });

  const nicknameMutation = useMutation({
    mutationFn: async (nickname: string | null) => {
      if (!nicknameQuery.data || nicknameQuery.data.partnerId !== partnerId) {
        throw new Error('Partner nickname state is unavailable.');
      }
      try {
        return await profilesApi.setPartnerNickname({
          spaceId,
          ifMatch: `"${nicknameQuery.data.version}"`,
          partnerNicknameUpdate: { nickname },
        });
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    onSuccess: (updated, nickname) => {
      queryClient.setQueryData(
        partnerNicknameQueryKey(spaceId, account.id),
        updated,
      );
      setEditingNickname(false);
      setNicknameStatus(nickname === null ? 'removed' : 'saved');
    },
    onError: () => nicknameInputRef.current?.focus(),
  });

  // The nickname is set from the page's actions menu.
  const handledNicknameRequest = useRef(0);
  useEffect(() => {
    if (
      nicknameRequest === handledNicknameRequest.current ||
      !nicknameQuery.data ||
      nicknameQuery.data.partnerId !== partnerId
    )
      return;
    handledNicknameRequest.current = nicknameRequest;
    setNicknameDraft(nicknameQuery.data.nickname ?? '');
    setNicknameStatus(null);
    nicknameMutation.reset();
    setEditingNickname(true);
    requestAnimationFrame(() => nicknameInputRef.current?.focus());
  });

  if (!partner) return null;

  const displayName = profileQuery.data?.displayName ?? partner.displayName;
  const partnerFirstName = firstNameFromDisplayName(
    displayName,
    t('couplePresencePartnerFallback'),
  );
  const currentNickname =
    nicknameQuery.data?.partnerId === partnerId
      ? nicknameQuery.data.nickname
      : null;
  return (
    <section
      className="form-card profile-identity-panel"
      aria-label={t('profiles.partnerSection', { name: partnerFirstName })}
    >
      {profileQuery.error ? (
        <ProblemState
          error={profileQuery.error}
          onRetry={() => void profileQuery.refetch()}
        />
      ) : null}
      <ProfileFacts birthday={profileQuery.data?.birthday} />
      <div className="partner-nickname">
        <div className="partner-nickname-summary">
          <div>
            <h3>{t('profiles.nickname.title', { name: partnerFirstName })}</h3>
            <p className={currentNickname ? undefined : 'is-empty'}>
              {nicknameQuery.data
                ? (currentNickname ?? t('profiles.nickname.none'))
                : null}
            </p>
          </div>
        </div>
        {currentNickname || editingNickname ? (
          <p className="field-help">{t('profiles.nickname.privateHelp')}</p>
        ) : null}
        {nicknameQuery.error ? (
          <ProblemState
            error={nicknameQuery.error}
            onRetry={() => void nicknameQuery.refetch()}
          />
        ) : null}
        {editingNickname ? (
          <form
            className="partner-nickname-form"
            onSubmit={(event) => {
              event.preventDefault();
              const cleaned = nicknameDraft.trim();
              if (cleaned) nicknameMutation.mutate(cleaned);
            }}
          >
            <label htmlFor="partner-nickname-input">
              {t('profiles.nickname.inputLabel', { name: partnerFirstName })}
            </label>
            <input
              id="partner-nickname-input"
              ref={nicknameInputRef}
              type="text"
              maxLength={80}
              autoComplete="off"
              value={nicknameDraft}
              onChange={(event) => setNicknameDraft(event.target.value)}
              aria-invalid={nicknameMutation.error ? true : undefined}
            />
            <div className="partner-nickname-actions">
              <button
                type="submit"
                className="button primary"
                disabled={!nicknameDraft.trim() || nicknameMutation.isPending}
              >
                {nicknameMutation.isPending
                  ? t('common.saving')
                  : t('common.save')}
              </button>
              <button
                type="button"
                className="button secondary"
                disabled={nicknameMutation.isPending}
                onClick={() => {
                  setEditingNickname(false);
                  nicknameMutation.reset();
                }}
              >
                {t('common.cancel')}
              </button>
              {currentNickname ? (
                <button
                  type="button"
                  className="button tertiary"
                  disabled={nicknameMutation.isPending}
                  onClick={() => nicknameMutation.mutate(null)}
                >
                  {t('profiles.nickname.remove')}
                </button>
              ) : null}
            </div>
            {nicknameMutation.error ? (
              <ProblemState error={nicknameMutation.error} />
            ) : null}
          </form>
        ) : null}
        {nicknameStatus ? (
          <p className="field-help" role="status">
            {t(`profiles.nickname.${nicknameStatus}`)}
          </p>
        ) : null}
      </div>
    </section>
  );
}
