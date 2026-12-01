import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

type Palette = Record<string, string>;
type Schemes = Record<'light' | 'dark', Palette>;
interface Design {
  id: string;
  color: Partial<Schemes> & { world?: string };
}

const json = <T>(path: string) =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as T;
const { identity } = json<{
  identity: {
    colorWorlds: Record<string, Schemes>;
    noteColors: Record<string, Record<'light' | 'dark', string>>;
  };
}>('../../design/tokens.json');
const designFiles = new URL('../../design/designs/', import.meta.url);
const palettes: Record<string, Schemes> = {
  ...identity.colorWorlds,
  ...Object.fromEntries(
    readdirSync(designFiles)
      .filter((name) => name.endsWith('.json'))
      .map((name) => {
        const { id, color } = json<Design>(`../../design/designs/${name}`);
        const base = color.world ? identity.colorWorlds[color.world] : null;
        return [
          `design ${id}`,
          {
            light: { ...base?.light, ...color.light },
            dark: { ...base?.dark, ...color.dark },
          },
        ];
      }),
  ),
};

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const unit = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return unit <= 0.04045 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

describe('note colours in every design (Product Owner decision 2026-12-01)', () => {
  const colors = Object.entries(identity.noteColors).filter(
    ([name]) => !name.startsWith('$'),
  );

  it('offers the five tints beside plain white', () => {
    expect(colors.map(([name]) => name)).toEqual([
      'sand',
      'sage',
      'sky',
      'rose',
      'lilac',
    ]);
  });

  for (const [name, schemes] of Object.entries(palettes))
    for (const mode of ['light', 'dark'] as const)
      it(`${name}, ${mode}: text, muted text, links and focus stay readable`, () => {
        const palette = schemes[mode];
        for (const [, color] of colors) {
          for (const role of ['text', 'mutedText', 'action'])
            expect(contrast(palette[role], color[mode])).toBeGreaterThanOrEqual(
              4.5,
            );
          expect(contrast(palette.focus, color[mode])).toBeGreaterThanOrEqual(
            3,
          );
        }
      });
});
