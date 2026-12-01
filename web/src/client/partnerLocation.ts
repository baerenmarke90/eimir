import {
  type QueryClient,
  skipToken,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { EntitlementsApi } from '../api/generated/apis/EntitlementsApi';
import { PartnerLocationApi } from '../api/generated/apis/PartnerLocationApi';
import { SpacesApi } from '../api/generated/apis/SpacesApi';
import type { PartnerLocationSettingsView } from '../api/generated/models/PartnerLocationSettingsView';
import type { SharingLevel } from '../api/generated/models/SharingLevel';
import type { SharingPrecision } from '../api/generated/models/SharingPrecision';
import { Configuration } from './apiConfiguration';
import { ClientProblemError, normalizeClientError } from './problemDetails';
import {
  entitlementLoader,
  useSpaceCapability,
  withdrawSpaceCapability,
} from './spaceEntitlement';

/**
 * Owner-side presentation helpers for partner distance (#1792). The server is
 * authoritative for consent, entitlement and expiry; see
 * docs/m9/PARTNER-LOCATION.md.
 */

export const PARTNER_LOCATION_CAPABILITY = 'presence.location';

export type SharedLevel = Exclude<SharingLevel, 'OFF'>;
export type SharingDuration = 'hour' | 'evening' | 'indefinite';

/** Product Owner decision 2026-11-13: a bounded option is preselected. */
export const DEFAULT_SHARING_DURATION: SharingDuration = 'evening';
export const SHARING_DURATIONS: readonly SharingDuration[] = [
  'hour',
  'evening',
  'indefinite',
];

const HOUR_MS = 60 * 60 * 1000;
const EVENING_HOUR = 23;
const EVENING_MINUTE = 59;
/** An evening end closer than this rolls over to the next evening. */
const MIN_EVENING_REMAINING_MS = 60 * 1000;
/** The server accepts at most 24 h; keep a margin for clock skew. */
const MAX_BOUNDED_MS = 24 * HOUR_MS - 5 * 60 * 1000;

/** The server-authoritative duration request for a chosen option. */
export function sharingDurationRequest(
  duration: SharingDuration,
  now: Date = new Date(),
): { indefinite: boolean; expiresAt: Date | null } {
  if (duration === 'indefinite') return { indefinite: true, expiresAt: null };
  if (duration === 'hour') {
    return { indefinite: false, expiresAt: new Date(now.getTime() + HOUR_MS) };
  }
  const evening = new Date(now);
  evening.setHours(EVENING_HOUR, EVENING_MINUTE, 0, 0);
  if (evening.getTime() - now.getTime() < MIN_EVENING_REMAINING_MS) {
    evening.setDate(evening.getDate() + 1);
  }
  const latest = now.getTime() + MAX_BOUNDED_MS;
  return {
    indefinite: false,
    expiresAt: evening.getTime() > latest ? new Date(latest) : evening,
  };
}

/** The duration option that best describes an existing share. */
export function currentSharingDuration(
  settings: Pick<PartnerLocationSettingsView, 'indefinite' | 'expiresAt'>,
): SharingDuration {
  if (settings.indefinite) return 'indefinite';
  return DEFAULT_SHARING_DURATION;
}

/** Whether moving from `from` to `to` makes more visible to the partner. */
export function raisesVisibility(
  from: SharingLevel,
  to: SharingLevel,
): boolean {
  const rank: Record<SharingLevel, number> = {
    OFF: 0,
    DISTANCE: 1,
    DISTANCE_AND_MAP: 2,
  };
  return rank[to] > rank[from];
}

export function isSharingActive(
  settings: Pick<PartnerLocationSettingsView, 'state'> | undefined,
): boolean {
  return settings?.state === 'ACTIVE';
}

/**
 * Whether this device measures the owner's position. Otherwise it only
 * displays: it asks for no position and no permission and publishes nothing
 * (PARTNER-LOCATION.md section 2). Outside an active share that only matters
 * for starting one, which another leading device keeps leading.
 */
export function measuresHere(
  settings:
    | (Pick<PartnerLocationSettingsView, 'state'> &
        Partial<Pick<PartnerLocationSettingsView, 'positionSource'>>)
    | undefined,
): boolean {
  if (settings?.positionSource === 'OTHER_DEVICE') return false;
  return !(settings?.positionSource === 'NONE' && settings.state === 'ACTIVE');
}

/** An active share whose position this device only displays. */
export function onlyDisplays(
  settings: Parameters<typeof measuresHere>[0],
): boolean {
  return settings?.state === 'ACTIVE' && !measuresHere(settings);
}

const STORED_STATES: ReadonlySet<string> = new Set([
  'ACTIVE',
  'EXPIRED',
  'SUSPENDED',
  'PARTNER_CHANGED',
]);

/** Something is stored that the owner may want to stop or confirm again. */
export function hasStoredSharing(
  settings: Pick<PartnerLocationSettingsView, 'state' | 'level'> | undefined,
): boolean {
  return Boolean(
    settings &&
      STORED_STATES.has(settings.state) &&
      (settings.level === 'DISTANCE' || settings.level === 'DISTANCE_AND_MAP'),
  );
}

const LIVE_READ_INTERVAL_MS = 60_000;

export function partnerLocationSettingsQueryKey(
  accountId: string,
  spaceId: string,
) {
  return ['partner-location-settings', accountId, spaceId] as const;
}

export interface PartnerLocationOwner {
  apiBaseUrl: string;
  accessToken: string;
  accountId: string;
  spaceId: string;
}

export function createPartnerLocationApi(
  apiBaseUrl: string,
  accessToken: string,
): PartnerLocationApi {
  return new PartnerLocationApi(
    new Configuration({
      basePath: apiBaseUrl,
      headers: { Authorization: `Bearer ${accessToken}` },
    }),
  );
}

export function usePartnerLocationApi({
  apiBaseUrl,
  accessToken,
}: Pick<PartnerLocationOwner, 'apiBaseUrl' | 'accessToken'>) {
  return useMemo(
    () => createPartnerLocationApi(apiBaseUrl, accessToken),
    [apiBaseUrl, accessToken],
  );
}

export async function readPartnerLocationSettings(
  api: Pick<PartnerLocationApi, 'getPartnerLocationSettings'>,
  spaceId: string,
): Promise<PartnerLocationSettingsView> {
  try {
    return await api.getPartnerLocationSettings({ spaceId });
  } catch (error) {
    throw await normalizeClientError(error);
  }
}

export function usePartnerLocationSettings(
  owner: PartnerLocationOwner & {
    api: Pick<PartnerLocationApi, 'getPartnerLocationSettings'>;
    enabled?: boolean;
    /** Read again on every opening and regularly while it stays open. */
    live?: boolean;
  },
) {
  const { api, accountId, spaceId, enabled = true, live = false } = owner;
  return useQuery({
    queryKey: partnerLocationSettingsQueryKey(accountId, spaceId),
    queryFn: () => readPartnerLocationSettings(api, spaceId),
    enabled: enabled && Boolean(accountId && spaceId),
    retry: false,
    ...(live ? { staleTime: 0, refetchInterval: LIVE_READ_INTERVAL_MS } : {}),
  });
}

/**
 * Keeps the owner's settings as just answered by the server. Generations only
 * grow, so a late answer of an older one is dropped: it would claim a share
 * that was stopped, or no share where one was started.
 */
export function storePartnerLocationSettings(
  queryClient: QueryClient,
  accountId: string,
  spaceId: string,
  view: PartnerLocationSettingsView,
): void {
  queryClient.setQueryData<PartnerLocationSettingsView>(
    partnerLocationSettingsQueryKey(accountId, spaceId),
    (known) => (known && view.generation < known.generation ? known : view),
  );
}

/**
 * The owner's settings as the app-level sync last stored them, without another
 * read. `skipToken` marks the observer as read-only, so React Query neither
 * fetches nor warns about a missing query function.
 */
export function usePartnerLocationSettingsEntry(
  accountId: string,
  spaceId: string,
): PartnerLocationSettingsView | undefined {
  return useQuery<PartnerLocationSettingsView>({
    queryKey: partnerLocationSettingsQueryKey(accountId, spaceId),
    queryFn: skipToken,
  }).data;
}

export function isEntitlementRequired(error: unknown): boolean {
  return (
    error instanceof ClientProblemError &&
    error.kind === 'permission' &&
    error.code === 'PREMIUM_ENTITLEMENT_REQUIRED'
  );
}

/** The sharing changed elsewhere, so the server refused a late write. */
export function isSharingChanged(error: unknown): boolean {
  return (
    error instanceof ClientProblemError &&
    error.code === 'partner_location_generation_stale'
  );
}

/** Settings writes shared by the settings page and the start sheet. */
export function usePartnerLocationWrites({
  api,
  accountId,
  spaceId,
}: {
  api: Pick<PartnerLocationApi, 'updatePartnerLocationSettings'>;
  accountId: string;
  spaceId: string;
}) {
  const queryClient = useQueryClient();
  const store = useCallback(
    (view: PartnerLocationSettingsView) => {
      storePartnerLocationSettings(queryClient, accountId, spaceId, view);
      return view;
    },
    [accountId, queryClient, spaceId],
  );
  const write = useCallback(
    async (update: {
      level: SharingLevel;
      indefinite?: boolean;
      expiresAt?: Date | null;
      /** Omit to keep the stored choice. */
      precision?: SharingPrecision;
      /** The decision that was shown; a plain Stop has none. */
      expectedGeneration?: number;
    }) => {
      try {
        const view = await api.updatePartnerLocationSettings({
          spaceId,
          partnerLocationSettingsUpdate:
            update.level === 'OFF'
              ? {
                  level: 'OFF',
                  ...(update.precision ? { precision: update.precision } : {}),
                  ...(update.expectedGeneration === undefined
                    ? {}
                    : { expectedGeneration: update.expectedGeneration }),
                }
              : update,
        });
        // A read that started before this write must not overwrite it.
        await queryClient.cancelQueries({
          queryKey: partnerLocationSettingsQueryKey(accountId, spaceId),
        });
        return store(view);
      } catch (error) {
        const problem = await normalizeClientError(error);
        if (isEntitlementRequired(problem)) {
          withdrawSpaceCapability(
            queryClient,
            accountId,
            spaceId,
            PARTNER_LOCATION_CAPABILITY,
          );
        }
        if (isSharingChanged(problem)) {
          void queryClient.invalidateQueries({
            queryKey: partnerLocationSettingsQueryKey(accountId, spaceId),
          });
        }
        throw problem;
      }
    },
    [accountId, api, queryClient, spaceId, store],
  );
  return {
    store,
    share: (
      level: SharedLevel,
      duration: SharingDuration,
      precision?: SharingPrecision,
      shown?: Pick<PartnerLocationSettingsView, 'generation'>,
    ) =>
      write({
        level,
        ...sharingDurationRequest(duration),
        precision,
        ...(shown ? { expectedGeneration: shown.generation } : {}),
      }),
    /** Narrowing keeps the existing end; it never extends the share. */
    narrow: (level: SharedLevel, settings: PartnerLocationSettingsView) =>
      write({
        level,
        indefinite: settings.indefinite,
        expiresAt: settings.indefinite ? null : settings.expiresAt,
        expectedGeneration: settings.generation,
      }),
    stop: () => write({ level: 'OFF' }),
    /**
     * Changes how precisely the owner shares. An active share keeps its level
     * and end; anything else stores the choice for the next share. Either way
     * the server starts a new generation, so the next measurement is published.
     */
    changePrecision: (
      precision: SharingPrecision,
      settings: PartnerLocationSettingsView,
    ) =>
      settings.state === 'ACTIVE'
        ? write({
            level: settings.level,
            indefinite: settings.indefinite,
            expiresAt: settings.indefinite ? null : settings.expiresAt,
            precision,
            expectedGeneration: settings.generation,
          })
        : write({
            level: 'OFF',
            precision,
            expectedGeneration: settings.generation,
          }),
  };
}

/** Whether the active Space has a partner other than the signed-in account. */
export function usePartnerName({
  apiBaseUrl,
  accessToken,
  accountId,
  spaceId,
  enabled = true,
}: PartnerLocationOwner & { enabled?: boolean }): {
  paired: boolean | undefined;
  /** The Space is still being read. */
  loading?: boolean;
  id?: string;
  name?: string;
  refetch?: () => void;
  error?: Error | null;
} {
  const spacesApi = useMemo(
    () =>
      new SpacesApi(
        new Configuration({
          basePath: apiBaseUrl,
          headers: { Authorization: `Bearer ${accessToken}` },
        }),
      ),
    [accessToken, apiBaseUrl],
  );
  // Shares the cache entry of the relationship settings section.
  const space = useQuery({
    queryKey: ['space', spaceId],
    queryFn: async () => {
      try {
        return await spacesApi.getSpaceApiV1SpacesSpaceIdGet({ spaceId });
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    enabled: enabled && Boolean(spaceId),
    retry: false,
  });
  const refetchSpace = space.refetch;
  const refetch = useCallback(() => void refetchSpace(), [refetchSpace]);
  if (!space.data)
    return {
      paired: undefined,
      loading: space.isLoading,
      refetch,
      error: space.error,
    };
  const partner = space.data.partners.find((person) => person.id !== accountId);
  return {
    paired: Boolean(partner),
    id: partner?.id,
    name: partner?.displayName || undefined,
    refetch,
  };
}

/** Reuses the session's single entitlement read for `presence.location`. */
export function usePartnerLocationCapability({
  apiBaseUrl,
  accessToken,
  accountId,
  spaceId,
}: PartnerLocationOwner) {
  const load = useMemo(
    () =>
      apiBaseUrl && accessToken
        ? entitlementLoader(
            new EntitlementsApi(
              new Configuration({
                basePath: apiBaseUrl,
                headers: { Authorization: `Bearer ${accessToken}` },
              }),
            ),
            spaceId,
          )
        : undefined,
    [accessToken, apiBaseUrl, spaceId],
  );
  return useSpaceCapability({
    accountId,
    spaceId,
    load,
    capability: PARTNER_LOCATION_CAPABILITY,
  });
}

/* One-time start sheet ---------------------------------------------------- */

const answeredInSession = new Set<string>();

export function partnerLocationOnboardingKey(
  apiBaseUrl: string,
  accountId: string,
): string {
  return `eimir-partner-location-onboarding-v1:${apiBaseUrl}:${accountId}`;
}

export function wasPartnerLocationOnboardingAnswered(key: string): boolean {
  if (answeredInSession.has(key)) return true;
  try {
    return window.localStorage.getItem(key) === 'answered';
  } catch {
    // Do not repeatedly ask when this device cannot retain the decision.
    return true;
  }
}

export function rememberPartnerLocationOnboardingAnswer(key: string): void {
  answeredInSession.add(key);
  try {
    window.localStorage.setItem(key, 'answered');
  } catch {
    // The in-memory decision still survives remounts during this session.
  }
}

/** Test seam: forget in-memory answers. */
export function resetPartnerLocationOnboardingMemory(): void {
  answeredInSession.clear();
}
