import { describe, expect, it } from 'vitest';
import {
  approach,
  cruiseSpeed,
  hopHeight,
  hopPose,
  turnScale,
  visibleTurn,
} from './motion';

describe('garden figure motion', () => {
  it('eases the same at any frame rate', () => {
    const once = approach(0, 1, 6, 1 / 30);
    const twice = approach(approach(0, 1, 6, 1 / 60), 1, 6, 1 / 60);
    expect(twice).toBeCloseTo(once, 10);
    expect(approach(0, 1, 6, 10)).toBeCloseTo(1, 6);
  });

  it('cruises in the open and brakes before the goal, never stopping short', () => {
    expect(cruiseSpeed(500, 70)).toBe(70);
    expect(cruiseSpeed(10, 70)).toBeLessThan(70);
    expect(cruiseSpeed(0, 70)).toBeGreaterThan(0);
  });

  it('picks a hop pose by height: in the air at the top, landed in between', () => {
    expect(hopHeight(0, 10)).toBe(0);
    expect(hopHeight(0.5, 10)).toBeCloseTo(10);
    expect(hopPose(hopHeight(0.5, 10), 10)).toBe('air');
    expect(hopPose(hopHeight(0.02, 10), 10)).toBe('ground');
    // At rest (no gait) a hopper sits.
    expect(hopPose(0, 0)).toBe('ground');
  });

  it('turns through the side view instead of flipping in one frame', () => {
    let scale = 1;
    const seen: number[] = [];
    for (let i = 0; i < 60; i++) {
      scale = turnScale(scale, -1, 1 / 60);
      seen.push(scale);
    }
    // The first frame is not yet the other side, the turn ends on it.
    expect(seen[0]).toBeGreaterThan(0);
    expect(seen.some((s) => Math.abs(s) < 0.5)).toBe(true);
    expect(scale).toBe(-1);
    expect(Math.abs(visibleTurn(0))).toBeGreaterThan(0.1);
    expect(visibleTurn(-0.01)).toBeLessThan(0);
  });
});
