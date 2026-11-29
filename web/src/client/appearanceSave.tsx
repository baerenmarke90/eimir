import { useQueryClient } from '@tanstack/react-query';
import { createContext, type ReactNode, useCallback, useContext } from 'react';
import type { AppearanceApi } from '../api/generated/apis/AppearanceApi';
import type { AppearancePatch } from '../api/generated/models/AppearancePatch';
import { AppearanceViewFromJSON } from '../api/generated/models/AppearanceView';
import type { WirDesignId } from '../api/generated/models/WirDesignId';
import { DEFAULT_APP_DESIGN } from '../design/appDesigns.generated';
import { APPEARANCE_PARTLY_APPLIED } from './appearanceDraft';
import { APPEARANCE_QUERY_ROOTS } from './appearanceSiblings';
import { APP_ICON_CAPABILITY } from './appIcon';
import { DEFAULT_DIARY_BACKGROUND, isDiaryBackground } from './diaryBackground';
import { DEFAULT_MEMORY_WORLD, isMemoryWorld } from './memoryWorld';
import { ClientProblemError, normalizeClientError } from './problemDetails';
import { withdrawSpaceCapability } from './spaceEntitlement';
import { WIR_DESIGNS } from './wirDesign';
import { DEFAULT_WIR_REEL_STYLE, isWirReelStyle } from './wirReelStyle';

const isWirDesign = (value: unknown): value is WirDesignId =>
  WIR_DESIGNS.includes(value as WirDesignId);

interface Snapshot {
  preference: Record<string, unknown>;
  etag: string;
}

export interface AppearanceWriter {
  /** Identifies instance, account and Space, for the session draft. */
  scope: string;
  /** Writes the server choices, together where the server can. */
  write: (patch: AppearancePatch, etag: string) => Promise<void>;
  /** Brings choices back that still follow the design, with the token of now. */
  undoReset: (before: AppearancePatch) => Promise<void>;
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

  const key = useCallback(
    (root: string) => [root, instance, accountId, spaceId],
    [instance, accountId, spaceId],
  );

  const write = useCallback(
    async (patch: AppearancePatch, etag: string) => {
      const merge = (token: string, parts: Parts) => {
        for (const root of APPEARANCE_QUERY_ROOTS)
          client.setQueryData<Snapshot>(key(root), (old) =>
            old
              ? {
                  preference: { ...old.preference, ...parts[root] },
                  etag: token,
                }
              : old,
          );
      };
      for (const root of APPEARANCE_QUERY_ROOTS)
        await client.cancelQueries({ queryKey: key(root), exact: true });
      // A server that does not say what follows the design has no joint write.
      const joint = ['diary-background', 'memory-world', 'wir-reel-style'].some(
        (root) =>
          client.getQueryData<Snapshot>(key(root))?.preference.followsDesign !==
          undefined,
      );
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
          // An id this client does not know yet shows as the default, as in the reads.
          merge(token, {
            'wir-design': {
              designId: isWirDesign(view.designId)
                ? view.designId
                : DEFAULT_APP_DESIGN,
              paletteId: isWirDesign(view.paletteId)
                ? view.paletteId
                : undefined,
              version,
            },
            'person-colours': { colours: view.colours, version },
            'memory-world': {
              worldId: isMemoryWorld(view.worldId)
                ? view.worldId
                : DEFAULT_MEMORY_WORLD,
              followsDesign: view.worldFollowsDesign,
              version,
            },
            'wir-reel-style': {
              styleId: isWirReelStyle(view.styleId)
                ? view.styleId
                : DEFAULT_WIR_REEL_STYLE,
              followsDesign: view.styleFollowsDesign,
              version,
            },
            'diary-background': {
              backgroundId: isDiaryBackground(view.backgroundId)
                ? view.backgroundId
                : DEFAULT_DIARY_BACKGROUND,
              followsDesign: view.backgroundFollowsDesign,
              version,
            },
          });
        } else {
          await writeOneByOne(api, spaceId, patch, etag, merge);
        }
        refresh();
      } catch (caught) {
        const partly = caught instanceof PartlyWritten;
        const problem = await normalizeClientError(
          partly ? caught.reason : caught,
        );
        if (problem.code === 'PREMIUM_ENTITLEMENT_REQUIRED')
          withdrawSpaceCapability(
            client,
            accountId,
            spaceId,
            APP_ICON_CAPABILITY,
          );
        // Also after a conflict or a half-written older server: show the truth.
        refresh();
        throw partly
          ? new ClientProblemError(
              'unknown',
              undefined,
              APPEARANCE_PARTLY_APPLIED,
            )
          : problem;
      }
    },
    [api, accountId, client, key, refresh, spaceId],
  );

  const undoReset = useCallback(
    async (before: AppearancePatch) => {
      const read = (root: string) => client.getQueryData<Snapshot>(key(root));
      const follows = (root: string) =>
        read(root)?.preference.followsDesign === true;
      const design = read('wir-design');
      const patch: AppearancePatch = {};
      if (before.paletteId && !design?.preference.paletteId)
        patch.paletteId = before.paletteId;
      if (before.worldId && follows('memory-world'))
        patch.worldId = before.worldId;
      if (before.styleId && follows('wir-reel-style'))
        patch.styleId = before.styleId;
      if (before.backgroundId && follows('diary-background'))
        patch.backgroundId = before.backgroundId;
      if (Object.keys(patch).length === 0) return;
      if (navigator.onLine === false || !design?.etag)
        throw new ClientProblemError('offline');
      await write(patch, design.etag);
    },
    [client, key, write],
  );

  const scope = JSON.stringify([instance, accountId, spaceId]);
  return (
    <Context.Provider value={{ scope, write, undoReset, refresh }}>
      {children}
    </Context.Provider>
  );
}

