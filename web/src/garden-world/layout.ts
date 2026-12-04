/**
 * Geometry of the garden island (cozy rework). Pure and deterministic.
 *
 * World units: the island's walkable top (the meadow) is centred on (0, 0).
 * The painted top is far shallower than it is wide (three-quarter view), so
 * its real outline is measured from the island art (`MEADOW_EDGE`) and every
 * placed thing (plants, features, visitors, the couple) stands inside it. y
 * grows toward the viewer, so a larger y is drawn in front. `LAWN` is the
 * ellipse that approximates the meadow for framing and random walks.
 *
 * The server stores only a slot number per plant. Slot n maps to the n-th
 * planting spot of one fixed, seeded list ordered from the heart of the
 * garden outward, so every device draws the same garden. Feature places
 * (pond, tree, arch, bench, birdhouse, path, stream, lanterns) are reserved
 * from the first day.
 */
import type { GardenUnlock } from '../api/generated/models/GardenUnlock';

export interface Point {
  x: number;
  y: number;
}

export const LAWN = { rx: 520, ry: 112 } as const;

/**
 * Island sprite: the meadow's centre sits at this share of the sprite
 * height. The four seasonal islands share one silhouette.
 */
export const ISLAND = { width: 1100, lawnCentre: 0.3425 } as const;

/**
 * The meadow's painted outline, measured from the island art in world units:
 * for each x the back edge of the flat top (behind it the raised grass rim
 * and the sky) and its front edge (in front of it the grass lip and the
 * soil). Every season shares it. A foot point behind the back edge reads as
 * floating on the rim.
 */
export const MEADOW_EDGE: ReadonlyArray<{
  x: number;
  back: number;
  front: number;
}> = [
  { x: -540, back: -8, front: -6 },
  { x: -500, back: -18, front: 18 },
  { x: -450, back: -48, front: 56 },
  { x: -400, back: -75, front: 50 },
  { x: -350, back: -76, front: 70 },
  { x: -300, back: -88, front: 82 },
  { x: -250, back: -87, front: 80 },
  { x: -200, back: -82, front: 92 },
  { x: -150, back: -88, front: 104 },
  { x: -100, back: -95, front: 112 },
  { x: -50, back: -103, front: 122 },
  { x: 0, back: -109, front: 126 },
  { x: 50, back: -95, front: 120 },
  { x: 100, back: -95, front: 112 },
  { x: 150, back: -89, front: 94 },
  { x: 200, back: -92, front: 94 },
  { x: 250, back: -87, front: 96 },
  { x: 300, back: -75, front: 80 },
  { x: 350, back: -60, front: 66 },
  { x: 400, back: -59, front: 56 },
  { x: 450, back: -46, front: 40 },
  { x: 500, back: -23, front: 22 },
  { x: 540, back: -8, front: -6 },
];

/** The meadow's back and front edge at x (empty outside the meadow). */
export function meadowBounds(x: number): { back: number; front: number } {
  const edge = MEADOW_EDGE;
  if (x <= edge[0].x || x >= edge[edge.length - 1].x)
    return { back: 0, front: 0 };
  let i = 1;
  while (edge[i].x < x) i++;
  const a = edge[i - 1];
  const b = edge[i];
  const k = (x - a.x) / (b.x - a.x);
  return {
    back: a.back + (b.back - a.back) * k,
    front: a.front + (b.front - a.front) * k,
  };
}

/**
 * Whether a foot point stands on the meadow, at least `inset` inside its
 * back and front edge (and `inset` from its left and right ends).
 */
export function onMeadow(p: Point, inset = 0): boolean {
  if (Math.abs(p.x) > MEADOW_EDGE[MEADOW_EDGE.length - 1].x - inset)
    return false;
  const { back, front } = meadowBounds(p.x);
  return p.y >= back + inset && p.y <= front - inset;
}

/** The nearest point that stands on the meadow with the given inset. */
export function clampToMeadow(p: Point, inset = 0): Point {
  const limit = MEADOW_EDGE[MEADOW_EDGE.length - 1].x - inset - 40;
  const x = Math.max(-limit, Math.min(limit, p.x));
  const { back, front } = meadowBounds(x);
  const low = back + inset;
  const high = front - inset;
  const y =
    low > high ? (back + front) / 2 : Math.max(low, Math.min(high, p.y));
  return { x, y };
}

/** How far the tended garden reaches, as a share of the lawn radii. */
export function roomShare(unlocks: ReadonlyArray<GardenUnlock>): number {
  if (unlocks.includes('EVEN_MORE_ROOM')) return 1;
  if (unlocks.includes('MORE_ROOM')) return 0.8;
  return 0.6;
}

export interface FeaturePlace extends Point {
  /** Kept free of plants (ellipse radii). */
  keep: { rx: number; ry: number };
}

/**
 * Feature places: each is the foot point of a standing thing (tree, arch,
 * birdhouse, ...) or the centre of a ground piece (pond, stream), all on the
 * meadow with room behind them for the rim.
 */
