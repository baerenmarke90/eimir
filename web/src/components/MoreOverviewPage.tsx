import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useId } from 'react';
import { Link } from 'react-router-dom';
import type { AccountView } from '../api/generated/models/AccountView';
import { openAppTour } from '../client/appTour';
import { loadInstanceAccessStatus } from '../client/instanceStatus';
import {
  hasStoredSharing,
  isSharingActive,
  usePartnerLocationCapability,
  usePartnerLocationSettingsEntry,
  usePartnerName,
} from '../client/partnerLocation';
import { PRIVATE_AREA_ROOT_PATH } from '../client/privateArea';
import { useHideProFeatureMarks } from '../client/proPresentation';
import { useRootTabIntro } from '../client/rootTabIntro';
import {
  type AppRouteIcon,
  appRoutePath,
  MORE_NOTIFICATIONS_ROUTE,
  MORE_PEOPLE_ROUTE,
  MORE_PLACES_ROUTE,
  MORE_PROFILE_ROUTE,
  MORE_SETTINGS_ROUTE,
  PARTNER_LOCATION_MAP_ROUTE,
  PARTNER_LOCATION_SETTINGS_ROUTE,
  SEARCH_ROUTE,
  SERVER_ADMIN_ROUTE,
  STORY_CHAPTERS_ROUTE,
  STORY_OURS_ROUTE,
  STORY_PHOTOS_ROUTE,
  STORY_YEARS_ROUTE,
} from '../client/routes';
import { useShellUtilities } from '../client/shellUtilities';
import { openSupportReport } from '../client/supportReportLauncher';
import { useCurrentProfileIdentity } from '../client/useCurrentProfileIdentity';
import { resolvedLocale, useTranslation } from '../i18n';
import { cloudLegalDocumentsApply } from '../legal/legalDocuments';
import { Brand } from './Brand';
import { DestinationIcon } from './DestinationIcon';
import { EimirIcon } from './EimirIcon';
import { LegalFooterLinks } from './LegalDocumentLink';
import { PageHeader } from './PageHeader';
import { PersonIdentity } from './PersonIdentity';
import { TaskOriginLink } from './TodayDestinationLink';
import './MoreOverviewPage.css';

interface MoreDestination {
  path: string;
  icon: AppRouteIcon;
  titleKey: string;
  /** Short localized line that tells what the destination holds. */
  subtitleKey?: string;
  badgeKey?: string;
}

const PRIVATE_DESTINATION: MoreDestination = {
  path: PRIVATE_AREA_ROOT_PATH,
  icon: 'private',
  titleKey: 'more.private.title',
};

/**
 * #1790 E1: years and recaps share one destination. It opens the Free years
 * index, whose quiet entry leads on to the recaps, so no route is lost.
 */
const STORY_DESTINATIONS: readonly MoreDestination[] = [
  // The couple's own story overview, first in its own group.
  {
    path: STORY_OURS_ROUTE,
    icon: 'story',
    titleKey: 'relationshipReflections.passport.title',
    subtitleKey: 'relationshipReflections.passport.intro',
    badgeKey: 'relationshipReflections.passport.pro',
  },
  {
    path: STORY_PHOTOS_ROUTE,
    icon: 'media',
    titleKey: 'more.destinations.media',
    subtitleKey: 'more.subtitles.media',
  },
  {
    path: STORY_CHAPTERS_ROUTE,
    icon: 'chapter',
    titleKey: 'more.destinations.chapters',
    subtitleKey: 'more.subtitles.chapters',
  },
  {
    path: STORY_YEARS_ROUTE,
    icon: 'plan',
    titleKey: 'more.destinations.yearsAndRecaps',
    subtitleKey: 'more.subtitles.yearsAndRecaps',
  },
];

const PLACES_DESTINATION: MoreDestination = {
  path: MORE_PLACES_ROUTE,
  icon: 'places',
  titleKey: 'more.places.title',
  subtitleKey: 'more.subtitles.places',
};

