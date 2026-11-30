import { describe, expect, it } from 'vitest';
import { RecapViewFromJSON } from '../api/generated/models/RecapView';
import {
  FILM_LIMIT_MS,
  type FilmMedia,
  type FilmScene,
  filmClip,
  filmHand,
  filmSceneClip,
  filmStaging,
  recapFilmScenes,
} from './recapFilm';
import { FILM_ARRIVALS, FILM_CALM, FILM_SPECIAL } from './recapCamera';
import { FILM_FORMS } from './recapStage';

/** A frozen look of the wide catalogue, as every existing edition stores one. */
const look = {
  mood: 'rose',
  transitions: ['flip', 'blinds'],
  accents: ['split', 'light', 'match'],
  cover: 'mosaic',
  motions: ['drift-left', 'zoom-in', 'pan-up', 'diagonal', 'pan-down'],
  pace: 'even',
  layouts: {
    photo: ['polaroid', 'tilted', 'mat', 'pano', 'bleed'],
    duo: ['overlap', 'side', 'crossfade'],
    collage: ['scatter', 'strip', 'grid'],
    closing: ['tiles', 'stack', 'fade'],
  },
  tags: [],
};
type Picture = Record<string, unknown>;
const still = (id: string, shape = 'landscape'): Picture => ({
  attachmentId: id,
  kind: 'IMAGE',
  shape,
});
const clip = (id: string, seconds: number | null, start = 0): Picture => ({
  attachmentId: id,
  kind: 'VIDEO',
  shape: 'landscape',
  durationSeconds: seconds,
  clipStartSeconds: start,
  clipSeconds: Math.min(5, seconds ?? 5),
});
type Moment = {
  key?: string;
  day?: string;
  pictures?: Picture[];
  more?: object;
};
function film(
  moments: Moment[],
  options: {
    highlight?: number;
    look?: object;
    year?: number;
    month?: number;
    yearly?: boolean;
  } = {},
) {
  const sources = moments.map((moment, index) => {
    const key = moment.key ?? `MEMORY:m${index}`;
    const [kind, id] = key.split(':');
    return {
      key,
      id,
      kind,
      title: `Moment ${index}`,
      excerpt: null,
      available: true,
      occurredOn: moment.day ?? `2026-10-${String(index + 1).padStart(2, '0')}`,
      version: 1,
      previewAttachmentId: null,
      previewIsSensitive: false,
      answers: [],
      placeName: null,
      media: (moment.pictures ?? []).map((item) => ({ parentId: id, ...item })),
      ...moment.more,
    };
  });
  return RecapViewFromJSON({
    id: 'edition',
    kind: options.yearly ? 'YEAR' : 'MONTH',
    year: options.year ?? 2026,
    month: options.yearly ? 0 : (options.month ?? 10),
    variant: 0,
    version: 1,
    startsOn: '2026-10-01',
    throughOn: '2026-10-31',
    isPartial: false,
    status: 'READY',
    theme: 'MOMENTS',
    generatedAt: null,
    savedAt: null,
    locale: 'de-DE',
    headline: null,
    introduction: null,
    facts: null,
    sources,
    film: {
      ...look,
      highlightKey: sources[options.highlight ?? 0]?.key ?? null,
      ...options.look,
    },
    reflections: [],
    ownDraft: null,
  });
}
const scenes = (...input: Parameters<typeof film>): FilmScene[] =>
  recapFilmScenes(film(...input)) ?? [];
const PICTURED = new Set(['cover', 'photo', 'duo', 'collage', 'closing']);
const pictured = (all: FilmScene[]) =>
  all.filter(
    (scene) =>
      scene.type === 'photo' || ('media' in scene && scene.media.length > 0),
  );
/** Every picture a scene shows large, in playback order. */
const large = (all: FilmScene[]) =>
  all.flatMap((scene): string[] => {
    if (scene.type === 'photo') return [scene.media.attachmentId];
    if (scene.type === 'closing' && scene.repeats) return [];
    return scene.type === 'cover' ||
      scene.type === 'duo' ||
      scene.type === 'collage' ||
      scene.type === 'closing'
      ? scene.media.map(({ attachmentId }) => attachmentId)
      : [];
  });
