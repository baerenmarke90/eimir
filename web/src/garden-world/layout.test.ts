import { describe, expect, it } from 'vitest';
import type { GardenSpecies } from '../api/generated/models/GardenSpecies';
import atlas0 from './art/atlas-0.json';
import atlas1 from './art/atlas-1.json';
import atlas2 from './art/atlas-2.json';
import { plantFrame } from './engine';
import {
  dayNumber,
  FEATURES,
  LAWN,
  MEMORY_CORNER,
  PLANT_SPOTS,
  plantSpot,
  POND_SPOTS,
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
    expect(PLANT_SPOTS.length).toBeGreaterThanOrEqual(120);
    expect(plantSpot(0)).toEqual(PLANT_SPOTS[0]);
    expect(plantSpot(7)).toEqual(plantSpot(7));
    // Slots beyond the list still land on the lawn, never at the origin.
    const far = plantSpot(PLANT_SPOTS.length + 3);
    expect(Math.hypot(far.x / LAWN.rx, far.y / LAWN.ry)).toBeGreaterThan(0.8);
  });

  it('keeps plants apart and off the reserved places', () => {
    for (const [i, a] of PLANT_SPOTS.entries()) {
      // Inside the lawn.
      expect(Math.hypot(a.x / LAWN.rx, a.y / LAWN.ry)).toBeLessThanOrEqual(1);
      for (const b of PLANT_SPOTS.slice(i + 1)) {
        expect(Math.hypot(a.x - b.x, (a.y - b.y) * 1.7)).toBeGreaterThanOrEqual(
          43.9,
        );
      }
      for (const place of [...Object.values(FEATURES), MEMORY_CORNER]) {
        if (!place.keep.rx) continue;
        const dx = (a.x - place.x) / place.keep.rx;
        const dy = (a.y - place.y) / place.keep.ry;
        expect(dx * dx + dy * dy).toBeGreaterThan(1);
      }
    }
  });

  it('fills the garden from its heart outward, not in a row', () => {
    const first = PLANT_SPOTS.slice(0, 8);
    const xs = new Set(first.map((p) => Math.round(p.y / 20)));
    // Several depth rows among the first eight: organic clusters.
    expect(xs.size).toBeGreaterThanOrEqual(3);
  });

  it('widens with the unlocks and with plants that need room', () => {
    expect(roomShare([])).toBe(0.6);
    expect(roomShare(['MORE_ROOM'])).toBe(0.8);
    expect(roomShare(['MORE_ROOM', 'EVEN_MORE_ROOM'])).toBe(1);
    expect(tendedShare([], [140])).toBeGreaterThan(0.6);
  });

  it('places six water lilies inside the pond', () => {
    expect(POND_SPOTS).toHaveLength(6);
    for (const p of POND_SPOTS) {
      expect(Math.abs(p.x - FEATURES.pond.x)).toBeLessThan(110);
      expect(Math.abs(p.y - FEATURES.pond.y)).toBeLessThan(40);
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
      'bench',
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