const EVERYDAY_DESTINATIONS: readonly MoreDestination[] = [
  {
    path: MORE_PEOPLE_ROUTE,
    icon: 'people',
    titleKey: 'more.people.title',
    subtitleKey: 'more.subtitles.people',
  },
  {
    path: appRoutePath('games'),
    icon: 'games',
    titleKey: 'navigation.games',
    subtitleKey: 'more.subtitles.games',
    badgeKey: 'games.status.premium',
  },
];

const UTILITY_DESTINATIONS: readonly MoreDestination[] = [
  {
    path: MORE_SETTINGS_ROUTE,
    icon: 'settings',
    titleKey: 'navigation.settings',
  },
];

function MoreDestinationRow({
  destination,
  leading,
  label,
  subtitle,
  unreadCount,
}: {
  destination: MoreDestination;
  leading?: ReactNode;
  label?: string;
  subtitle?: string;
  unreadCount?: number;
}) {
  const { t } = useTranslation();
  const hideProMarks = useHideProFeatureMarks();
  const secondaryLine =
    subtitle ??
    (destination.subtitleKey ? t(destination.subtitleKey) : undefined);
  const rowId = useId();
  const showBadge = Boolean(destination.badgeKey) && !hideProMarks;
  // The title (and Pro mark) stay the accessible name; the secondary line
  // describes the destination instead of lengthening its name (#1790 E1).
  const describeSecondary = Boolean(secondaryLine) && !leading;
  const titleId = `${rowId}-title`;
  const badgeId = `${rowId}-badge`;
  const subtitleId = `${rowId}-subtitle`;

  return (
    <li>
      <TaskOriginLink
        className={`more-destination${leading ? ' more-profile-destination' : ''}`}
        to={destination.path}
        ariaLabel={
          (unreadCount ?? 0) > 0
            ? t('navigation.newsWithUnread', { count: unreadCount })
            : undefined
        }
        ariaLabelledBy={
          describeSecondary
            ? showBadge
              ? `${titleId} ${badgeId}`
              : titleId
            : undefined
        }
        ariaDescribedBy={describeSecondary ? subtitleId : undefined}
      >
        <span
          className={leading ? 'more-profile-avatar' : 'more-destination-icon'}
          aria-hidden="true"
        >
          {leading ?? <DestinationIcon icon={destination.icon} />}
        </span>
        <span className="more-destination-copy">
          <span className="more-destination-title-row">
            <strong id={titleId}>{label ?? t(destination.titleKey)}</strong>
            {showBadge && destination.badgeKey ? (
              <span id={badgeId} className="more-destination-badge">
                {t(destination.badgeKey)}
              </span>
            ) : null}
          </span>
          {secondaryLine ? (
            <span
              id={subtitleId}
              className={
                leading ? 'more-profile-label' : 'more-destination-subtitle'
              }
            >
              {secondaryLine}
            </span>
          ) : null}
        </span>
        <span className="more-destination-trailing">
          {(unreadCount ?? 0) > 0 ? (
            <span className="more-unread-count" aria-hidden="true">
              {new Intl.NumberFormat(resolvedLocale()).format(unreadCount ?? 0)}
            </span>
          ) : null}
        </span>
      </TaskOriginLink>
    </li>
  );
}

/**
 * "Help & feedback" (#2189): a destination row that opens the shell's support
 * report sheet instead of navigating. It starts with feedback and attaches no
 * failure; a problem stays selectable in the sheet.
 */
function HelpAndFeedbackRow() {
  const { t } = useTranslation();
  const rowId = useId();
  const titleId = `${rowId}-title`;
  const subtitleId = `${rowId}-subtitle`;
  return (
    <li>
      <button
        type="button"
        className="more-destination more-destination-button"
        aria-labelledby={titleId}
        aria-describedby={subtitleId}
        aria-haspopup="dialog"
        onClick={() => openSupportReport({ kind: 'FEEDBACK' })}
      >
        <span className="more-destination-icon" aria-hidden="true">
          <EimirIcon name="hilfe" />
        </span>
        <span className="more-destination-copy">
          <span className="more-destination-title-row">
            <strong id={titleId}>{t('supportReport.entry.title')}</strong>
          </span>
          <span id={subtitleId} className="more-destination-subtitle">
            {t('supportReport.entry.subtitle')}
          </span>
        </span>
        <span className="more-destination-trailing" />
      </button>
    </li>
  );
}

