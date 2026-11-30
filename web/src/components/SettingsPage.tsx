import { useMemo } from 'react';
import { Link, Navigate, useLocation, useParams } from 'react-router-dom';
import { NotificationsApi } from '../api/generated/apis/NotificationsApi';
import { RulesApi } from '../api/generated/apis/RulesApi';
import { SpacesApi } from '../api/generated/apis/SpacesApi';
import type { AccountView } from '../api/generated/models/AccountView';
import { Configuration } from '../client/apiConfiguration';
import { isDemoModeConfigured } from '../client/demoMode';
import type { DevicePushController } from '../client/devicePush';
import {
  APPEARANCE_PAGE_IDS,
  appearancePagePath,
  isSettingsCategoryId,
  MORE_NOTIFICATIONS_ROUTE,
  MORE_PROFILE_ROUTE,
  MORE_SETTINGS_ROUTE,
  profileTaskPath,
  type SettingsCategoryId,
  settingsCategoryIdFromHash,
  settingsCategoryPath,
} from '../client/routes';
import { settingsCategoryDefinition } from '../client/settingsNavigation';
import { useTranslation } from '../i18n';
import { AccountSettingsPanel } from './AccountSettingsPanel';
import {
  AnniversaryReminderSettings,
  PartnerBirthdayReminderSettings,
} from './AnniversaryReminderSettings';
import { AppearanceSettings } from './AppearancePages';
import { CalendarSyncSettings } from './CalendarSyncSettings';
import { GoogleAccountSettings } from './GoogleAccountSettings';
import { HapticsSettings } from './HapticsSettings';
import { LanguageSettings } from './LanguageSettings';
import { NotificationSettingsPanel } from './NotificationSettingsPanel';
import { OccasionHolidaySettings } from './OccasionHolidaySettings';
import { PageHeader } from './PageHeader';
import { PhotoSourceSettingsPanel } from './PhotoSourceSettingsPanel';
import { ProSettingsRow } from './ProSettingsRow';
import { SettingsIndexLive } from './SettingsIndexLive';
import { SettingsScopeNote } from './SettingsScopeNote';
import { SignInMethodsPanel } from './SignInMethodsPanel';
import { SpaceConfigurationPanel } from './SpaceConfigurationPanel';
import { SpaceJointDeletionPanel } from './SpaceJointDeletionPanel';
import { SpaceOffboardingPanel } from './SpaceOffboardingPanel';
import { StorageSection } from './StorageSection';
import './SettingsPage.css';

export interface SettingsPageProps {
  apiBaseUrl: string;
  accessToken: string;
  account: AccountView;
  spaceId: string;
  devicePush?: DevicePushController;
}

