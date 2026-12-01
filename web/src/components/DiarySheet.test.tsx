// @vitest-environment jsdom
import { cleanup, render, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DIARY_BACKGROUNDS,
  type DiaryBackground,
} from '../client/diaryBackground';
import { printRatioStyle } from './diaryPrint';
import { DiarySheetArt, DiarySheetGround, useDiarySheet } from './DiarySheet';

const state = vi.hoisted(() => ({
  layout: 'album',
  choice: null as { background: string; pending: boolean } | null,
}));
vi.mock('../client/useDiaryLayout', () => ({
  useDiaryLayout: () => [state.layout, () => undefined],
}));
vi.mock('../client/diaryBackgroundContext', () => ({
  useDiaryBackgroundId: () => state.choice,
}));

function sheet(
  layout: string,
  choice: { background: DiaryBackground; pending: boolean } | null,
  wanted = true,
) {
  state.layout = layout;
  state.choice = choice;
  return renderHook(() => useDiarySheet(wanted)).result.current;
}

afterEach(cleanup);

describe('useDiarySheet', () => {
  it.each(DIARY_BACKGROUNDS)('gives the Album the %s page', (background) => {
    expect(sheet('album', { background, pending: false })).toEqual({
      background,
      className: ` diary-sheet diary-sheet-${background}`,
    });
  });

  it('leaves the list layout as it is', () => {
    expect(
      sheet('compact', { background: 'kraft', pending: false }),
    ).toBeNull();
  });

  it('draws no page while the background is unknown or outside a Space', () => {
    expect(sheet('album', { background: 'paper', pending: true })).toBeNull();
    expect(sheet('album', null)).toBeNull();
  });

  it('leaves pages alone that are no diary entries', () => {
    expect(
      sheet('album', { background: 'paper', pending: false }, false),
    ).toBeNull();
  });
});

describe('DiarySheetGround', () => {
  it('is decoration only', () => {
    const { container } = render(<DiarySheetGround background="paper" />);
    const ground = container.firstElementChild;
    expect(ground?.getAttribute('aria-hidden')).toBe('true');
    expect(ground?.textContent).toBe('');
    expect(ground?.querySelector('.diary-page-paper')).not.toBeNull();
  });

  it.each([
    ['2026-04-02', 'spring'],
    ['2026-07-02', 'summer'],
    ['2026-10-02', 'autumn'],
    ['2026-01-02', 'winter'],
  ])('takes the season of the entry on %s', (day, season) => {
    const { container } = render(
      <DiarySheetGround background="seasons" day={day} />,
    );
    expect(
      container
        .querySelector('.diary-page-seasons')
        ?.getAttribute('data-season'),
    ).toBe(season);
  });

  it('draws every background in the preview without content', () => {
    for (const background of DIARY_BACKGROUNDS) {
      const { container, unmount } = render(
        <DiarySheetArt background={background} />,
      );
      expect(container.textContent).toBe('');
      unmount();
    }
  });
});

describe('printRatioStyle', () => {
  const ratio = (...args: Parameters<typeof printRatioStyle>) =>
    (printRatioStyle(...args) as Record<string, string> | undefined)?.[
      '--diary-print-ratio'
    ];

  it('takes the format of the cover, or of the first photo', () => {
    const photos = [
      { id: 'a', width: 1200, height: 800 },
      { id: 'b', width: 1000, height: 1000 },
    ];
    expect(ratio(photos)).toBe('1.5000');
    expect(ratio(photos, 'b')).toBe('1.0000');
  });

  it('keeps very tall and very wide photos on the screen', () => {
    expect(ratio([{ id: 'a', width: 500, height: 3000 }])).toBe('0.8000');
    expect(ratio([{ id: 'a', width: 4000, height: 500 }])).toBe('1.7778');
  });

  it('sets nothing without a known size', () => {
    expect(ratio([])).toBeUndefined();
    expect(ratio([{ id: 'a', width: null, height: null }])).toBeUndefined();
  });
});
