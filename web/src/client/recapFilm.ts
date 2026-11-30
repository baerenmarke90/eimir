import type { RecapAnswerView } from '../api/generated/models/RecapAnswerView';
import type { RecapFilmMediaView } from '../api/generated/models/RecapFilmMediaView';
import type { RecapFilmView } from '../api/generated/models/RecapFilmView';
import type { RecapSourceView } from '../api/generated/models/RecapSourceView';
import type { RecapTagView } from '../api/generated/models/RecapTagView';
import type { RecapView } from '../api/generated/models/RecapView';
import {
  cameraFamily,
  cameraSuits,
  FILM_ARRIVALS,
  FILM_CALM,
  FILM_CAMERA,
  FILM_SPECIAL,
} from './recapCamera';
import { FILM_FORMS, type FilmForm, formArea, mediaRatio } from './recapStage';

/**
 * Monthly and yearly recaps as films (#1744, PO 2026-11-17).
 *
 * The server chooses the moments, the guaranteed highlight, the curated media
 * and a frozen look from a fixed catalogue. This module only arranges those
 * choices into timed scenes; it never invents or rewords text and exposes no
 * selection scores or reasons.
 *
 * A year film is cut into chapters: an intro, one chapter per month that opens
 * with a month marker, and a finale with the milestones as one "firsts"
 * sequence, the year's tags, the year highlight as the climax, a montage of the
 * month covers and the closing.
 *
 * One handwriting per film (PO 2026-11-30): two to four picture forms, one calm
 * transition with a special one only for the highlight, and few camera motions.
 * Every edition, also one frozen before, is staged this way in the reader; its
 * selection, order, highlight and words stay exactly as frozen.
 */

export const FILM_MOODS = [
  'morning',
  'cobalt',
  'rose',
  'night',
  'sage',
  'sand',
  'ink',
  'paper',
] as const;
/** Moods whose headings use the editorial serif. */
const SERIF_MOODS = new Set(['morning', 'rose', 'night', 'ink', 'paper']);

export const FILM_WORDS_LIMIT = 140;
/** Short answers stay in the picture; longer ones get a scene of their own. */
export const FILM_INLINE_ANSWER_CHARS = 90;
/** From this length words are set as readable prose, never as a display heading. */
export const FILM_LONG_WORDS = 110;
export const FILM_MIN_TAGS = 3;
const MIN_OPENER_SOURCES = 3;
const CLIMAX_EXTRA_MS = 1_200;
const FIXED_MS = {
  cover: 5_000,
  fact: 3_600,
  place: 3_600,
  photo: 3_400,
  duo: 4_600,
  collage: 5_200,
  title: 4_000,
  tags: 4_000,
  closing: 5_500,
  month: 1_800,
  covers: 6_000,
} as const;
const FIRSTS_BASE_MS = 2_400;
const FIRSTS_ITEM_MS = 1_400;
/** A year film shows a firsts sequence from two milestones; one stays a title scene. */
export const FILM_MIN_FIRSTS = 2;
/** The cover montage needs a few months to read as a year. */
export const FILM_MIN_COVERS = 3;

export type FilmMedia = RecapFilmMediaView;

const HORIZONTAL_MOTIONS = ['drift-left', 'drift-right', 'diagonal'];
const VERTICAL_MOTIONS = ['pan-up', 'pan-down', 'parallax'];
const NEUTRAL_MOTIONS = ['zoom-in', 'zoom-out', 'breathe'];
/**
 * The catalogue of the forms without pictures. A frozen edition may name a
 * variant this reader does not know (or an older edition may lack one): unknown
 * names fall back to the known ones, so every edition stays playable. Picture
 * forms are no longer frozen names; they come from the film's handwriting.
 */
export const FILM_LAYOUTS: Record<string, readonly string[]> = {
  words: ['centered', 'letter', 'lines', 'on-photo', 'reveal', 'margin'],
  title: ['stamp', 'band', 'outline', 'rule'],
  answers: ['dialog', 'stacked', 'cards'],
  place: ['marker', 'list', 'postcard', 'route'],
  fact: ['large', 'row', 'counter'],
  month: ['line', 'numeral', 'stamp'],
  firsts: ['timeline', 'cards'],
  covers: ['grid', 'calendar', 'strip'],
};
/**
 * The handwritings a film can have: the full-width form that also carries the
 * cover and the highlight, with one to three framed forms. The period chooses
 * one, so two films in a row never share theirs and both partners see the same.
 */
