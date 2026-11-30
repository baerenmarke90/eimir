import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { fulfillDefaultProductContext } from './productContext';
import {
  ACCOUNT_ID,
  installMocks,
  SPACE_ID,
  signIn,
} from './storyTimelineFixture';

/**
 * Synthetic recap films of any material: every picture is a drawn picture of
 * exactly the proportions its name states, so a test can measure how much of
 * it the reader really shows.
 */

export type FilmPicture = {
  /** Width divided by height. */
  ratio: number;
  /** A video of 2, 7 or 20 seconds; `tall` is a portrait video of 7 seconds. */
  video?: 2 | 7 | 20 | 'tall';
  /** `false`: an older server that sends no stored proportions. */
  hint?: boolean;
};

export type FilmMoment = {
  kind?: 'MEMORY' | 'HEART_MOMENT' | 'MILESTONE' | 'PLAN';
  day: string;
  title?: string;
  words?: string;
  place?: string;
  pictures?: FilmPicture[];
  answers?: string[];
};

export const PICTURE = {
  panorama: { ratio: 2.4 },
  landscape: { ratio: 1.5 },
  square: { ratio: 1 },
  portrait: { ratio: 0.75 },
  phone: { ratio: 0.5625 },
  screenshot: { ratio: 0.46 },
} satisfies Record<string, FilmPicture>;

const clip = (name: string) =>
  readFileSync(
    fileURLToPath(
      new URL(`../fixtures/recap-clip-${name}.webm`, import.meta.url),
    ),
  );
const CLIPS: Record<string, string> = {
  2: '2s',
  7: '7s',
  20: '20s',
  tall: 'tall-7s',
};

export const FILM_LOOK = {
  mood: 'morning',
  transitions: ['fade', 'slide'],
  accents: ['light', 'match', 'blinds'],
  cover: 'mosaic',
  motions: ['zoom-in', 'drift-left', 'pan-up', 'zoom-out', 'drift-right'],
  pace: 'even',
  layouts: {} as Record<string, string[]>,
  tags: [] as { label: string; count: number }[],
};

function shape(ratio: number): string {
  if (ratio > 1 / 0.87) return 'landscape';
  return ratio < 1 / 1.15 ? 'portrait' : 'square';
}

export function filmEdition(
  moments: FilmMoment[],
  overrides: {
    look?: Record<string, unknown>;
    highlight?: number;
    year?: boolean;
    month?: number;
    id?: string;
  } = {},
) {
  const year = overrides.year === true;
  const month = year ? 0 : (overrides.month ?? 10);
  let count = 0;
  const sources = moments.map((moment, index) => {
    const kind = moment.kind ?? 'MEMORY';
    const id = `moment-${index}`;
    return {
      key: `${kind}:${id}`,
      id,
      kind,
      occurredOn: moment.day,
      version: 1,
      title: moment.title ?? `A day with Lea and Alex ${index + 1}`,
      excerpt: moment.words ?? null,
      previewAttachmentId: null,
      previewIsSensitive: false,
      available: true,
      placeName: moment.place ?? null,
      answers: (moment.answers ?? []).map((text, at) => ({
        text,
        authorId: at ? 'partner' : ACCOUNT_ID,
        authorName: at ? 'Alex' : 'Lea',
      })),
      media: (moment.pictures ?? []).map((picture) => {
        count += 1;
        const name = picture.video
          ? `clip-${picture.video}-${count}`
          : `pic-${picture.ratio}-${count}`;
        const seconds = picture.video === 'tall' ? 7 : (picture.video ?? null);
        return {
          attachmentId: name,
          parentId: id,
          kind: picture.video ? 'VIDEO' : 'IMAGE',
          shape: shape(picture.ratio),
          focusX: 0.6,
          focusY: 0.62,
          ...(picture.hint === false
            ? {}
            : { aspectRatio: picture.ratio, durationSeconds: seconds }),
          ...(seconds
            ? {
                clipStartSeconds: Math.max(
                  0,
                  Math.min(seconds * 0.3, seconds - 5),
                ),
                clipSeconds: Math.min(5, seconds),
              }
            : {}),
        };
      }),
    };
  });
  const starts = String(month || 1).padStart(2, '0');
  return {
    id: overrides.id ?? 'film',
    kind: year ? 'YEAR' : 'MONTH',
    year: 2026,
    month,
    variant: 0,
    version: 1,
    startsOn: `2026-${starts}-01`,
    throughOn: year ? '2026-12-31' : `2026-${starts}-28`,
    isPartial: false,
    status: 'READY',
    theme: 'MOMENTS',
    generatedAt: '2026-11-01T10:00:00Z',
    savedAt: '2026-11-08T10:00:00Z',
    locale: 'de-DE',
    headline: null,
    introduction: null,
    facts: {
      memories: sources.length,
      heartMoments: 0,
      milestones: 0,
      chapters: 0,
      plans: 0,
      activeDays: Math.max(1, sources.length),
      busiestMonth: null,
    },
    film: {
      ...FILM_LOOK,
      highlightKey: sources[overrides.highlight ?? 0]?.key ?? null,
      monthHighlights: year
        ? [
            ...new Map(
              sources
                .filter(({ kind }) => kind !== 'MILESTONE')
                .reverse()
                .map(({ key, occurredOn }) => [
                  Number(occurredOn.slice(5, 7)),
                  key,
                ]),
            ),
          ]
            .map(([at, key]) => ({ month: at, key }))
            .sort((left, right) => Number(left.month) - Number(right.month))
        : [],
      ...overrides.look,
    },
    sources,
    reflections: [],
    ownDraft: null,
  };
}

