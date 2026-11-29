import type { QueryClient } from '@tanstack/react-query';
import {
  APP_DESIGNS,
  DEFAULT_APP_DESIGN,
  type DesignCompanions,
} from '../design/appDesigns.generated';

/**
 * What an app design brings along for the choices a person never made (Product
 * Owner decision 2026-11-29). The server resolves it; the client uses the same
 * generated values to name them and to show a saved design at once.
 */
export function designCompanions(design: string): DesignCompanions {
  return (APP_DESIGNS[design] ?? APP_DESIGNS[DEFAULT_APP_DESIGN]).companions;
}

interface CachedChoice {
  preference: { followsDesign?: boolean };
}

/**
 * Right after a design was saved: the cached choices that follow it show its
 * companions at once, until their own fresh read arrives.
 */
export function applyDesignCompanions(
  client: QueryClient,
  design: string,
  instance: string,
  accountId: string,
  spaceId: string,
): void {
  const companions = designCompanions(design);
  for (const [root, field, id] of [
    ['memory-world', 'worldId', companions.memoryWorld],
    ['wir-reel-style', 'styleId', companions.wirReelStyle],
    ['diary-background', 'backgroundId', companions.diaryBackground],
  ] as const)
    client.setQueryData<CachedChoice>(
      [root, instance, accountId, spaceId],
      (cached) =>
        cached?.preference.followsDesign === true
          ? { ...cached, preference: { ...cached.preference, [field]: id } }
          : cached,
    );
}

/**
 * Whether a read choice follows the app design. An older server leaves the
 * field out, so the generated type is not enough.
 */
export function followsDesign(query: {
  data?: CachedChoice;
  isPlaceholderData: boolean;
}): boolean | undefined {
  const value: unknown = query.isPlaceholderData
    ? undefined
    : query.data?.preference.followsDesign;
  return typeof value === 'boolean' ? value : undefined;
}