const FILM_HANDS: readonly (readonly FilmForm[])[] = [
  ['edge', 'print'],
  ['edge', 'inset', 'corner'],
  ['edge', 'tilted'],
  ['edge', 'mat', 'inset'],
  ['edge', 'print', 'corner'],
  ['edge', 'inset'],
  ['edge', 'mat', 'corner', 'inset'],
  ['edge', 'tilted', 'inset'],
  ['edge', 'mat'],
  ['edge', 'print', 'inset', 'corner'],
];
/** Cover pictures a frozen cover form asks for; unknown forms ask for three. */
const COVER_COUNT: Record<string, number> = {
  type: 0,
  single: 1,
  frame: 1,
  split: 2,
};
const COVER_MAX = 3;
/** Frozen covers that stood in a frame keep one, in the film's own form. */
const FRAMED_COVERS = new Set(['frame', 'stack']);
export const FILM_CLOSING_MAX = 3;
const CLOSING_TILES = 4;
/** Between two forms the better one wins only when it is clearly larger. */
const FORM_FLOOR = 0.6;
/** A clip up to this length plays whole; a longer one shows an excerpt. */
export const FILM_CLIP_WHOLE = 8;
export const FILM_CLIP_EXCERPT = 6;
/** The last frame stands while the clip ends softly. */
export const FILM_CLIP_TAIL_MS = 600;
/** The longest film; the server's selection estimates with the same numbers. */
export const FILM_LIMIT_MS = { MONTH: 90_000, YEAR: 240_000 } as const;
/** A film over its limit shortens its clips first, then the dwell on pictures. */
const CLIP_CAPS = [FILM_CLIP_WHOLE, 7, 6, 5, 4, 3, 2];
const TEMPOS = [1, 0.9, 0.8, 0.7];
/** Pace from the period's density; reading time is never shortened. */
const PACE_FACTOR: Record<string, number> = {
  calm: 1.15,
  even: 1,
  lively: 0.85,
};
/** Photo runs of three and more breathe in a long-short-short-long beat. */
export const FILM_BEAT_RUN = 3;
const BEAT_FACTOR = { long: 1.15, short: 0.8 } as const;
const PICTURE_TYPES = new Set(['photo', 'duo', 'collage']);

/** A camera move takes its time; the server's selection estimates with it. */
export const FILM_MOVE_MS = 4_800;

type Timing = {
  key: string;
  /** Scene time in milliseconds. */
  ms: number;
  transition: string;
  motion: string;
  /** The picture form or text layout; empty where the scene has one form. */
  layout: string;
  /** The camera move over the scene (`FILM_CAMERA`); null where it stands. */
  move: string | null;
  /** How framed pictures arrive. */
  arrival: string | null;
  /** The scene's time when its clip never plays; null without a clip. */
  posterMs: number | null;
  climax: boolean;
  /** Position in a photo run's beat; null outside a run. */
  beat: 'long' | 'short' | null;
  /**
   * The progress chapter of a year film ('intro', 'm1' … 'm12', 'finale');
   * null in a monthly film, whose progress shows every scene.
   */
  chapter: string | null;
};

export type FilmCover = {
  month: number;
  media: FilmMedia;
  source: RecapSourceView;
};

export type FilmScene = Timing &
  (
    | {
        type: 'cover';
        title: string | null;
        media: FilmMedia[];
        source: RecapSourceView | null;
      }
    | { type: 'place'; places: string[] }
    | { type: 'fact'; days: number }
    | {
        type: 'photo';
        source: RecapSourceView;
        media: FilmMedia;
        /** A heart moment's own words as the caption (PO 2026-11-17). */
        words: string | null;
        answers: RecapAnswerView[];
      }
    | {
        type: 'duo';
        source: RecapSourceView;
        media: FilmMedia[];
        answers: RecapAnswerView[];
      }
    | {
        type: 'collage';
        source: RecapSourceView;
        media: FilmMedia[];
        answers: RecapAnswerView[];
      }
    | { type: 'words'; source: RecapSourceView; words: string }
    | { type: 'title'; source: RecapSourceView }
    | { type: 'answers'; source: RecapSourceView; answers: RecapAnswerView[] }
    | { type: 'tags'; tags: RecapTagView[] }
    | { type: 'month'; month: number }
    | { type: 'firsts'; sources: RecapSourceView[] }
    | { type: 'covers'; covers: FilmCover[] }
    | {
        type: 'closing';
        media: FilmMedia[];
        days: number;
        /** Small tiles of pictures the film already showed large. */
        repeats: boolean;
        /** The frozen ending: 'fade' lets the last picture go. */
        finish: string;
      }
  );

type Draft = FilmScene extends infer S
  ? S extends FilmScene
    ? Omit<S, keyof Timing> & {
        key: string;
        climax?: boolean;
        chapter?: string | null;
      }
    : never
  : never;

/** Films follow each other by period, so neighbours never share a selection. */
function periodOf({
  kind,
  year,
  month,
}: Pick<RecapView, 'kind' | 'year' | 'month'>): number {
  return year * 13 + (kind === 'YEAR' ? 12 : (month ?? 1) - 1);
}

/**
 * The film's handwriting: its two to four picture forms. The server freezes
 * them with the look; an edition frozen before takes them from its period.
 */
export function filmHand(
  value: Pick<RecapView, 'kind' | 'year' | 'month'>,
  frozen: readonly string[] = [],
): readonly FilmForm[] {
  const known = frozen.filter((name): name is FilmForm => name in FILM_FORMS);
  return known.length >= 2 && known.includes('edge')
    ? known
    : FILM_HANDS[periodOf(value) % FILM_HANDS.length];
}