const dense = (count: number, each: number) =>
  Array.from({ length: count }, (_, index) => ({
    pictures: Array.from({ length: each }, (_, at) =>
      still(`p${index}-${at}`, ['landscape', 'portrait', 'square'][at % 3]),
    ),
  }));

describe('one handwriting per film', () => {
  it('uses two to four picture forms of the catalogue and the full-width form among them', () => {
    for (let month = 1; month <= 12; month += 1) {
      const hand = filmHand({ kind: 'MONTH', year: 2026, month });
      expect(hand.length).toBeGreaterThanOrEqual(2);
      expect(hand.length).toBeLessThanOrEqual(4);
      expect(new Set(hand).size).toBe(hand.length);
      expect(hand).toContain('edge');
      for (const form of hand) expect(FILM_FORMS).toHaveProperty(form);
    }
  });

  it('varies from film to film across years, also next to the year film', () => {
    const films = [2024, 2025, 2026, 2027].flatMap((year) => [
      ...Array.from({ length: 12 }, (_, index) => ({
        kind: 'MONTH' as const,
        year,
        month: index + 1,
      })),
      { kind: 'YEAR' as const, year, month: 0 },
    ]);
    const hands = films.map((item) => filmHand(item).join());
    for (let index = 1; index < hands.length; index += 1)
      expect(hands[index]).not.toBe(hands[index - 1]);
    expect(new Set(hands).size).toBeGreaterThanOrEqual(8);
    // The December film and January never meet through the year film.
    for (let index = 12; index + 1 < hands.length; index += 13)
      expect(hands[index + 1]).not.toBe(hands[index - 1]);
  });

  it('stages every picture scene, the cover and the closing in those forms only', () => {
    for (let month = 1; month <= 12; month += 1) {
      const all = scenes(dense(9, 3), { month, highlight: 4 });
      const hand = filmHand({ kind: 'MONTH', year: 2026, month });
      for (const scene of pictured(all)) expect(hand).toContain(scene.layout);
      expect(
        new Set(pictured(all).map(({ layout }) => layout)).size,
      ).toBeGreaterThanOrEqual(2);
    }
  });

  it('plays one calm transition throughout and a special one only for the highlight', () => {
    const all = scenes(dense(8, 2), { highlight: 5 });
    const calm = new Set(
      all.filter(({ climax }) => !climax).map(({ transition }) => transition),
    );
    expect(calm.size).toBe(1);
    expect(FILM_CALM).toContain([...calm][0]);
    const climax = all.find((scene) => scene.climax);
    expect(FILM_SPECIAL).toContain(climax?.transition);
    expect(climax?.layout).toBe('edge');
  });

  it('plays exactly what the server drew and ignores names it does not know', () => {
    const layouts = {
      form: ['edge', 'mat', 'hologram'],
      calm: ['sink'],
      special: ['bloom'],
      reveal: ['reveal-wander', 'warp'],
      approach: ['approach-turn'],
      travel: ['travel-left'],
      tour: ['tour-back'],
      arrival: ['deal', 'beam'],
    };
    const all = scenes(
      Array.from({ length: 8 }, (_, index) => ({
        pictures: [{ ...still(`s${index}`), aspectRatio: 1.5 }],
      })),
      { highlight: 5, look: { layouts } },
    );
    const drawn = Object.values(layouts).flat();
    expect(all[0].transition).toBe('sink');
    expect(all.find(({ climax }) => climax)?.transition).toBe('bloom');
    for (const scene of pictured(all)) {
      if (scene.type !== 'closing')
        expect(['edge', 'mat']).toContain(scene.layout);
      for (const name of [scene.move, scene.arrival])
        if (name) expect(drawn).toContain(name);
      expect(scene.arrival).not.toBe('beam');
    }
    expect(all.some(({ move }) => move)).toBe(true);
  });

  it('lets the cover and the highlight end on their whole pictures', () => {
    const all = scenes(dense(6, 2), {
      highlight: 3,
      look: { layouts: { tour: ['tour-closing-in', 'tour-back'] } },
    }).map((scene) => ({ ...scene }));
    expect(all.find(({ climax }) => climax)?.move ?? 'tour-back').toBe(
      'tour-back',
    );
    const shaped = scenes(
      [
        {
          pictures: [
            { ...still('a'), aspectRatio: 1.5 },
            { ...still('b'), aspectRatio: 1.5 },
          ],
        },
        {},
      ],
      { look: { layouts: { tour: ['tour-closing-in', 'tour-back'] } } },
    );
    expect(shaped.find(({ climax }) => climax)?.move).toBe('tour-back');
  });

  it('gives films frozen before a share of their own, never the neighbour one', () => {
    const period = (year: number, month: number) =>
      filmStaging({ kind: 'MONTH', year, month }, {});
    for (let month = 2; month <= 12; month += 1)
      for (const key of [
        'reveal',
        'travel',
        'approach',
        'tour',
        'calm',
        'special',
        'arrival',
      ]) {
        const now = period(2026, month)[key];
        expect(now.length).toBeGreaterThan(0);
        expect(
          period(2026, month - 1)[key].some((name) => now.includes(name)),
        ).toBe(false);
      }
  });

  it('moves the camera in at most three ways that suit the pictures', () => {
    const all = scenes(dense(10, 1));
    expect(
      new Set(pictured(all).map(({ motion }) => motion)).size,
    ).toBeLessThanOrEqual(3);
  });

  it('never repeats a form on neighbouring picture scenes while another suits', () => {
    const all = scenes(dense(8, 1), { highlight: 7, month: 1 });
    const photos = all.filter(
      ({ type, climax }) => type === 'photo' && !climax,
    );
    for (let index = 1; index < photos.length; index += 1)
      expect(photos[index].layout).not.toBe(photos[index - 1].layout);
  });

  it('is the same film for both partners and after reopening', () => {
    expect(scenes(dense(7, 2))).toEqual(scenes(dense(7, 2)));
  });
});

