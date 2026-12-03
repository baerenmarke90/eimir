import { describe, expect, it } from 'vitest';
import { seededRandom, stageQuality } from './memoryWorldStage';

describe('stageQuality', () => {
  it('keeps the full stage on a capable device', () => {
    expect(stageQuality({ deviceMemory: 8, hardwareConcurrency: 8 })).toBe(
      'full',
    );
    expect(stageQuality({})).toBe('full');
  });

  it('turns the decoration down on a small device or with data saver', () => {
    expect(stageQuality({ deviceMemory: 2, hardwareConcurrency: 8 })).toBe(
      'light',
    );
    expect(stageQuality({ deviceMemory: 8, hardwareConcurrency: 4 })).toBe(
      'light',
    );
    expect(
      stageQuality({
        deviceMemory: 8,
        hardwareConcurrency: 8,
        connection: { saveData: true },
      }),
    ).toBe('light');
  });
});

describe('seededRandom', () => {
  it('repeats its sequence for the same seed and stays in [0, 1)', () => {
    const a = seededRandom(2283);
    const b = seededRandom(2283);
    const values = Array.from({ length: 200 }, () => a());
    expect(Array.from({ length: 200 }, () => b())).toEqual(values);
    for (const value of values) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
    expect(seededRandom(7)()).not.toBe(values[0]);
  });
});
