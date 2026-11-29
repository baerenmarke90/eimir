import { useQueryClient } from '@tanstack/react-query';
import { createContext, type ReactNode, useCallback, useContext } from 'react';
import type { AppearanceApi } from '../api/generated/apis/AppearanceApi';
import type { AppearancePatch } from '../api/generated/models/AppearancePatch';
import { AppearanceViewFromJSON } from '../api/generated/models/AppearanceView';
import { APPEARANCE_QUERY_ROOTS } from './appearanceSiblings';
import { APP_ICON_CAPABILITY } from './appIcon';
import { ClientProblemError, normalizeClientError } from './problemDetails';
import { withdrawSpaceCapability } from './spaceEntitlement';

interface Snapshot {
  preference: Record<string, unknown>;
  etag: string;
}

export interface AppearanceWriter {
  /** Identifies instance, account and Space, for the session draft. */
  scope: string;
  /** Writes the server choices, together where the server can. */
  write: (patch: AppearancePatch, etag: string) => Promise<void>;
  /** Reads every appearance choice again. */
  refresh: () => void;
}

const Context = createContext<AppearanceWriter | null>(null);

export function useAppearanceWriter(): AppearanceWriter | null {
  return useContext(Context);
}

export function AppearanceWriterProvider({
  api,
  instance,
  accountId,
  spaceId,
  children,
}: {
  api: AppearanceApi;
  instance: string;
  accountId: string;
  spaceId: string;
  children: ReactNode;
}) {
  const client = useQueryClient();
  const refresh = useCallback(() => {
    for (const root of APPEARANCE_QUERY_ROOTS)
      void client.invalidateQueries({ queryKey: [root] });
  }, [client]);

  const write = useCallback(
    async (patch: AppearancePatch, etag: string) => {
      const key = (root: string) => [root, instance, accountId, spaceId];
      const merge = (
        root: string,
        token: string,
        fields: Record<string, unknown>,
      ) =>
        client.setQueryData<Snapshot>(key(root), (old) =>
          old
            ? { preference: { ...old.preference, ...fields }, etag: token }
            : old,
        );
      // A server that does not say what follows the design has no joint write.
      const joint =
        client.getQueryData<Snapshot>(key('diary-background'))?.preference
          .followsDesign !== undefined;
      for (const root of APPEARANCE_QUERY_ROOTS)
        await client.cancelQueries({ queryKey: key(root), exact: true });
      try {
        if (joint) {
          const { raw } = await api.updateAppearanceRaw({
            spaceId,
            ifMatch: etag,
            appearancePatch: patch,
          });
          const token = raw.headers.get('ETag');
          if (!token)
            throw new ClientProblemError(
              'server',
              raw.status,
              'INVALID_APPEARANCE_RESPONSE',
            );
          const view = AppearanceViewFromJSON(await raw.json());
          const { version } = view;
          merge('wir-design', token, {
            designId: view.designId,
            paletteId: view.paletteId ?? undefined,
            version,
          });
          merge('person-colours', token, { colours: view.colours, version });
          merge('memory-world', token, {
            worldId: view.worldId,
            followsDesign: view.worldFollowsDesign,
            version,
          });
          merge('wir-reel-style', token, {
            styleId: view.styleId,
            followsDesign: view.styleFollowsDesign,
            version,
          });
          merge('diary-background', token, {
            backgroundId: view.backgroundId,
            followsDesign: view.backgroundFollowsDesign,
            version,
          });
        } else {
          await writeOneByOne(api, spaceId, patch, etag);
        }
        refresh();
      } catch (error) {
        const problem = await normalizeClientError(error);
        if (problem.code === 'PREMIUM_ENTITLEMENT_REQUIRED')
          withdrawSpaceCapability(
            client,
            accountId,
            spaceId,
            APP_ICON_CAPABILITY,
          );
        // Also after a conflict or a half-written older server: show the truth.
        refresh();
        throw problem;
      }
    },
    [api, accountId, client, instance, refresh, spaceId],
  );

  const scope = JSON.stringify([instance, accountId, spaceId]);
  return (
    <Context.Provider value={{ scope, write, refresh }}>
      {children}
    </Context.Provider>
  );
}

/** Each single write answers with the token the next one needs. */
async function writeOneByOne(
  api: AppearanceApi,
  spaceId: string,
  patch: AppearancePatch,
  etag: string,
): Promise<void> {
  let token = etag;
  const next = (response: { raw: Response }) => {
    token = response.raw.headers.get('ETag') ?? token;
  };
  const { designId, paletteId, colours, worldId, styleId, backgroundId } =
    patch;
  if (designId !== undefined || paletteId !== undefined)
    next(
      await api.updateWirDesignPreferenceRaw({
        spaceId,
        ifMatch: token,
        wirDesignPreferencePatch: {
          ...(designId === undefined ? {} : { designId }),
          ...(paletteId === undefined ? {} : { paletteId }),
        },
      }),
    );
  if (colours !== undefined)
    next(
      await api.updatePersonColoursPreferenceRaw({
        spaceId,
        ifMatch: token,
        personColoursPreferencePatch: { colours },
      }),
    );
  if (worldId)
    next(
      await api.updateMemoryWorldPreferenceRaw({
        spaceId,
        ifMatch: token,
        memoryWorldPreferencePatch: { worldId },
      }),
    );
  if (styleId)
    next(
      await api.updateWirReelStylePreferenceRaw({
        spaceId,
        ifMatch: token,
        wirReelStylePreferencePatch: { styleId },
      }),
    );
  if (backgroundId)
    next(
      await api.updateDiaryBackgroundPreferenceRaw({
        spaceId,
        ifMatch: token,
        diaryBackgroundPreferencePatch: { backgroundId },
      }),
    );
}