describe('every picture is large at most once', () => {
  it('gives the cover and the closing pictures no moment shows', () => {
    const all = scenes(
      [
        {
          key: 'HEART_MOMENT:h',
          pictures: [still('h1'), still('h2'), still('h3')],
          more: { excerpt: 'Such a day.' },
        },
        { pictures: [still('a'), still('b'), still('c')] },
        { pictures: [still('d'), still('e'), still('f')] },
        { pictures: [still('g')] },
      ],
      { highlight: 1 },
    );
    const shown = large(all);
    expect(new Set(shown).size).toBe(shown.length);
    const closing = all.at(-1);
    expect(closing?.type === 'closing' && closing.repeats).toBe(false);
    expect(all[0].type === 'cover' && all[0].media.length).toBeGreaterThan(0);
  });

  it('lets groups give one picture to the cover and the closing of a dense film', () => {
    const all = scenes(dense(8, 3), { highlight: 2 });
    const shown = large(all);
    expect(new Set(shown).size).toBe(shown.length);
    const [cover] = all;
    expect(cover.type === 'cover' && cover.media.length).toBeGreaterThan(0);
    // Giving never changes which moments play, nor their order.
    expect(
      all.map(({ key }) => key).filter((key) => key.includes(':')),
    ).toEqual(dense(8, 3).map((_, index) => `MEMORY:m${index}`));
    // The highlight keeps its whole group of pictures but the cover leads with
    // its own third one.
    expect(all.find(({ climax }) => climax)?.type).not.toBe('photo');
  });

  it('shows a picture that belongs to two moments once, in the highlight first', () => {
    const all = scenes(
      [
        { pictures: [still('shared')] },
        { pictures: [still('own'), still('shared')] },
        { pictures: [still('other')] },
      ],
      { highlight: 1 },
    );
    expect(large(all).filter((id) => id === 'shared')).toHaveLength(1);
    expect(all.find(({ key }) => key === 'MEMORY:m0')?.type).toBe('title');
  });

  it('lets a small film repeat on the cover and keeps its closing to small tiles', () => {
    const all = scenes([{ pictures: [still('only')] }, {}]);
    expect(all[0]).toMatchObject({
      type: 'cover',
      media: [{ attachmentId: 'only' }],
    });
    expect(all.at(-1)).toMatchObject({ type: 'closing', repeats: true });
  });

  it('leaves the cover typographic when the look or the material asks for it', () => {
    expect(scenes([{}, {}])[0]).toMatchObject({ layout: 'type', media: [] });
    expect(scenes(dense(6, 3), { look: { cover: 'type' } })[0]).toMatchObject({
      layout: 'type',
    });
  });

  it('holds for a year, where only the month montage shows pictures again', () => {
    const moments = Array.from({ length: 24 }, (_, index) => ({
      key: `MEMORY:y${index}`,
      day: `2026-${String((index % 12) + 1).padStart(2, '0')}-${index < 12 ? '04' : '19'}`,
      pictures: [still(`y${index}-a`), still(`y${index}-b`)],
    }));
    const all = scenes(moments, {
      yearly: true,
      highlight: 6,
      look: {
        monthHighlights: Array.from({ length: 12 }, (_, index) => ({
          month: index + 1,
          key: `MEMORY:y${index}`,
        })),
      },
    });
    expect(all.some(({ type }) => type === 'covers')).toBe(true);
    const shown = large(all);
    expect(new Set(shown).size).toBe(shown.length);
  });
});

