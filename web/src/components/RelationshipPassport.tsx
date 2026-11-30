import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { DashboardApi } from '../api/generated/apis/DashboardApi';
import { EntitlementsApi } from '../api/generated/apis/EntitlementsApi';
import type { DashboardRelationshipDuration } from '../api/generated/models/DashboardRelationshipDuration';
import type { RelationshipPassportView } from '../api/generated/models/RelationshipPassportView';
import { Configuration } from '../client/apiConfiguration';
import { ProfilesApi } from '../client/mediaApis';
import type { ObjectUrlSource } from '../client/objectUrlResource';
import { usePartnerNickname } from '../client/partnerNickname';
import {
  ClientProblemError,
  normalizeClientError,
} from '../client/problemDetails';
import { passportLandmarks } from '../client/relationshipPassport';
import {
  MEMORY_CREATE_ROUTE,
  MORE_PLACES_ROUTE,
  proPaywallPath,
} from '../client/routes';
import {
  entitlementLoader,
  useSpaceCapability,
} from '../client/spaceEntitlement';
import type { LifelineKind } from '../client/storyLifeline';
import {
  type MilestoneRef,
  nextMilestoneAnniversary,
  waymarkToday,
} from '../client/storyWaymarks';
import { displayAvatarUrl } from '../client/defaultAvatar';
import { useProfileAvatarUrl } from '../client/useProfileAvatarUrl';
import { OVERVIEW_GC_TIME } from '../client/useWarmOverviewQuery';
import { resolvedLocale, useTranslation } from '../i18n';
import { EimirIcon } from './EimirIcon';
import { PartnerAvatarPair } from './PartnerAvatarPair';
import { ProblemState } from './ProblemState';
import type { ProfilePageProps } from './ProfilePage';
import { ProMark } from './ProMark';
import {
  StoryChapters,
  type StoryOccasion,
  StoryPlaces,
  useFulfilledWishes,
  useStoryMilestonesRead,
  useStoryOccasions,
} from './RelationshipStoryExtras';
import {
  PassportWaymarks,
  passportDate,
  useWaymarkLabel,
} from './RelationshipWaymarks';
import { UNPAINTED, useSecureScreen } from './SecureSurface';
import { SharedStorySummary } from './SharedStorySummary';
import { HEART_PATH, StoryKindGlyph } from './StoryKindGlyph';
import './RelationshipReflections.css';

const CAPABILITY = 'relationship.passport';

/** The longest the page waits for its optional parts before it appears. */
const SETTLE_LIMIT_MS = 1500;

/** Takes no room and is not painted, but already loads and measures itself. */
const SETTLING = {
  visibility: 'hidden',
  blockSize: 0,
  overflow: 'hidden',
} as const;

/**
 * False until the first answers of the optional reads are in, so the page
 * appears once instead of part by part. Latches: a later read never hides it.
 */
function useSettledOnce(loading: boolean): boolean {
  const [settled, setSettled] = useState(!loading);
  if (!loading && !settled) setSettled(true);
  useEffect(() => {
    if (settled) return;
    const timer = setTimeout(() => setSettled(true), SETTLE_LIMIT_MS);
    return () => clearTimeout(timer);
  }, [settled]);
  return settled || !loading;
}

/** Loads a Memory's photo through the authorized story media path. */
export type PassportImageLoader = (
  memoryId: string,
  attachmentId: string,
  signal?: AbortSignal,
  variant?: 'original' | 'thumbnail',
) => Promise<ObjectUrlSource>;

type PassportProps = ProfilePageProps & {
  loadMemoryImage?: PassportImageLoader;
};

