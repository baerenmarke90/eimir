import { useMemo } from 'react';
import { DailyQuoteApi } from '../api/generated/apis/DailyQuoteApi';
import { DashboardApi } from '../api/generated/apis/DashboardApi';
import { EntitlementsApi } from '../api/generated/apis/EntitlementsApi';
import { Configuration } from '../client/apiConfiguration';
import type { DashboardModuleKey } from '../client/dashboardModules';
import {
  usePartnerLocationApi,
  usePartnerLocationSettings,
} from '../client/partnerLocation';
import {
  entitlementLoader,
  useSpaceCapability,
} from '../client/spaceEntitlement';
import { useWirAreas } from '../client/useWirAreas';
import { GAMES_COUPLE_CAPABILITY } from './GamesProductArea';

const PARTNER_DISTANCE_MODULE: readonly DashboardModuleKey[] = [
  'partner_distance',
];
// Both Wir game modules are Premium (`games.couple`).
const GAMES_MODULES: readonly DashboardModuleKey[] = [
  'games_waiting',
  'shared_garden',
];
const NONE: readonly DashboardModuleKey[] = [];

/**
 * Appearance › Wir (#1792): the `partner_distance` module
 * (`partnerLocation.wirModuleLabel`) is shown,
 * hidden and moved like every other Wir module. It is listed only where
 * partner distance is available at all (Premium, paired, enabled on this
 * deployment); otherwise it stays out of the list without a reason.
 */
export function usePartnerDistanceModuleUnavailable({
  apiBaseUrl,
  accessToken,
  accountId,
  spaceId,
}: {
  apiBaseUrl: string;
  accessToken: string;
  accountId: string;
  spaceId: string;
}): { keys: readonly DashboardModuleKey[]; loading: boolean } {
  const owner = { apiBaseUrl, accessToken, accountId, spaceId };
  const api = usePartnerLocationApi(owner);
  const settings = usePartnerLocationSettings({ ...owner, api });
  return {
    keys: settings.data?.available === true ? NONE : PARTNER_DISTANCE_MODULE,
    loading: settings.isLoading,
  };
}

/**
 * Appearance › Wir (Product Owner 2026-11-17): the shared garden module, and
 * the waiting games module (#2158 C), are Premium (`games.couple`). Without the capability their rows stay listed with
 * the Pro marker but off and locked; a saved choice is kept and
 * returns with Pro. Reuses the session's single entitlement read.
 */
export function useSharedGardenModuleLocked({
  apiBaseUrl,
  accessToken,
  accountId,
  spaceId,
}: {
  apiBaseUrl: string;
  accessToken: string;
  accountId: string;
  spaceId: string;
}): readonly DashboardModuleKey[] {
  const load = useMemo(
    () =>
      entitlementLoader(
        new EntitlementsApi(
          new Configuration({
            basePath: apiBaseUrl,
            headers: { Authorization: `Bearer ${accessToken}` },
          }),
        ),
        spaceId,
      ),
    [apiBaseUrl, accessToken, spaceId],
  );
  const games = useSpaceCapability({
    accountId,
    spaceId,
    load,
    capability: GAMES_COUPLE_CAPABILITY,
  });
  return games.data === true && !games.isError ? NONE : GAMES_MODULES;
}

/** The areas of the signed-in account in its Space. */
export function useOwnWirAreas(owner: {
  apiBaseUrl: string;
  accessToken: string;
  accountId: string;
  spaceId: string;
}) {
  const { apiBaseUrl, accessToken, accountId, spaceId } = owner;
  const apis = useMemo(() => {
    const configuration = new Configuration({
      basePath: apiBaseUrl,
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    return {
      dashboardApi: new DashboardApi(configuration),
      quoteApi: new DailyQuoteApi(configuration),
      entitlementsApi: new EntitlementsApi(configuration),
    };
  }, [apiBaseUrl, accessToken]);
  const distance = usePartnerDistanceModuleUnavailable(owner);
  return useWirAreas({
    ...apis,
    instance: apiBaseUrl,
    accountId,
    spaceId,
    unavailableModuleKeys: distance.keys,
    lockedModuleKeys: useSharedGardenModuleLocked(owner),
    loading: distance.loading,
  });
}
