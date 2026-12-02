/**
 * Geometry of the garden island (cozy rework). Pure and deterministic.
 *
 * World units: the island's lawn is an ellipse centred on (0, 0) with
 * radii `LAWN.rx` x `LAWN.ry` (the three-quarter view squashes depth). y grows
 * toward the viewer, so a larger y is drawn in front.
 *
 * The server stores only a slot number per plant. Slot n maps to the n-th
 * planting spot of one fixed, seeded list ordered from the heart of the
 * garden outward, so existing saves keep their order and nothing moves when
 * the garden widens. Feature places (pond, tree, arch, bench, birdhouse,
 * path, stream, lanterns) are reserved from the first day.
 */
import type { GardenUnlock } from '../api/generated/models/GardenUnlock';

export interface Point {
  x: number;
  y: number;
}

export const LAWN = { rx: 520, ry: 200 } as const;

/** Island sprite: lawn centre sits at this share of the sprite height. */
export const ISLAND = { width: 1100, lawnCentre: 0.36 } as const;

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

export const FEATURES = {
  pond: { x: 170, y: 52, keep: { rx: 150, ry: 62 } },
  tree: { x: -250, y: -96, keep: { rx: 92, ry: 40 } },
  swing: { x: -196, y: -88, keep: { rx: 0, ry: 0 } },
  bench: { x: -60, y: -128, keep: { rx: 62, ry: 24 } },
  birdhouse: { x: 300, y: -112, keep: { rx: 26, ry: 14 } },
  arch: { x: 70, y: -150, keep: { rx: 60, ry: 22 } },
  gate: { x: 448, y: 40, keep: { rx: 44, ry: 20 } },
  lanternOwn: { x: -470, y: -24, keep: { rx: 30, ry: 16 } },
  lanternPartner: { x: 470, y: -24, keep: { rx: 30, ry: 16 } },
  stream: { x: 360, y: -40, keep: { rx: 70, ry: 60 } },
} as const satisfies Record<string, FeaturePlace>;

/** The stepping-stone path from the front edge to the bench. */
export const PATH: ReadonlyArray<Point> = [
  { x: -30, y: 186 },
  { x: -12, y: 150 },
  { x: -34, y: 112 },
  { x: -18, y: 74 },
  { x: -42, y: 38 },
  { x: -30, y: 2 },
  { x: -54, y: -34 },
  { x: -46, y: -70 },
  { x: -60, y: -102 },
];

const PATH_KEEP = 26;

/** The memory corner (#1907 follow-up) stays free for Milestone pieces. */
export const MEMORY_CORNER: FeaturePlace = {
  x: -200,
  y: 130,
  keep: { rx: 70, ry: 30 },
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
    const dy = (p.y - (a.y + aby * t)) * 1.6;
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
const HEART: Point = { x: -70, y: 70 };
const SPOT_COUNT = 160;
const MIN_GAP = 44;

/**
 * The fixed planting spots: Poisson-disc samples inside the lawn (with a
 * margin to the rim), minus reserved places, ordered from the heart outward
 * with a little seeded wobble so neighbours form clusters, not rings.
 */
export const PLANT_SPOTS: ReadonlyArray<Point> = (() => {
  const random = seededRandom(1907);
  const spots: Point[] = [];
  let attempts = 0;
  while (spots.length < SPOT_COUNT && attempts < 40_000) {
    attempts++;
    const angle = random() * Math.PI * 2;
    const radius = Math.sqrt(random()) * 0.93;
    const p = {
      x: Math.cos(angle) * radius * LAWN.rx,
      y: Math.sin(angle) * radius * LAWN.ry,
    };
    if (reserved(p)) continue;
    if (
      spots.some((q) => {
        const dx = q.x - p.x;
        const dy = (q.y - p.y) * 1.7;
        return dx * dx + dy * dy < MIN_GAP * MIN_GAP;
      })
    )
      continue;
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

/** A land slot's place; slots beyond the list wrap onto the rim. */
export function plantSpot(slot: number): Point {
  if (slot >= 0 && slot < PLANT_SPOTS.length) return PLANT_SPOTS[slot];
  const k = Math.max(0, slot - PLANT_SPOTS.length);
  const angle = k * 2.399963;
  return {
    x: Math.cos(angle) * LAWN.rx * 0.95,
    y: Math.sin(angle) * LAWN.ry * 0.95,
  };
}

/** Six water lily places inside the pond. */
export const POND_SPOTS: ReadonlyArray<Point> = [
  { x: -52, y: -8 },
  { x: 18, y: -18 },
  { x: 70, y: 4 },
  { x: -10, y: 16 },
  { x: -70, y: 20 },
  { x: 48, y: 26 },
].map((p) => ({ x: FEATURES.pond.x + p.x, y: FEATURES.pond.y + p.y }));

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
    // Inside the painted lawn: its back edge sits lower than the full ellipse,
    // so nothing may stand in the sky behind the island.
    const radius = Math.sqrt(random()) * 0.86;
    const back = Math.sin(angle) < 0 ? 0.72 : 1;
    const p = {
      x: Math.cos(angle) * radius * LAWN.rx,
      y: Math.sin(angle) * radius * LAWN.ry * back,
    };
    if (nearPath(p) || insideEllipse(p, FEATURES.pond, 130, 52)) continue;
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
