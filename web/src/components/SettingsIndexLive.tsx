import type { AppUpdatesAdapter } from '../client/appUpdates';
import {
  type SettingsStatusOwner,
  useSettingsStatuses,
} from '../client/useSettingsStatuses';
import { HapticsSettings } from './HapticsSettings';
import { LanguageSettings } from './LanguageSettings';
import { PartnerLocationSettingsEntry } from './PartnerLocationSettingsEntry';
import { SettingsIndex } from './SettingsIndex';

/** The overview with live row statuses; the plain index stays query-free. */
export function SettingsIndexLive({
  updatesAdapter,
  ...props
}: SettingsStatusOwner & { updatesAdapter?: AppUpdatesAdapter }) {
  return (
    <SettingsIndex
      statuses={useSettingsStatuses(props)}
      coupleEntry={<PartnerLocationSettingsEntry {...props} />}
      personalEntries={
        <>
          <LanguageSettings
            key={`${props.apiBaseUrl}:${props.accountId}`}
            apiBaseUrl={props.apiBaseUrl}
            accessToken={props.accessToken}
            accountId={props.accountId}
          />
          <HapticsSettings />
        </>
      }
      updatesAdapter={updatesAdapter}
    />
  );
}