const MOVES = Object.keys(FILM_CAMERA);
/** What a film draws from each part of the staging catalogue. */
const STAGING: Record<string, { pool: readonly string[]; count: number }> = {
  travel: {
    pool: MOVES.filter((name) => cameraFamily(name) === 'travel'),
    count: 1,
  },
  reveal: {
    pool: MOVES.filter((name) => name.startsWith('reveal-')),
    count: 3,
  },
  approach: {
    pool: MOVES.filter((name) => name.startsWith('approach-')),
    count: 2,
  },
  tour: { pool: MOVES.filter((name) => name.startsWith('tour-')), count: 2 },
  arrival: { pool: FILM_ARRIVALS, count: 3 },
  calm: { pool: FILM_CALM, count: 1 },
  special: { pool: FILM_SPECIAL, count: 1 },
};
const YEAR_STAGING = 2;

/**
 * The film's share of the staging catalogue: what the server drew and froze,
 * limited to names this reader knows. An edition frozen before takes the next
 * share for its period, so neighbouring films differ as well.
 */
export function filmStaging(
  value: Pick<RecapView, 'kind' | 'year' | 'month'>,
  layouts: Record<string, string[]>,
): Record<string, string[]> {
  const camera = ['travel', 'reveal', 'approach', 'tour'];
  const drawn = camera.some((key) =>
    (layouts[key] ?? []).some((name) => STAGING[key].pool.includes(name)),
  );
  return Object.fromEntries(
    Object.entries(STAGING).map(([key, { pool, count }]) => {
      const frozen = (layouts[key] ?? []).filter((name) => pool.includes(name));
      if (frozen.length) return [key, frozen];
      // The server draws the camera as a whole: what it left out stays out.
      if (camera.includes(key) && drawn) return [key, []];
      const take =
        value.kind === 'YEAR' && count > 1 ? count * YEAR_STAGING : count;
      const start = periodOf(value) * count;
      return [
        key,
        Array.from(
          { length: Math.min(take, pool.length) },
          (_, index) => pool[(start + index) % pool.length],
        ),
      ];
    }),
  );
}

/** Titles the app writes when a memory is saved without one; not the couple's words. */
export function isFallbackTitle(title: string | null | undefined): boolean {
  const value = (title ?? '').trim();
  return !value || /^(Erinnerung vom|Memory from) .*\d/u.test(value);
}

/** Whole sentences first, else a word boundary; the couple's words are never reworded. */
export function filmExcerpt(text: string, limit = FILM_WORDS_LIMIT): string {
  const value = text.trim().split(/\s+/u).filter(Boolean).join(' ');
  if (value.length <= limit) return value;
  let kept = '';
  for (const sentence of value.split(/(?<=[.!?…])\s+/u)) {
    const next = `${kept} ${sentence}`.trim();
    if (next.length > limit) break;
    kept = next;
  }
  if (kept.length >= 40) return `${kept} …`;
  const head = value.slice(0, limit);
  const boundary = head.lastIndexOf(' ');
  return `${boundary > limit / 2 ? head.slice(0, boundary) : head} …`;
}

export function filmSerif(mood: string): boolean {
  return SERIF_MOODS.has(mood);
}

/** Reading time on a moving stage, at the pace the Product Owner approved in the prototype. */
export const FILM_MS_PER_CHAR = 11;
function readingMs(chars: number): number {
  return Math.max(4_500, 2_800 + chars * FILM_MS_PER_CHAR);
}

function sourceMedia(source: RecapSourceView): FilmMedia[] {
  if (!source.available) return [];
  if (source.media?.length) return source.media;
  // Curated or older selections may lack curated media; a non-sensitive
  // preview still carries the moment.
  return source.previewAttachmentId && !source.previewIsSensitive
    ? [
        {
          attachmentId: source.previewAttachmentId,
          parentId: source.id,
          kind: 'IMAGE',
        },
      ]
    : [];
}

/**
 * The pictures each moment may show: at most one video, and a picture that
 * belongs to several moments only once, in the highlight first and else where
 * the film reaches it first.
 */
function ownPictures(
  sources: RecapSourceView[],
  highlight: RecapSourceView | null,
): (source: RecapSourceView) => FilmMedia[] {
  const taken = new Set<string>();
  const own = new Map<string, FilmMedia[]>();
  const silent = (source: RecapSourceView) =>
    source.kind === 'MILESTONE' || source.kind === 'CHAPTER';
  const ordered = [
    ...(highlight ? [highlight] : []),
    ...sources.filter((source) => source !== highlight && !silent(source)),
    ...sources.filter((source) => source !== highlight && silent(source)),
  ];
  for (const source of ordered) {
    let video = false;
    const pictures: FilmMedia[] = [];
    for (const item of sourceMedia(source)) {
      if (taken.has(item.attachmentId)) continue;
      if (item.kind === 'VIDEO') {
        if (video) continue;
        video = true;
      }
      taken.add(item.attachmentId);
      pictures.push(item);
    }
    own.set(source.key, pictures);
  }
  return (source) => own.get(source.key) ?? [];
}
type OwnPictures = ReturnType<typeof ownPictures>;

function sourceWords(source: RecapSourceView): string {
  if (source.kind !== 'HEART_MOMENT') return '';
  return filmExcerpt(source.excerpt ?? source.title ?? '');
}

