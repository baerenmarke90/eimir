import type { AppearancePatch } from '../api/generated/models/AppearancePatch';
import type { WirDesignId } from '../api/generated/models/WirDesignId';
import { designCompanions } from './designCompanions';
import { type DiaryBackground, isProDiaryBackground } from './diaryBackground';
import { isProMemoryWorld, type MemoryWorld } from './memoryWorld';
import type { PersonColourPairId } from './personColours';
import { ClientProblemError } from './problemDetails';
import type { DiaryLayout } from './useDiaryLayout';
import { isProWirReelStyle, type WirReelStyle } from './wirReelStyle';

/**
 * The appearance a person sees and can draft. Null follows the app design
 * (palette, world, reel, background) or is automatic (colours). Layout and the
 * phone colours live in their own local stores.
 */
export interface AppearanceChoices {
  design: WirDesignId;
  palette: WirDesignId | null;
  colours: PersonColourPairId | null;
  world: MemoryWorld | null;
  reel: WirReelStyle | null;
  background: DiaryBackground | null;
  layout: DiaryLayout;
  systemColors: boolean;
}

export type AppearanceKey = keyof AppearanceChoices;
/** Only what the person changed; everything else keeps following the base. */
export type AppearanceChanges = Partial<AppearanceChoices>;

const KEYS: readonly AppearanceKey[] = [
  'design',
  'palette',
  'colours',
  'world',
  'reel',
  'background',
  'layout',
  'systemColors',
];

/** What an app design decides unless the person chose it. */
export const FOLLOWING_KEYS = [
  'palette',
  'world',
  'reel',
  'background',
] as const satisfies readonly AppearanceKey[];

export type FollowingKey = (typeof FOLLOWING_KEYS)[number];

export const FOLLOW_THE_DESIGN: AppearanceChanges = {
  palette: null,
  world: null,
  reel: null,
  background: null,
};

const FREE_DESIGNS: readonly WirDesignId[] = ['connected', 'warm'];

export function changedChoices(
  base: AppearanceChoices,
  changes: AppearanceChanges,
): AppearanceKey[] {
  return KEYS.filter(
    (key) => changes[key] !== undefined && changes[key] !== base[key],
  );
}

/**
 * One choice and what it replaces. Colours chosen here replace the phone
 * colours and the other way round; the list has no background to choose.
 */
export function withChoice<K extends AppearanceKey>(
  base: AppearanceChoices,
  changes: AppearanceChanges,
  key: K,
  value: AppearanceChoices[K],
): AppearanceChanges {
  const next: AppearanceChanges = { ...changes, [key]: value };
  if (key === 'systemColors' && value === true) {
    delete next.palette;
    delete next.colours;
  }
  if ((key === 'palette' || key === 'colours') && base.systemColors)
    next.systemColors = false;
  if (key === 'layout' && value !== 'album') delete next.background;
  return next;
}

/** Without what equals the base, so a choice taken back does not come alive later. */
export function withoutUnchanged(
  base: AppearanceChoices,
  changes: AppearanceChanges,
  known: (key: AppearanceKey) => boolean,
): AppearanceChanges {
  const stale = KEYS.filter(
    (key) => key in changes && known(key) && changes[key] === base[key],
  );
  if (stale.length === 0) return changes;
  const next = { ...changes };
  for (const key of stale) delete next[key];
  return next;
}

/** Whether one value is a Pro selection. Null never is. */
export function isProChoice(
  key: AppearanceKey,
  value: AppearanceChoices[AppearanceKey],
): boolean {
  if (value === null) return false;
  switch (key) {
    case 'design':
    case 'palette':
      return !FREE_DESIGNS.includes(value as WirDesignId);
    case 'colours':
      return true;
    case 'world':
      return isProMemoryWorld(value as MemoryWorld);
    case 'reel':
      return isProWirReelStyle(value as WirReelStyle);
    case 'background':
      return isProDiaryBackground(value as DiaryBackground);
    default:
      return false;
  }
}

export function needsPro(
  base: AppearanceChoices,
  changes: AppearanceChanges,
): boolean {
  return changedChoices(base, changes).some((key) =>
    isProChoice(key, changes[key] as AppearanceChoices[AppearanceKey]),
  );
}

/** The own choices. */
export function ownChoices(choices: AppearanceChoices): FollowingKey[] {
  return FOLLOWING_KEYS.filter((key) => choices[key] !== null);
}

export type ShownChoices = Omit<
  AppearanceChoices,
  'world' | 'reel' | 'background'
> & { world: MemoryWorld; reel: WirReelStyle; background: DiaryBackground };

/** The choices as the app would show them. */
export function shownChoices(choices: AppearanceChoices): ShownChoices {
  const companions = designCompanions(choices.design);
  return {
    ...choices,
    world: choices.world ?? companions.memoryWorld,
    reel: choices.reel ?? companions.wirReelStyle,
    background: choices.background ?? companions.diaryBackground,
  };
}

/** The server part of the changes; empty when nothing on the server changed. */
export function appearancePatch(
  base: AppearanceChoices,
  changes: AppearanceChanges,
): AppearancePatch {
  const patch: AppearancePatch = {};
  for (const key of changedChoices(base, changes)) {
    if (key === 'design') patch.designId = changes.design;
    else if (key === 'palette') patch.paletteId = changes.palette;
    else if (key === 'colours') patch.colours = changes.colours;
    else if (key === 'world') patch.worldId = changes.world;
    else if (key === 'reel') patch.styleId = changes.reel;
    else if (key === 'background') patch.backgroundId = changes.background;
  }
  return patch;
}

/** The server write succeeded, a local store did not. */
export const APPEARANCE_PARTLY_APPLIED = 'APPEARANCE_PARTLY_APPLIED';

export interface AppearancePorts {
  online: boolean;
  writeServer: (patch: AppearancePatch) => Promise<void>;
  writeLayout: (layout: DiaryLayout) => void;
  writeSystemColors: (enabled: boolean) => void;
}

/**
 * Applies a draft: the server part first and together, the local parts only
 * once it succeeded. A draft with only local parts needs no network.
 */
export async function saveAppearanceChoices(
  base: AppearanceChoices,
  changes: AppearanceChanges,
  ports: AppearancePorts,
): Promise<void> {
  const changed = changedChoices(base, changes);
  const patch = appearancePatch(base, changes);
  if (Object.keys(patch).length > 0) {
    if (!ports.online) throw new ClientProblemError('offline');
    await ports.writeServer(patch);
  }
  try {
    if (changed.includes('layout') && changes.layout)
      ports.writeLayout(changes.layout);
    if (changed.includes('systemColors'))
      ports.writeSystemColors(changes.systemColors === true);
  } catch {
    throw new ClientProblemError(
      'unknown',
      undefined,
      APPEARANCE_PARTLY_APPLIED,
    );
  }
}

// The draft outlives the page for the way to Pro and back, never the session.
const drafts = new Map<string, AppearanceChanges>();

export function readAppearanceDraft(scope: string): AppearanceChanges {
  return drafts.get(scope) ?? {};
}

export function writeAppearanceDraft(
  scope: string,
  changes: AppearanceChanges,
): void {
  drafts.set(scope, changes);
}

export function clearAppearanceDrafts(): void {
  drafts.clear();
}
