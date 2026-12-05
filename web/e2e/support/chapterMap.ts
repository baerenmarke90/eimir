import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import {
  ACCOUNT_ID,
  CAPABILITIES,
  getTimelineItems,
  installMocks,
  ME,
  SPACE_ID,
  TINY_PNG,
} from './storyTimelineFixture';

/** Invented stations: name, title, coordinates, days, photo and kind. */
export interface ChapterStop {
  place: string;
  title: string;
  at: [latitude: number, longitude: number];
  day: string;
  until?: string;
  photo?: string;
  kind?: 'MEMORY' | 'HEART_MOMENT' | 'MILESTONE';
}

export interface ChapterSeed {
  id: string;
  title: string;
  description: string;
  startOn: string;
  endOn: string;
  stops: ChapterStop[];
}

export const PIER = '54.005:8.005';
export const LIGHTHOUSE = '54.09:8.09';

export const JOURNEY: ChapterSeed = {
  id: 'chapter-sea',
  title: 'Our summer by the sea',
  description: 'Nine days, two bicycles and far too much ice cream.',
  startOn: '2026-07-11',
  endOn: '2026-07-19',
  stops: [
    {
      place: 'Ferry pier',
      title: 'Here we go',
      at: [54.005, 8.005],
      day: '2026-07-11',
      photo: 'lake-sunrise.jpg',
    },
    {
      place: 'Dune house',
      title: 'The house behind the dunes',
      at: [54.055, 8.02],
      day: '2026-07-11',
      until: '2026-07-15',
      photo: 'cabin-lake.jpg',
    },
    {
      place: 'Promenade',
      title: 'Alex and the gull',
      at: [54.075, 8.05],
      day: '2026-07-13',
      photo: 'picnic-basket.jpg',
    },
    {
      place: 'North point',
      title: 'Lighthouse in the wind',
      at: [54.09, 8.09],
      day: '2026-07-15',
      photo: 'sunset-field.jpg',
    },
    {
      place: 'North point',
      title: 'Up all the steps',
      at: [54.09, 8.09],
      day: '2026-07-15',
    },
    {
      place: 'Harbour',
      title: 'Thanks for this evening',
      at: [54.06, 8.12],
      day: '2026-07-17',
      kind: 'HEART_MOMENT',
    },
    {
      place: 'Old pier',
      title: 'Sunset on the pier',
      at: [54.02, 8.09],
      day: '2026-07-19',
      photo: 'forest-path.jpg',
      kind: 'MILESTONE',
    },
  ],
};

const cafe: [number, number] = [54.032, 8.06];
const home: [number, number] = [54.045, 8.068];
const park: [number, number] = [54.038, 8.08];
export const EVERYDAY: ChapterSeed = {
  id: 'chapter-year',
  title: 'Our first year',
  description: 'From the first message to the first shared key.',
  startOn: '2025-03-01',
  endOn: '2026-03-01',
  stops: [cafe, home, cafe, park, home, cafe, home, park, cafe, home].map(
    (at, index) => ({
      place: at === cafe ? 'Corner café' : at === home ? 'Home' : 'City park',
      title: `Moment ${index + 1}`,
      at,
      day: `2025-${String(index + 3).padStart(2, '0')}-04`,
      photo:
        at === cafe
          ? 'breakfast-coffee-croissants.jpg'
          : at === home
            ? 'flowers-at-home.jpg'
            : 'dog-outdoors.jpg',
    }),
  ),
};

const photoName = new Map<string, string>();

export function chapterEntries(chapter: ChapterSeed) {
  return chapter.stops.map((stop, index) => {
    const momentId = `${chapter.id}-${index}`;
    const kind = stop.kind ?? 'MEMORY';
    const attachmentId = `att-${momentId}`;
    const photo = kind === 'MILESTONE' ? undefined : stop.photo;
    if (photo) photoName.set(attachmentId, photo);
    return {
      kind,
      momentId,
      title: stop.title,
      happenedOn: stop.day,
      happenedUntil: stop.until ?? null,
      placeId: stop.place,
      placeName: stop.place,
      latitude: stop.at[0],
      longitude: stop.at[1],
      photo: photo
        ? {
            kind,
            momentId,
            attachmentId,
            hasThumbnail: true,
            title: stop.title,
            occurredOn: stop.day,
          }
        : null,
    };
  });
}

const places = (chapter: ChapterSeed) =>
  new Set(chapter.stops.map(({ at }) => at.join(':'))).size;

