/**
 * The memory worlds' shared keyword curves for Web Animations, which cannot
 * read `var()`. Must equal the `--memory-world-easing-*` roles in
 * `memory-worlds.css` (checked by memoryWorldEasing.test.ts).
 */
export const MEMORY_WORLD_EASING = {
  in: 'cubic-bezier(0.42, 0, 1, 1)',
  out: 'cubic-bezier(0, 0, 0.58, 1)',
  inOut: 'cubic-bezier(0.42, 0, 0.58, 1)',
  soft: 'cubic-bezier(0.25, 0.1, 0.25, 1)',
} as const;
