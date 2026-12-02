import { resolvedLocale, useTranslation } from '../i18n';

/** What a person says about themself besides preferences. */
export function ProfileFacts({
  birthday,
}: {
  birthday: Date | null | undefined;
}) {
  const { t } = useTranslation();
  if (!birthday) return null;
  return (
    <dl className="profile-facts">
      <div>
        <dt>{t('profileIdentity.birthdayLabel')}</dt>
        <dd>
          {new Intl.DateTimeFormat(resolvedLocale(), {
            dateStyle: 'long',
            timeZone: 'UTC',
          }).format(new Date(birthday))}
        </dd>
      </div>
    </dl>
  );
}