/**
 * "Tour durch eimir." (Product Owner, 2026-12-03): starts the five-station
 * tour again at any time; it opens above the page instead of navigating.
 */
function AppTourRow() {
  const { t } = useTranslation();
  const rowId = useId();
  const titleId = `${rowId}-title`;
  const subtitleId = `${rowId}-subtitle`;
  return (
    <li>
      <button
        type="button"
        className="more-destination more-destination-button"
        aria-labelledby={titleId}
        aria-describedby={subtitleId}
        aria-haspopup="dialog"
        onClick={openAppTour}
      >
        <span className="more-destination-icon" aria-hidden="true">
          <EimirIcon name="sparkle" />
        </span>
        <span className="more-destination-copy">
          <span className="more-destination-title-row">
            <strong id={titleId}>{t('appTour.title')}</strong>
          </span>
          <span id={subtitleId} className="more-destination-subtitle">
            {t('appTour.moreSubtitle')}
          </span>
        </span>
        <span className="more-destination-trailing" />
      </button>
    </li>
  );
}

/**
 * The where-we-are entry (Product Owner, 2026-12-05): a visible way to the
 * partner distance map next to Places. It follows the Settings entry's
 * visibility (paired, offered by the operator, or something still stored) and
 * reads only the cached settings and entitlement queries, never a distance or
 * map area. The settings come from the app-level `PartnerLocationSync`, which
 * reads them for Pro Spaces and devices still sharing in the background;
 * opening More never sends a settings read of its own. Without Pro the entry
 * needs no settings: a paired couple sees the setup with its Pro path. While
 * the viewer shares, it opens the map; otherwise it leads to the sharing
 * setup.
 */
function PartnerMapRow({
  apiBaseUrl,
  accessToken,
  accountId,
  spaceId,
}: {
  apiBaseUrl: string;
  accessToken: string;
  accountId: string;
  spaceId: string;
}) {
  const owner = { apiBaseUrl, accessToken, accountId, spaceId };
  const settings = usePartnerLocationSettingsEntry(accountId, spaceId);
  const capability = usePartnerLocationCapability(owner);
  const { paired } = usePartnerName(owner);

  const visible =
    hasStoredSharing(settings) ||
    settings?.available === true ||
    (capability.data === false && paired === true);
  if (!visible) return null;

  const mapOpens = isSharingActive(settings) && capability.data !== false;
  return (
    <MoreDestinationRow
      destination={{
        path: mapOpens
          ? PARTNER_LOCATION_MAP_ROUTE
          : PARTNER_LOCATION_SETTINGS_ROUTE,
        icon: 'map',
        titleKey: 'partnerLocation.mapTitle',
        subtitleKey: mapOpens
          ? 'more.subtitles.whereWeAre'
          : 'more.subtitles.whereWeAreSetUp',
        badgeKey: 'partnerLocation.pro',
      }}
    />
  );
}

function MoreDestinationGroup({
  title,
  children,
  separate = false,
}: {
  title: string;
  children: ReactNode;
  separate?: boolean;
}) {
  return (
    <section className={`more-group${separate ? ' more-group-separated' : ''}`}>
      <h2 className="more-group-title">{title}</h2>
      <ul className="more-destinations">{children}</ul>
    </section>
  );
}

