// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applySyncedGardenFeedback,
  gardenFeedbackKey,
  readGardenFeedback,
  registerGardenAudio,
  saveGardenFeedback,
  useGardenFeedback,
  vibrateNative,
} from './gardenFeedback';

const audio = vi.hoisted(() => ({
  enabled: false,
  unlock: vi.fn(),
  warm: vi.fn(),
  play: vi.fn(),
  setEnabled: vi.fn(),
  stopAll: vi.fn(),
}));

// The garden's sound module registers its player when the garden loads.
registerGardenAudio(
  audio as unknown as Parameters<typeof registerGardenAudio>[0],
);

beforeEach(() => {
  window.localStorage.clear();
  audio.unlock.mockClear();
  audio.warm.mockClear();
  audio.play.mockClear();
  audio.setEnabled.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('garden feedback preferences', () => {
  it('an open garden picks up a choice synced from another device', () => {
    const { result } = renderHook(() =>
      useGardenFeedback('synced', { native: true }),
    );
    expect(result.current.sound).toBe(false);
    act(() => {
      applySyncedGardenFeedback(gardenFeedbackKey('synced', 'sound'), true);
      applySyncedGardenFeedback(gardenFeedbackKey('synced', 'vibration'), true);
      applySyncedGardenFeedback(gardenFeedbackKey('other', 'sound'), false);
    });
    expect(result.current.sound).toBe(true);
    expect(result.current.vibration).toBe(true);
    expect(readGardenFeedback(gardenFeedbackKey('synced', 'sound'))).toBe(true);
  });

  it('are off by default and remembered per device', () => {
    const key = gardenFeedbackKey('me', 'sound');
    expect(readGardenFeedback(key)).toBe(false);
    saveGardenFeedback(key, true);
    expect(readGardenFeedback(key)).toBe(true);
    expect(readGardenFeedback(gardenFeedbackKey('me', 'vibration'))).toBe(
      false,
    );
  });

  it('stay usable when storage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const key = gardenFeedbackKey('me', 'sound');
    expect(readGardenFeedback(key)).toBe(false);
    expect(() => saveGardenFeedback(key, true)).not.toThrow();
  });
});

describe('vibration', () => {
  it('only vibrates inside the native app', () => {
    const vibrate = vi.fn().mockReturnValue(true);
    Object.defineProperty(navigator, 'vibrate', {
      value: vibrate,
      configurable: true,
    });
    expect(vibrateNative('tap', false)).toBe(false);
    expect(vibrate).not.toHaveBeenCalled();
    expect(vibrateNative('tap', true)).toBe(true);
    expect(vibrate).toHaveBeenCalledWith(12);
  });
});

describe('sounds', () => {
  it('plays nothing until sounds are turned on, then unlocks audio on that tap', () => {
    const { result } = renderHook(() =>
      useGardenFeedback('me', { native: false }),
    );
    expect(result.current.sound).toBe(false);
    act(() => result.current.play('plop'));
    expect(audio.play).not.toHaveBeenCalled();
    expect(audio.unlock).not.toHaveBeenCalled();
    act(() => result.current.setSound(true));
    expect(audio.unlock).toHaveBeenCalled();
    expect(audio.warm).toHaveBeenCalled();
    expect(readGardenFeedback(gardenFeedbackKey('me', 'sound'))).toBe(true);
  });

  it('maps the earlier sound names onto recorded cues', () => {
    saveGardenFeedback(gardenFeedbackKey('me', 'sound'), true);
    const { result } = renderHook(() =>
      useGardenFeedback('me', { native: false }),
    );
    act(() => result.current.play('plop'));
    act(() => result.current.play('quack'));
    act(() => result.current.play('water'));
    expect(audio.play.mock.calls.map(([cue]) => cue)).toEqual([
      'plant',
      'visitor-ducks',
      'water',
    ]);
  });

  it('keeps vibration off outside the native app even when stored on', () => {
    saveGardenFeedback(gardenFeedbackKey('me', 'vibration'), true);
    const web = renderHook(() => useGardenFeedback('me', { native: false }));
    expect(web.result.current.native).toBe(false);
    expect(web.result.current.vibration).toBe(false);
    const native = renderHook(() => useGardenFeedback('me', { native: true }));
    expect(native.result.current.vibration).toBe(true);
  });
});
