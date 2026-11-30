import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { EntitlementsApi } from '../api/generated/apis/EntitlementsApi';
import type { ProfilesApi } from '../api/generated/apis/ProfilesApi';
import { Configuration } from '../client/apiConfiguration';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import {
  dateInputValueToApiDate,
  localDateInputValue,
} from '../client/dateInput';
import { normalizeClientError } from '../client/problemDetails';
import {
  calculateRelationshipDuration,
  parseDateInput,
} from '../client/relationshipPreview';
import type { RelationshipStart } from '../client/relationshipStart';
import { STORY_OURS_ROUTE } from '../client/routes';
import {
  entitlementLoader,
  useSpaceCapability,
} from '../client/spaceEntitlement';
import { useOpenTaskLink } from '../client/taskOrigin';
import { useTranslation } from '../i18n';
import { EimirIcon } from './EimirIcon';
import type { ProfilePageProps } from './ProfilePage';
import { ProMark } from './ProMark';
import {
  useStoryMilestonesRead,
  useStoryOccasions,
} from './RelationshipStoryExtras';
import { StoryRing, useStoryLandmarks } from './StoryLandmarks';
import './ProfileStoryCard.css';

type Props = ProfilePageProps & {
  profilesApi: ProfilesApi;
  partner: { id: string; name: string };
  start: RelationshipStart | undefined;
};

/**
 * The profile says who the two are; their story tells what they lived and what
 * comes next. This is the way there: with Pro it already shows how near the
 * next chapter is, without Pro it says what is waiting.
 */
export function ProfileStoryCard(props: Props) {
  const { t } = useTranslation();
  const load = useMemo(
    () =>
      entitlementLoader(
        new EntitlementsApi(
          new Configuration({
            basePath: props.apiBaseUrl,
            headers: { Authorization: `Bearer ${props.accessToken}` },
          }),
        ),
        props.spaceId,
      ),
    [props.apiBaseUrl, props.accessToken, props.spaceId],
  );
  const capability = useSpaceCapability({
    accountId: props.account.id,
    spaceId: props.spaceId,
    load,
    capability: 'relationship.passport',
  });
  // Nothing of the story is read for Free, or while the plan is unknown.
  return capability.data === true ? (
    <NextChapterCard key={`${props.account.id}:${props.spaceId}`} {...props} />
  ) : (
    <StoryCardLink
      landmark={null}
      pro={capability.data === false}
      line={t('profiles.storyTeaser')}
    />
  );
}

function NextChapterCard({ profilesApi, partner, start, ...props }: Props) {
  const { t } = useTranslation();
  const scope = {
    apiBaseUrl: props.apiBaseUrl,
    accessToken: props.accessToken,
    accountId: props.account.id,
    spaceId: props.spaceId,
  };
  const profile = useQuery({
    queryKey: authorSummaryQueryKeys.partnerProfile(props.spaceId, partner.id),
    queryFn: async () => {
      try {
        return await profilesApi.getPartnerProfileApiV1SpacesSpaceIdProfilesAccountIdGet(
          { accountId: partner.id, spaceId: props.spaceId },
        );
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    retry: false,
  });
  const milestones = useStoryMilestonesRead(scope);
  const occasions = useStoryOccasions(scope, {
    name: partner.name,
    date: profile.data?.birthday,
  });
  // Like the story itself: without a shown time together there is no count.
  const duration = start?.showDuration
    ? calculateRelationshipDuration(
        start.startedOn,
        dateInputValueToApiDate(localDateInputValue()) ?? undefined,
      )
    : null;
  const startedOn = parseDateInput(start?.startedOn);
  const landmarks = useStoryLandmarks({
    duration:
      duration && startedOn
        ? {
            daysTogether: duration.days,
            startedOn,
            displayMode: 'YEARS_MONTHS',
          }
        : null,
    occasions: occasions.occasions,
    milestones: milestones.milestones,
  });
  // A count that would still change is not shown: it would jump to a nearer one.
  const settled =
    !profile.isLoading && !milestones.loading && !occasions.loading;
  const nearest = settled ? (landmarks?.[0] ?? null) : null;
  return (
    <StoryCardLink
      landmark={nearest}
      line={
        nearest
          ? nearest.daysRemaining === 0
            ? t('profiles.storyToday')
            : t('profiles.storyNext', { count: nearest.daysRemaining })
          : t('profiles.storyTeaser')
      }
    />
  );
}

function StoryCardLink({
  landmark,
  line,
  pro = false,
}: {
  landmark: Parameters<typeof StoryRing>[0]['landmark'];
  line: string;
  pro?: boolean;
}) {
  const { t } = useTranslation();
  const openTask = useOpenTaskLink();
  return (
    <Link
      className="profile-story-card"
      to={STORY_OURS_ROUTE}
      onClick={(event) => openTask(event, STORY_OURS_ROUTE)}
    >
      <span className="profile-story-ring" aria-hidden="true">
        <StoryRing landmark={landmark} />
      </span>
      <span className="profile-story-copy">
        <span className="profile-story-title">
          <strong>{t('relationshipReflections.passport.title')}</strong>
          {pro ? (
            <ProMark label={t('relationshipReflections.passport.pro')} />
          ) : null}
        </span>
        <span className="profile-story-line">{line}</span>
      </span>
      <EimirIcon name="chevron-right" />
    </Link>
  );
}
