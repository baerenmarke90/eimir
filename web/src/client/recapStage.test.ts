import { describe, expect, it } from 'vitest';
import {
  composeStage,
  FILM_CAMERA,
  FILM_FORMS,
  FILM_VISIBLE,
  type FilmForm,
  filmCrop,
  formArea,
  mediaRatio,
} from './recapStage';

const FORMATS = [2.4, 16 / 9, 1.5, 1.33, 1, 0.75, 0.5625, 0.46];
/** Compact widths, a landscape phone, Expanded and a stage squeezed by 200 % text. */
const STAGES = [
  [328, 420],
  [358, 520],
  [398, 600],
  [330, 200],
  [640, 560],
  [320, 190],
] as const;
const forms = Object.keys(FILM_FORMS) as FilmForm[];
const groups = [
  ...FORMATS.map((ratio) => [ratio]),
  ...FORMATS.flatMap((left) => FORMATS.map((right) => [left, right])),
  [1.5, 0.75, 0.5625],
  [0.46, 0.46, 2.4],
  [0.75, 0.75, 0.75],
  [1.5, 1.5, 1.5],
  [1.5, 0.75, 1, 1.33],
  [0.5625, 0.5625, 0.5625, 0.5625],
];
const media = { attachmentId: 'a', parentId: 'p', kind: 'IMAGE' as const };

describe('the picture decides the form', () => {
  it('keeps three quarters of every picture in every form, also while the camera moves', () => {
    for (const form of forms)
      for (const [width, height] of STAGES)
        for (const ratios of groups) {
          const stage = composeStage(ratios, { width, height }, form);
          expect(stage.fields).toHaveLength(ratios.length);
          stage.fields.forEach((field, index) => {
            const own = field.picture.width / field.picture.height;
            const share =
              Math.min(own, ratios[index]) / Math.max(own, ratios[index]);
            expect(
              share / FILM_CAMERA ** 2,
              `${form} ${width}x${height} ${ratios}`,
            ).toBeGreaterThanOrEqual(FILM_VISIBLE - 0.005);
          });
        }
  });

  it('never leaves the stage and never lets two pictures overlap', () => {
    for (const form of forms)
      for (const [width, height] of STAGES)
        for (const ratios of groups) {
          const { fields, height: used } = composeStage(
            ratios,
            { width, height },
            form,
          );
          expect(used).toBeLessThanOrEqual(height + 0.5);
          for (const field of fields) {
            expect(field.x).toBeGreaterThanOrEqual(-0.5);
            expect(field.x + field.width).toBeLessThanOrEqual(width + 0.5);
            expect(field.picture.width).toBeGreaterThan(0);
            expect(field.picture.height).toBeGreaterThan(0);
          }
          for (let left = 0; left < fields.length; left += 1)
            for (let right = left + 1; right < fields.length; right += 1) {
              const a = fields[left];
              const b = fields[right];
              expect(
                a.x + a.width <= b.x + 0.5 ||
                  b.x + b.width <= a.x + 0.5 ||
                  a.y + a.height <= b.y + 0.5 ||
                  b.y + b.height <= a.y + 0.5,
              ).toBe(true);
            }
        }
  });

  it('lets a full-width picture grow taller, never further than allowed', () => {
    const landscape = composeStage([1.5], { width: 390, height: 560 }, 'edge');
    expect(landscape.fields[0].picture.width).toBeCloseTo(390);
    expect(landscape.fields[0].picture.height).toBeGreaterThan(390 / 1.5);
    const portrait = composeStage([0.75], { width: 390, height: 560 }, 'edge');
    expect(portrait.fields[0].picture.width).toBeCloseTo(390);
  });

  it('stacks landscapes and sets portraits side by side', () => {
    const stage = { width: 358, height: 520 };
    const [first, second] = composeStage([1.5, 1.5], stage, 'inset').fields;
    expect(second.y).toBeGreaterThanOrEqual(first.y + first.height);
    const [left, right] = composeStage([0.5625, 0.5625], stage, 'inset').fields;
    expect(right.x).toBeGreaterThanOrEqual(left.x + left.width);
  });

  it('shows nothing on a stage without a size and prefers no form by accident', () => {
    const stage = { width: 390, height: 500 };
    expect(composeStage([], stage, 'edge').fields).toEqual([]);
    expect(
      composeStage([1.5], { width: 0, height: 0 }, 'print').fields,
    ).toEqual([]);
    expect(formArea([1.5], 'edge')).toBeGreaterThan(formArea([1.5], 'print'));
  });
});

describe('the proportions of a picture', () => {
  it('prefers the stored proportions and falls back to the coarse format', () => {
    expect(mediaRatio({ ...media, aspectRatio: 1.42, shape: 'portrait' })).toBe(
      1.42,
    );
    expect(mediaRatio({ ...media, shape: 'portrait' })).toBe(0.75);
    expect(mediaRatio({ ...media, shape: 'landscape' })).toBe(1.5);
    expect(mediaRatio({ ...media, shape: 'square' })).toBe(1);
    expect(mediaRatio(media)).toBe(1);
    // A damaged value never breaks the stage.
    expect(mediaRatio({ ...media, aspectRatio: 0 })).toBe(1);
  });

  it('sits a crop rather above the middle and never far from it', () => {
    expect(filmCrop(media)).toEqual({ x: 50, y: 40 });
    // The foliage at the bottom no longer pulls the crop down.
    const low = filmCrop({ ...media, focusX: 0.7, focusY: 0.7 });
    expect(low.y).toBeLessThan(50);
    expect(low.x).toBeLessThanOrEqual(60);
    const high = filmCrop({ ...media, focusX: 0.3, focusY: 0.3 });
    expect(high.y).toBeGreaterThanOrEqual(25);
    expect(high.y).toBeLessThan(40);
  });
});
