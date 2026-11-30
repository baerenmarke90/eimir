import type { StageBox } from './recapStage';

/**
 * The camera catalogue of the recap films (#1744, Product Owner 2026-11-30).
 * The server draws a selection per film and freezes it with the look, so
 * neighbouring films never share a move. A move is data: the points the camera
 * passes. Every move shows every picture of its scene whole: it starts or ends
 * on the whole stage, or it travels across everything.
 */

type Point =
  /** The stage as it stands: every picture whole. */
  | 'whole'
  /**
   * One picture fills the card. `x` and `y` (0 to 1) choose the part that is
   * seen, `zoom` goes closer and `turn` tilts the camera (degrees).
   */
  | {
      x: number;
      y: number;
      zoom?: number;
      turn?: number;
      /** Which picture of a group: the first, the last or each one in turn. */
      at?: 'first' | 'last' | 'each' | 'each-back';
    };

type Family = 'travel' | 'reveal' | 'approach';
type Move = { family: Family; group?: boolean; points: readonly Point[] };

const close = (x: number, y: number, zoom = 1, turn = 0): Point => ({
  x,
  y,
  zoom,
  turn,
});
const on = (at: 'first' | 'last' | 'each' | 'each-back'): Point => ({
  x: 0.5,
  y: 0.5,
  at,
});
const travel = (...points: Point[]): Move => ({ family: 'travel', points });
const reveal = (...points: Point[]): Move => ({
  family: 'reveal',
  points: [...points, 'whole'],
});
const approach = (...points: Point[]): Move => ({
  family: 'approach',
  points: ['whole', ...points],
});
const group = (move: Move): Move => ({ ...move, group: true });

/** Turned pictures come closer, so a tilted camera never shows past their edge. */
const TURNED = 1.25;

export const FILM_CAMERA: Record<string, Move> = {
  // A landscape fills the card and the camera crosses it.
  'travel-right': travel(close(0, 0.5), close(1, 0.5)),
  'travel-left': travel(close(1, 0.5), close(0, 0.5)),
  'travel-return': travel(close(0, 0.5), close(1, 0.5), close(0.5, 0.5)),
  'travel-return-left': travel(close(1, 0.5), close(0, 0.5), close(0.5, 0.5)),
  // The scene starts close and pulls back until the picture is whole.
  'reveal-centre': reveal(close(0.5, 0.5)),
  'reveal-left': reveal(close(0, 0.5)),
  'reveal-right': reveal(close(1, 0.5)),
  'reveal-top': reveal(close(0.5, 0, 1.3)),
  'reveal-bottom': reveal(close(0.5, 1, 1.3)),
  'reveal-top-left': reveal(close(0, 0, 1.3)),
  'reveal-top-right': reveal(close(1, 0, 1.3)),
  'reveal-bottom-left': reveal(close(0, 1, 1.3)),
  'reveal-bottom-right': reveal(close(1, 1, 1.3)),
  'reveal-deep': reveal(close(0.5, 0.4, 1.7)),
  'reveal-scan': reveal(close(0, 0.5), close(1, 0.5)),
  'reveal-scan-left': reveal(close(1, 0.5), close(0, 0.5)),
  'reveal-wander': reveal(close(0.2, 0.25, 1.2), close(0.8, 0.7, 1.1)),
  'reveal-turn': reveal(close(0.5, 0.5, TURNED, 4)),
  'reveal-turn-left': reveal(close(0.5, 0.5, TURNED, -4)),
  // The picture stands whole, then the camera goes closer until it fills.
  'approach-centre': approach(close(0.5, 0.5)),
  'approach-left': approach(close(0.1, 0.5)),
  'approach-right': approach(close(0.9, 0.5)),
  'approach-top': approach(close(0.5, 0.1, 1.2)),
  'approach-turn': approach(close(0.5, 0.5, TURNED, 3)),
  'approach-turn-left': approach(close(0.5, 0.5, TURNED, -3)),
  // Several pictures: the camera visits them and shows them together.
  'tour-each': group(reveal(on('each'))),
  'tour-back': group(reveal(on('each-back'))),
  'tour-first': group(reveal(on('first'))),
  'tour-last': group(reveal(on('last'))),
  'tour-ends': group(reveal(on('first'), on('last'))),
  'tour-closing-in': group(approach(on('first'))),
};

/** Wider pictures would race past, narrower ones have nothing to cross. */
const TRAVEL_RATIO = [1.2, 1.9] as const;

/** Whether a move suits the scene's pictures. */
export function cameraSuits(name: string, ratios: readonly number[]): boolean {
  const move = FILM_CAMERA[name];
  if (!move || !ratios.length || Boolean(move.group) !== ratios.length > 1)
    return false;
  return (
    move.family !== 'travel' ||
    (ratios[0] >= TRAVEL_RATIO[0] && ratios[0] <= TRAVEL_RATIO[1])
  );
}

export function cameraFamily(name: string): Family | null {
  return FILM_CAMERA[name]?.family ?? null;
}

export type CameraFrame = {
  x: number;
  y: number;
  scale: number;
  /** Degrees around the middle of the card. */
  turn: number;
};
export type CameraPath = {
  family: Family;
  frames: CameraFrame[];
  /** How the caption stands with the moving picture. */
  caption: 'over' | 'late' | 'early';
};

const CAPTION = { travel: 'over', reveal: 'late', approach: 'early' } as const;
const WHOLE: CameraFrame = { x: 0, y: 0, scale: 1, turn: 0 };

/** The frames of a move over a stage whose pictures are `fields`. */
export function cameraPath(
  name: string,
  fields: readonly StageBox[],
  card: { width: number; height: number },
): CameraPath | null {
  const move = FILM_CAMERA[name];
  if (!move || !fields.length || !card.width || !card.height) return null;
  const frame = (
    field: StageBox,
    { x, y, zoom = 1, turn = 0 }: Exclude<Point, 'whole'>,
  ): CameraFrame => {
    const scale =
      zoom * Math.max(card.width / field.width, card.height / field.height);
    return {
      x: (card.width - field.width * scale) * x - field.x * scale,
      y: (card.height - field.height * scale) * y - field.y * scale,
      scale,
      turn,
    };
  };
  const frames = move.points.flatMap((point): CameraFrame[] => {
    if (point === 'whole') return [WHOLE];
    switch (point.at) {
      case 'each':
        return fields.map((field) => frame(field, point));
      case 'each-back':
        return [...fields].reverse().map((field) => frame(field, point));
      case 'last':
        return [frame(fields[fields.length - 1], point)];
      default:
        return [
          frame(
            fields[0],
            // A card wider than its picture is crossed from top to bottom.
            move.family === 'travel' &&
              card.width / card.height > fields[0].width / fields[0].height
              ? { ...point, x: point.y, y: point.x }
              : point,
          ),
        ];
    }
  });
  return { family: move.family, frames, caption: CAPTION[move.family] };
}

/** How framed pictures arrive. */
export const FILM_ARRIVALS = [
  'rise',
  'drop',
  'from-left',
  'from-right',
  'swing',
  'turn',
  'deal',
  'grow',
  'settle',
] as const;
/** The film's one calm transition. */
export const FILM_CALM = [
  'fade',
  'rise',
  'blur',
  'sink',
  'drift',
  'swell',
] as const;
/** The highlight's own transition. */
export const FILM_SPECIAL = [
  'light',
  'match',
  'focus',
  'zoom',
  'iris',
  'split',
  'wipe',
  'bloom',
] as const;
