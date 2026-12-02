/*
 * The built-in tag keys, apart from the tag editor: pages that only read tags must not
 * pull the editor into their bundle.
 */
export const MEMORY_TAGS = [
  'out_together',
  'laughter',
  'home',
  'special_day',
] as const;

export const HEART_MOMENT_TAGS = [
  'everyday',
  'out_together',
  'home',
  'special_day',
] as const;