export function MoreOverviewPage({
  apiBaseUrl,
  accessToken,
  account,
  spaceId,
}: {
  apiBaseUrl: string;
  accessToken: string;
  account: AccountView;
  spaceId: string;
}) {
  const rootIntro = useRootTabIntro<HTMLDivElement>('more');
  const { t } = useTranslation();
  const { unreadCount, serverAdmin, onLogout } = useShellUtilities();
  // Shares App's cached public instance status; Self-Hosted publishes no terms.
  const instanceStatus = useQuery({
    queryKey: ['instance-status', apiBaseUrl],
    queryFn: () => loadInstanceAccessStatus(apiBaseUrl),
    staleTime: 60_000,
  });
  const { displayName, displayAvatarUrl, avatarIsStandIn } =
    useCurrentProfileIdentity({
      apiBaseUrl,
      accessToken,
      account,
      spaceId,
    });

  const profileDestination: MoreDestination = {
    path: MORE_PROFILE_ROUTE,
    icon: 'profile',
    titleKey: 'navigation.profile',
  };

  return (
    <div className="page more-page" ref={rootIntro}>
      <PageHeader
        variant="root"
        className="content-overview-heading"
        title={t('more.title')}
      />

      <Link className="more-search-entry" to={SEARCH_ROUTE}>
        <span className="shell-nav-icon" aria-hidden="true">
          <DestinationIcon icon="search" />
        </span>
        <span>{t('navigation.searchAll')}</span>
      </Link>

      <div className="more-groups">
        <MoreDestinationGroup title={t('more.groups.personal')} separate>
          <MoreDestinationRow
            destination={profileDestination}
            label={displayName}
            subtitle={t('navigation.profile')}
            leading={
              <PersonIdentity
                displayName={displayName}
                imageUrl={displayAvatarUrl}
                standIn={avatarIsStandIn}
                size="medium"
                showName={false}
                imageAlt={t('profileIdentity.imageAlt', { name: displayName })}
                fallbackAlt={t('profileIdentity.fallbackAlt', {
                  name: displayName,
                })}
              />
            }
          />
          <MoreDestinationRow
            destination={PRIVATE_DESTINATION}
            subtitle={t('more.subtitles.private', {
              visibility: t('more.visibility.onlyYou'),
            })}
          />
          <MoreDestinationRow
            destination={{
              path: MORE_NOTIFICATIONS_ROUTE,
              icon: 'notifications',
              titleKey: 'navigation.news',
            }}
            unreadCount={unreadCount}
          />
        </MoreDestinationGroup>

        <MoreDestinationGroup title={t('more.groups.moments')}>
          {STORY_DESTINATIONS.map((destination) => (
            <MoreDestinationRow
              key={destination.path}
              destination={destination}
            />
          ))}
        </MoreDestinationGroup>

        <MoreDestinationGroup title={t('more.groups.shared')}>
          <MoreDestinationRow destination={PLACES_DESTINATION} />
          <PartnerMapRow
            apiBaseUrl={apiBaseUrl}
            accessToken={accessToken}
            accountId={account.id}
            spaceId={spaceId}
          />
          {EVERYDAY_DESTINATIONS.map((destination) => (
            <MoreDestinationRow
              key={destination.path}
              destination={destination}
            />
          ))}
        </MoreDestinationGroup>

        <MoreDestinationGroup title={t('more.groups.utility')}>
          <AppTourRow />
          {UTILITY_DESTINATIONS.map((destination) => (
            <MoreDestinationRow
              key={destination.path}
              destination={destination}
            />
          ))}
          {instanceStatus.data?.supportReportsAvailable ? (
            <HelpAndFeedbackRow />
          ) : null}
        </MoreDestinationGroup>
        {serverAdmin ? (
          <MoreDestinationGroup title={t('navigation.operatorArea')}>
            <MoreDestinationRow
              destination={{
                path: SERVER_ADMIN_ROUTE,
                icon: 'settings',
                titleKey: 'serverAdmin.title',
              }}
            />
          </MoreDestinationGroup>
        ) : null}
      </div>
      <footer className="more-footer">
        <div className="more-account-actions">
          {onLogout ? (
            <button type="button" className="more-logout" onClick={onLogout}>
              <EimirIcon name="logout" />
              <span>{t('header.logout')}</span>
            </button>
          ) : null}
        </div>
        {cloudLegalDocumentsApply(instanceStatus.data?.termsOfUseVersion) ? (
          <LegalFooterLinks className="more-legal" />
        ) : null}
        <div className="more-brand-signature">
          <Brand />
        </div>
      </footer>
    </div>
  );
}
