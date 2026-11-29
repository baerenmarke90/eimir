import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { AppearanceApi } from '../api/generated/apis/AppearanceApi';
import type { EntitlementsApi } from '../api/generated/apis/EntitlementsApi';
import {
  type MemoryWorldPreferenceView,
  MemoryWorldPreferenceViewFromJSON,
} from '../api/generated/models/MemoryWorldPreferenceView';
import { refreshAppearanceSiblings } from './appearanceSiblings';
import { followsDesign } from './designCompanions';
import {
  DEFAULT_MEMORY_WORLD,
  forgetMemoryWorld,
  isMemoryWorld,
  MEMORY_WORLD_CAPABILITY,
  type MemoryWorld,
  memoryWorldStorageKey,
  readMemoryWorld,
  rememberMemoryWorld,
} from './memoryWorld';
import {
  ClientProblemError,
  clientProblemKind,
  normalizeClientError,
} from './problemDetails';
import {
  entitlementLoader,
  useSpaceCapability,
  withdrawSpaceCapability,
} from './spaceEntitlement';

interface Snapshot {
  preference: MemoryWorldPreferenceView;
  etag: string;
}

export function memoryWorldQueryKey(
  instance: string,
  accountId: string,
  spaceId: string,
) {
  return ['memory-world', instance, accountId, spaceId] as const;
}

async function snapshot(response: Response): Promise<Snapshot> {
  const preference = MemoryWorldPreferenceViewFromJSON(await response.json());
  const etag = response.headers.get('ETag');
  if (!etag || !Number.isInteger(preference.version) || preference.version < 0)
    throw new ClientProblemError(
      'server',
      response.status,
      'INVALID_APPEARANCE_RESPONSE',
    );
  // A world this client does not know yet (a newer server) shows as Story; the
  // token stays valid, so the person can still choose a world here.
  return {
    preference: isMemoryWorld(preference.worldId)
      ? preference
      : { ...preference, worldId: DEFAULT_MEMORY_WORLD },
    etag,
  };
}

function useMemoryWorldState({
  api,
  entitlementsApi,
  instance,
  accountId,
  spaceId,
}: {
  api: AppearanceApi;
  entitlementsApi: EntitlementsApi;
  instance: string;
  accountId: string;
  spaceId: string;
}) {
  const client = useQueryClient();
  const key = memoryWorldQueryKey(instance, accountId, spaceId);
  const [inspect, setInspect] = useState(false);
  const storageKey = memoryWorldStorageKey(instance, accountId, spaceId);
  const remembered = useRef(readMemoryWorld(storageKey));
  const query = useQuery({
    queryKey: key,
    gcTime: 30 * 60_000,
    retry: false,
    placeholderData:
      remembered.current === undefined
        ? undefined
        : {
            preference: {
              worldId: remembered.current,
              followsDesign: true,
              version: 0,
            },
            etag: '',
          },
    queryFn: async ({ signal }) => {
      try {
        return await snapshot(
          (await api.getMemoryWorldPreferenceRaw({ spaceId }, { signal })).raw,
        );
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
  });
  const mutation = useMutation({
    retry: false,
    mutationFn: async ({
      world,
      previous,
    }: {
      world: MemoryWorld | null;
      previous: Snapshot;
    }) => {
      if (navigator.onLine === false) throw new ClientProblemError('offline');
      try {
        const response = await api.updateMemoryWorldPreferenceRaw({
          spaceId,
          ifMatch: previous.etag,
          memoryWorldPreferencePatch: { worldId: world },
        });
        return await snapshot(response.raw);
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    onSuccess: (result) => {
      client.setQueryData(key, result);
      rememberMemoryWorld(storageKey, result.preference.worldId);
      // All appearance choices of a person share one version: the other
      // choices need their fresh concurrency token after this save.
      refreshAppearanceSiblings(client, 'memory-world');
    },
    onError: (error) => {
      // A newer token elsewhere: read every choice, so the next save works.
      if (clientProblemKind(error) === 'conflict') {
        void client.invalidateQueries({ queryKey: key, exact: true });
        refreshAppearanceSiblings(client, 'memory-world');
      }
      if (
        error instanceof ClientProblemError &&
        error.code === 'PREMIUM_ENTITLEMENT_REQUIRED'
      )
        withdrawSpaceCapability(
          client,
          accountId,
          spaceId,
          MEMORY_WORLD_CAPABILITY,
        );
    },
  });
  const loadEntitlement = useMemo(
    () => entitlementLoader(entitlementsApi, spaceId),
    [entitlementsApi, spaceId],
  );
  // Read only when the settings sheet opens; reuses the session's entitlement.
  const capability = useSpaceCapability({
    accountId,
    spaceId,
    load: loadEntitlement,
    enabled: inspect,
    capability: MEMORY_WORLD_CAPABILITY,
  });
  const readDenied = ['unauthorized', 'permission', 'notFound'].includes(
    clientProblemKind(query.error),
  );
  const world: MemoryWorld = readDenied
    ? DEFAULT_MEMORY_WORLD
    : (query.data?.preference.worldId ??
      remembered.current ??
      DEFAULT_MEMORY_WORLD);

  useEffect(() => {
    if (readDenied) forgetMemoryWorld(storageKey);
    else if (query.isSuccess && !query.isPlaceholderData && query.data)
      rememberMemoryWorld(storageKey, query.data.preference.worldId);
  }, [
    storageKey,
    readDenied,
    query.isSuccess,
    query.isPlaceholderData,
    query.data,
  ]);

  return {
    world,
    /** True while the chosen world is not known yet (first read without a remembered value). */
    pending: query.isPending && remembered.current === undefined,
    /** No server read yet and none remembered from before it failed. */
    unknown: query.isPlaceholderData || !query.data?.etag,
    failed: query.isError,
    /** Undefined until read, and on a server that does not know the rule. */
    followsDesign: followsDesign(query),
    capability,
    inspectCapability: () => {
      if (!inspect) setInspect(true);
      else if (capability.isError) void capability.refetch();
    },
    ready:
      !query.isPlaceholderData &&
      query.isSuccess &&
      Boolean(query.data?.etag) &&
      !query.isFetching,
    saving: mutation.isPending,
    save: async (next: MemoryWorld | null) => {
      const previous = query.data;
      if (!previous || query.isPlaceholderData || !previous.etag)
        throw new ClientProblemError('unknown');
      return mutation.mutateAsync({ world: next, previous });
    },
  };
}

type MemoryWorldState = ReturnType<typeof useMemoryWorldState>;

const Context = createContext<MemoryWorldState | null>(null);
/**
 * The chosen world alone. The full state is a new object on every render of
 * the provider, which renders with the app on each navigation; the kept
 * Momente tab reads only this, which changes with the world.
 */
const WorldIdContext = createContext<MemoryWorld | null>(null);

export function MemoryWorldProvider({
  children,
  ...props
}: Parameters<typeof useMemoryWorldState>[0] & { children: ReactNode }) {
  const state = useMemoryWorldState(props);
  return (
    <Context.Provider value={state}>
      <WorldIdContext.Provider value={state.world}>
        {children}
      </WorldIdContext.Provider>
    </Context.Provider>
  );
}

/** The full world state with its reads and saving, for the settings. */
export function useMemoryWorld(): MemoryWorldState | null {
  return useContext(Context);
}

/** `null` outside a signed-in Space: Erinnerungen then shows the default Story. */
export function useMemoryWorldId(): MemoryWorld | null {
  return useContext(WorldIdContext);
}
