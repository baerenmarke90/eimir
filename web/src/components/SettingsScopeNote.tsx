import { useTranslation } from '../i18n';
import { EimirIcon } from './EimirIcon';
import './SettingsScopeNote.css';

/**
 * Says that a settings page is only the person's own, with a short
 * consequence line. The chip never carries the meaning by colour alone.
 */
export function SettingsScopeNote() {
  const { t } = useTranslation();
  return (
    <p className="settings-scope-note">
      <span className="settings-scope-chip">
        <EimirIcon name="profil" />
        {t('profileIdentity.scopePersonal')}
      </span>
      <span className="settings-scope-hint">
        {t('profileIdentity.scopePersonalHint')}
      </span>
    </p>
  );
}
