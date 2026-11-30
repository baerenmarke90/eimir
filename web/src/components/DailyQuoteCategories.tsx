import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import type { DailyQuoteApi } from '../api/generated/apis/DailyQuoteApi';
import {
  type DailyQuotePreferenceSnapshot,
  dailyQuoteCatalogQueryKey,
  dailyQuotePreferencesQueryKey,
  dailyQuoteQueryKey,
  isDailyQuoteConflict,
  isDailyQuoteEntitlementRequired,
  loadDailyQuoteCatalog,
  loadDailyQuotePreferences,
  saveDailyQuotePreferences,
} from '../client/dailyQuote';
import { clientProblemKind } from '../client/problemDetails';
import { withdrawDailyQuote } from '../client/useDailyQuoteSetting';
import { useTranslation } from '../i18n';
import './DailyQuoteCard.css';

/**
 * The categories of the person's own quote. A tap saves at once; taps made
 * meanwhile are saved together afterwards, so no request overtakes another.
 */
export function DailyQuoteCategories({
  quoteApi,
  accountId,
  spaceId,
}: {
  quoteApi: DailyQuoteApi;
  accountId: string;
  spaceId: string;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const preferencesKey = dailyQuotePreferencesQueryKey(accountId, spaceId);
  /** What the person wants, while it differs from what is saved. */
  const [wanted, setWanted] = useState<string[] | null>(null);
  const latest = useRef<string[] | null>(null);
  const saving = useRef(false);

  const catalog = useQuery({
    queryKey: dailyQuoteCatalogQueryKey(accountId, spaceId),
    queryFn: ({ signal }) => loadDailyQuoteCatalog(quoteApi, spaceId, signal),
    retry: false,
  });
  const preferences = useQuery({
    queryKey: preferencesKey,
    queryFn: ({ signal }) =>
      loadDailyQuotePreferences(quoteApi, spaceId, signal),
    retry: false,
    gcTime: 0,
  });

  const loadError = preferences.error ?? catalog.error;
  useEffect(() => {
    if (isDailyQuoteEntitlementRequired(loadError))
      withdrawDailyQuote(queryClient, accountId, spaceId);
  }, [accountId, loadError, queryClient, spaceId]);

  const save = useMutation({
    networkMode: 'always',
    mutationFn: (write: {
      snapshot: DailyQuotePreferenceSnapshot;
      ids: string[];
    }) =>
      saveDailyQuotePreferences(quoteApi, spaceId, write.snapshot, {
        selectedCategoryIds: write.ids,
      }),
    onSuccess: (snapshot, { ids }) => {
      queryClient.setQueryData(preferencesKey, snapshot);
      void queryClient.invalidateQueries({
        queryKey: dailyQuoteQueryKey(accountId, spaceId),
      });
      saving.current = false;
      if (latest.current === ids) want(null);
      else submit();
    },
    onError: (error) => {
      saving.current = false;
      if (isDailyQuoteEntitlementRequired(error))
        withdrawDailyQuote(queryClient, accountId, spaceId);
    },
  });

  function want(ids: string[] | null) {
    latest.current = ids;
    setWanted(ids);
  }

  function submit() {
    const snapshot =
      queryClient.getQueryData<DailyQuotePreferenceSnapshot>(preferencesKey);
    if (saving.current || !latest.current || !snapshot) return;
    saving.current = true;
    save.mutate({ snapshot, ids: latest.current });
  }

  if (loadError)
    return (
      <div className="daily-quote-preference-error" role="alert">
        <p>
          {t(
            clientProblemKind(loadError) === 'offline'
              ? 'dailyQuote.preferencesOffline'
              : 'dailyQuote.preferencesUnavailable',
          )}
        </p>
        <button
          type="button"
          className="button-link"
          onClick={() => {
            void preferences.refetch();
            void catalog.refetch();
          }}
        >
          {t('common.retry')}
        </button>
      </div>
    );
  if (!preferences.data || !catalog.data)
    return (
      <p className="daily-quote-preferences-status" role="status">
        {t('dailyQuote.preferencesLoading')}
      </p>
    );

  const selected = wanted ?? preferences.data.preference.selectedCategoryIds;
  const conflict = isDailyQuoteConflict(save.error);
  return (
    <div className="daily-quote-preferences">
      <fieldset className="daily-quote-choice-group">
        <legend>{t('dailyQuote.categories')}</legend>
        <div className="daily-quote-category-grid">
          {catalog.data.categories.map(({ id, name }) => {
            const chosen = selected.includes(id);
            return (
              <label
                key={id}
                className={`daily-quote-category${chosen ? ' is-selected' : ''}`}
              >
                <input
                  type="checkbox"
                  checked={chosen}
                  onChange={() => {
                    want(
                      chosen
                        ? selected.filter((item) => item !== id)
                        : [...selected, id],
                    );
                    // After a conflict the current choice is read first.
                    if (!conflict) submit();
                  }}
                />
                <span aria-hidden="true" className="daily-quote-category-check">
                  {chosen ? '✓' : ''}
                </span>
                <span>
                  {t(`dailyQuote.catalog.categories.${id}`, {
                    defaultValue: name,
                  })}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <p className="sr-only" role="status">
        {save.isPending
          ? t('common.saving')
          : save.isSuccess
            ? t('dailyQuote.settingsSaved')
            : null}
      </p>
      {save.error ? (
        <div className="daily-quote-preference-error" role="alert">
          <p>
            {t(
              conflict
                ? 'dailyQuote.conflict'
                : clientProblemKind(save.error) === 'offline'
                  ? 'dailyQuote.preferencesOffline'
                  : 'dailyQuote.saveError',
            )}
          </p>
          <button
            type="button"
            className="button-link"
            onClick={async () => {
              if (!conflict) return submit();
              save.reset();
              want(null);
              await preferences.refetch();
            }}
          >
            {t(conflict ? 'dailyQuote.reload' : 'common.retry')}
          </button>
        </div>
      ) : null}
    </div>
  );
}