type Parts = Partial<
  Record<(typeof APPEARANCE_QUERY_ROOTS)[number], Record<string, unknown>>
>;

/** An earlier write of the chain went through, a later one did not. */
class PartlyWritten extends Error {
  constructor(readonly reason: unknown) {
    super('partly written');
  }
}

/** Each single write answers with the token the next one needs. */
async function writeOneByOne(
  api: AppearanceApi,
  spaceId: string,
  patch: AppearancePatch,
  etag: string,
  merge: (token: string, parts: Parts) => void,
): Promise<void> {
  const { designId, paletteId, colours, worldId, styleId, backgroundId } =
    patch;
  // Following the design cannot be saved here; nothing is skipped silently.
  if (worldId === null || styleId === null || backgroundId === null)
    throw new ClientProblemError('unknown');
  let ifMatch = etag;
  let written = false;
  const step = async (
    write: () => Promise<{ raw: Response }>,
    parts: Parts,
  ) => {
    try {
      ifMatch = (await write()).raw.headers.get('ETag') ?? ifMatch;
    } catch (error) {
      throw written ? new PartlyWritten(error) : error;
    }
    written = true;
    merge(ifMatch, parts);
  };
  const design = {
    ...(designId === undefined ? {} : { designId }),
    ...(paletteId === undefined ? {} : { paletteId }),
  };
  if (Object.keys(design).length > 0)
    await step(
      () =>
        api.updateWirDesignPreferenceRaw({
          spaceId,
          ifMatch,
          wirDesignPreferencePatch: design,
        }),
      {
        'wir-design': {
          ...design,
          ...(paletteId === null ? { paletteId: undefined } : {}),
        },
      },
    );
  if (colours !== undefined)
    await step(
      () =>
        api.updatePersonColoursPreferenceRaw({
          spaceId,
          ifMatch,
          personColoursPreferencePatch: { colours },
        }),
      { 'person-colours': { colours } },
    );
  if (worldId)
    await step(
      () =>
        api.updateMemoryWorldPreferenceRaw({
          spaceId,
          ifMatch,
          memoryWorldPreferencePatch: { worldId },
        }),
      { 'memory-world': { worldId } },
    );
  if (styleId)
    await step(
      () =>
        api.updateWirReelStylePreferenceRaw({
          spaceId,
          ifMatch,
          wirReelStylePreferencePatch: { styleId },
        }),
      { 'wir-reel-style': { styleId } },
    );
  if (backgroundId)
    await step(
      () =>
        api.updateDiaryBackgroundPreferenceRaw({
          spaceId,
          ifMatch,
          diaryBackgroundPreferencePatch: { backgroundId },
        }),
      { 'diary-background': { backgroundId } },
    );
}