export function RelationshipPassport(props: PassportProps) {
  const { t } = useTranslation();
  const apis = useMemo(() => {
    const configuration = new Configuration({
      basePath: props.apiBaseUrl,
      headers: { Authorization: `Bearer ${props.accessToken}` },
    });
    return {
      dashboard: new DashboardApi(configuration),
      entitlements: new EntitlementsApi(configuration),
      profiles: new ProfilesApi(configuration),
    };
  }, [props.apiBaseUrl, props.accessToken]);
  const loadEntitlement = useMemo(
    () => entitlementLoader(apis.entitlements, props.spaceId),
    [apis.entitlements, props.spaceId],
  );
  // Reuses the session's single entitlement read from app start.
  const capability = useSpaceCapability({
    accountId: props.account.id,
    spaceId: props.spaceId,
    load: loadEntitlement,
    capability: CAPABILITY,
  });
  return (
    <section
      className="relationship-passport"
      aria-labelledby="relationship-passport-title"
    >
      <div className="passport-title">
        <h2 id="relationship-passport-title">
          {t('relationshipReflections.passport.title')}
        </h2>
        <ProMark label={t('relationshipReflections.passport.pro')} />
      </div>
      {capability.isPending ? (
        <p role="status">{t('states.loading.title')}</p>
      ) : capability.error ? (
        <ProblemState
          error={capability.error}
          onRetry={() => void capability.refetch()}
        />
      ) : capability.data === true ? (
        <PassportRead
          key={`${props.account.id}:${props.spaceId}`}
          {...props}
          apis={apis}
        />
      ) : (
        <PassportProEntry />
      )}
    </section>
  );
}

function PassportProEntry() {
  const { t } = useTranslation();
  return (
    <div className="passport-pro-entry">
      <p>{t('relationshipReflections.passport.locked')}</p>
      <p className="passport-support">
        {t('relationshipReflections.passport.dataRights')}
      </p>
      <Link to={proPaywallPath('recaps')}>
        {t('relationshipReflections.passport.learnMore')}
      </Link>
    </div>
  );
}