/** A source's own title, or null for an automatic fallback title. */
export function filmSourceTitle(source: RecapSourceView): string | null {
  if (!source.available || source.kind === 'HEART_MOMENT') return null;
  return isFallbackTitle(source.title) ? null : (source.title ?? null);
}

function lead(source: RecapSourceView, own: OwnPictures): Draft {
  const key = source.key;
  if (!source.available) return { type: 'title', key, source };
  const media = own(source);
  const images = media.filter((item) => item.kind === 'IMAGE');
  if (source.kind === 'MILESTONE' || source.kind === 'CHAPTER')
    return { type: 'title', key, source };
  if (source.kind === 'HEART_MOMENT') {
    const words = sourceWords(source);
    const picture = images[0] ?? media[0];
    return picture
      ? {
          type: 'photo',
          key,
          source,
          media: picture,
          words: words || null,
          answers: [],
        }
      : { type: 'words', key, source, words };
  }
  if (media.length >= 3)
    return {
      type: 'collage',
      key,
      source,
      media: media.slice(0, 3),
      answers: [],
    };
  if (media.length >= 2)
    return { type: 'duo', key, source, media: media.slice(0, 2), answers: [] };
  if (media.length === 1)
    return {
      type: 'photo',
      key,
      source,
      media: media[0],
      words: null,
      answers: [],
    };
  return { type: 'title', key, source };
}

function withAnswers(source: RecapSourceView, own: OwnPictures): Draft[] {
  const first = lead(source, own);
  const answers = source.available ? (source.answers ?? []) : [];
  if (!answers.length) return [first];
  if (first.type === 'title')
    return [{ type: 'answers', key: source.key, source, answers }];
  const chars = answers.reduce((sum, answer) => sum + answer.text.length, 0);
  if (
    chars <= FILM_INLINE_ANSWER_CHARS &&
    (first.type === 'photo' || first.type === 'duo' || first.type === 'collage')
  )
    return [{ ...first, answers }];
  return [
    first,
    { type: 'answers', key: `${source.key}:answers`, source, answers },
  ];
}

/** Never the same scene type twice in a row: vary the picture form instead. */
function vary(body: Draft[], own: OwnPictures): Draft[] {
  for (let index = 1; index < body.length; index += 1) {
    const previous = body[index - 1];
    const current = body[index];
    if (previous.type !== current.type) continue;
    const target = current.climax ? previous : current;
    const position = target === current ? index : index - 1;
    if (target.type === 'collage') {
      body[position] = {
        type: 'duo',
        key: target.key,
        source: target.source,
        media: target.media.slice(0, 2),
        answers: target.answers,
        climax: target.climax,
      };
    } else if (target.type === 'duo') {
      body[position] = {
        type: 'photo',
        key: target.key,
        source: target.source,
        media: target.media[0],
        words: null,
        answers: target.answers,
        climax: target.climax,
      };
    } else if (target.type === 'photo') {
      const images = own(target.source).filter(
        (item) => item.kind === 'IMAGE' || item === target.media,
      );
      if (images.length >= 2 && !target.words)
        body[position] = {
          type: 'duo',
          key: target.key,
          source: target.source,
          media: images.slice(0, 2),
          answers: target.answers,
          climax: target.climax,
        };
    }
  }
  return body;
}

function answerChars(draft: Draft): number {
  return 'answers' in draft
    ? draft.answers.reduce((sum, answer) => sum + answer.text.length, 0)
    : 0;
}

/**
 * What a clip plays: up to eight seconds whole, else an excerpt that starts
 * where the edition froze it. An older server names no length; the frozen
 * excerpt plays then.
 */
export function filmClip(
  media: FilmMedia,
  cap = FILM_CLIP_WHOLE,
): { start: number; seconds: number } {
  const frozen = media.clipStartSeconds ?? 0;
  const length = media.durationSeconds;
  if (!length || length <= 0)
    return { start: frozen, seconds: Math.min(media.clipSeconds ?? 5, cap) };
  if (length <= Math.min(FILM_CLIP_WHOLE, cap))
    return { start: 0, seconds: length };
  const seconds =
    length <= FILM_CLIP_WHOLE ? cap : Math.min(FILM_CLIP_EXCERPT, cap);
  return {
    start: Math.max(0, Math.min(frozen, length - seconds)),
    seconds,
  };
}

/** The scene's only clip with the part it plays, or null. */
function draftClip(draft: { type: string; media?: unknown }): FilmMedia | null {
  if (!PICTURE_TYPES.has(draft.type)) return null;
  const media = [draft.media].flat() as FilmMedia[];
  return media.find((item) => item.kind === 'VIDEO') ?? null;
}

export function filmSceneClip(scene: FilmScene): FilmMedia | null {
  return draftClip(scene as { type: string; media?: unknown });
}

/** Sets the part every clip of a scene plays. */
function cutClips(draft: Draft, cap: number): Draft {
  const set = (item: FilmMedia): FilmMedia => {
    if (item.kind !== 'VIDEO') return item;
    const { start, seconds } = filmClip(item, cap);
    return { ...item, clipStartSeconds: start, clipSeconds: seconds };
  };
  switch (draft.type) {
    case 'photo':
      return { ...draft, media: set(draft.media) };
    case 'duo':
    case 'collage':
      return { ...draft, media: draft.media.map(set) };
    default:
      return draft;
  }
}