export function SettingsPage(props: SettingsPageProps) {
  const { t } = useTranslation();
  const location = useLocation();
  const { settingsCategory, appearancePage } = useParams<{
    settingsCategory?: string;
    appearancePage?: string;
  }>();

  const configuration = useMemo(
    () =>
      new Configuration({
        basePath: props.apiBaseUrl,
        headers: { Authorization: `Bearer ${props.accessToken}` },
      }),
    [props.accessToken, props.apiBaseUrl],
  );
  const spacesApi = useMemo(
    () => new SpacesApi(configuration),
    [configuration],
  );
  const rulesApi = useMemo(() => new RulesApi(configuration), [configuration]);
  const notificationsApi = useMemo(
    () => new NotificationsApi(configuration),
    [configuration],
  );
  const demoMode = isDemoModeConfigured();

  const legacyCategory =
    settingsCategory === undefined
      ? settingsCategoryIdFromHash(location.hash)
      : null;
  if (legacyCategory === 'relationship')
    return <Navigate replace to={profileTaskPath('invite')} />;
  if (legacyCategory) {
    return <Navigate replace to={settingsCategoryPath(legacyCategory)} />;
  }

  if (
    settingsCategory !== undefined &&
    !isSettingsCategoryId(settingsCategory)
  ) {
    return <Navigate replace to={MORE_SETTINGS_ROUTE} />;
  }

  const categoryId: SettingsCategoryId | null =
    settingsCategory && isSettingsCategoryId(settingsCategory)
      ? settingsCategory
      : null;
  // The page is gone: its tasks live in the profile.
  if (categoryId === 'relationship')
    return (
      <Navigate
        replace
        to={
          location.hash === '#partner-connection-title'
            ? profileTaskPath('invite')
            : MORE_PROFILE_ROUTE
        }
        state={location.state}
      />
    );
  if (categoryId === 'memories')
    return <Navigate replace to={MORE_SETTINGS_ROUTE} />;
  // The page is gone: one's own Wir page is arranged in Appearance.
  if (categoryId === 'today')
    return (
      <Navigate replace to={appearancePagePath('wir')} state={location.state} />
    );
  const owner = {
    apiBaseUrl: props.apiBaseUrl,
    accessToken: props.accessToken,
    accountId: props.account.id,
    spaceId: props.spaceId,
  };
  if (appearancePage !== undefined) {
    const page = APPEARANCE_PAGE_IDS.find((id) => id === appearancePage);
    return page ? (
      <AppearanceSettings key={page} page={page} owner={owner} />
    ) : (
      <Navigate replace to={settingsCategoryPath('appearance')} />
    );
  }
  if (categoryId === 'appearance') return <AppearanceSettings owner={owner} />;
  const category = categoryId ? settingsCategoryDefinition(categoryId) : null;

  let categoryContent = null;
  if (categoryId === 'shared') {
    categoryContent = (
      <div className="settings-category-content settings-shared-features">
        <SettingsScopeNote scope="shared" />
        <SpaceConfigurationPanel
          spacesApi={spacesApi}
          accountId={props.account.id}
          spaceId={props.spaceId}
        />
      </div>
    );
  } else if (categoryId === 'notifications') {
    categoryContent = (
      <section
        id="settings-notifications"
        className="settings-category-content settings-functional-panel"
        aria-label={t('profileIdentity.settingsNotifications')}
      >
        <SettingsScopeNote scope="personal" />
        <NotificationSettingsPanel
          notificationsApi={notificationsApi}
          accountId={props.account.id}
          devicePush={props.devicePush}
        />
        <section
          className="important-dates-settings"
          aria-labelledby="important-dates-heading"
        >
          <div className="settings-section-head">
            <h2 id="important-dates-heading">
              {t('notificationSettings.dates')}
            </h2>
            <p className="settings-section-intro">
              {t('profileIdentity.importantDatesIntro')}
            </p>
          </div>
          <div className="important-date-reminder-list">
            <AnniversaryReminderSettings
              rulesApi={rulesApi}
              spaceId={props.spaceId}
            />
            <PartnerBirthdayReminderSettings
              rulesApi={rulesApi}
              spaceId={props.spaceId}
            />
          </div>
        </section>
        <OccasionHolidaySettings
          instance={props.apiBaseUrl}
          accountId={props.account.id}
          spaceId={props.spaceId}
        />
        <div className="form-actions settings-notification-inbox-action">
          <Link
            className="button-link secondary-link"
            to={MORE_NOTIFICATIONS_ROUTE}
          >
            {t('profileIdentity.settingsNotificationsAction')}
          </Link>
        </div>
      </section>
    );
  } else if (categoryId === 'app') {
    categoryContent = (
      <div className="settings-category-content settings-appearance-block">
        <LanguageSettings
          key={`${props.apiBaseUrl}:${props.account.id}`}
          apiBaseUrl={props.apiBaseUrl}
          accessToken={props.accessToken}
          accountId={props.account.id}
        />
        <HapticsSettings />
      </div>
    );
  } else if (categoryId === 'calendar') {
    categoryContent = (
      <CalendarSyncSettings
        key={`calendar:${props.apiBaseUrl}:${props.account.id}:${props.spaceId}`}
        apiBaseUrl={props.apiBaseUrl}
        accessToken={props.accessToken}
        accountId={props.account.id}
        spaceId={props.spaceId}
      />
    );
  } else if (categoryId === 'media') {
    categoryContent = (
      <>
        <PhotoSourceSettingsPanel
          key={`${props.apiBaseUrl}:${props.account.id}:${props.spaceId}`}
          apiBaseUrl={props.apiBaseUrl}
          accessToken={props.accessToken}
          accountId={props.account.id}
          spaceId={props.spaceId}
        />
        <GoogleAccountSettings
          key={`google:${props.apiBaseUrl}:${props.account.id}:${props.spaceId}`}
          apiBaseUrl={props.apiBaseUrl}
          accessToken={props.accessToken}
          accountId={props.account.id}
          spaceId={props.spaceId}
        />
      </>
    );
  } else if (categoryId === 'data') {
    categoryContent = (
      <div
        id="settings-data"
        className="settings-category-content settings-data-block"
      >
        <StorageSection
          apiBaseUrl={props.apiBaseUrl}
          accessToken={props.accessToken}
          accountId={props.account.id}
          spaceId={props.spaceId}
        />
      </div>
    );
  } else if (categoryId === 'account') {
    categoryContent = (
      <div className="settings-category-content">
        <ProSettingsRow />
        {demoMode ? null : (
          <SignInMethodsPanel
            apiBaseUrl={props.apiBaseUrl}
            accessToken={props.accessToken}
            accountId={props.account.id}
            spaceId={props.spaceId}
          />
        )}
        <section
          id="settings-account"
          className="settings-sensitive-zone"
          aria-labelledby="settings-sensitive-heading"
        >
          <div className="settings-sensitive-head">
            <h2 id="settings-sensitive-heading">
              {t('profileIdentity.settingsSensitiveTitle')}
            </h2>
            <p>{t('profileIdentity.settingsSensitiveIntro')}</p>
          </div>
          <div className="settings-sensitive-grid">
            <SpaceOffboardingPanel
              spacesApi={spacesApi}
              spaceId={props.spaceId}
              demoMode={demoMode}
            />
            {demoMode ? null : (
              <SpaceJointDeletionPanel
                spacesApi={spacesApi}
                spaceId={props.spaceId}
              />
            )}
            <AccountSettingsPanel
              apiBaseUrl={props.apiBaseUrl}
              accessToken={props.accessToken}
              demoMode={demoMode}
            />
          </div>
        </section>
      </div>
    );
  }

  return (
    <div
      className={
        category
          ? 'page settings-page settings-category-page'
          : 'page settings-page settings-index-page'
      }
    >
      <PageHeader
        eyebrow={category ? t('navigation.settings') : undefined}
        title={category ? t(category.titleKey) : t('navigation.settings')}
        description={
          categoryId === 'notifications' || categoryId === 'shared'
            ? undefined
            : category
              ? t(category.descriptionKey)
              : t('profileIdentity.settingsPageIntro')
        }
      />

      {category ? (
        categoryContent
      ) : (
        <SettingsIndexLive
          apiBaseUrl={props.apiBaseUrl}
          accessToken={props.accessToken}
          accountId={props.account.id}
          spaceId={props.spaceId}
          demoMode={demoMode}
        />
      )}
    </div>
  );
}
