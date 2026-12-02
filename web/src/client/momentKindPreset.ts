// Kept apart from momentKind.ts: the old create routes redirect from the app
// entry, and only this small part may load with it.

/** What an old route or a deep link asks the new editor to start with. */
export type MomentKindPreset = 'feeling' | 'milestone';

export const MOMENT_KIND_PARAM = 'kind';

export function momentKindPreset(
  search: URLSearchParams,
): MomentKindPreset | null {
  const value = search.get(MOMENT_KIND_PARAM);
  return value === 'feeling' || value === 'milestone' ? value : null;
}
