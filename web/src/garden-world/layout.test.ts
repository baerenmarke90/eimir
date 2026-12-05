import { describe, expect, it } from 'vitest';
import type { GardenSpecies } from '../api/generated/models/GardenSpecies';
import atlas0 from './art/atlas-0.json';
import atlas1 from './art/atlas-1.json';
import atlas2 from './art/atlas-2.json';
import { plantFrame } from './engine';
import {
  clampToMeadow,
  dayNumber,
  FEATURES,
  lawnDressing,
  MEADOW_CAPACITY,
  MEADOW_EDGE,
  MEMORY_CORNER,
  meadowBounds,
  meadowPlants,
  onMeadow,
  PATH,
  PLANT_GAP,
  PLANT_INSET,
  PLANT_SPOTS,
  plantDistance,
  plantSpot,
  POND_SPOTS,
  pressedPlants,
  rainyDay,
  roomShare,
  tendedShare,
} from './layout';

const frames = new Set([
  ...Object.keys(atlas0.frames),
  ...Object.keys(atlas1.frames),
  ...Object.keys(atlas2.frames),
]);

describe('garden island layout', () => {
  it('gives every slot one fixed place, the same on every device', () => {
    expect(PLANT_SPOTS.length).toBe(MEADOW_CAPACITY);
    expect(MEADOW_CAPACITY).toBeGreaterThanOrEqual(40);
    expect(plantSpot(0)).toEqual(PLANT_SPOTS[0]);
    expect(plantSpot(7)).toEqual(plantSpot(7));
    // Beyond the list a slot reuses a spot of the meadow, never the origin.
    expect(plantSpot(MEADOW_CAPACITY + 3)).toEqual(PLANT_SPOTS[3]);
  });

  it('keeps the painted outline sane: back edge behind the front edge', () => {
    for (const edge of MEADOW_EDGE)
      expect(edge.back, String(edge.x)).toBeLessThanOrEqual(edge.front);
    const centre = meadowBounds(0);
    expect(centre.back).toBeLessThan(-90);
    expect(centre.front).toBeGreaterThan(100);
    expect(onMeadow({ x: 0, y: 0 })).toBe(true);
    // The old placement drew plants on the soil and the bench on the rim.
    expect(onMeadow({ x: -30, y: 186 })).toBe(false);
    expect(onMeadow({ x: -60, y: -128 })).toBe(false);
    expect(onMeadow({ x: 600, y: 0 })).toBe(false);
  });

  it('plants every spot on the meadow, apart and off the reserved places', () => {
    for (const [i, a] of PLANT_SPOTS.entries()) {
      expect(onMeadow(a, PLANT_INSET), JSON.stringify(a)).toBe(true);
      for (const b of PLANT_SPOTS.slice(i + 1))
        expect(plantDistance(a, b)).toBeGreaterThanOrEqual(PLANT_GAP - 0.2);
      for (const place of [...Object.values(FEATURES), MEMORY_CORNER]) {
        if (!place.keep.rx) continue;
        const dx = (a.x - place.x) / place.keep.rx;
        const dy = (a.y - place.y) / place.keep.ry;
        expect(dx * dx + dy * dy).toBeGreaterThan(1);
      }
    }
  });

  it('stands every feature, the path and the dressing on the meadow', () => {
    const standing = [
      FEATURES.tree,
      FEATURES.swing,
      FEATURES.arch,
      FEATURES.birdhouse,
      FEATURES.gate,
      FEATURES.lanternOwn,
      FEATURES.lanternPartner,
      FEATURES.pond,
      FEATURES.stream,
      FEATURES.rest,
      MEMORY_CORNER,
    ];
    // Standing things keep room to the rim behind them.
    for (const place of standing)
      expect(onMeadow(place, 10), JSON.stringify(place)).toBe(true);
    for (const stone of PATH) expect(onMeadow(stone, 4)).toBe(true);
    for (const dot of lawnDressing(7, 46)) expect(onMeadow(dot, 4)).toBe(true);
    for (const lily of POND_SPOTS) expect(onMeadow(lily)).toBe(true);
  });

  it('clamps any point onto the meadow', () => {
    for (const p of [
      { x: 0, y: -400 },
      { x: 0, y: 400 },
      { x: -900, y: 0 },
      { x: 480, y: 90 },
    ])
      expect(onMeadow(clampToMeadow(p, 14), 13.9)).toBe(true);
  });

  it('fills the garden from its heart outward, not in a row', () => {
    const first = PLANT_SPOTS.slice(0, 8);
    const rows = new Set(first.map((p) => Math.round(p.y / 20)));
    // Several depth rows among the first eight: organic clusters.
    expect(rows.size).toBeGreaterThanOrEqual(3);
  });

  it('shows every plant while the meadow has room, then the newest', () => {
    const land = (count: number, from = 0) =>
      Array.from({ length: count }, (_, i) => ({
        slot: from + i,
        inPond: false,
      }));
    const lily = { slot: 0, inPond: true };
    const few = [...land(10), lily];
    expect(meadowPlants(few)).toEqual(few);
    const many = [...land(MEADOW_CAPACITY + 25), lily];
    const shown = meadowPlants(many);
    expect(shown).toContain(lily);
    const slots = shown.filter((p) => !p.inPond).map((p) => p.slot);
    expect(slots).toHaveLength(MEADOW_CAPACITY);
    expect(Math.min(...slots)).toBe(25);
    // No two shown plants share a spot.
    const spots = new Set(slots.map((slot) => JSON.stringify(plantSpot(slot))));
    expect(spots.size).toBe(MEADOW_CAPACITY);
  });

  it('keeps every plant the meadow made room for as a pressed flower', () => {
    const land = (n: number) =>
      Array.from({ length: n }, (_, slot) => ({ slot, inPond: false }));
    const lily = { slot: 0, inPond: true };
    expect(pressedPlants([...land(MEADOW_CAPACITY), lily])).toEqual([]);
    const many = [...land(MEADOW_CAPACITY + 25), lily];
    const pressed = pressedPlants(many);
    // Exactly the plants the meadow does not show, newest first.
    expect(pressed.map((p) => p.slot)).toEqual(
      Array.from({ length: 25 }, (_, i) => 24 - i),
    );
    expect(pressed.length + meadowPlants(many).length).toBe(many.length);
  });

  it('widens with the unlocks and with plants that need room', () => {
    expect(roomShare([])).toBe(0.6);
    expect(roomShare(['MORE_ROOM'])).toBe(0.8);
    expect(roomShare(['MORE_ROOM', 'EVEN_MORE_ROOM'])).toBe(1);
    expect(tendedShare([], [MEADOW_CAPACITY - 1])).toBeGreaterThan(0.6);
  });

  it('places six water lilies inside the pond', () => {
    expect(POND_SPOTS).toHaveLength(6);
    for (const p of POND_SPOTS) {
      expect(Math.abs(p.x - FEATURES.pond.x)).toBeLessThan(90);
      expect(Math.abs(p.y - FEATURES.pond.y)).toBeLessThan(30);
    }
  });

  it('rains on about one day in seven, never in winter, the same for both', () => {
    const start = Date.UTC(2026, 0, 1);
    let rainy = 0;
    for (let d = 0; d < 700; d++) {
      const day = new Date(start + d * 86_400_000);
      expect(rainyDay(day, 'summer')).toBe(rainyDay(day, 'summer'));
      expect(rainyDay(day, 'winter')).toBe(false);
      if (rainyDay(day, 'summer')) rainy++;
    }
    // Expected about 100 of 700; allow seeded variation.
    expect(rainy).toBeGreaterThan(60);
    expect(rainy).toBeLessThan(140);
    expect(dayNumber(new Date(start))).toBe(Math.floor(start / 86_400_000));
  });
});

