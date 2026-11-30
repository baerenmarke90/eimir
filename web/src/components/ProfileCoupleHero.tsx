import { useQuery } from '@tanstack/react-query';
import type { ProfilesApi } from '../api/generated/apis/ProfilesApi';
import type { AccountView } from '../api/generated/models/AccountView';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import { displayAvatarUrl } from '../client/defaultAvatar';
import { invitationDate } from '../client/partnerInvitations';
import { normalizeClientError } from '../client/problemDetails';
import {
  formatStart,
  type RelationshipStart,
} from '../client/relationshipStart';
import { useProfileAvatarUrl } from '../client/useProfileAvatarUrl';
import { useTranslation } from '../i18n';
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

interface CoupleProps {
  profilesApi: ProfilesApi;
  account: AccountView;
  spaceId: string;
  name: string;
  /** Undefined while unknown, null while nobody has joined. */
  partner: { id: string; name: string } | null | undefined;
}

/** The pictures of the two, or the place still kept free. */
export function CouplePortraits({
  profilesApi,
  account,
  spaceId,
  name,
  partner,
  onInvite,
}: CoupleProps & { onInvite?: () => void }) {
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
  return partner === undefined ? (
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
  );
}

/** Who the two are and since when; how far they have come is their story. */
export function ProfileCoupleHero({
  start,
  invitedUntil,
  onInvite,
  ...couple
}: CoupleProps & {
  /** Undefined while unknown. */
  start: RelationshipStart | undefined;
  /** Until when an invitation can be accepted: null without one, undefined while unknown. */
  invitedUntil: Date | null | undefined;
  onInvite: () => void;
}) {
  const { t } = useTranslation();
  const { name, partner } = couple;

  return (
    <div className="profile-couple">
      <CouplePortraits {...couple} onInvite={onInvite} />
      <h2 className="profile-couple-names">
        {partner ? `${name} & ${partner.name}` : name}
      </h2>
      {partner ? (
        start?.startedOn ? (
          <p className="profile-couple-line">
            {t('profiles.heroSince', { date: formatStart(start.startedOn) })}
          </p>
        ) : start ? (
          <p className="profile-couple-line">{t('profiles.heroNoDate')}</p>
        ) : null
      ) : partner === null && invitedUntil !== undefined ? (
        <p className="profile-couple-line">
          {invitedUntil
            ? t('profiles.heroInvited', { date: invitationDate(invitedUntil) })
            : t('profiles.heroAlone')}
        </p>
      ) : null}
    </div>
  );
}
