import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { ProfilesApi } from '../api/generated/apis/ProfilesApi';
import type { AccountView } from '../api/generated/models/AccountView';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import {
  dateInputValueToApiDate,
  localDateInputValue,
} from '../client/dateInput';
import { displayAvatarUrl } from '../client/defaultAvatar';
import { invitationDate } from '../client/partnerInvitations';
import { normalizeClientError } from '../client/problemDetails';
import {
  calculateNextAnniversary,
  calculateRelationshipDuration,
  formatRelationshipDuration,
} from '../client/relationshipPreview';
import type { RelationshipStart } from '../client/relationshipStart';
import { useProfileAvatarUrl } from '../client/useProfileAvatarUrl';
import { resolvedLocale, useTranslation } from '../i18n';
import { PartnerAvatarPair, SingleAvatar } from './PartnerAvatarPair';
import './ProfileCoupleHero.css';

function useAvatar(
  profilesApi: ProfilesApi,
  spaceId: string,
  personId: string,
  queryKey: readonly unknown[],
): string | null {
  const profile = useQuery({
    queryKey,
    queryFn: async () => {
      try {
        return await profilesApi.getPartnerProfileApiV1SpacesSpaceIdProfilesAccountIdGet(
          { accountId: personId, spaceId },
        );
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    enabled: personId.length > 0,
    retry: false,
  });
  const avatar = useProfileAvatarUrl(
    profilesApi,
    spaceId,
    personId,
    profile.data?.profileAttachmentId,
  );
  return displayAvatarUrl(personId, avatar);
}

/** The two of them with their time together, or the place still kept free. */
export function ProfileCoupleHero({
  profilesApi,
  account,
  spaceId,
  name,
  partner,
  start,
  invitedUntil,
  onInvite,
}: {
  profilesApi: ProfilesApi;
  account: AccountView;
  spaceId: string;
  name: string;
  /** Undefined while unknown, null while nobody has joined. */
  partner: { id: string; name: string } | null | undefined;
  /** Undefined while unknown. */
  start: RelationshipStart | undefined;
  /** Until when an open invitation can be accepted. */
  invitedUntil?: Date;
  onInvite: () => void;
}) {
  const { t } = useTranslation();
  const ownUrl = useAvatar(
    profilesApi,
    spaceId,
    account.id,
    authorSummaryQueryKeys.profileIdentity(spaceId, account.id),
  );
  const partnerUrl = useAvatar(
    profilesApi,
    spaceId,
    partner?.id ?? '',
    authorSummaryQueryKeys.partnerProfile(spaceId, partner?.id ?? ''),
  );
  const own = { displayName: name, imageUrl: ownUrl };
  const facts = useMemo(() => {
    if (!start?.startedOn) return null;
    const today = dateInputValueToApiDate(localDateInputValue());
    return {
      duration: calculateRelationshipDuration(start.startedOn, today),
      anniversary: calculateNextAnniversary(start.startedOn, today),
      since: new Intl.DateTimeFormat(resolvedLocale(), {
        dateStyle: 'long',
        timeZone: 'UTC',
      }).format(new Date(`${start.startedOn}T00:00:00.000Z`)),
    };
  }, [start?.startedOn]);

  return (
    <div className="profile-couple">
      {partner === undefined ? (
        <SingleAvatar person={own} size="large" />
      ) : (
        <PartnerAvatarPair
          size="large"
          primaryPerson={own}
          secondaryPerson={
            partner ? { displayName: partner.name, imageUrl: partnerUrl } : null
          }
          onInviteClick={partner ? undefined : onInvite}
        />
      )}
      <h2 className="profile-couple-names">
        {partner ? `${name} & ${partner.name}` : name}
      </h2>
      {partner ? (
        facts ? (
          <>
            {start?.showDuration && facts.duration ? (
              <p className="profile-couple-duration">
                {formatRelationshipDuration(facts.duration, t)}
              </p>
            ) : null}
            <p className="profile-couple-line">
              <span>{t('profiles.heroSince', { date: facts.since })}</span>
              {facts.anniversary ? (
                <span>
                  {facts.anniversary.isToday
                    ? t('profiles.heroAnniversaryToday')
                    : t('profiles.heroAnniversary', {
                        count: facts.anniversary.daysRemaining,
                      })}
                </span>
              ) : null}
            </p>
          </>
        ) : start ? (
          <p className="profile-couple-line">{t('profiles.heroNoDate')}</p>
        ) : null
      ) : partner === null ? (
        <p className="profile-couple-line">
          {invitedUntil
            ? t('profiles.heroInvited', { date: invitationDate(invitedUntil) })
            : t('profiles.heroAlone')}
        </p>
      ) : null}
    </div>
  );
}