export const FEATURES = {
  pond: { x: 170, y: 22, keep: { rx: 128, ry: 50 } },
  tree: { x: -250, y: -66, keep: { rx: 80, ry: 24 } },
  swing: { x: -186, y: -60, keep: { rx: 0, ry: 0 } },
  birdhouse: { x: 300, y: -64, keep: { rx: 26, ry: 12 } },
  arch: { x: 74, y: -80, keep: { rx: 70, ry: 26 } },
  gate: { x: 440, y: 8, keep: { rx: 40, ry: 16 } },
  lanternOwn: { x: -462, y: -12, keep: { rx: 30, ry: 14 } },
  lanternPartner: { x: 462, y: -12, keep: { rx: 30, ry: 14 } },
  stream: { x: 360, y: -24, keep: { rx: 64, ry: 40 } },
  // The couple's own resting place in the front of the meadow: they are
  // painted from behind, so here they look into their garden. Kept free
  // in front of and behind them, so no plant hides them and they hide none.
  rest: { x: -112, y: 82, keep: { rx: 58, ry: 44 } },
} as const satisfies Record<string, FeaturePlace>;

/** The stepping-stone path from the front edge to the bench. */
export const PATH: ReadonlyArray<Point> = [
  { x: -30, y: 100 },
  { x: -12, y: 79 },
  { x: -34, y: 56 },
  { x: -18, y: 34 },
  { x: -42, y: 12 },
  { x: -30, y: -9 },
  { x: -54, y: -30 },
  { x: -46, y: -51 },
  { x: -60, y: -70 },
];

const PATH_KEEP = 26;

/** The memory corner (#1907 follow-up) stays free for Milestone pieces. */
export const MEMORY_CORNER: FeaturePlace = {
  x: -200,
  y: 58,
  keep: { rx: 66, ry: 22 },
};

export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function insideEllipse(p: Point, c: Point, rx: number, ry: number): boolean {
  if (rx <= 0 || ry <= 0) return false;
  const dx = (p.x - c.x) / rx;
  const dy = (p.y - c.y) / ry;
  return dx * dx + dy * dy <= 1;
}

/** Whether a point is on or close to the path (within `keep`). */
export function nearPath(p: Point, keep = PATH_KEEP): boolean {
  for (let i = 1; i < PATH.length; i++) {
    const a = PATH[i - 1];
    const b = PATH[i];
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const t = Math.max(
      0,
      Math.min(
        1,
        ((p.x - a.x) * abx + (p.y - a.y) * aby) / (abx * abx + aby * aby),
      ),
    );
    const dx = p.x - (a.x + abx * t);
    const dy = (p.y - (a.y + aby * t)) * 2.4;
    if (dx * dx + dy * dy < keep * keep) return true;
  }
  return false;
}

function reserved(p: Point): boolean {
  if (nearPath(p)) return true;
  if (
    insideEllipse(
      p,
      MEMORY_CORNER,
      MEMORY_CORNER.keep.rx,
      MEMORY_CORNER.keep.ry,
    )
  )
    return true;
  return Object.values(FEATURES).some((f) =>
    insideEllipse(p, f, f.keep.rx, f.keep.ry),
  );
}

/** Where the garden's heart is; spots are ordered by distance from here. */
const HEART: Point = { x: -70, y: 30 };

/**
 * How far apart two plants stand, so that each one stays recognisable: a
 * neighbour beside it keeps a blossom's width, a neighbour behind it keeps
 * its blossom above the front plant's (depth counts `PLANT_DEPTH` times).
 */
export const PLANT_GAP = 54;
export const PLANT_DEPTH = 1.55;

/** A plant's foot stays this far inside the meadow's painted edge. */
export const PLANT_INSET = 12;

/** The distance of two plant places in the spacing metric. */
export function plantDistance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, (a.y - b.y) * PLANT_DEPTH);
}

/**
 * The fixed planting spots: Poisson-disc samples on the meadow (inside its
 * painted edge), minus reserved places, ordered from the heart outward with
 * a little seeded wobble so neighbours form clusters, not rings. The list
 * holds as many plants as the meadow has room for.
 */
export const PLANT_SPOTS: ReadonlyArray<Point> = (() => {
  const random = seededRandom(1907);
  const spots: Point[] = [];
  for (let attempts = 0; attempts < 60_000; attempts++) {
    const angle = random() * Math.PI * 2;
    const radius = Math.sqrt(random());
    const p = {
      x: Math.cos(angle) * radius * LAWN.rx,
      y: Math.sin(angle) * radius * (LAWN.ry + 20),
    };
    if (!onMeadow(p, PLANT_INSET)) continue;
    if (reserved(p)) continue;
    if (spots.some((q) => plantDistance(p, q) < PLANT_GAP)) continue;
    spots.push(p);
  }
  const order = spots.map((p) => {
    const dx = (p.x - HEART.x) / LAWN.rx;
    const dy = (p.y - HEART.y) / LAWN.ry;
    return { p, d: Math.hypot(dx, dy) + random() * 0.12 };
  });
  order.sort((a, b) => a.d - b.d);
  return order.map(({ p }) => ({
    x: Math.round(p.x * 10) / 10,
    y: Math.round(p.y * 10) / 10,
  }));
})();

