// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DIARY_BACKGROUNDS } from '../client/diaryBackground';
import { DiaryPage, DiarySeasonPage, shownDiaryBackground } from './DiaryPage';

afterEach(cleanup);

describe('shownDiaryBackground', () => {
  it('shows the chosen background in the Album only', () => {
    const chosen = { background: 'flowers', pending: false } as const;
    expect(shownDiaryBackground(chosen, 'album')).toBe('flowers');
    expect(shownDiaryBackground(chosen, 'compact')).toBe('plain');
  });

  it('keeps the flat page while the choice is unknown', () => {
    expect(
      shownDiaryBackground({ background: 'paper', pending: true }, 'album'),
    ).toBe('plain');
    expect(shownDiaryBackground(null, 'album')).toBe('plain');
  });
});

describe('DiaryPage', () => {
  it.each(DIARY_BACKGROUNDS.filter((id) => id !== 'plain'))(
    'draws %s as decoration only',
    (background) => {
      const { container } = render(<DiaryPage background={background} />);
      const page = container.firstElementChild;
      if (background === 'seasons') {
        // The months draw their own page.
        expect(page).toBeNull();
        return;
      }
      expect(page?.getAttribute('aria-hidden')).toBe('true');
      expect(page?.className).toContain(`diary-page-${background}`);
      expect(page?.textContent).toBe('');
    },
  );

  it('draws nothing for the flat page', () => {
    const { container } = render(<DiaryPage background="plain" />);
    expect(container.firstElementChild).toBeNull();
  });

  it('never repeats a pattern id, so two pages can be shown together', () => {
    const { container } = render(
      <>
        <DiaryPage background="paper" />
        <DiaryPage background="paper" />
        <DiaryPage background="flowers" />
      </>,
    );
    const ids = [...container.querySelectorAll('pattern')].map(({ id }) => id);
    expect(ids.length).toBeGreaterThan(2);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('the linen weave', () => {
  it('runs over the tile edge, so the repeat shows no seam', () => {
    const { container } = render(<DiaryPage background="linen" />);
    const path = container.querySelector('.diary-page-grain');
    const runs = [
      ...(path?.getAttribute('d') ?? '').matchAll(
        /M([\d.]+) ([\d.]+)([hv])([\d.]+)/g,
      ),
    ];
    const ends = runs.map(([, x, y, way, length]) =>
      way === 'h' ? Number(x) + Number(length) : Number(y) + Number(length),
    );
    const starts = runs.map(([, x, y, way]) => Number(way === 'h' ? x : y));
    // A thread cut at one edge continues from the other one.
    expect(ends.filter((end) => end === 220).length).toBeGreaterThan(10);
    expect(starts.filter((start) => start === 0).length).toBe(
      ends.filter((end) => end === 220).length,
    );
  });
});

describe('DiarySeasonPage', () => {
  it('names its own season and the one before it', () => {
    const { container } = render(
      <DiarySeasonPage month="2026-01" previousMonth="2026-04" />,
    );
    const page = container.firstElementChild;
    expect(page?.getAttribute('aria-hidden')).toBe('true');
    expect(page?.getAttribute('data-season')).toBe('winter');
    expect(page?.getAttribute('data-season-before')).toBe('spring');
  });
});