/** A scene's time without its clip. */
function stillMs(
  draft: Draft,
  pace: number,
  beat: 'long' | 'short' | null,
): number {
  const rhythm = pace * (beat ? BEAT_FACTOR[beat] : 1);
  const extra = draft.climax ? CLIMAX_EXTRA_MS : 0;
  const answers = answerChars(draft) * FILM_MS_PER_CHAR;
  switch (draft.type) {
    case 'words':
      return readingMs(draft.words.length) + extra;
    case 'answers':
      return readingMs(answerChars(draft)) + extra;
    case 'photo':
      return (
        (draft.words
          ? readingMs(draft.words.length)
          : FIXED_MS.photo * rhythm) +
        answers +
        extra
      );
    case 'duo':
    case 'collage':
      return FIXED_MS[draft.type] * rhythm + answers + extra;
    case 'firsts':
      return FIRSTS_BASE_MS + draft.sources.length * FIRSTS_ITEM_MS + extra;
    default:
      return FIXED_MS[draft.type] + extra;
  }
}

function clipMs(draft: Draft): number {
  const clip = draftClip(draft as { type: string; media?: unknown });
  return clip ? (clip.clipSeconds ?? 0) * 1_000 + FILM_CLIP_TAIL_MS : 0;
}

const LAYOUT_TYPES: Partial<Record<Draft['type'], string>> = {
  words: 'words',
  title: 'title',
  answers: 'answers',
  place: 'place',
  fact: 'fact',
  month: 'month',
  firsts: 'firsts',
  covers: 'covers',
};

/** The pictures of a scene that shape its layout and camera motion. */
function draftMedia(draft: Draft): FilmMedia[] {
  switch (draft.type) {
    case 'photo':
      return [draft.media];
    case 'duo':
    case 'collage':
      return draft.media;
    default:
      return [];
  }
}

/** The film's layout order for a scene type, limited to forms this reader knows. */
function layoutOrder(film: RecapFilmView, type: string): readonly string[] {
  const known = FILM_LAYOUTS[type] ?? [];
  const order = (film.layouts[type] ?? []).filter((name) =>
    known.includes(name),
  );
  return order.length ? order : known;
}

/** The month (1-12) a source starts in, read in UTC like every period date. */
function sourceMonth(source: RecapSourceView): number | null {
  return source.occurredOn ? source.occurredOn.getUTCMonth() + 1 : null;
}

/** Moments with their answers, varied so no scene type repeats in a row. */
function momentDrafts(
  sources: RecapSourceView[],
  highlightKey: string | null,
  own: OwnPictures,
): Draft[] {
  return vary(
    sources.flatMap((source) =>
      withAnswers(source, own).map((draft) =>
        draft.key === highlightKey ? { ...draft, climax: true } : draft,
      ),
    ),
    own,
  );
}

function withChapter(drafts: Draft[], chapter: string): Draft[] {
  return drafts.map((draft) => ({ ...draft, chapter }));
}

/**
 * A year film: month chapters in calendar order, then the finale. The year
 * highlight leaves its month chapter and closes the film as the climax; the
 * milestones leave theirs and play together as the firsts (PO 2026-11-17).
 */
function yearBody(
  sources: RecapSourceView[],
  film: RecapFilmView,
  highlight: RecapSourceView | null,
  own: OwnPictures,
): { chapters: Draft[]; finale: Draft[] } {
  const firsts = sources.filter(
    (source) => source.available && source.kind === 'MILESTONE',
  );
  const byMonth = new Map<number, RecapSourceView[]>();
  for (const source of sources) {
    const month = sourceMonth(source);
    if (
      !source.available ||
      month === null ||
      source === highlight ||
      source.kind === 'MILESTONE'
    )
      continue;
    byMonth.set(month, [...(byMonth.get(month) ?? []), source]);
  }
  const chapters = [...byMonth.entries()]
    .sort(([left], [right]) => left - right)
    .flatMap(([month, items]) =>
      withChapter(
        [
          { type: 'month', key: `month:${month}`, month },
          ...momentDrafts(items, null, own),
        ],
        `m${month}`,
      ),
    );
  const firstsDrafts: Draft[] =
    firsts.length >= FILM_MIN_FIRSTS
      ? [{ type: 'firsts', key: 'firsts', sources: firsts }]
      : firsts.flatMap((source) => withAnswers(source, own));
  const covers = (film.monthHighlights ?? []).flatMap(({ month, key }) => {
    const top = sources.find((source) => source.key === key);
    const candidates = [
      ...(top ? [top] : []),
      ...sources.filter(
        (source) => source !== top && sourceMonth(source) === month,
      ),
    ];
    for (const source of candidates) {
      const media = sourceMedia(source).find((item) => item.kind === 'IMAGE');
      if (media) return [{ month, media, source }];
    }
    return [];
  });
  return {
    chapters,
    finale: [
      ...firstsDrafts,
      ...(film.tags.length >= FILM_MIN_TAGS
        ? [{ type: 'tags' as const, key: 'tags', tags: film.tags }]
        : []),
      ...(highlight ? momentDrafts([highlight], highlight.key, own) : []),
      ...(covers.length >= FILM_MIN_COVERS
        ? [{ type: 'covers' as const, key: 'covers', covers }]
        : []),
    ],
  };
}