function PassportRead({
  apis,
  loadMemoryImage,
  ...props
}: PassportProps & {
  apis: { dashboard: DashboardApi; profiles: ProfilesApi };
}) {
  const { t } = useTranslation();
  const read = useQuery({
    queryKey: [
      'relationship-passport',
      'read',
      props.account.id,
      props.spaceId,
    ],
    queryFn: async ({ signal }) => {
      try {
        return await apis.dashboard.getRelationshipPassport(
          { spaceId: props.spaceId },
          { signal },
        );
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    retry: false,
    gcTime: OVERVIEW_GC_TIME,
    refetchOnMount: 'always',
  });
  if (
    read.error instanceof ClientProblemError &&
    read.error.code === 'PREMIUM_ENTITLEMENT_REQUIRED'
  )
    return <PassportProEntry />;
  if (
    read.error &&
    (!read.data ||
      (read.error instanceof ClientProblemError &&
        ['unauthorized', 'permission', 'notFound'].includes(read.error.kind)))
  )
    return (
      <ProblemState error={read.error} onRetry={() => void read.refetch()} />
    );
  if (!read.data) return <p role="status">{t('states.loading.title')}</p>;
  const hasMoments =
    read.data.memories + read.data.heartMoments + read.data.milestones > 0;
  return (
    <>
      {read.error ? (
        <ProblemState error={read.error} onRetry={() => void read.refetch()} />
      ) : null}
      <PassportContent {...props} profiles={apis.profiles} value={read.data}>
        <div className="passport-timeline">
          {hasMoments ? (
            <>
              <h3 id="passport-lifeline-title">
                {t('m5s5.dashboard.storyLifelineAria')}
              </h3>
              <SharedStorySummary
                labelledBy="passport-lifeline-title"
                summary={{
                  memories: read.data.memories,
                  heartMoments: read.data.heartMoments,
                  milestones: read.data.milestones,
                }}
                accountId={props.account.id}
                spaceId={props.spaceId}
                dashboardApi={apis.dashboard}
                loadMemoryImage={loadMemoryImage}
                variant="full"
              />
            </>
          ) : null}
          <StoryChapters
            apiBaseUrl={props.apiBaseUrl}
            accessToken={props.accessToken}
            accountId={props.account.id}
            spaceId={props.spaceId}
            startedOn={read.data.relationshipDuration?.startedOn}
          />
        </div>
        <StoryPlaces
          apiBaseUrl={props.apiBaseUrl}
          accessToken={props.accessToken}
          accountId={props.account.id}
          spaceId={props.spaceId}
        />
      </PassportContent>
    </>
  );
}

function PassportContent({
  value,
  profiles,
  children,
  ...props
}: ProfilePageProps & {
  children: ReactNode;
  profiles: ProfilesApi;
  value: RelationshipPassportView;
}) {
  const { t } = useTranslation();
  const { relationshipLabel } = usePartnerNickname();
  const partner = value.partner;
  const ownProfile = useQuery({
    queryKey: ['profile-identity', props.spaceId, props.account.id],
    queryFn: () =>
      profiles.getPartnerProfileApiV1SpacesSpaceIdProfilesAccountIdGet({
        spaceId: props.spaceId,
        accountId: props.account.id,
      }),
    retry: false,
  });
  const partnerProfile = useQuery({
    queryKey: ['profile-identity', props.spaceId, partner?.id],
    queryFn: () =>
      partner
        ? profiles.getPartnerProfileApiV1SpacesSpaceIdProfilesAccountIdGet({
            spaceId: props.spaceId,
            accountId: partner.id,
          })
        : null,
    enabled: Boolean(partner),
    retry: false,
  });
  const ownAvatar = useProfileAvatarUrl(
    profiles,
    props.spaceId,
    props.account.id,
    ownProfile.data?.profileAttachmentId,
  );
  const partnerAvatar = useProfileAvatarUrl(
    profiles,
    props.spaceId,
    partner?.id ?? '',
    partnerProfile.data?.profileAttachmentId,
  );
  const numbers = new Intl.NumberFormat(resolvedLocale());
  const storyScope = {
    apiBaseUrl: props.apiBaseUrl,
    accessToken: props.accessToken,
    accountId: props.account.id,
    spaceId: props.spaceId,
  };
  const { fulfilledWishes, loading: wishesLoading } =
    useFulfilledWishes(storyScope);
  const { milestones, loading: milestonesLoading } =
    useStoryMilestonesRead(storyScope);
  const { occasions, loading: occasionsLoading } = useStoryOccasions(
    storyScope,
    partner
      ? {
          name: relationshipLabel(
            partner.id,
            partner.displayName,
            t('couplePresencePartnerFallback'),
          ),
          date: partnerProfile.data?.birthday,
        }
      : null,
  );
  const settled = useSettledOnce(
    wishesLoading ||
      milestonesLoading ||
      occasionsLoading ||
      ownProfile.isLoading ||
      partnerProfile.isLoading,
  );
  const metricLabel = (key: string, count: number) =>
    key === 'fulfilledWishes'
      ? t('relationshipReflections.passport.fulfilledWishes', { count })
      : t(`relationshipReflections.passport.${key}`, { count });
  const metrics: {
    key: string;
    /** Null while it could not be read; the grid keeps its place. */
    count: number | null;
    to: string;
    /** The three shared Story kinds keep their shape and colour here too. */
    kind?: LifelineKind;
  }[] = [
    {
      key: 'memories',
      count: value.memories,
      to: '/story?tab=timeline&type=MEMORY',
      kind: 'memories',
    },
    {
      key: 'heartMoments',
      count: value.heartMoments,
      to: '/story?tab=timeline&type=HEART_MOMENT',
      kind: 'heartMoments',
    },
    {
      key: 'milestones',
      count: value.milestones,
      to: '/story?tab=timeline&type=MILESTONE',
      kind: 'milestones',
    },
    { key: 'completedPlans', count: value.completedPlans, to: '/plan#plans' },
    { key: 'places', count: value.places, to: MORE_PLACES_ROUTE },
    {
      key: 'fulfilledWishes',
      count: fulfilledWishes?.count ?? null,
      to: '/plan#fulfilled-wishes',
    },
  ];
  const empty = metrics.every((metric) => !metric.count);
  return (
    <>
      {settled ? null : <p role="status">{t('states.loading.title')}</p>}
      <div
        className="passport-body"
        inert={!settled}
        style={settled ? undefined : SETTLING}
      >
        <div className="passport-identity">
          <PartnerAvatarPair
            size="large"
            status="unknown"
            primaryPerson={{
              displayName: props.account.displayName,
              imageUrl: displayAvatarUrl(props.account.id, ownAvatar),
            }}
            secondaryPerson={
              partner
                ? {
                    displayName: relationshipLabel(
                      partner.id,
                      partner.displayName,
                      t('couplePresencePartnerFallback'),
                    ),
                    imageUrl: displayAvatarUrl(partner.id, partnerAvatar),
                  }
                : null
            }
          />
          <div className="passport-identity-copy">
            <p className="passport-couple-name">
              {partner
                ? t('relationshipReflections.passport.couple', {
                    own: props.account.displayName,
                    partner: relationshipLabel(
                      partner.id,
                      partner.displayName,
                      t('couplePresencePartnerFallback'),
                    ),
                  })
                : props.account.displayName}
            </p>
            <p className="passport-duration">
              {value.relationshipDuration
                ? t('relationshipReflections.passport.days', {
                    count: value.relationshipDuration.daysTogether,
                  })
                : t('relationshipReflections.passport.shared')}
            </p>
            <p className="passport-support">
              {t('relationshipReflections.passport.intro')}
            </p>
            {value.relationshipDuration ? (
              <p className="passport-since">
                {t('relationshipReflections.passport.since', {
                  date: passportDate(value.relationshipDuration.startedOn),
                })}
              </p>
            ) : null}
          </div>
        </div>
        <PassportLandmarks
          duration={value.relationshipDuration}
          occasions={occasions}
          milestones={milestones}
        />
        <PassportWaymarks
          duration={value.relationshipDuration}
          milestones={milestones}
        />
        {empty ? (
          <div className="passport-empty">
            <p>{t('relationshipReflections.passport.empty')}</p>
            {value.relationshipDuration ? null : (
              <Link to="/more/profile#relationship-profile-title">
                {t('relationshipReflections.passport.addStart')}
              </Link>
            )}
            <Link to={MEMORY_CREATE_ROUTE}>
              {t('relationshipReflections.passport.firstMoment')}
            </Link>
          </div>
        ) : (
          <div className="passport-history">
            <h3>{t('relationshipReflections.passport.history')}</h3>
            <ul className="passport-metrics">
              {metrics.map(({ key, count, to, kind }) => {
                const label = metricLabel(key, count ?? 0);
                return (
                  <li
                    key={key}
                    className={
                      kind
                        ? `passport-metric-story story-kind-${kind}`
                        : undefined
                    }
                  >
                    <Link
                      to={to}
                      aria-label={
                        count === null
                          ? t('relationshipReflections.passport.notLoaded', {
                              label,
                            })
                          : `${numbers.format(count)} ${label}`
                      }
                    >
                      <span className="passport-metric-value">
                        {kind ? (
                          <StoryKindGlyph
                            kind={kind}
                            className="passport-metric-glyph"
                          />
                        ) : null}
                        <span className="passport-number">
                          {count === null ? '–' : numbers.format(count)}
                        </span>
                      </span>
                      <span className="passport-metric-label">{label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {children}
      </div>
    </>
  );
}

function PassportLandmarks({
  duration,
  occasions,
  milestones,
}: {
  duration: DashboardRelationshipDuration | null;
  occasions: readonly StoryOccasion[];
  milestones: readonly MilestoneRef[];
}) {
  const { t } = useTranslation();
  const waymarkLabel = useWaymarkLabel();
  // An own private date stays out of screenshots in the app (#683).
  const secureScreen = useSecureScreen(
    occasions.some((occasion) => occasion.private),
  );
  const landmarks = passportLandmarks(duration);
  if (!landmarks) return null;
  const upcomingMilestone = nextMilestoneAnniversary(
    milestones,
    waymarkToday(duration),
  );
  const remaining = (count: number) =>
    count === 0
      ? t('relationshipReflections.passport.landmarkToday')
      : t('relationshipReflections.passport.remaining', { count });
  // One list, nearest first: the two relationship landmarks and the couple's
  // own occasions are the same kind of thing to look forward to.
  const rows = [
    {
      key: 'anniversary',
      label: t('relationshipReflections.passport.anniversary', {
        count: landmarks.anniversary.years,
      }),
      date: landmarks.anniversary.date,
      daysRemaining: landmarks.anniversary.daysRemaining,
      progress: 1 - landmarks.anniversary.daysRemaining / 365,
    },
    ...(landmarks.roundDay
      ? [
          {
            key: 'roundDay',
            label: waymarkLabel({
              kind: 'roundDay',
              key: 'next-round-day',
              date: landmarks.roundDay.date,
              days: landmarks.roundDay.days,
            }),
            date: landmarks.roundDay.date,
            daysRemaining: landmarks.roundDay.daysRemaining,
            progress:
              1 - landmarks.roundDay.daysRemaining / landmarks.roundDay.days,
          },
        ]
      : []),
    ...(upcomingMilestone
      ? [
          {
            key: `milestone-anniversary:${upcomingMilestone.milestoneId}`,
            label: waymarkLabel({
              kind: 'milestoneAnniversary',
              key: 'next-milestone-anniversary',
              date: upcomingMilestone.date,
              years: upcomingMilestone.years,
              milestoneId: upcomingMilestone.milestoneId,
              title: upcomingMilestone.title,
            }),
            date: upcomingMilestone.date,
            daysRemaining: upcomingMilestone.daysRemaining,
            progress: 1 - upcomingMilestone.daysRemaining / 365,
          },
        ]
      : []),
    ...occasions.map((occasion) => ({
      key: occasion.key,
      label: occasion.label,
      date: occasion.date,
      daysRemaining: occasion.daysRemaining,
      progress: 1 - occasion.daysRemaining / 365,
      private: occasion.private,
    })),
  ].sort((a, b) => a.daysRemaining - b.daysRemaining);
  // The large place is readable over a shoulder, so it never shows an own
  // private date; the couple's anniversary is always there to take it.
  const isPrivate = (row: (typeof rows)[number]) =>
    'private' in row && row.private === true;
  const nearest = rows.findIndex((row) => !isPrivate(row));
  const ordered = [rows[nearest], ...rows.filter((_, i) => i !== nearest)];
  return (
    <div className="passport-landmarks">
      <h3>{t('relationshipReflections.passport.nextChapter')}</h3>
      <dl>
        {ordered.map((row, index) => (
          <div
            key={row.key}
            data-nearest={index === 0 ? 'true' : undefined}
            style={
              isPrivate(row) && !secureScreen.shown ? UNPAINTED : undefined
            }
          >
            <dt>
              {row.label}
              {isPrivate(row) ? (
                <span className="passport-private">
                  <EimirIcon name="lock" />
                  <span className="sr-only">{t('visibilityPrivate')}</span>
                </span>
              ) : null}
            </dt>
            <dd>
              <time dateTime={row.date.toISOString().slice(0, 10)}>
                {passportDate(row.date)}
              </time>
            </dd>
            <dd className="passport-remaining">
              {remaining(row.daysRemaining)}
            </dd>
            {index === 0 ? (
              <dd className="passport-ring" aria-hidden="true">
                <svg viewBox="0 0 84 84" aria-hidden="true">
                  <circle cx="42" cy="42" r="36" />
                  <circle
                    className="passport-ring-value"
                    cx="42"
                    cy="42"
                    r="36"
                    pathLength={1}
                    strokeDasharray={`${Math.min(1, Math.max(0, row.progress))} 1`}
                  />
                  <path
                    d={HEART_PATH}
                    transform="translate(24 24) scale(1.5)"
                    data-today={row.daysRemaining === 0 || undefined}
                  />
                </svg>
              </dd>
            ) : null}
          </div>
        ))}
      </dl>
    </div>
  );
}
