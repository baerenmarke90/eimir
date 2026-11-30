import {
  type QueryClient,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import type { SpacesApi } from '../api/generated/apis/SpacesApi';
import type { SpaceConfigurationUpdate } from '../api/generated/models/SpaceConfigurationUpdate';
import type { SpaceConfigurationView } from '../api/generated/models/SpaceConfigurationView';
import type { ApiResponse } from '../api/generated/runtime';
import {
  ClientProblemError,
  clientProblemKind,
  normalizeClientError,
} from './problemDetails';
import { postSnackbar } from './snackbar';

export const SPACE_CONFIGURATION_REFRESH_INTERVAL_MS = 30_000;

export interface SpaceConfigurationSnapshot {
  configuration: SpaceConfigurationView;
  etag: string;
}

export function spaceConfigurationQueryKey(
  accountId: string,
  spaceId: string,
): readonly ['space-configuration', string, string] {
  // Management authority is caller-specific even though the shared values are
  // Space-wide. Keep account identity in the key so an account switch can
  // never reuse another caller's canManageSpaceConfiguration result.
  return ['space-configuration', accountId, spaceId] as const;
}

/**
 * Runtime consumers call this when the server reports SPACE_MODULE_DISABLED (or
 * a projection that omits the module), so the stale entry point leaves the
 * composition now instead of waiting for the periodic refresh.
 */
export function refreshSpaceConfiguration(
  queryClient: QueryClient,
  accountId: string,
  spaceId: string,
): Promise<void> {
  return queryClient.invalidateQueries({
    queryKey: spaceConfigurationQueryKey(accountId, spaceId),
    exact: true,
    refetchType: 'active',
  });
}

async function snapshotFromResponse(
  response: ApiResponse<SpaceConfigurationView>,
): Promise<SpaceConfigurationSnapshot> {
  const configuration = await response.value();
  const etag = response.raw.headers.get('ETag');
  if (!etag) {
    throw new ClientProblemError(
      'server',
      500,
      'SPACE_CONFIGURATION_ETAG_MISSING',
    );
  }
  return { configuration, etag };
}

export async function loadSpaceConfiguration(
  spacesApi: SpacesApi,
  spaceId: string,
): Promise<SpaceConfigurationSnapshot> {
  try {
    return await snapshotFromResponse(
      await spacesApi.getSpaceConfigurationRaw({ spaceId }),
    );
  } catch (error) {
    throw await normalizeClientError(error);
  }
}

export async function updateSpaceConfiguration(
  spacesApi: SpacesApi,
  spaceId: string,
  ifMatch: string,
  update: SpaceConfigurationUpdate,
): Promise<SpaceConfigurationSnapshot> {
  try {
    return await snapshotFromResponse(
      await spacesApi.updateSpaceConfigurationRaw({
        spaceId,
        ifMatch,
        spaceConfigurationUpdate: update,
      }),
    );
  } catch (error) {
    throw await normalizeClientError(error);
  }
}

type DailyModuleField = 'vibeCheckEnabled' | 'energyCheckInEnabled';

/**
 * The device zone is only a suggestion for the manager's first Daily Check-in
 * choice. It is persisted through the Space configuration write, so no client
 * ever derives the shared day from its own device afterwards.
 */
export function suggestedDailyContextTimezone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}

/**
 * The server rejects enabling a Daily Check-in module without a shared day
 * context, so the first enable carries the confirmed zone in the same atomic
 * write instead of failing with a state the manager cannot resolve.
 */
export function dailyModuleToggleUpdate(
  configuration: SpaceConfigurationView,
  field: DailyModuleField,
  suggestedTimezone: string | null,
): SpaceConfigurationUpdate {
  const enabling = !configuration[field];
  const update: SpaceConfigurationUpdate = { [field]: enabling };
  if (
    enabling &&
    configuration.dailyContextTimezone === null &&
    suggestedTimezone
  ) {
    update.dailyContextTimezone = suggestedTimezone;
  }
  return update;
}

export function dailyContextTimezoneOptions(current: string): string[] {
  let supported: string[] = [];
  try {
    supported = Intl.supportedValuesOf('timeZone');
  } catch {
    // Older engines lack the enumeration; the current zone stays selectable.
  }
  return supported.includes(current) ? supported : [current, ...supported];
}

export function spaceConfigurationQueryOptions(
  spacesApi: SpacesApi | null | undefined,
  accountId: string,
  spaceId: string,
) {
  return {
    queryKey: spaceConfigurationQueryKey(accountId, spaceId),
    queryFn: () => {
      if (!spacesApi) {
        throw new ClientProblemError('unknown');
      }
      return loadSpaceConfiguration(spacesApi, spaceId);
    },
    enabled: Boolean(spacesApi && accountId && spaceId),
    retry: false,
    staleTime: 0,
    refetchInterval: SPACE_CONFIGURATION_REFRESH_INTERVAL_MS,
    refetchOnWindowFocus: 'always' as const,
  };
}

/** What takes a change back: the same choices as they were before. */
function reversedUpdate(
  before: SpaceConfigurationView,
  update: SpaceConfigurationUpdate,
): SpaceConfigurationUpdate {
  // The shared day zone is no choice on this page: it stays.
  const { dailyContextTimezone: _zone, ...choices } = update;
  return Object.fromEntries(
    Object.keys(choices).map((field) => [
      field,
      before[field as keyof typeof choices],
    ]),
  );
}

/** Saves a change for both people and offers to take it back. */
export function useSpaceConfigurationWrite({
  spacesApi,
  accountId,
  spaceId,
}: {
  spacesApi: SpacesApi;
  accountId: string;
  spaceId: string;
}) {
  const queryClient = useQueryClient();
  const queryKey = spaceConfigurationQueryKey(accountId, spaceId);

  /** One attempt with exactly this version; a stale write is never retried. */
  async function write(
    update: SpaceConfigurationUpdate,
    etag: string,
  ): Promise<SpaceConfigurationSnapshot> {
    // A read that started earlier must not replace what is saved now.
    await queryClient.cancelQueries({ queryKey });
    try {
      const saved = await updateSpaceConfiguration(
        spacesApi,
        spaceId,
        etag,
        update,
      );
      queryClient.setQueryData<SpaceConfigurationSnapshot>(queryKey, saved);
      return saved;
    } catch (error) {
      // Whatever went wrong: show what is stored before the next choice.
      await queryClient.invalidateQueries({ queryKey });
      throw error;
    }
  }

  return useMutation({
    /** `base` is what the person saw: a newer state is never overwritten. */
    mutationFn: async ({
      update,
      base,
      afterUndo,
    }: {
      update: SpaceConfigurationUpdate;
      base: SpaceConfigurationSnapshot;
      /** What else the change settled, once it was taken back. */
      afterUndo?: () => Promise<unknown>;
    }) => {
      const saved = await write(update, base.etag);
      postSnackbar('profileIdentity.spaceConfigurationSaved', undefined, {
        labelKey: 'profiles.startUndo',
        run: () =>
          // With the version of this save: any later change wins.
          void write(
            reversedUpdate(base.configuration, update),
            saved.etag,
          ).then(
            async () => {
              await afterUndo?.();
              postSnackbar('profileIdentity.spaceConfigurationUndone');
            },
            (error) =>
              postSnackbar(
                clientProblemKind(error) === 'conflict'
                  ? 'profileIdentity.spaceConfigurationUndoConflict'
                  : 'profiles.startUndoFailed',
              ),
          ),
      });
    },
  });
}