/** How many plants the meadow shows at once. */
export const MEADOW_CAPACITY = PLANT_SPOTS.length;

/**
 * A land slot's place. Once the meadow is full, a new plant takes the place
 * of the plant that has stood there longest (see `meadowPlants`), so no two
 * plants ever share a spot.
 */
export function plantSpot(slot: number): Point {
  const n = PLANT_SPOTS.length;
  return PLANT_SPOTS[((Math.floor(slot) % n) + n) % n];
}

/**
 * The land plants the meadow shows: all of them while they fit, otherwise
 * the newest `MEADOW_CAPACITY` (by slot, which only ever grows). Older plants
 * stay in the garden's history; the scene never overcrowds.
 */
/** A plant's place in the planting order (the API leaves it empty rarely). */
type Planted = { slot: number | null; inPond?: boolean };

const newestFirst = (a: Planted, b: Planted) => (b.slot ?? 0) - (a.slot ?? 0);

export function meadowPlants<T extends Planted>(plants: ReadonlyArray<T>): T[] {
  const land = plants.filter((p) => !p.inPond);
  if (land.length <= MEADOW_CAPACITY) return [...plants];
  const newest = new Set([...land].sort(newestFirst).slice(0, MEADOW_CAPACITY));
  return plants.filter((p) => p.inPond || newest.has(p));
}

/**
 * The plants the full meadow made room for, newest first: the garden book
 * keeps them as pressed flowers, so no plant is ever lost from view.
 */
export function pressedPlants<T extends Planted>(
  plants: ReadonlyArray<T>,
): T[] {
  const shown = new Set(meadowPlants(plants));
  return plants.filter((p) => !shown.has(p)).sort(newestFirst);
}

/** Six water lily places inside the pond. */
export const POND_SPOTS: ReadonlyArray<Point> = [
  { x: -52, y: -8 },
  { x: 18, y: -18 },
  { x: 70, y: 4 },
  { x: -10, y: 16 },
  { x: -70, y: 20 },
  { x: 48, y: 26 },
].map((p) => ({
  x: FEATURES.pond.x + p.x * 0.9,
  y: FEATURES.pond.y + p.y * 0.7,
}));

export function pondSpot(slot: number): Point {
  return POND_SPOTS[((slot % 6) + 6) % 6];
}

/** How much of the lawn must be shown for the given plants and unlocks. */
export function tendedShare(
  unlocks: ReadonlyArray<GardenUnlock>,
  slots: ReadonlyArray<number>,
): number {
  let share = roomShare(unlocks);
  for (const slot of slots) {
    const p = plantSpot(slot);
    const d = Math.hypot(p.x / LAWN.rx, p.y / LAWN.ry);
    share = Math.max(share, Math.min(1, d + 0.08));
  }
  return share;
}

/** Deterministic grass tufts and stones that dress the lawn. */
export function lawnDressing(seed: number, count: number) {
  const random = seededRandom(seed);
  const out: Array<
    Point & {
      kind: 'tuft-1' | 'tuft-2' | 'field-stone';
      flip: boolean;
      scale: number;
    }
  > = [];
  let guard = 0;
  while (out.length < count && guard++ < count * 30) {
    const angle = random() * Math.PI * 2;
    const radius = Math.sqrt(random());
    const p = {
      x: Math.cos(angle) * radius * LAWN.rx,
      y: Math.sin(angle) * radius * (LAWN.ry + 20),
    };
    // On the painted meadow only, never in the sky behind the island.
    if (!onMeadow(p, 8)) continue;
    if (nearPath(p) || insideEllipse(p, FEATURES.pond, 120, 46)) continue;
    const roll = random();
    out.push({
      ...p,
      kind: roll < 0.08 ? 'field-stone' : roll < 0.6 ? 'tuft-1' : 'tuft-2',
      flip: random() < 0.5,
      scale: 0.75 + random() * 0.5,
    });
  }
  return out;
}

/** Days since 1970 for a calendar day (both partners share it). */
export function dayNumber(day: Date): number {
  return Math.floor(day.getTime() / 86_400_000);
}

/**
 * Optional weather: about one day in seven brings a soft rain, never in
 * winter (snow has its own particles). Derived from the shared calendar day,
 * so both partners see the same sky. Cosmetic only.
 */
export function rainyDay(day: Date, season: string): boolean {
  if (season === 'winter') return false;
  const random = seededRandom(dayNumber(day) * 7919 + 17);
  return random() < 1 / 7;
}
