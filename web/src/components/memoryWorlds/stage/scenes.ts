/**
 * The painted surroundings of every memory world ("Lichtzimmer", #2283
 * quality overhaul): where the world stands, where its light comes from,
 * and what drifts in that light. The art is listed in
 * `docs/product/design/references/memory-worlds-craft/ART.md`.
 *
 * Only the URLs are bundled here; a painting is fetched when its world is
 * shown.
 */
import type { MemoryWorldViewWorld } from '../MemoryWorldView';
import albumSmall from './art/album-720.webp';
import albumLarge from './art/album-1024.webp';
import boothSmall from './art/booth-720.webp';
import boothLarge from './art/booth-1024.webp';
import cloudSmall from './art/cloud-720.webp';
import cloudLarge from './art/cloud-1024.webp';
import crateSmall from './art/crate-720.webp';
import crateLarge from './art/crate-1024.webp';
import fridgeSmall from './art/fridge-720.webp';
import fridgeLarge from './art/fridge-1024.webp';
import jarSmall from './art/jar-720.webp';
import jarLarge from './art/jar-1024.webp';
import mochiSmall from './art/mochi-720.webp';
import mochiLarge from './art/mochi-1024.webp';
import postSmall from './art/post-720.webp';
import postLarge from './art/post-1024.webp';
import scratchSmall from './art/scratch-720.webp';
import scratchLarge from './art/scratch-1024.webp';
import stackSmall from './art/stack-720.webp';
import stackLarge from './art/stack-1024.webp';
import starsSmall from './art/stars-720.webp';
import starsLarge from './art/stars-1024.webp';

/** How the scene's light falls onto the world and its photos. */
export type StageLight =
  /** Sun through a window: diagonal shafts. */
  | 'shaft'
  /** A lamp or lantern: a round pool. */
  | 'pool'
  /** Open sky: a broad, soft wash. */
  | 'wash';

/** What drifts in the light (cosmetic, never information). */
export type StageMotes = 'dust' | 'pollen' | 'none';

export interface StageScene {
  /** `object-position` of the painting, so its calm area meets the world. */
  focal: string;
  light: StageLight;
  /** Where the light comes from, in percent of the stage. */
  lightX: number;
  lightY: number;
  motes: StageMotes;
  /**
   * The painting's own time of day. Night scenes keep their darkness; the
   * device clock only deepens or warms the others a little.
   */
  daylight: 'morning' | 'afternoon' | 'evening' | 'night';
  /**
   * The surface the world stands on: the painting's height fraction `at`
   * (a desk edge, a sill, a lawn) is placed at the `edge` of the world's
   * element `selector`, on every screen size.
   */
  anchor?: { selector: string; edge: 'top' | 'bottom'; at: number };
  /** The stage begins below this element (default: the world heading). */
  startBelow?: string;
}

export const STAGE_SCENES: Record<MemoryWorldViewWorld, StageScene> = {
  stack: {
    focal: '50% 50%',
    light: 'shaft',
    lightX: 8,
    lightY: 4,
    motes: 'dust',
    daylight: 'morning',
  },
  cloud: {
    focal: '50% 46%',
    light: 'wash',
    lightX: 18,
    lightY: 82,
    motes: 'none',
    daylight: 'evening',
  },
  mochi: {
    focal: '50% 62%',
    light: 'wash',
    lightX: 86,
    lightY: 6,
    motes: 'pollen',
    daylight: 'morning',
    anchor: { selector: '.memory-mochi-hill', edge: 'top', at: 0.56 },
  },
  booth: {
    focal: '50% 50%',
    light: 'pool',
    lightX: 6,
    lightY: 30,
    motes: 'dust',
    daylight: 'evening',
    anchor: { selector: '.memory-booth', edge: 'bottom', at: 0.86 },
    startBelow: '.memory-booth-style',
  },
  album: {
    focal: '50% 52%',
    light: 'pool',
    lightX: 92,
    lightY: 4,
    motes: 'dust',
    daylight: 'evening',
  },
  stars: {
    focal: '50% 58%',
    light: 'pool',
    lightX: 10,
    lightY: 88,
    motes: 'none',
    daylight: 'night',
  },
  post: {
    focal: '50% 50%',
    light: 'shaft',
    lightX: 4,
    lightY: 10,
    motes: 'dust',
    daylight: 'afternoon',
    anchor: { selector: '.memory-post-desk', edge: 'top', at: 0.5 },
  },
  crate: {
    focal: '50% 38%',
    light: 'pool',
    lightX: 94,
    lightY: 22,
    motes: 'dust',
    daylight: 'evening',
    anchor: { selector: '.memory-crate-deck', edge: 'top', at: 0.4 },
  },
  scratch: {
    focal: '50% 56%',
    light: 'pool',
    lightX: 50,
    lightY: 2,
    motes: 'none',
    daylight: 'evening',
    anchor: { selector: '.memory-scratch-scene', edge: 'bottom', at: 0.86 },
  },
  jar: {
    focal: '50% 66%',
    light: 'shaft',
    lightX: 94,
    lightY: 4,
    motes: 'dust',
    daylight: 'morning',
    anchor: { selector: '.memory-jar-jar', edge: 'bottom', at: 0.835 },
  },
  fridge: {
    focal: '50% 50%',
    light: 'shaft',
    lightX: 98,
    lightY: 20,
    motes: 'dust',
    daylight: 'morning',
  },
};

/** Static imports, so the bundler and the browser-test selection see every painting. */
const ART: Partial<Record<MemoryWorldViewWorld, Record<720 | 1024, string>>> = {
  album: { 720: albumSmall, 1024: albumLarge },
  booth: { 720: boothSmall, 1024: boothLarge },
  cloud: { 720: cloudSmall, 1024: cloudLarge },
  crate: { 720: crateSmall, 1024: crateLarge },
  fridge: { 720: fridgeSmall, 1024: fridgeLarge },
  jar: { 720: jarSmall, 1024: jarLarge },
  mochi: { 720: mochiSmall, 1024: mochiLarge },
  post: { 720: postSmall, 1024: postLarge },
  scratch: { 720: scratchSmall, 1024: scratchLarge },
  stack: { 720: stackSmall, 1024: stackLarge },
  stars: { 720: starsSmall, 1024: starsLarge },
};

/** The painting in the width that fits the device (`720` or `1024`). */
export function stageArt(
  world: MemoryWorldViewWorld,
  width: 720 | 1024,
): string | undefined {
  return ART[world]?.[width];
}

export function stageArtSet(world: MemoryWorldViewWorld): string | undefined {
  const small = stageArt(world, 720);
  const large = stageArt(world, 1024);
  if (!small || !large) return undefined;
  return `${small} 720w, ${large} 1024w`;
}