type Allotted = {
  drafts: Draft[];
  cover: FilmMedia[];
  closing: FilmMedia[];
  repeats: boolean;
};

const isStill = (item: FilmMedia) => item.kind === 'IMAGE';

/** The pictures the moments show large. */
function shownPictures(drafts: Draft[]): Set<string> {
  return new Set(
    drafts.flatMap((draft) =>
      PICTURE_TYPES.has(draft.type)
        ? draftMedia(draft).map(({ attachmentId }) => attachmentId)
        : [],
    ),
  );
}

/** A group with one still picture fewer, which then stands somewhere else. */
function withoutLast(draft: Draft): Draft | null {
  if (draft.type !== 'duo' && draft.type !== 'collage') return null;
  const at = draft.media.lastIndexOf(
    draft.media.filter(isStill).at(-1) as FilmMedia,
  );
  if (at < 1) return null;
  const media = draft.media.filter((_, index) => index !== at);
  if (draft.type === 'collage') return { ...draft, type: 'duo', media };
  return { ...draft, type: 'photo', media: media[0], words: null };
}

/**
 * Every picture is large at most once: the cover and the closing take pictures
 * no moment shows. Where a film has too few of them, groups of three give their
 * last one, then one pair gives its second to the cover. A small film repeats
 * on the cover, and its closing recalls the film in small tiles.
 */
function allot(
  moments: Draft[],
  sources: RecapSourceView[],
  highlight: RecapSourceView | null,
  own: OwnPictures,
  coverCount: number,
  closingCount: number,
): Allotted {
  const drafts = [...moments];
  const spare = () => {
    const shown = shownPictures(drafts);
    return [
      ...(highlight ? [highlight] : []),
      ...sources.filter((source) => source !== highlight),
    ]
      .flatMap(own)
      .filter((item) => isStill(item) && !shown.has(item.attachmentId));
  };
  const wanted = Math.min(1, coverCount) + closingCount;
  const order = drafts
    .map((_, index) => index)
    .sort(
      (a, b) => Number(drafts[b].climax) - Number(drafts[a].climax) || a - b,
    );
  for (const index of order) {
    if (spare().length >= wanted) break;
    const lean =
      drafts[index].type === 'collage' ? withoutLast(drafts[index]) : null;
    if (
      lean &&
      drafts[index - 1]?.type !== lean.type &&
      drafts[index + 1]?.type !== lean.type
    )
      drafts[index] = lean;
  }
  if (coverCount && !spare().length) {
    const index = drafts.findIndex(
      (draft) =>
        (draft.type === 'duo' || draft.type === 'collage') && !draft.climax,
    );
    const lean = index >= 0 ? withoutLast(drafts[index]) : null;
    if (lean) drafts[index] = lean;
  }
  const free = spare();
  const cover = free.splice(
    0,
    Math.min(coverCount, Math.max(1, free.length - closingCount)),
  );
  const closing = free.slice(0, closingCount);
  const again = [
    ...(highlight ? drafts.filter((draft) => draft.climax) : []),
    ...drafts.filter((draft) => !draft.climax),
  ]
    .filter((draft) => PICTURE_TYPES.has(draft.type))
    .flatMap((draft) => draftMedia(draft).filter(isStill).slice(0, 1));
  if (coverCount && !cover.length) cover.push(...again.slice(0, 1));
  const repeats = !closing.length;
  return {
    drafts,
    cover,
    closing: repeats ? again.slice(0, CLOSING_TILES) : closing,
    repeats,
  };
}

/** The film's scenes, or null when the edition has no film (legacy reader). */
export function recapFilmScenes(value: RecapView): FilmScene[] | null {
  const film: RecapFilmView | null | undefined = value.film;
  if (!film || (value.kind !== 'MONTH' && value.kind !== 'YEAR')) return null;
  const sources = value.sources;
  const highlight =
    sources.find((source) => source.key === film.highlightKey) ?? null;
  const own = ownPictures(sources, highlight);
  const yearly =
    value.kind === 'YEAR' ? yearBody(sources, film, highlight, own) : null;
  const coverTitle = highlight
    ? (filmSourceTitle(highlight) ??
      (sourceWords(highlight) ? filmExcerpt(sourceWords(highlight), 60) : null))
    : null;
  const days =
    value.facts?.activeDays ??
    new Set(
      sources
        .map((source) => source.occurredOn?.toISOString().slice(0, 10))
        .filter(Boolean),
    ).size;
  const places = [
    ...new Set(
      sources
        .filter((source) => source.available && source.placeName)
        .map((source) => source.placeName as string),
    ),
  ].slice(0, 3);
  // The closing form is frozen in the look; a fade lets its one picture go.
  const finish = film.layouts.closing?.[0] ?? 'tiles';
  const body: Draft[] = yearly
    ? [...yearly.chapters, ...withChapter(yearly.finale, 'finale')]
    : momentDrafts(sources, film.highlightKey ?? null, own);
  const { drafts, cover, closing, repeats } = allot(
    body,
    sources,
    highlight,
    own,
    COVER_COUNT[film.cover] ?? COVER_MAX,
    finish === 'fade' ? 1 : FILM_CLOSING_MAX,
  );
  const opener: Draft[] =
    sources.length < MIN_OPENER_SOURCES
      ? []
      : places.length >= 2
        ? [{ type: 'place', key: 'place', places }]
        : days > 0
          ? [{ type: 'fact', key: 'fact', days }]
          : [];
  const intro: Draft[] = [
    {
      type: 'cover',
      key: 'cover',
      title: coverTitle,
      media: cover,
      source: highlight,
    },
    ...opener,
  ];
  const end: Draft = {
    type: 'closing',
    key: 'reflections',
    media: closing,
    days,
    repeats,
    finish: repeats ? 'tiles' : finish,
  };
  const all: Draft[] = yearly
    ? [
        ...withChapter(intro, 'intro'),
        ...drafts,
        ...withChapter([end], 'finale'),
      ]
    : [
        ...intro,
        ...drafts,
        ...(film.tags.length >= FILM_MIN_TAGS
          ? [{ type: 'tags' as const, key: 'tags', tags: film.tags }]
          : []),
        end,
      ];
  const staged = stage(
    all,
    film,
    filmHand(value, film.layouts.form),
    filmStaging(value, film.layouts),
  );
  return paced(staged, film, FILM_LIMIT_MS[value.kind]);
}