describe('videos play in their own time', () => {
  const media = (item: Picture) =>
    ({ parentId: 'm0', ...item }) as unknown as FilmMedia;

  it('shows a clip up to eight seconds whole and a longer one as an excerpt', () => {
    expect(filmClip(media(clip('two', 2)))).toEqual({ start: 0, seconds: 2 });
    expect(filmClip(media(clip('seven', 7, 2)))).toEqual({
      start: 0,
      seconds: 7,
    });
    expect(filmClip(media(clip('eight', 8, 2.4)))).toEqual({
      start: 0,
      seconds: 8,
    });
    expect(filmClip(media(clip('long', 20, 6)))).toEqual({
      start: 6,
      seconds: 6,
    });
    // An excerpt never runs past the end of its video.
    expect(filmClip(media(clip('end', 9, 5)))).toEqual({
      start: 3,
      seconds: 6,
    });
    // An older server sends no length: the frozen excerpt plays as before.
    expect(filmClip(media(clip('old', null, 17)))).toEqual({
      start: 17,
      seconds: 5,
    });
  });

  it('gives a scene the clip time and the poster its own, shorter time', () => {
    const all = scenes([{}, { pictures: [clip('v', 7)] }]);
    const scene = all.find(({ key }) => key === 'MEMORY:m1');
    expect(scene?.ms).toBe(7_600);
    expect(scene?.posterMs).toBeLessThan(5_000);
    expect(scene && filmSceneClip(scene)).toMatchObject({
      attachmentId: 'v',
      clipStartSeconds: 0,
      clipSeconds: 7,
    });
    expect(filmSceneClip(all[0])).toBe(null);
    expect(all[0].posterMs).toBe(null);
  });

  it('plays at most one video per scene', () => {
    const all = scenes([
      {},
      { pictures: [clip('v1', 4), clip('v2', 6), still('s1'), still('s2')] },
    ]);
    const scene = all.find(({ key }) => key === 'MEMORY:m1');
    // The cover takes one of its stills; the second video never plays.
    expect(
      scene &&
        'media' in scene &&
        [scene.media].flat().map(({ attachmentId }) => attachmentId),
    ).toEqual(['v1', 's1']);
  });

  it('keeps a month within ninety seconds and a year within four minutes', () => {
    const videos = Array.from({ length: 12 }, (_, index) => ({
      pictures: [clip(`v${index}`, index % 2 ? 20 : 8, 3)],
      more: {
        answers: [
          { text: 'A short answer.', authorId: 'a', authorName: 'Lea' },
        ],
      },
    }));
    const total = (all: FilmScene[]) =>
      all.reduce((time, scene) => time + scene.ms, 0);
    const month = scenes(videos, { look: { pace: 'calm' } });
    expect(total(month)).toBeLessThanOrEqual(FILM_LIMIT_MS.MONTH);
    const year = scenes(
      Array.from({ length: 36 }, (_, index) => ({
        day: `2026-${String((index % 12) + 1).padStart(2, '0')}-${String(index + 1).padStart(2, '0')}`,
        pictures: [clip(`y${index}`, 8)],
      })).filter(({ day }) => Number(day.slice(8)) <= 28),
      { yearly: true },
    );
    expect(total(year)).toBeLessThanOrEqual(FILM_LIMIT_MS.YEAR);
    // A shortened film still gives every clip a moment of its own.
    for (const scene of month) {
      const item = filmSceneClip(scene);
      if (item) expect(item.clipSeconds).toBeGreaterThanOrEqual(2);
    }
    expect(month.filter(({ type }) => PICTURED.has(type)).length).toBe(14);
  });
});