/** The API of a couple with these chapters; `pro: false` denies the map. */
export async function installChapterMap(
  page: Page,
  {
    chapters = [JOURNEY, EVERYDAY],
    pro = true,
  }: { chapters?: ChapterSeed[]; pro?: boolean } = {},
) {
  await installMocks(page);
  const entries = new Map(
    chapters.map((chapter) => [chapter.id, chapterEntries(chapter)]),
  );
  const reads: string[] = [];
  const root = `/api/v1/spaces/${SPACE_ID}`;
  const detail = (chapter: ChapterSeed) => ({
    id: chapter.id,
    title: chapter.title,
    description: chapter.description,
    startOn: chapter.startOn,
    endOn: chapter.endOn,
    placeId: null,
    spaceId: SPACE_ID,
    createdBy: ACCOUNT_ID,
    creator: ME,
    capabilities: { ...CAPABILITIES, canComment: false },
    createdAt: '2026-10-20T10:00:00Z',
    updatedAt: '2026-10-20T10:00:00Z',
    version: 1,
    momentCount: chapter.stops.length,
    preview: null,
    previousChapter: null,
    nextChapter: null,
  });
  const card = (chapter: ChapterSeed) =>
    chapterEntries(chapter).map((entry) => ({
      kind: 'MEMORY',
      effectiveDate: `${entry.happenedOn}T10:00:00Z`,
      memory: {
        ...getTimelineItems()[0].memory,
        id: entry.momentId,
        title: entry.title,
        happenedOn: entry.happenedOn,
        attachments: entry.photo
          ? [
              {
                id: entry.photo.attachmentId,
                position: 0,
                status: 'READY',
                mediaType: 'IMAGE',
                mimeType: 'image/jpeg',
                hasThumbnail: true,
                isSensitive: false,
                width: 800,
                height: 800,
                size: 1024,
              },
            ]
          : [],
      },
    }));
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    const attachment = /\/attachments\/([^/]+)\/(?:content|thumbnail)/.exec(
      path,
    )?.[1];
    if (attachment && photoName.has(attachment)) {
      reads.push(attachment);
      return route.fulfill({
        contentType: 'image/jpeg',
        body: readFileSync(
          new URL(
            `../../../backend/demo_assets/images/${photoName.get(attachment)}`,
            import.meta.url,
          ),
        ),
      });
    }
    if (path.startsWith(`${root}/memory-map`)) {
      if (!pro)
        return route.fulfill({
          status: 403,
          contentType: 'application/problem+json',
          json: {
            status: 403,
            type: 'about:blank',
            detail: 'Capability required.',
            code: 'PREMIUM_ENTITLEMENT_REQUIRED',
            title: 'Forbidden',
          },
        });
      if (path === `${root}/memory-map`)
        return route.fulfill({
          json: {
            items: chapters.flatMap((chapter) =>
              chapterEntries(chapter).map((entry) => ({
                kind: entry.kind,
                momentId: entry.momentId,
                memoryId: entry.momentId,
                title: entry.title,
                happenedOn: entry.happenedOn,
                happenedUntil: entry.happenedUntil,
                placeId: entry.placeId,
                placeName: entry.placeName,
                latitude: entry.latitude,
                longitude: entry.longitude,
                previewAttachmentId:
                  entry.kind === 'MEMORY'
                    ? (entry.photo?.attachmentId ?? null)
                    : null,
                previewIsSensitive: false,
                previewHasThumbnail: true,
                photo: entry.kind === 'HEART_MOMENT' ? entry.photo : null,
              })),
            ),
            nextCursor: null,
          },
        });
      if (path === `${root}/memory-map/chapters`)
        return route.fulfill({
          json: {
            items: chapters.map((chapter) => ({
              chapterId: chapter.id,
              title: chapter.title,
              startOn: chapter.startOn,
              endOn: chapter.endOn,
              placeCount: places(chapter),
              photo:
                chapterEntries(chapter).find(({ photo }) => photo)?.photo ??
                null,
            })),
            nextCursor: null,
          },
        });
      const found = entries.get(path.split('/').at(-1) ?? '');
      return found
        ? route.fulfill({ json: { items: found, nextCursor: null } })
        : route.fulfill({
            status: 404,
            contentType: 'application/problem+json',
            json: {
              type: 'about:blank',
              title: 'Not found',
              detail: 'Chapter not found.',
              status: 404,
              code: 'CHAPTER_NOT_FOUND',
            },
          });
    }
    const chapter = chapters.find(({ id }) =>
      path.startsWith(`${root}/chapters/${id}`),
    );
    if (chapter && path.endsWith('/content'))
      return route.fulfill({
        json: {
          items: chapterEntries(chapter).map(({ momentId }) => ({
            targetId: momentId,
            targetType: 'MEMORY',
          })),
        },
      });
    if (chapter && path.endsWith('/moments'))
      return route.fulfill({
        json: { items: card(chapter), hasMore: false, nextCursor: null },
      });
    if (chapter) return route.fulfill({ json: detail(chapter) });
    const memory = chapters
      .flatMap(card)
      .find(({ memory: { id } }) => path === `${root}/memories/${id}`);
    if (memory)
      return route.fulfill({
        json: {
          ...memory.memory,
          body: '',
          spaceId: SPACE_ID,
          authorId: ACCOUNT_ID,
          updatedAt: '2026-10-20T10:00:00Z',
          version: 1,
        },
      });
    if (attachment)
      return route.fulfill({ contentType: 'image/png', body: TINY_PNG });
    return route.fallback();
  });
  return { reads };
}