/** The drawn picture: a grid and a marked centre, readable at every crop. */
function drawn(ratio: number, hue: number): string {
  const width = Math.round(Math.min(1200, 1200 * ratio));
  const height = Math.round(width / ratio);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<rect width="100%" height="100%" fill="hsl(${hue} 45% 62%)"/>`,
    `<path d="M0 0L${width} ${height}M${width} 0L0 ${height}" stroke="white" stroke-width="6"/>`,
    `<rect x="6" y="6" width="${width - 12}" height="${height - 12}" fill="none" stroke="hsl(${hue} 60% 25%)" stroke-width="12"/>`,
    `<circle cx="50%" cy="50%" r="60" fill="hsl(${hue} 60% 25%)"/></svg>`,
  ].join('');
}

export async function openFilm(
  page: Page,
  edition: ReturnType<typeof filmEdition>,
  options: {
    /** Own pictures by attachment, in place of the drawn ones. */
    picture?: (
      attachmentId: string,
    ) => { contentType: string; body: Buffer } | null;
    /** Delays the playback grant of clips. */
    clipDelayMs?: number;
    clips?: 'fail' | 'never';
    /** Own clips in place of the synthetic ones. */
    clip?: (name: string) => Buffer;
  } = {},
) {
  await page.addInitScript(
    ({ account, space }) =>
      localStorage.setItem(`eimir:product-tour:v1:${account}:${space}`, 'seen'),
    { account: ACCOUNT_ID, space: SPACE_ID },
  );
  await installMocks(page);
  let current = edition;
  const base = `/api/v1/spaces/${SPACE_ID}/recaps`;
  await page.route('**/api/v1/**', async (route) => {
    if (await fulfillDefaultProductContext(route)) return;
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === `${base}/${current.id}`)
      return route.fulfill({ json: current });
    if (path.endsWith('/entitlements'))
      return route.fulfill({
        json: {
          spaceId: SPACE_ID,
          tier: 'PREMIUM',
          status: 'ACTIVE',
          effectiveUntil: null,
          isInGracePeriod: false,
          capabilities: ['relationship.passport'],
        },
      });
    const attachment = path.match(/\/attachments\/([^/]+)\//u)?.[1] ?? '';
    const video = attachment.match(/^clip-(2|7|20|tall)-/u)?.[1];
    if (video && path.endsWith('/playback-access')) {
      if (options.clips === 'fail')
        return route.fulfill({
          status: 503,
          json: { title: 'Unavailable', status: 503 },
        });
      if (options.clips === 'never') return;
      if (options.clipDelayMs)
        await new Promise((resolve) =>
          setTimeout(resolve, options.clipDelayMs),
        );
      return route.fulfill({
        json: {
          url: `/api/v1/spaces/${SPACE_ID}/attachments/${attachment}/playback?token=t`,
          expiresAt: '2090-01-01T00:00:00Z',
        },
      });
    }
    if (video && path.endsWith('/playback')) {
      const body = options.clip?.(video) ?? clip(CLIPS[video]);
      const range = request.headers().range?.match(/bytes=(\d+)-(\d*)/u);
      const start = range ? Number(range[1]) : 0;
      const end = range?.[2] ? Number(range[2]) : body.length - 1;
      return route.fulfill({
        status: range ? 206 : 200,
        headers: {
          'content-type': 'video/webm',
          'accept-ranges': 'bytes',
          ...(range
            ? { 'content-range': `bytes ${start}-${end}/${body.length}` }
            : {}),
        },
        body: body.subarray(start, end + 1),
      });
    }
    if (attachment && path.endsWith('/content')) {
      const own = options.picture?.(attachment);
      if (own) return route.fulfill(own);
      const parts = attachment.split('-');
      const ratio = !video
        ? Number(parts[1])
        : video === 'tall'
          ? 0.5625
          : 16 / 9;
      return route.fulfill({
        contentType: 'image/svg+xml',
        body: drawn(ratio, (Number(parts.at(-1)) * 47) % 360),
      });
    }
    return route.fallback();
  });
  await signIn(page);
  return {
    show: (next: ReturnType<typeof filmEdition>) => {
      current = next;
    },
  };
}

export type ShownPicture = {
  layout: string;
  kind: string;
  /** Share of the picture inside its field, 0-1. */
  share: number;
  /** The same share at the strongest point of the camera motion. */
  moving: number;
  /** The move of a picture that fills the card, or null. */
  move: string | null;
  /** Width divided by height of the field. */
  field: number;
  area: number;
};

/** Measures how much of every picture and clip of the current scene is shown. */
export async function shownPictures(page: Page): Promise<ShownPicture[]> {
  return page.evaluate(() => {
    const result = [];
    for (const picture of document.querySelectorAll<HTMLElement>(
      '.recap-film-picture',
    )) {
      const media =
        picture.querySelector<HTMLVideoElement>('video') ??
        picture.querySelector<HTMLImageElement>('img');
      if (!media) continue;
      const natural =
        media instanceof HTMLVideoElement
          ? [media.videoWidth, media.videoHeight]
          : [media.naturalWidth, media.naturalHeight];
      // Transforms and rotations do not change what a field shows; the layout
      // boxes relative to the clipping field do.
      const width = media.offsetWidth;
      const height = media.offsetHeight;
      let left = 0;
      let top = 0;
      let seenLeft = 0;
      let seenTop = 0;
      let seenRight = width;
      let seenBottom = height;
      let node: HTMLElement | null = media;
      while (node && node !== picture.parentElement) {
        if (node !== media && getComputedStyle(node).overflow !== 'visible') {
          seenLeft = Math.max(seenLeft, -left);
          seenTop = Math.max(seenTop, -top);
          seenRight = Math.min(seenRight, node.clientWidth - left);
          seenBottom = Math.min(seenBottom, node.clientHeight - top);
        }
        left += node.offsetLeft;
        top += node.offsetTop;
        node = node.offsetParent as HTMLElement | null;
      }
      if (getComputedStyle(media).objectFit === 'contain') {
        result.push({
          layout: 'tile',
          kind: media.tagName,
          share: 1,
          moving: 1,
          move: null,
          field: natural[0] / natural[1],
          area: width * height,
        });
        continue;
      }
      const scale = Math.max(width / natural[0], height / natural[1]);
      const share =
        (Math.max(0, seenRight - seenLeft) *
          Math.max(0, seenBottom - seenTop)) /
        (natural[0] * natural[1] * scale * scale);
      // The camera moves the stage as a whole. Where a keyframe is larger than
      // the stage or leaves it, that part of the picture is lost.
      let lost = 0;
      const stage = picture.closest('.recap-film-stage');
      const moving = [
        ...media.getAnimations(),
        ...(stage?.getAnimations() ?? []),
      ];
      for (const animation of moving) {
        const effect = animation.effect as KeyframeEffect | null;
        for (const key of effect?.getKeyframes() ?? []) {
          const text = String(key.transform ?? '');
          const scale = Number(/scale\(([\d.]+)\)/u.exec(text)?.[1] ?? 1);
          const shift = Math.max(
            0,
            ...[...text.matchAll(/(-?[\d.]+)%/gu)].map((item) =>
              Math.abs(Number(item[1]) / 100),
            ),
          );
          lost = Math.max(
            lost,
            animation.effect instanceof KeyframeEffect &&
              animation.effect.target === media
              ? scale - 1 + shift
              : (scale - 1) / 2 + shift,
          );
        }
      }
      result.push({
        layout:
          picture.closest('[data-layout]')?.getAttribute('data-layout') ?? '',
        kind: media.tagName,
        share,
        moving: share * (1 - lost) ** 2,
        move: picture.closest('[data-move]')?.getAttribute('data-move') ?? null,
        field: (seenRight - seenLeft) / (seenBottom - seenTop),
        area: (seenRight - seenLeft) * (seenBottom - seenTop),
      });
    }
    return result;
  });
}
