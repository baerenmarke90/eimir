import { useOccasionHolidayPreference } from '../client/occasionHolidayPreferences';
import { useTranslation } from '../i18n';
import { EimirIcon } from './EimirIcon';
import { PreferenceSwitch } from './PreferenceSwitch';

export function OccasionHolidaySettings({
  instance,
  accountId,
  spaceId,
}: {
  instance: string;
  accountId: string;
  spaceId: string;
}) {
  const { t } = useTranslation();
  const preference = useOccasionHolidayPreference({
    instance,
    accountId,
    spaceId,
  });

  return (
    <div className="notification-setting-row occasion-holiday-settings">
      <EimirIcon name="kalender" />
      <PreferenceSwitch
        label={t('importantDates.holidaySettings.toggle')}
        description={t('importantDates.holidaySettings.description')}
        checked={preference.enabled}
        onCheckedChange={preference.setEnabled}
      />
    </div>
  );
}
