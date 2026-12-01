import { hashKey, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import type { DashboardView } from '../api/generated/models/DashboardView';
import type { ProfilesApi } from '../api/generated/apis/ProfilesApi';
import type { PartnerNicknameView } from '../api/generated/models/PartnerNicknameView';
import { useTranslation } from '../i18n';
import { dashboardQueryKey } from './dashboardQueries';
import { usePartnerName } from './partnerLocation';
import { firstNameFromDisplayName } from './personalName';
import { normalizeClientError } from './problemDetails';

type PartnerNicknameContextValue = {
  state: PartnerNicknameView | null;
  /** The nickname is still being read. */
  loading: boolean;
  nicknameFor: (accountId: string | null | undefined) => string | null;
  relationshipLabel: (
    accountId: string | null | undefined,
    displayName: string | null | undefined,
    fallback: string,
  ) => string;
  /** The nickname, else the first name; empty alone or until it is known. */
  partnerName: string;
  /** A text that names the partner is shown: read the name if needed. */
  wantPartnerName: () => void;
};

const PartnerNicknameContext = createContext<PartnerNicknameContextValue>({
  state: null,
  loading: false,
  nicknameFor: () => null,
  relationshipLabel: (_accountId, displayName, fallback) =>
    firstNameFromDisplayName(displayName, fallback),
  partnerName: '',
  wantPartnerName: () => undefined,
});

export function partnerNicknameQueryKey(spaceId: string, accountId: string) {
  return ['partner-nickname', spaceId, accountId] as const;
}

export function PartnerNicknameProvider({
  profilesApi,
  apiBaseUrl = '',
  accessToken = '',
  spaceId,
  accountId,
  children,
}: {
  profilesApi: ProfilesApi;
  apiBaseUrl?: string;
  accessToken?: string;
  spaceId: string;
  accountId: string;
  children: ReactNode;
}) {
  const query = useQuery({
    queryKey: partnerNicknameQueryKey(spaceId, accountId),
    queryFn: async () => {
      try {
        return await profilesApi.getPartnerNickname({ spaceId });
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    retry: false,
  });

  // The dashboard read of the app start knows the partner already. Only a page
  // opened without it reads the Space, and only once a text asks for the name.
  // It only listens: an observer here would take part in Wir's own read.
  const queryClient = useQueryClient();
  const listen = useCallback(
    (onChange: () => void) => {
      const hash = hashKey(dashboardQueryKey(spaceId));
      return queryClient.getQueryCache().subscribe((event) => {
        if (event.query.queryHash === hash) onChange();
      });
    },
    [queryClient, spaceId],
  );
  const dashboard = useSyncExternalStore(listen, () =>
    queryClient.getQueryData<DashboardView>(dashboardQueryKey(spaceId)),
  );
  const [wanted, setWanted] = useState(false);
  const wantPartnerName = useCallback(() => setWanted(true), []);
  const space = usePartnerName({
    apiBaseUrl,
    accessToken,
    accountId,
    spaceId,
    enabled: wanted && !dashboard && Boolean(accessToken),
  });
  const partner = dashboard?.space?.partner;
  const partnerId = space.paired ? space.id : partner?.id;
  const partnerDisplayName = space.paired ? space.name : partner?.displayName;

  const value = useMemo<PartnerNicknameContextValue>(() => {
    const nicknameFor = (personId: string | null | undefined) =>
      personId && personId === query.data?.partnerId
        ? (query.data.nickname ?? null)
        : null;
    return {
      state: query.data ?? null,
      loading: query.isLoading,
      nicknameFor,
      relationshipLabel: (personId, displayName, fallback) =>
        nicknameFor(personId) ||
        firstNameFromDisplayName(displayName, fallback),
      partnerName:
        nicknameFor(partnerId) ||
        firstNameFromDisplayName(partnerDisplayName, ''),
      wantPartnerName,
    };
  }, [
    query.data,
    query.isLoading,
    partnerId,
    partnerDisplayName,
    wantPartnerName,
  ]);

  return (
    <PartnerNicknameContext.Provider value={value}>
      {children}
    </PartnerNicknameContext.Provider>
  );
}

export function usePartnerNickname(): PartnerNicknameContextValue {
  return useContext(PartnerNicknameContext);
}

/** The partner as this person calls them; empty alone or until it is known. */
export function usePartnerLabel(): string {
  const { partnerName, wantPartnerName } = usePartnerNickname();
  useEffect(wantPartnerName, [wantPartnerName]);
  return partnerName;
}

/**
 * Texts that speak about the partner: `<key>Named` with the nickname, else the
 * first name; `<key>` while alone or until the name is known. A name is never
 * declined and says nothing about gender, so the named text is its own sentence.
 */
export function usePartnerText(): (
  key: string,
  options?: Record<string, unknown> & { partner?: string },
) => string {
  const { t } = useTranslation();
  const label = usePartnerLabel();
  return useCallback(
    (key, options) => {
      const partner = options?.partner || label;
      return partner
        ? t(`${key}Named`, { ...options, partner })
        : t(key, options ?? {});
    },
    [label, t],
  );
}
