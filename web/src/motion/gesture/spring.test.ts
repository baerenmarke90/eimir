import { afterEach, describe, expect, it, vi } from 'vitest';
import { settleValue } from './spring';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('settleValue', () => {
  it('writes the target at once with reduced motion', () => {
    const write = vi.fn();
    const onDone = vi.fn();
    const spring = settleValue(80, 0, 1, write, {
      reducedMotion: true,
      onDone,
    });
    expect(write).toHaveBeenLastCalledWith(0);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(spring.value).toBe(0);
  });

  it('springs toward the target frame by frame and can be caught', () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const write = vi.fn();
    const onDone = vi.fn();
    const spring = settleValue(100, 0, 0, write, { onDone });
    frames.shift()?.(0);
    frames.shift()?.(50);
    const caught = spring.stop();
    expect(caught).toBeGreaterThan(0);
    expect(caught).toBeLessThan(100);
    expect(write).toHaveBeenLastCalledWith(caught);
    // A caught settle neither finishes nor writes the target.
    expect(onDone).not.toHaveBeenCalled();
  });
});
