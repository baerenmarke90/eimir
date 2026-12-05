import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/*
 * The diary's own text lies on paper, never on the page itself; what meets the
 * page directly are focus rings and the month thread's edges. Every app design
 * must keep its focus colour visible on every ground, in Light and Dark.
 */

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');

const tokens = JSON.parse(read('../../design/tokens.json')) as {
  diaryPage: Record<'light' | 'dark', Record<string, { $value: string }>>;
};

const GROUNDS = [
  'paper',
  'kraft',
  'linen',
  'flowers',
  'pair',
  'eveningHigh',
  'eveningMiddle',
  'eveningLow',
  'spring',
  'summer',
  'autumn',
  'winter',
];

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const unit = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return unit <= 0.04045 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

const palettes = [
  ...read('./design/app-designs.css').matchAll(/\{([^{}]*)\}/g),
].flatMap(([, body]) => {
  const role = (name: string) =>
    body.match(new RegExp(`--color-${name}: (#[0-9a-f]{6});`))?.[1];
  const background = role('background');
  const focus = role('focus');
  const raised = role('surface-raised');
  const secondary = role('text-secondary');
  return background && focus && raised && secondary
    ? [
        {
          scheme: luminance(background) > 0.3 ? 'light' : 'dark',
          focus,
          raised,
          secondary,
        } as const,
      ]
    : [];
});

describe('diary pages in every app design', () => {
  it('reads the palettes of both schemes', () => {
    expect(new Set(palettes.map(({ scheme }) => scheme))).toEqual(
      new Set(['light', 'dark']),
    );
    expect(palettes.length).toBeGreaterThan(8);
  });

  it.each(GROUNDS)('keeps the focus ring visible on %s (3:1)', (ground) => {
    for (const { scheme, focus } of palettes)
      expect(
        contrast(focus, tokens.diaryPage[scheme][ground].$value),
        `${focus} on ${scheme} ${ground}`,
      ).toBeGreaterThanOrEqual(3);
  });

  it('keeps supporting text readable on the slips of paper (4.5:1)', () => {
    for (const { raised, secondary } of palettes)
      expect(contrast(secondary, raised)).toBeGreaterThanOrEqual(4.5);
  });

  it('gives filter chips the focus colour, not the weaker brand colour', () => {
    const css = read('./components/StoryProductPages.css');
    expect(css).toMatch(
      /\.active-chip:focus-visible \{\s*outline: 2px solid var\(--color-focus\)/,
    );
  });
});
