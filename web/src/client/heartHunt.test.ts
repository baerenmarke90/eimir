import { describe, expect, it } from 'vitest';
import {
  arcPoints,
  flightPlan,
  framePoint,
  placeKey,
  easingTimeFor,
  trailDrawMs,
  trailPath,
  trailReach,
  trailPoint,
  warmthKey,
} from './heartHunt';

describe('heart hunt helpers', () => {
  it('maps a pointer to per-mille inside the frame and clamps outside', () => {
    const rect = { left: 10, top: 20, width: 200, height: 250 };
    expect(framePoint(110, 145, rect)).toEqual({ x: 500, y: 500 });
    expect(framePoint(-50, 999, rect)).toEqual({ x: 0, y: 1000 });
  });

  it('names the heart place in nine soft areas, never a coordinate', () => {
    expect(placeKey({ x: 100, y: 100 })).toBe('topLeft');
    expect(placeKey({ x: 500, y: 500 })).toBe('center');
    expect(placeKey({ x: 900, y: 900 })).toBe('bottomRight');
  });

  it('maps the warmth level to its word key and clamps', () => {
    expect(warmthKey(0)).toBe('cold');
    expect(warmthKey(3)).toBe('hot');
    expect(warmthKey(9)).toBe('hot');
    expect(warmthKey(-2)).toBe('cold');
  });

  it('flies the same medium arc without a band, longer for farther bands', () => {
    const none = flightPlan(null);
    const near = flightPlan({ kind: 'NEARBY' });
    const far = flightPlan({ kind: 'APPROXIMATE', approximateKm: 1200 });
    expect(none.height).toBe(40);
    expect(near.height).toBeLessThan(none.height);
    expect(far.height).toBeGreaterThan(none.height);
    expect(far.far).toBe(true);
  });

  it('samples an arc that starts and ends on the avatars and rises between', () => {
    const points = arcPoints({ x: 34, y: 66 }, { x: 306, y: 66 }, 60, 10);
    expect(points).toHaveLength(11);
    expect(points[0]).toEqual({ x: 34, y: 66 });
    expect(points[10]).toEqual({ x: 306, y: 66 });
    expect(Math.min(...points.map((point) => point.y))).toBeLessThan(66);
  });

  it('draws the search trail longer for longer searches, within bounds', () => {
    expect(trailDrawMs(7, 200, 700, 3600)).toBe(1400);
    expect(trailDrawMs(2, 200, 700, 3600)).toBe(700);
    expect(trailDrawMs(151, 200, 700, 3600)).toBe(3600);
    // Reduced motion reads every role as 0 ms: the whole line at once.
    expect(trailDrawMs(7, 0, 0, 0)).toBe(0);
  });

  it('keeps trail points clear of every photo edge', () => {
    expect(trailPoint({ x: 0, y: 0 })).toEqual({ x: 40, y: 50 });
    expect(trailPoint({ x: 1000, y: 1000 })).toEqual({ x: 960, y: 1200 });
    expect(trailPoint({ x: 500, y: 500 })).toEqual({ x: 500, y: 625 });
  });

  it('draws one smooth line through every tap in order', () => {
    const path = trailPath([
      { x: 100, y: 100 },
      { x: 500, y: 300 },
      { x: 300, y: 900 },
    ]);
    expect(path.startsWith('M100 100 C')).toBe(true);
    expect(path.match(/C/g)).toHaveLength(2);
    expect(path.endsWith('300 900')).toBe(true);
    expect(trailPath([{ x: 1, y: 2 }])).toBe('M1 2');
    expect(trailPath([])).toBe('');
  });
  it('knows when the line reaches each tap, so no point shows ahead of it', () => {
    const reach = trailReach([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 300, y: 0 },
    ]);
    expect(reach[0]).toBe(0);
    expect(reach[1]).toBeCloseTo(1 / 3, 1);
    expect(reach[2]).toBeCloseTo(1, 5);
    expect(trailReach([{ x: 5, y: 5 }])).toEqual([0]);
  });

  it('inverts the easing so a point appears when the eased line arrives', () => {
    expect(easingTimeFor(0.5, 'cubic-bezier(0.45, 0, 0.55, 1)')).toBeCloseTo(
      0.5,
      2,
    );
    // An ease-in-out curve is slow at first: 10 % of the length takes longer.
    expect(
      easingTimeFor(0.1, 'cubic-bezier(0.45, 0, 0.55, 1)'),
    ).toBeGreaterThan(0.1);
    expect(easingTimeFor(0.3, '')).toBe(0.3);
    expect(easingTimeFor(1, 'cubic-bezier(0, 0, 1, 1)')).toBeCloseTo(1, 5);
  });
});