describe('garden art frames', () => {
  const species: GardenSpecies[] = [
    'POPPY',
    'BELLFLOWER',
    'STARFLOWER',
    'SUNFLOWER',
    'TULIP',
    'MOONFLOWER',
    'STRAWBERRY',
    'WATER_LILY',
    'SURPRISE',
  ];

  it('has a painted frame for every species at every stage', () => {
    for (const kind of species)
      for (const stage of [0, 1, 2, 3])
        expect(frames.has(plantFrame(kind, stage)), `${kind} ${stage}`).toBe(
          true,
        );
  });

  it('has every frame the world, its visitors and moments use', () => {
    const used = [
      'island',
      'hills',
      'cloud',
      'sun',
      'moon',
      'star',
      'lantern',
      'pond',
      'stream',
      'birdhouse',
      'tree-young',
      'tree-grown',
      'swing',
      'rose-arch',
      'gate',
      'stone-1',
      'stone-2',
      'stone-3',
      'tuft-1',
      'tuft-2',
      'field-stone',
      'snail-move',
      'snail-move-2',
      'snail-hide',
      'rabbit-sit',
      'rabbit-hop',
      'rabbit-land',
      'hedgehog-walk',
      'hedgehog-walk-2',
      'hedgehog-curl',
      'squirrel-sit',
      'squirrel-run',
      'duck-swim',
      'duck-dabble',
      'duck-quack',
      'deer-stand',
      'deer-leap',
      'bird-up',
      'bird-down',
      'ladybug',
      'bee',
      'balloon',
      'plane',
      'butterfly',
      'pollen',
      'sparkle',
      'droplet',
      'splash',
      'petal',
      'leaf',
      'snowflake',
      'puff',
      'firefly',
      'rainbow',
      'rain',
      'owl',
      'fox',
      'duckling',
      'heart-bush',
      'lantern-flower',
      'memory-stone',
      'two-sitting',
      'two-standing',
      'string-lights',
      'bunting',
      'note-folded',
      'fish',
      'find-feather',
      'find-hazelnut',
      'find-snailShell',
      'find-shinyPebble',
      'find-clover',
      'find-acorn',
      'find-pineCone',
      'find-heartLeaf',
    ];
    const missing = used.filter((name) => !frames.has(name));
    expect(missing).toEqual([]);
  });

  it('keeps every atlas page within 2048 px and its decoded size small', () => {
    let bytes = 0;
    for (const atlas of [atlas0, atlas1, atlas2]) {
      expect(atlas.meta.size.w).toBeLessThanOrEqual(2048);
      expect(atlas.meta.size.h).toBeLessThanOrEqual(2048);
      bytes += atlas.meta.size.w * atlas.meta.size.h * 4;
    }
    // Phones: well under the ~150 MB decoded budget of the detail bar.
    expect(bytes).toBeLessThan(48 * 1024 * 1024);
  });
});
