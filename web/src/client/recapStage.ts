import type { RecapFilmMediaView } from '../api/generated/models/RecapFilmMediaView';

/**
 * The one picture rule of the recap films (#1744, Product Owner 2026-11-30):
 * the picture decides the form. A field takes the picture's own proportions and
 * grows into free room only until the crop reaches its limit, so at least three
 * quarters of every picture stay visible in every form, cover, pair, group and
 * closing, at every size, and while the camera moves. Only the small tiles of a
 * year's month covers keep a square field.
 */

/** The share of a picture that is always visible, also during camera motion. */
export const FILM_VISIBLE = 0.75;
/** The strongest zoom of any camera motion (`motion/playback.css`). */
export const FILM_CAMERA = 1.04;
/** The share a resting field keeps, which leaves room for the camera. */
export const FILM_KEEP = FILM_VISIBLE * FILM_CAMERA ** 2 + 0.005;

/**
 * Space a form needs around its pictures, in CSS pixels: `margin` to the
 * stage's sides and top, `paper` on three sides and `foot` below a print, `gap`
 * between two pictures, and `below` for a tilted print that swings a little.
 */
export const FILM_FORMS = {
  edge: { margin: 0, paper: 0, foot: 0, gap: 4, below: 0 },
  inset: { margin: 20, paper: 0, foot: 0, gap: 12, below: 0 },
  corner: { margin: 20, paper: 0, foot: 0, gap: 12, below: 0 },
  print: { margin: 20, paper: 10, foot: 36, gap: 16, below: 0 },
  tilted: { margin: 22, paper: 8, foot: 8, gap: 24, below: 12 },
  mat: { margin: 20, paper: 20, foot: 20, gap: 12, below: 0 },
} as const;
export type FilmForm = keyof typeof FILM_FORMS;

export type StageBox = { x: number; y: number; width: number; height: number };
/** A frame with its paper; `picture` is the visible field inside, relative to it. */
export type StageField = StageBox & { picture: StageBox };
export type Stage = { width: number; height: number; fields: StageField[] };

/** The stage a look is chosen on, so every device picks the same form. */
const REFERENCE = { width: 358, height: 520 };
/** Below this height the paper under a print would cost too much picture. */
const SHORT_STAGE = 260;
const SMALLEST_SIDE = 8;
/** Share of the width a full-width picture keeps when it cannot fill it. */
const ALMOST_FULL = 0.96;
const SHAPES: Record<string, number> = {
  portrait: 0.75,
  square: 1,
  landscape: 1.5,
};

/** Width by height: the stored proportions, else the coarse format. */
export function mediaRatio(media: RecapFilmMediaView): number {
  const stored = media.aspectRatio ?? 0;
  return Number.isFinite(stored) && stored > 0.05 && stored < 20
    ? stored
    : (SHAPES[media.shape ?? ''] ?? 1);
}

/**
 * The crop centre in percent. The stored focus is the centre of the detail,
 * where foliage outweighs faces; it only nudges a crop that sits a little
 * above the middle, where people usually are.
 */
export function filmCrop(media: RecapFilmMediaView): { x: number; y: number } {
  const nudge = (focus: number | null | undefined, centre: number) =>
    Math.round((centre + ((focus ?? 0.5) - 0.5) * 0.4) * 100);
  return { x: nudge(media.focusX, 0.5), y: nudge(media.focusY, 0.4) };
}

/** Every way to set the pictures in rows, in their order. */
function rowPlans(count: number): number[][] {
  if (count <= 0) return [[]];
  const plans: number[][] = [];
  for (let first = 1; first <= count; first += 1)
    for (const rest of rowPlans(count - first)) plans.push([first, ...rest]);
  return plans;
}

const sum = (values: readonly number[]) =>
  values.reduce((total, value) => total + value, 0);