describe('pictures that fill the card and move', () => {
  const wide = (id: string, ratio = 1.5): Picture => ({
    ...still(id, ratio > 1.2 ? 'landscape' : 'portrait'),
    aspectRatio: ratio,
  });
  const moves = (all: FilmScene[]) =>
    all
      .filter(({ type, layout }) => type === 'photo' && layout === 'edge')
      .map(({ move }) => move);

  it('moves over every full-width photo, never twice in a row the same way', () => {
    const all = scenes(
      Array.from({ length: 9 }, (_, index) => ({
        pictures: [wide(`w${index}`)],
      })),
      { highlight: 8 },
    );
    const found = moves(all);
    expect(found.length).toBeGreaterThan(3);
    expect(found).not.toContain(null);
    for (let index = 1; index < found.length; index += 1)
      expect(found[index]).not.toBe(found[index - 1]);
    expect(new Set(found).size).toBeGreaterThan(2);
    // Framed pictures arrive instead.
    for (const scene of all)
      if (scene.type === 'photo' && scene.layout !== 'edge') {
        expect(scene.move).toBe(null);
        expect(FILM_ARRIVALS).toContain(scene.arrival);
      }
    // The highlight ends on its picture.
    expect(all.find(({ climax }) => climax)?.move).toMatch(/^reveal-/u);
  });

  it('never travels across a portrait or a panorama', () => {
    const all = scenes(
      [0.75, 0.5625, 2.4, 1, 0.46, 2.1].map((ratio, index) => ({
        pictures: [wide(`p${index}`, ratio)],
      })),
      { highlight: 5, month: 3 },
    );
    expect(moves(all).length).toBeGreaterThan(0);
    for (const move of moves(all)) expect(move).not.toMatch(/^travel-/u);
  });

  it('keeps videos, words, answers and unknown proportions still', () => {
    const answers = [{ text: 'Yes.', authorId: 'a', authorName: 'Lea' }];
    const all = scenes([
      { pictures: [clip('v', 7)] },
      { pictures: [wide('a')], more: { answers } },
      {
        key: 'HEART_MOMENT:h',
        pictures: [wide('h')],
        more: { excerpt: 'Such a day.' },
      },
      { pictures: [still('u')] },
    ]);
    for (const scene of all)
      if (scene.type === 'photo') expect(scene.move).toBe(null);
  });

  it('gives a moving picture time to be seen and pulls a single cover back', () => {
    const all = scenes([{ pictures: [wide('a')] }, {}], { highlight: 1 });
    expect(all[0].move).toMatch(/^reveal-/u);
    for (const scene of all)
      if (scene.move) expect(scene.ms).toBeGreaterThanOrEqual(4_800);
  });
});
