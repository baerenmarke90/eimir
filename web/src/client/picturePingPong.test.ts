import { describe, expect, it } from 'vitest';
import type { PartnerDistanceLine } from './partnerDistance';
import {
  appendPoint,
  createMotifDeck,
  currentMotif,
  finishStroke,
  flightProfile,
  GRID,
  MAX_POINTS_PER_STROKE,
  MOTIFS,
  motifKey,
  nextMotif,
  shuffleMotifs,
  strokePath,
  titleSuggestionIndexes,
  toGridPoint,
} from './picturePingPong';

const box = { left: 10, top: 20, width: 200, height: 200 };

function distance(
  band: Extract<PartnerDistanceLine, { kind: 'distance' }>['band'],
): PartnerDistanceLine {
  return { kind: 'distance', band, asOf: new Date(), mapAvailable: false };
}

describe('stroke geometry', () => {
  it('normalizes pointer positions to the 0..1000 grid and clamps', () => {
    expect(toGridPoint(110, 120, box)).toEqual([500, 500]);
    expect(toGridPoint(-50, 9999, box)).toEqual([0, GRID]);
    expect(toGridPoint(1, 1, { ...box, width: 0 })).toEqual([0, 0]);
  });

  it('drops points that barely moved and bounds the stroke length', () => {
    let points = appendPoint([], 100, 100);
    points = appendPoint(points, 101, 101);
    expect(points).toEqual([100, 100]);
    for (let index = 0; index < MAX_POINTS_PER_STROKE + 50; index += 1) {
      points = appendPoint(points, (index * 7) % GRID, (index * 13) % GRID);
    }
    expect(points.length).toBeLessThanOrEqual(MAX_POINTS_PER_STROKE * 2);
  });

  it('turns a tap into a sendable dot and rejects an empty stroke', () => {
    expect(finishStroke([])).toBeNull();
    expect(finishStroke([500, 500])).toEqual([500, 500, 501, 501]);
    expect(finishStroke([1, 2, 3, 4])).toEqual([1, 2, 3, 4]);
  });

  it('builds a smooth path through the points', () => {
    expect(strokePath([0, 0])).toBe('');
    expect(strokePath([0, 0, 100, 100])).toBe('M0 0 L100 100');
    expect(strokePath([0, 0, 100, 0, 100, 100])).toContain('Q100 0');
  });
});

describe('title suggestions', () => {
  it('offers three distinct, stable titles per picture', () => {
    const first = titleSuggestionIndexes('picture-a');
    expect(new Set(first).size).toBe(3);
    expect(titleSuggestionIndexes('picture-a')).toEqual(first);
  });
});

describe('distance flight', () => {
  it('is the same unlabelled default flight without a shared distance', () => {
    for (const line of [
      undefined,
      { kind: 'hidden' } as const,
      { kind: 'sharing' } as const,
      { kind: 'ownMissing' } as const,
    ]) {
      expect(flightProfile(line)).toEqual({
        durationScale: 1,
        arcHeight: 0.3,
        label: null,
      });
    }
  });

  it('grows with the server band and names it only for a shared distance', () => {
    const near = flightProfile(distance({ kind: 'NEARBY' }));
    const range = flightProfile(
      distance({ kind: 'RANGE', minKm: 5, maxKm: 10 }),
    );
    const far = flightProfile(
      distance({ kind: 'APPROXIMATE', approximateKm: 1200 }),
    );
    expect(near.durationScale).toBeLessThan(range.durationScale);
    expect(range.durationScale).toBeLessThan(far.durationScale);
    expect(near.arcHeight).toBeLessThan(far.arcHeight);
    expect(far.label).not.toBeNull();
  });
});

/** A small seeded generator so the shuffle is repeatable in tests. */
function seeded(seed: number): () => number {
  let value = seed;
  return () => {
    value = (value * 16807) % 2147483647;
    return (value - 1) / 2147483646;
  };
}

describe('motif pool', () => {
  it('maps known ids to wording keys and unknown or missing ids to none', () => {
    expect(motifKey('INVENTED_ANIMAL')).toBe(
      'games.pingPong.motifs.inventedAnimal',
    );
    expect(motifKey('SOMETHING_NEW')).toBeNull();
    expect(motifKey('toString')).toBeNull();
    expect(motifKey(null)).toBeNull();
    expect(motifKey(undefined)).toBeNull();
  });

  it('shuffles the whole pool and keeps every motif exactly once', () => {
    const deck = shuffleMotifs(seeded(7));
    expect([...deck].sort()).toEqual([...MOTIFS].sort());
  });

  it('shows every motif once before any repeats and never repeats across a reshuffle', () => {
    for (const seed of [1, 2, 3, 42, 99]) {
      const random = seeded(seed);
      let deck = createMotifDeck(random);
      const firstRound = [currentMotif(deck)];
      for (let step = 1; step < MOTIFS.length; step += 1) {
        deck = nextMotif(deck, random);
        firstRound.push(currentMotif(deck));
      }
      expect(new Set(firstRound).size).toBe(MOTIFS.length);
      const last = currentMotif(deck);
      deck = nextMotif(deck, random);
      expect(currentMotif(deck)).not.toBe(last);
    }
  });

  it('never opens a reshuffle with the motif that was just shown', () => {
    const always = () => 0.999;
    const order = shuffleMotifs(always);
    expect(shuffleMotifs(always, order[0])[0]).not.toBe(order[0]);
  });
});
