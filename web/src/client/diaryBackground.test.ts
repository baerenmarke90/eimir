// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearDiaryBackgroundPreferences,
  DEFAULT_DIARY_BACKGROUND,
  DIARY_BACKGROUND_CAPABILITY,
  DIARY_BACKGROUNDS,
  diaryBackgroundStorageKey,
  forgetDiaryBackground,
  isDiaryBackground,
  isProDiaryBackground,
  readDiaryBackground,
  rememberDiaryBackground,
} from './diaryBackground';

afterEach(() => {
  localStorage.clear();
  vi.useRealTimers();
});

describe('Wir reel backgrounds', () => {
  it('keeps paper and plain free, paper the default, and the rest Pro', () => {
    expect(DEFAULT_DIARY_BACKGROUND).toBe('paper');
    expect(DIARY_BACKGROUNDS).toEqual([
      'paper',
      'plain',
      'flowers',
      'linen',
      'kraft',
      'pair',
      'evening',
      'seasons',
    ]);
    expect(DIARY_BACKGROUNDS.filter(isProDiaryBackground)).toEqual(
      DIARY_BACKGROUNDS.slice(2),
    );
    expect(DIARY_BACKGROUND_CAPABILITY).toBe('theme.bespoke_packs');
  });

  it('accepts only known background ids', () => {
    expect(isDiaryBackground('flowers')).toBe(true);
    expect(isDiaryBackground('stripes')).toBe(false);
    expect(isDiaryBackground('Flowers')).toBe(false);
    expect(isDiaryBackground(null)).toBe(false);
  });
});

describe('remembered Wir reel style', () => {
  const key = diaryBackgroundStorageKey('https://app.example/', 'a1', 's1');

  it('scopes the key by instance, account and space', () => {
    expect(key).toBe(
      diaryBackgroundStorageKey('https://app.example', 'a1', 's1'),
    );
    expect(key).not.toBe(
      diaryBackgroundStorageKey('https://app.example', 'a2', 's1'),
    );
  });

  it('remembers, reads and forgets a background', () => {
    expect(readDiaryBackground(key)).toBeUndefined();
    rememberDiaryBackground(key, 'seasons');
    expect(readDiaryBackground(key)).toBe('seasons');
    forgetDiaryBackground(key);
    expect(readDiaryBackground(key)).toBeUndefined();
  });

  it('ignores unknown values and forgets a background after 30 days', () => {
    localStorage.setItem(
      key,
      JSON.stringify({ schema: 1, background: 'stripes', savedAt: Date.now() }),
    );
    expect(readDiaryBackground(key)).toBeUndefined();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-01T00:00:00Z'));
    rememberDiaryBackground(key, 'flowers');
    vi.setSystemTime(new Date('2026-12-01T00:00:01Z'));
    expect(readDiaryBackground(key)).toBeUndefined();
  });

  it('clears every remembered background on sign-out', () => {
    rememberDiaryBackground(key, 'flowers');
    clearDiaryBackgroundPreferences();
    expect(readDiaryBackground(key)).toBeUndefined();
  });
});
