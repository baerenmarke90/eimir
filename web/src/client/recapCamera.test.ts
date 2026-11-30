import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  type CameraFrame,
  cameraPath,
  cameraSuits,
  FILM_ARRIVALS,
  FILM_CALM,
  FILM_CAMERA,
  FILM_SPECIAL,
} from './recapCamera';
import { composeStage, type StageBox } from './recapStage';

const CARDS = [
  { width: 328, height: 560 },
  { width: 358, height: 680 },
  { width: 620, height: 640 },
  { width: 700, height: 300 },
];
const SCENES = [
  [1.5],
  [1.78],
  [1.25],
  [1],
  [0.75],
  [0.5625],
  [0.46],
  [2.4],
  [1.5, 1.5],
  [0.75, 1.5],
  [1.5, 0.75, 1],
];

/** The stage's pictures on a card, as the reader lays them out. */
function fieldsOn(ratios: number[], card: { width: number; height: number }) {
  const stage = composeStage(
    ratios,
    { width: card.width, height: card.height * 0.82 },
    'edge',
  );
  const lift = (card.height * 0.82 - stage.height) / 2;
  return stage.fields.map(
    (field): StageBox => ({ ...field, y: field.y + lift }),
  );
}

/** Cells of a 12 by 12 grid on every picture that the camera shows. */
function unseen(
  frames: CameraFrame[],
  fields: StageBox[],
  card: { width: number; height: number },
): number {
  const seen = new Set<string>();
  for (let step = 0; step <= 48; step += 1) {
    const at = (step / 48) * (frames.length - 1);
    const from = frames[Math.floor(at)];
    const to = frames[Math.min(frames.length - 1, Math.floor(at) + 1)];
    const mix = (key: keyof CameraFrame) =>
      from[key] + (to[key] - from[key]) * (at - Math.floor(at));
    const angle = (mix('turn') * Math.PI) / 180;
    fields.forEach((field, index) => {
      for (let cell = 0; cell < 144; cell += 1) {
        const px =
          (field.x + (field.width * ((cell % 12) + 0.5)) / 12) * mix('scale') +
          mix('x') -
          card.width / 2;
        const py =
          (field.y + (field.height * (Math.floor(cell / 12) + 0.5)) / 12) *
            mix('scale') +
          mix('y') -
          card.height / 2;
        const x = px * Math.cos(angle) - py * Math.sin(angle);
        const y = px * Math.sin(angle) + py * Math.cos(angle);
        if (
          Math.abs(x) <= card.width / 2 + 0.5 &&
          Math.abs(y) <= card.height / 2 + 0.5
        )
          seen.add(`${index}:${cell}`);
      }
    });
  }
  return fields.length * 144 - seen.size;
}

describe('the camera catalogue', () => {
  it('is large and every move shows every picture of its scene whole', () => {
    expect(Object.keys(FILM_CAMERA).length).toBeGreaterThanOrEqual(30);
    for (const name of Object.keys(FILM_CAMERA)) {
      let used = 0;
      for (const ratios of SCENES)
        for (const card of CARDS) {
          if (!cameraSuits(name, ratios)) continue;
          used += 1;
          const fields = fieldsOn(ratios, card);
          const path = cameraPath(name, fields, card);
          expect(
            unseen(path?.frames ?? [], fields, card),
            `${name} ${ratios} ${card.width}x${card.height}`,
          ).toBe(0);
        }
      expect(used, name).toBeGreaterThan(0);
    }
  });

  it('fills the card edge to edge wherever it is close', () => {
    for (const name of Object.keys(FILM_CAMERA))
      for (const ratios of SCENES)
        for (const card of CARDS) {
          if (!cameraSuits(name, ratios)) continue;
          const fields = fieldsOn(ratios, card);
          const path = cameraPath(name, fields, card);
          for (const { x, y, scale, turn } of path?.frames ?? []) {
            if (scale === 1 && !turn && !x && !y) continue;
            const covers = fields.some(
              (field) =>
                field.x * scale + x <= 0.5 &&
                field.y * scale + y <= 0.5 &&
                (field.x + field.width) * scale + x >= card.width - 0.5 &&
                (field.y + field.height) * scale + y >= card.height - 0.5,
            );
            expect(covers, `${name} ${ratios} ${card.width}`).toBe(true);
          }
        }
  });

  it('gives no two moves the same path', () => {
    const fields = [{ x: 0, y: 100, width: 358, height: 239 }];
    const card = { width: 358, height: 680 };
    const paths = Object.keys(FILM_CAMERA)
      .filter((name) => cameraSuits(name, [1.5]))
      .map((name) => JSON.stringify(cameraPath(name, fields, card)?.frames));
    expect(new Set(paths).size).toBe(paths.length);
  });

  it('has no path for an unknown move or an empty stage', () => {
    const card = { width: 358, height: 680 };
    expect(cameraPath('hologram', fieldsOn([1], card), card)).toBe(null);
    expect(cameraPath('reveal-centre', [], card)).toBe(null);
    expect(cameraSuits('hologram', [1])).toBe(false);
    expect(cameraSuits('tour-each', [1])).toBe(false);
    expect(cameraSuits('reveal-centre', [1, 1])).toBe(false);
  });

  it('knows every name the server may freeze', () => {
    const server = resolve(
      __dirname,
      '../../../backend/pro/src/eimir_pro/recap_composition/film.py',
    );
    // The Core tree ships without the plugin that composes films.
    if (!existsSync(server)) return;
    const text = readFileSync(server, 'utf8');
    const list = (name: string) =>
      [
        ...(new RegExp(`^${name} = \\(([^)]*)\\)`, 'mu')
          .exec(text)?.[1]
          .matchAll(/"([^"]+)"/gu) ?? []),
      ].map((match) => match[1]);
    expect(
      [
        ...list('CAMERA_TRAVELS'),
        ...list('CAMERA_REVEALS'),
        ...list('CAMERA_APPROACHES'),
        ...list('CAMERA_TOURS'),
      ].sort(),
    ).toEqual(Object.keys(FILM_CAMERA).sort());
    expect(list('ARRIVALS').sort()).toEqual([...FILM_ARRIVALS].sort());
    expect(list('CALM').sort()).toEqual([...FILM_CALM].sort());
    expect(list('SPECIAL').sort()).toEqual([...FILM_SPECIAL].sort());
  });
});
