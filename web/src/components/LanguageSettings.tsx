import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  languageApi,
  languagePreferenceKey,
  loadLanguagePreference,
  saveLanguagePreference,
} from '../client/languagePreference';
import {
  ClientProblemError,
  clientProblemKind,
} from '../client/problemDetails';
import { postSnackbar } from '../client/snackbar';
import { useTranslation } from '../i18n';
import {
  AUTOMATIC_LANGUAGE,
  detectLocale,
  localeCatalog,
  resolveSupportedLocale,
  supportedLocales,
} from '../i18n/locale';
import { EimirIcon } from './EimirIcon';
import { ItemMenuSheet } from './ItemActions';
import './SettingsIndex.css';

/**
 * The person's own language: a row of the settings overview that says what
 * applies, and a sheet with the choices.
 */
export function LanguageSettings({
  apiBaseUrl,
  accessToken,
  accountId,
}: {
  apiBaseUrl: string;
  accessToken: string;
  accountId: string;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const api = useMemo(
    () => languageApi(apiBaseUrl, accessToken),
    [apiBaseUrl, accessToken],
  );
  const key = languagePreferenceKey(apiBaseUrl, accountId);
  const owner = `${apiBaseUrl}:${accountId}`;
  const activeOwner = useRef(owner);
  activeOwner.current = owner;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const [attempt, setAttempt] = useState<{
    owner: string;
    preference: string;
  } | null>(null);
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => loadLanguagePreference(api, signal),
    retry: false,
  });
  const mutation = useMutation({
    networkMode: 'always',
    mutationFn: (preference: string) => {
      if (navigator.onLine === false) throw new ClientProblemError('offline');
      if (!query.data) throw new Error('Language preference is not loaded.');
      return saveLanguagePreference(api, preference, query.data.version);
    },
    onSuccess: (saved) => {
      if (activeOwner.current !== owner) return;
      queryClient.setQueryData(key, saved);
      setAttempt(null);
      if (!mounted.current) return;
      setOpen(false);
      postSnackbar('languageSettings.saved');
    },
  });
  const error = mutation.error ?? query.error;
  const problem = clientProblemKind(error);
  const conflict = problem === 'conflict';
  const attempted = attempt?.owner === owner ? attempt.preference : null;
  const preference = query.data?.preference;
  const value = attempted ?? preference;
  const named = resolveSupportedLocale(preference);
  const deviceName = localeCatalog[detectLocale()].name;

  function choose(next: string) {
    if (mutation.isPending) return;
    if (next === preference) {
      mutation.reset();
      setAttempt(null);
      setOpen(false);
      return;
    }
    setAttempt({ owner, preference: next });
    mutation.mutate(next);
  }

  function choice(id: string, name: string, lang?: string) {
    return (
      <button
        key={id}
        type="button"
        className="item-menu-option"
        aria-pressed={value === id}
        disabled={!query.data}
        onClick={() => choose(id)}
      >
        <span className="item-menu-copy">
          <strong lang={lang}>{name}</strong>
          {lang ? null : (
            <span>{t('languageSettings.device', { name: deviceName })}</span>
          )}
        </span>
        {value === id ? <EimirIcon name="check" /> : null}
      </button>
    );
  }

  return (
    <li>
      <button
        ref={trigger}
        type="button"
        className="settings-category-link"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <span className="more-destination-icon" aria-hidden="true">
          <EimirIcon name="sprache" />
        </span>
        <span className="settings-category-copy">
          <strong>{t('languageSettings.title')}</strong>
          {preference === undefined ? (
            <span>
              {t(
                query.isPending
                  ? 'languageSettings.loading'
                  : 'languageSettings.unread',
              )}
            </span>
          ) : preference === AUTOMATIC_LANGUAGE || !named ? (
            <span>
              {t('languageSettings.automaticNow', { name: deviceName })}
            </span>
          ) : (
            <span lang={named}>{localeCatalog[named].name}</span>
          )}
        </span>
      </button>
      <ItemMenuSheet
        open={open}
        title={t('languageSettings.title')}
        restoreFocusRef={trigger}
        isCloseBlocked={mutation.isPending}
        footnote={t('languageSettings.personal')}
        onClose={() => {
          setOpen(false);
          setAttempt(null);
          mutation.reset();
        }}
      >
        {choice(AUTOMATIC_LANGUAGE, t('languageSettings.automatic'))}
        {supportedLocales.map((locale) =>
          choice(locale, localeCatalog[locale].name, locale),
        )}
        <div role="status" aria-busy={mutation.isPending}>
          {mutation.isPending
            ? t('languageSettings.saving')
            : query.isPending
              ? t('languageSettings.loading')
              : null}
        </div>
        {error ? (
          <div className="inline-message error" role="alert">
            <p>
              {t(
                conflict
                  ? 'languageSettings.conflict'
                  : problem === 'offline'
                    ? 'languageSettings.offline'
                    : query.data
                      ? 'languageSettings.error'
                      : 'languageSettings.unread',
              )}
            </p>
            <button
              type="button"
              className="secondary"
              disabled={mutation.isPending}
              onClick={() => {
                if (conflict || !query.data) {
                  mutation.reset();
                  setAttempt(null);
                  void query.refetch();
                } else if (value) mutation.mutate(value);
              }}
            >
              {t(
                conflict || !query.data
                  ? 'languageSettings.reload'
                  : 'languageSettings.retry',
              )}
            </button>
          </div>
        ) : null}
      </ItemMenuSheet>
    </li>
  );
}