/** A plain picture scene that may join a beat: no words, answers or highlight. */
function beatable(draft: Draft): boolean {
  if (!PICTURE_TYPES.has(draft.type) || draft.climax) return false;
  if ('words' in draft && draft.words) return false;
  return !('answers' in draft && draft.answers.length);
}

/** Long-short-short-long through every run of three or more plain picture scenes. */
function beats(drafts: Draft[]): ('long' | 'short' | null)[] {
  const result: ('long' | 'short' | null)[] = drafts.map(() => null);
  let start = 0;
  for (let index = 0; index <= drafts.length; index += 1) {
    if (index < drafts.length && beatable(drafts[index])) continue;
    if (index - start >= FILM_BEAT_RUN)
      for (let position = start; position < index; position += 1)
        result[position] = [0, 3].includes((position - start) % 4)
          ? 'long'
          : 'short';
    start = index + 1;
  }
  return result;
}

/** The largest of the film's forms for these pictures, varied along the film. */
function pictureForm(
  media: FilmMedia[],
  hand: readonly FilmForm[],
  used: Map<FilmForm, number>,
  previous: string | undefined,
): FilmForm {
  const ratios = media.map(mediaRatio);
  const sizes = new Map(hand.map((form) => [form, formArea(ratios, form)]));
  const floor = Math.max(...sizes.values()) * FORM_FLOOR;
  const large = hand.filter((form) => (sizes.get(form) ?? 0) >= floor);
  const fresh = large.filter((form) => form !== previous);
  const options = fresh.length ? fresh : large;
  // The full width carries the film's movement, so it comes twice as often.
  const weight = (form: FilmForm) =>
    (used.get(form) ?? 0) / (form === 'edge' ? 2 : 1);
  return options.reduce((best, form) =>
    weight(form) < weight(best) ? form : best,
  );
}

type Staged = {
  draft: Draft;
  layout: string;
  motion: string;
  move: string | null;
  arrival: string | null;
  transition: string;
  beat: 'long' | 'short' | null;
};

/**
 * Forms, transitions and camera motions of every scene, as a pure function of
 * the frozen edition: the same edition always plays the same film for both
 * partners.
 */
