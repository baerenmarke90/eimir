import type { NotificationsApi } from '../api/generated/apis/NotificationsApi';
import type { RulesApi } from '../api/generated/apis/RulesApi';
import type { DevicePushController } from '../client/devicePush';
import { usePartnerName } from '../client/partnerLocation';
import { usePartnerNickname } from '../client/partnerNickname';
import { useTranslation } from '../i18n';
import {
  AnniversaryReminderSettings,
  PartnerBirthdayReminderSettings,
} from './AnniversaryReminderSettings';
import { NotificationSettingsPanel } from './NotificationSettingsPanel';
import { OccasionHolidaySettings } from './OccasionHolidaySettings';

/** Settings > Notifications: push, what, important days, when. */
export function NotificationSettingsSection({
  notificationsApi,
  rulesApi,
  devicePush,
  ...owner
}: {
  notificationsApi: NotificationsApi;
  rulesApi: RulesApi;
  devicePush?: DevicePushController;
  apiBaseUrl: string;
  accessToken: string;
  accountId: string;
  spaceId: string;
}) {
  const { t } = useTranslation();
  const partner = usePartnerName(owner);
  const { relationshipLabel } = usePartnerNickname();
  const partnerName = partner.name
    ? relationshipLabel(partner.id, partner.name, '')
    : undefined;
  const { apiBaseUrl, accountId, spaceId } = owner;

  return (
    <section
      id="settings-notifications"
      className="settings-category-content settings-functional-panel"
      aria-label={t('profileIdentity.settingsNotifications')}
    >
      <NotificationSettingsPanel
        // Nothing opened or said for one owner stays for another.
        key={`${apiBaseUrl}:${accountId}:${spaceId}`}
        notificationsApi={notificationsApi}
        accountId={accountId}
        devicePush={devicePush}
        partnerName={partnerName}
      >
        <section
          className="notification-setting-group important-dates-settings"
          aria-labelledby="important-dates-heading"
        >
          <h2 id="important-dates-heading">
            {t('notificationSettings.dates')}
          </h2>
          <div className="notification-setting-rows important-date-reminder-list">
            <AnniversaryReminderSettings
              rulesApi={rulesApi}
              spaceId={spaceId}
            />
            <PartnerBirthdayReminderSettings
              rulesApi={rulesApi}
              spaceId={spaceId}
              partnerName={partnerName}
            />
            <OccasionHolidaySettings
              instance={apiBaseUrl}
              accountId={accountId}
              spaceId={spaceId}
            />
          </div>
        </section>
      </NotificationSettingsPanel>
    </section>
  );
}
