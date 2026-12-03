/**
 * The features with a first-visit tip (see `firstVisitTips.ts`). A plain
 * list without imports, so browser fixtures can share it.
 */
export const FIRST_VISIT_TIPS = [
  'plans',
  'wishes',
  'calendar',
  'lists',
  'shopping',
  'notes',
  'places',
  'chapters',
  'media',
  'years',
  'memoryMap',
  'memoryWorlds',
  'partnerLocation',
  'calendarSync',
  'games',
  'private',
  'people',
] as const;

export type FirstVisitTipId = (typeof FIRST_VISIT_TIPS)[number];