function stage(
  drafts: Draft[],
  film: RecapFilmView,
  hand: readonly FilmForm[],
  staging: Record<string, string[]>,
): Staged[] {
  const [calm] = staging.calm;
  const [special] = staging.special;
  const moved = new Map<string, number>();
  /** The least used move that suits, never the one just seen. */
  const cameraFor = (
    ratios: number[],
    allowed: string[],
    endsWhole: boolean,
  ): string | null => {
    const names = allowed
      .flatMap((key) => staging[key])
      .filter(
        (name) =>
          cameraSuits(name, ratios) &&
          (!endsWhole || cameraFamily(name) === 'reveal'),
      );
    const fresh = names.filter((name) => name !== lastMove);
    const options = fresh.length ? fresh : names;
    if (!options.length) return null;
    const name = options.reduce((best, item) =>
      (moved.get(item) ?? 0) < (moved.get(best) ?? 0) ? item : best,
    );
    moved.set(name, (moved.get(name) ?? 0) + 1);
    return name;
  };
  const motionOf = (group: string[]) =>
    film.motions.find((name) => group.includes(name));
  const still = motionOf(NEUTRAL_MOTIONS) ?? 'zoom-in';
  const across = motionOf(HORIZONTAL_MOTIONS) ?? still;
  const along = motionOf(VERTICAL_MOTIONS) ?? still;
  const framed = hand[1];
  const rhythm = beats(drafts);
  const counts: Record<string, number> = {};
  const used = new Map<FilmForm, number>();
  let pictured = 0;
  let lastMove: string | null = null;
  let arrived = 0;
  let previous: string | undefined;
  return drafts.map((draft, index) => {
    const media = draftMedia(draft);
    const layoutType = LAYOUT_TYPES[draft.type];
    let layout = '';
    if (draft.type === 'cover')
      layout = !draft.media.length
        ? 'type'
        : FRAMED_COVERS.has(film.cover)
          ? framed
          : 'edge';
    else if (draft.type === 'closing')
      // Tiles that only recall the film need no paper around them.
      layout = draft.repeats ? 'inset' : framed;
    else if (media.length)
      layout = draft.climax ? 'edge' : pictureForm(media, hand, used, previous);
    else if (layoutType) {
      // Rotate through the look's order without repeating the neighbour's form.
      const order = layoutOrder(film, layoutType);
      const seen = counts[layoutType] ?? 0;
      const step = Math.max(
        0,
        order.findIndex(
          (_, offset) => order[(seen + offset) % order.length] !== previous,
        ),
      );
      layout = order[(seen + step) % order.length];
      counts[layoutType] = seen + step + 1;
    }
    if (media.length) {
      used.set(layout as FilmForm, (used.get(layout as FilmForm) ?? 0) + 1);
      pictured += 1;
    }
    let move: string | null = null;
    let arrival: string | null = null;
    const quiet =
      ('words' in draft && draft.words) ||
      ('answers' in draft && draft.answers.length > 0);
    const shown = draft.type === 'cover' ? draft.media : media;
    if (
      layout === 'edge' &&
      !quiet &&
      shown.length &&
      shown.every((item) => item.kind === 'IMAGE' && item.aspectRatio)
    ) {
      // The cover and the highlight end on their pictures, so they never cross.
      const opens = draft.type === 'cover' || Boolean(draft.climax);
      move = cameraFor(
        shown.map(mediaRatio),
        opens
          ? ['reveal', 'tour']
          : pictured % 2
            ? ['travel', 'reveal', 'approach', 'tour']
            : ['reveal', 'approach', 'travel', 'tour'],
        opens,
      );
      lastMove = move ?? lastMove;
    } else if (shown.length && layout !== 'edge') {
      arrival = staging.arrival[arrived % staging.arrival.length];
      arrived += 1;
    }
    previous = layout;
    const shape = media[0]?.shape;
    const drift =
      shape === 'landscape' ? across : shape === 'portrait' ? along : still;
    return {
      draft,
      layout,
      move,
      arrival,
      motion: pictured % 2 ? still : drift,
      transition: draft.climax ? special : calm,
      beat: rhythm[index],
    };
  });
}

/** Times every scene; a film over its limit shortens clips, then pictures. */
function paced(
  staged: Staged[],
  film: RecapFilmView,
  limit: number,
): FilmScene[] {
  const pace = PACE_FACTOR[film.pace ?? ''] ?? 1;
  const timed = (cap: number, tempo: number) =>
    staged.map(({ draft, beat, ...look }) => {
      const scene = cutClips(draft, cap);
      const still = Math.round(
        Math.max(
          stillMs(scene, pace * tempo, beat),
          look.move ? FILM_MOVE_MS * tempo : 0,
        ),
      );
      const clip = Math.round(
        clipMs(scene) && clipMs(scene) + answerChars(scene) * FILM_MS_PER_CHAR,
      );
      return {
        ...scene,
        ...look,
        climax: Boolean(draft.climax),
        chapter: draft.chapter ?? null,
        beat,
        ms: Math.max(still, clip),
        posterMs: clip ? still : null,
      } as FilmScene;
    });
  let result = timed(FILM_CLIP_WHOLE, 1);
  for (const tempo of TEMPOS)
    for (const cap of CLIP_CAPS) {
      if (result.reduce((total, scene) => total + scene.ms, 0) <= limit)
        return result;
      result = timed(cap, tempo);
    }
  return result;
}

export type FilmChapter = {
  chapter: string;
  /** Index of the chapter's first scene. */
  start: number;
  count: number;
};

/**
 * Progress chapters of a year film in playback order; null for a monthly film,
 * whose progress keeps one bar per scene.
 */
export function filmChapters(scenes: FilmScene[] | null): FilmChapter[] | null {
  if (!scenes?.length || scenes.some((scene) => scene.chapter === null))
    return null;
  const result: FilmChapter[] = [];
  scenes.forEach((scene, index) => {
    const last = result.at(-1);
    if (last && last.chapter === scene.chapter) last.count += 1;
    else
      result.push({
        chapter: scene.chapter as string,
        start: index,
        count: 1,
      });
  });
  return result;
}

/** The source a scene links back to, if any. */
export function filmSceneSource(scene: FilmScene): RecapSourceView | null {
  return 'source' in scene && scene.source ? scene.source : null;
}

/** The first picture a scene waits for before its time starts. */
export function filmSceneLeadMedia(scene: FilmScene): FilmMedia | null {
  switch (scene.type) {
    case 'cover':
    case 'duo':
    case 'collage':
    case 'closing':
      return scene.media[0] ?? null;
    case 'covers':
      return scene.covers[0]?.media ?? null;
    case 'photo':
      return scene.media;
    default:
      return null;
  }
}
