import {
  type QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import type { DailyQuoteApi } from '../api/generated/apis/DailyQuoteApi';
import type { DashboardModulePreferenceList } from '../api/generated/models/DashboardModulePreferenceList';
import type { EntitlementsApi } from '../api/generated/apis/EntitlementsApi';
import {
  DAILY_QUOTE_CAPABILITY,
  type DailyQuotePreferenceSnapshot,
  dailyQuotePreferencesQueryKey,
  dailyQuoteQueryKey,
  isDailyQuoteEntitlementRequired,
  loadDailyQuotePreferences,
  saveDailyQuotePreferences,
} from './dailyQuote';
import { dashboardPreferencesQueryKey } from './dashboardPreferences';
import {
  entitlementLoader,
  useSpaceCapability,
  withdrawSpaceCapability,
} from './spaceEntitlement';

/** The server denied the quote: the session view and the read lose it at once. */
export function withdrawDailyQuote(
  client: QueryClient,
  accountId: string,
  spaceId: string,
): void {
  client.removeQueries({
    queryKey: dailyQuotePreferencesQueryKey(accountId, spaceId),
    exact: true,
  });
  withdrawSpaceCapability(client, accountId, spaceId, DAILY_QUOTE_CAPABILITY);
}

/** The person's own quote of the day: shown or not, and its categories. */
export function useDailyQuoteSetting({
  quoteApi,
  entitlementsApi,
  accountId,
  spaceId,
}: {
  quoteApi: DailyQuoteApi;
  entitlementsApi: EntitlementsApi;
  accountId: string;
  spaceId: string;
}) {
  const queryClient = useQueryClient();
  const preferencesKey = dailyQuotePreferencesQueryKey(accountId, spaceId);
  const load = useMemo(
    () => entitlementLoader(entitlementsApi, spaceId),
    [entitlementsApi, spaceId],
  );
  // Reuses the session's single entitlement read from app start.
  const entitlement = useSpaceCapability({
    accountId,
    spaceId,
    load,
    capability: DAILY_QUOTE_CAPABILITY,
  });
  const allowed = entitlement.data === true;
  const preferences = useQuery({
    queryKey: preferencesKey,
    queryFn: ({ signal }) =>
      loadDailyQuotePreferences(quoteApi, spaceId, signal),
    enabled: allowed,
    retry: false,
    gcTime: 0,
  });

  useEffect(() => {
    if (isDailyQuoteEntitlementRequired(preferences.error))
      withdrawDailyQuote(queryClient, accountId, spaceId);
  }, [accountId, spaceId, preferences.error, queryClient]);

  const mutation = useMutation({
    mutationFn: async (enabled: boolean) => {
      // Undo can outlive the page and its read: then the state is read again.
      const snapshot =
        queryClient.getQueryData<DailyQuotePreferenceSnapshot>(
          preferencesKey,
        ) ?? (await loadDailyQuotePreferences(quoteApi, spaceId));
      return saveDailyQuotePreferences(quoteApi, spaceId, snapshot, {
        enabled,
      });
    },
    networkMode: 'always',
    onSuccess: (snapshot, enabled) => {
      queryClient.setQueryData(preferencesKey, snapshot);
      void queryClient.invalidateQueries({
        queryKey: dailyQuoteQueryKey(accountId, spaceId),
      });
      // The server also shows the Wir module of a quote that was turned on.
      if (enabled)
        queryClient.setQueryData<DashboardModulePreferenceList>(
          dashboardPreferencesQueryKey(accountId, spaceId),
          (current) =>
            current && {
              ...current,
              items: [
                ...current.items.map((item) =>
                  item.moduleKey === 'daily_quote'
                    ? { ...item, visible: true }
                    : item,
                ),
                ...(current.items.some(
                  (item) => item.moduleKey === 'daily_quote',
                )
                  ? []
                  : [{ moduleKey: 'daily_quote', visible: true }]),
              ],
            },
        );
    },
    onError: (error) => {
      if (isDailyQuoteEntitlementRequired(error))
        withdrawDailyQuote(queryClient, accountId, spaceId);
    },
  });

  const error = entitlement.error ?? preferences.error ?? mutation.error;
  return {
    allowed,
    loading: entitlement.isPending || (allowed && preferences.isPending),
    enabled: allowed && preferences.data?.preference.enabled === true,
    categoryIds: preferences.data?.preference.selectedCategoryIds ?? [],
    blocked:
      !allowed || !preferences.data || Boolean(error) || mutation.isPending,
    error: isDailyQuoteEntitlementRequired(error) ? null : error,
    retry: () => {
      mutation.reset();
      void entitlement.refetch();
      if (allowed) void preferences.refetch();
    },
    setEnabled: (enabled: boolean): Promise<boolean> =>
      mutation.mutateAsync(enabled).then(
        () => true,
        () => false,
      ),
  };
}
