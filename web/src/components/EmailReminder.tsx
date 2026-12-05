import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useApiRuntime } from '../client/apiRuntimeContext';
import {
  emailReminderDue,
  forgetPendingEmail,
  snoozeEmailReminder,
} from '../client/emailReminder';
import { MORE_SETTINGS_ROUTE } from '../client/routes';
import {
  loadSignInMethods,
  SIGN_IN_METHODS_QUERY_KEY,
} from '../client/signInMethods';
import { useTranslation } from '../i18n';
import { QuietHint } from './QuietHint';

/** Quiet reminder on Wir until the address noted while joining is confirmed. */
export function EmailReminder() {
  const runtime = useApiRuntime();
  if (!runtime?.accountId) return null;
  return (
    <Reminder
      key={runtime.accountId}
      apiBaseUrl={runtime.apiBaseUrl}
      accessToken={runtime.accessToken}
      accountId={runtime.accountId}
    />
  );
}

function Reminder({
  apiBaseUrl,
  accessToken,
  accountId,
}: {
  apiBaseUrl: string;
  accessToken: string;
  accountId: string;
}) {
  const { t } = useTranslation();
  const [due, setDue] = useState(() => emailReminderDue(accountId));
  const methods = useQuery({
    queryKey: [...SIGN_IN_METHODS_QUERY_KEY, apiBaseUrl],
    queryFn: () => loadSignInMethods(apiBaseUrl, accessToken),
    enabled: due,
    retry: false,
  });
  const open = Boolean(
    methods.data?.pendingEmail || methods.data?.canNoteEmail,
  );
  const settled = methods.isSuccess && !open;
  useEffect(() => {
    if (settled) forgetPendingEmail(accountId);
  }, [accountId, settled]);

  if (!due || !open) return null;
  return (
    <QuietHint
      action={{
        to: `${MORE_SETTINGS_ROUTE}/account`,
        label: t('invitationEntry.reminderAction'),
      }}
      dismissLabel={t('invitationEntry.reminderLater')}
      onDismiss={() => {
        snoozeEmailReminder(accountId);
        setDue(false);
      }}
    >
      {t('invitationEntry.reminder')}
    </QuietHint>
  );
}