/** Rows of equally tall pictures; null when the form has no room for them. */
function compose(
  ratios: readonly number[],
  stage: { width: number; height: number },
  form: FilmForm,
  plan: readonly number[],
): Stage | null {
  const { margin, paper, foot: full, gap, below } = FILM_FORMS[form];
  const foot = stage.height < SHORT_STAGE ? Math.min(full, paper) : full;
  const rows: number[][] = [];
  let start = 0;
  for (const count of plan) {
    rows.push(ratios.slice(start, start + count));
    start += count;
  }
  const around = (row: number[]) =>
    2 * paper * row.length + gap * (row.length - 1);
  const room = (row: number[]) => stage.width - 2 * margin - around(row);
  const top = stage.height < SHORT_STAGE ? margin / 2 : margin;
  const freeHeight =
    stage.height -
    top -
    below -
    (paper + foot) * rows.length -
    gap * (rows.length - 1);
  if (
    freeHeight <= SMALLEST_SIDE * rows.length ||
    rows.some((row) => room(row) <= SMALLEST_SIDE * row.length)
  )
    return null;
  const tall = rows.map((row) => room(row) / sum(row));
  const spare = freeHeight / sum(tall);
  const shrink = Math.min(1, spare);
  // Free room below grows the fields taller, free room beside grows them
  // wider; either way the crop stops at the limit.
  const taller = Math.min(1 / FILM_KEEP, Math.max(1, spare));
  const wider = shrink < 1 ? Math.min(1 / FILM_KEEP, 1 / shrink) : 1;
  // A full-width group that almost fills the width would leave hairlines at
  // its sides; it stands back a little instead.
  const widest = Math.max(
    ...rows.map((row, index) => sum(row) * tall[index] * shrink * wider),
  );
  const nearly =
    form === 'edge' &&
    widest > room(rows[0]) * ALMOST_FULL &&
    widest < room(rows[0]) - 1
      ? (room(rows[0]) * ALMOST_FULL) / widest
      : 1;
  const fields: StageField[] = [];
  let y = top;
  rows.forEach((row, index) => {
    const height = tall[index] * shrink * taller * nearly;
    const widths = row.map(
      (ratio) => ratio * tall[index] * shrink * wider * nearly,
    );
    let x = (stage.width - sum(widths) - around(row)) / 2;
    for (const width of widths) {
      fields.push({
        x,
        y,
        width: width + 2 * paper,
        height: height + paper + foot,
        picture: { x: paper, y: paper, width, height },
      });
      x += width + 2 * paper + gap;
    }
    y += height + paper + foot + gap;
  });
  return { width: stage.width, height: y - gap + below, fields };
}

const areas = (stage: Stage) =>
  stage.fields.map(({ picture }) => picture.width * picture.height);

/** Large pictures across the width, none much smaller than it needs to be. */
function worth(stage: Stage): number {
  const sizes = areas(stage);
  const across = Math.max(...stage.fields.map(({ x, width }) => x + width));
  const spread = (2 * across - stage.width) / stage.width;
  return (sum(sizes) + Math.min(...sizes) * sizes.length) * (0.5 + spread);
}

/** Places the pictures on the stage so that each keeps its own proportions. */
export function composeStage(
  ratios: readonly number[],
  stage: { width: number; height: number },
  form: FilmForm,
): Stage {
  let best: Stage | null = null;
  if (ratios.length && stage.width > 0 && stage.height > 0) {
    for (const plan of rowPlans(ratios.length)) {
      const option = compose(ratios, stage, form, plan);
      if (option && (!best || worth(option) > worth(best))) best = option;
    }
    // Without room for its frame a picture stands alone.
    if (!best && form !== 'edge') return composeStage(ratios, stage, 'edge');
  }
  return best ?? { width: stage.width, height: 0, fields: [] };
}

/** How large the pictures appear in a form, on the same stage for everyone. */
export function formArea(ratios: readonly number[], form: FilmForm): number {
  return sum(areas(composeStage(ratios, REFERENCE, form)));
}
