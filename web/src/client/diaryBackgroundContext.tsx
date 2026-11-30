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
  type DiaryBackgroundPreferenceView,
  DiaryBackgroundPreferenceViewFromJSON,
} from '../api/generated/models/DiaryBackgroundPreferenceView';
import { refreshAppearanceSiblings } from './appearanceSiblings';
import { followsDesign } from './designCompanions';
import {
  DEFAULT_DIARY_BACKGROUND,
  DIARY_BACKGROUND_CAPABILITY,
  type DiaryBackground,
  diaryBackgroundStorageKey,
  forgetDiaryBackground,
  isDiaryBackground,
  readDiaryBackground,
  rememberDiaryBackground,
} from './diaryBackground';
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
  preference: DiaryBackgroundPreferenceView;
  etag: string;
}

export function diaryBackgroundQueryKey(
  instance: string,
  accountId: string,
  spaceId: string,
) {
  return ['diary-background', instance, accountId, spaceId] as const;
}

async function snapshot(response: Response): Promise<Snapshot> {
  const preference = DiaryBackgroundPreferenceViewFromJSON(
    await response.json(),
  );
  const etag = response.headers.get('ETag');
  if (!etag || !Number.isInteger(preference.version) || preference.version < 0)
    throw new ClientProblemError(
      'server',
      response.status,
      'INVALID_APPEARANCE_RESPONSE',
    );
  // A background this client does not know yet (a newer server) shows as paper;
  // the token stays valid, so the person can still choose a background here.
  return {
    preference: isDiaryBackground(preference.backgroundId)
      ? preference
      : { ...preference, backgroundId: DEFAULT_DIARY_BACKGROUND },
    etag,
  };
}

function useDiaryBackgroundState({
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
  const key = diaryBackgroundQueryKey(instance, accountId, spaceId);
  const [inspect, setInspect] = useState(false);
  const storageKey = diaryBackgroundStorageKey(instance, accountId, spaceId);
  const remembered = useRef(readDiaryBackground(storageKey));
  const query = useQuery({
    queryKey: key,
    gcTime: 30 * 60_000,
    retry: false,
    placeholderData:
      remembered.current === undefined
        ? undefined
        : {
            preference: {
              backgroundId: remembered.current,
              followsDesign: true,
              version: 0,
            },
            etag: '',
          },
    queryFn: async ({ signal }) => {
      try {
        return await snapshot(
          (await api.getDiaryBackgroundPreferenceRaw({ spaceId }, { signal }))
            .raw,
        );
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
  });
  const mutation = useMutation({
    retry: false,
    mutationFn: async ({
      background,
      previous,
    }: {
      background: DiaryBackground | null;
      previous: Snapshot;
    }) => {
      if (navigator.onLine === false) throw new ClientProblemError('offline');
      try {
        const response = await api.updateDiaryBackgroundPreferenceRaw({
          spaceId,
          ifMatch: previous.etag,
          diaryBackgroundPreferencePatch: { backgroundId: background },
        });
        return await snapshot(response.raw);
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    onSuccess: (result) => {
      client.setQueryData(key, result);
      rememberDiaryBackground(storageKey, result.preference.backgroundId);
      // The other choices need their fresh concurrency token after this save.
      refreshAppearanceSiblings(client, 'diary-background');
    },
    onError: (error) => {
      // A newer token elsewhere: read it, so "open the choice again" works.
      if (clientProblemKind(error) === 'conflict') {
        void client.invalidateQueries({ queryKey: key, exact: true });
        refreshAppearanceSiblings(client, 'diary-background');
      }
      if (
        error instanceof ClientProblemError &&
        error.code === 'PREMIUM_ENTITLEMENT_REQUIRED'
      )
        withdrawSpaceCapability(
          client,
          accountId,
          spaceId,
          DIARY_BACKGROUND_CAPABILITY,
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
    capability: DIARY_BACKGROUND_CAPABILITY,
  });
  const readDenied = ['unauthorized', 'permission', 'notFound'].includes(
    clientProblemKind(query.error),
  );
  const background: DiaryBackground = readDenied
    ? DEFAULT_DIARY_BACKGROUND
    : (query.data?.preference.backgroundId ??
      remembered.current ??
      DEFAULT_DIARY_BACKGROUND);

  useEffect(() => {
    if (readDenied) forgetDiaryBackground(storageKey);
    else if (query.isSuccess && !query.isPlaceholderData && query.data)
      rememberDiaryBackground(storageKey, query.data.preference.backgroundId);
  }, [
    storageKey,
    readDenied,
    query.isSuccess,
    query.isPlaceholderData,
    query.data,
  ]);

  return {
    background,
    /** True while the chosen background is not known: no read and no remembered value yet, or a refused or failed read. The diary then stays flat. */
    pending:
      readDenied ||
      (query.data === undefined && remembered.current === undefined),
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
    /** The settings stay shown while the background is read again. */
    shown:
      !query.isPlaceholderData && query.isSuccess && Boolean(query.data?.etag),
    ready:
      !query.isPlaceholderData &&
      query.isSuccess &&
      Boolean(query.data?.etag) &&
      !query.isFetching,
    saving: mutation.isPending,
    save: async (next: DiaryBackground | null) => {
      const previous = query.data;
      if (!previous || query.isPlaceholderData || !previous.etag)
        throw new ClientProblemError('unknown');
      return mutation.mutateAsync({ background: next, previous });
    },
  };
}

type DiaryBackgroundState = ReturnType<typeof useDiaryBackgroundState>;

const Context = createContext<DiaryBackgroundState | null>(null);
/**
 * The chosen background alone. The full state is a new object on every render of
 * the provider, which renders with the app on each navigation; the kept Momente
 * tab reads only this, which changes with the background.
 */
const BackgroundIdContext = createContext<{
  background: DiaryBackground;
  pending: boolean;
} | null>(null);

export function DiaryBackgroundProvider({
  children,
  ...props
}: Parameters<typeof useDiaryBackgroundState>[0] & { children: ReactNode }) {
  const state = useDiaryBackgroundState(props);
  const { background, pending } = state;
  const id = useMemo(() => ({ background, pending }), [background, pending]);
  return (
    <Context.Provider value={state}>
      <BackgroundIdContext.Provider value={id}>
        {children}
      </BackgroundIdContext.Provider>
    </Context.Provider>
  );
}

/** The full background state with its reads and saving, for the settings. */
export function useDiaryBackground(): DiaryBackgroundState | null {
  return useContext(Context);
}

/** `null` outside a signed-in Space: the diary then keeps the flat page. */
export function useDiaryBackgroundId(): {
  background: DiaryBackground;
  pending: boolean;
} | null {
  return useContext(BackgroundIdContext);
}
