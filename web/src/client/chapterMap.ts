import type { ChapterMapEntry } from '../api/generated/models/ChapterMapEntry';

/**
 * A Chapter as stations on the map. Everything here is derived from what the
 * couple saved: no route, journey, stay or position is inferred.
 */
export interface ChapterStation {
  /** Same id as a place on the map: its coordinates. */
  id: string;
  latitude: number;
  longitude: number;
  placeName: string;
  entries: ChapterMapEntry[];
  from: Date;
  until: Date;
}

export interface ChapterRoute {
  stations: ChapterStation[];
  /** Station indexes in the order they were visited. */
  visits: number[];
  /** Whether the Chapter reads as a journey with legible connections. */
  journey: boolean;
  /** Whether connections may be shown at all, on the viewer's own choice. */
  connectable: boolean;
}

/** More visits than this are never drawn unless the viewer asks for them. */
export const JOURNEY_MAX_VISITS = 24;
/** Beyond this, connections are not offered. */
export const MAX_CONNECTIONS = 60;

type Point = { x: number; y: number };
type Coordinates = { latitude: number; longitude: number };

export function chapterStationId({ latitude, longitude }: Coordinates): string {
  return `${latitude}:${longitude}`;
}

/** Mercator position in the unit square; the map, the preview and the rule share it. */
export function mercator(point: Coordinates): Point {
  const latitude = Math.max(-85, Math.min(85, point.latitude));
  return {
    x: (point.longitude + 180) / 360,
    y:
      0.5 -
      Math.log(Math.tan(Math.PI / 4 + (latitude * Math.PI) / 360)) /
        (2 * Math.PI),
  };
}

function side(a: Point, b: Point, c: Point): number {
  return Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
}

/** Connections that cross properly or join the same two stations. */
function crossings(points: Point[], visits: readonly number[]): number {
  const legs = visits.slice(1).map((to, index) => [visits[index], to] as const);
  let count = 0;
  for (let i = 0; i < legs.length; i++) {
    for (let j = i + 1; j < legs.length; j++) {
      const [a, b] = legs[i];
      const [c, d] = legs[j];
      if ((a === c && b === d) || (a === d && b === c)) {
        count++;
        continue;
      }
      if (a === c || a === d || b === c || b === d) continue;
      const [pa, pb, pc, pd] = [points[a], points[b], points[c], points[d]];
      if (
        side(pa, pb, pc) * side(pa, pb, pd) < 0 &&
        side(pc, pd, pa) * side(pc, pd, pb) < 0
      )
        count++;
    }
  }
  return count;
}

/**
 * Groups the entries (already in calendar order) into stations and decides
 * whether they read as a journey: at most a third as many returns as stations,
 * at most a third as many crossings, and a bounded number of visits. Two
 * places visited back and forth are therefore never a journey, coming home
 * once from three stations is.
 */
export function chapterRoute(
  entries: readonly ChapterMapEntry[],
): ChapterRoute {
  const stations: ChapterStation[] = [];
  const index = new Map<string, number>();
  const visits: number[] = [];
  for (const entry of entries) {
    const id = chapterStationId(entry);
    const until = entry.happenedUntil ?? entry.happenedOn;
    let position = index.get(id);
    if (position === undefined) {
      position = stations.length;
      index.set(id, position);
      stations.push({
        id,
        latitude: entry.latitude,
        longitude: entry.longitude,
        placeName: entry.placeName,
        entries: [],
        from: entry.happenedOn,
        until,
      });
    }
    const station = stations[position];
    // Two Place records at one point must not show a moment twice.
    if (!station.entries.some(({ momentId }) => momentId === entry.momentId))
      station.entries.push(entry);
    if (until > station.until) station.until = until;
    if (visits.at(-1) !== position) visits.push(position);
  }
  const count = stations.length;
  const returns = visits.length - count;
  return {
    stations,
    visits,
    journey:
      count > 1 &&
      visits.length <= JOURNEY_MAX_VISITS &&
      3 * returns <= count &&
      3 * crossings(stations.map(mercator), visits) <= count,
    connectable: count > 1 && visits.length - 1 <= MAX_CONNECTIONS,
  };
}

export const CHAPTER_TONES = ['rose', 'blue', 'amber', 'green'] as const;
export type ChapterTone = (typeof CHAPTER_TONES)[number];

/** A Chapter keeps its colour everywhere; it is derived, never stored. */
export function chapterTone(chapterId: string): ChapterTone {
  let hash = 0;
  for (const character of chapterId)
    hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return CHAPTER_TONES[hash % CHAPTER_TONES.length];
}

const STORAGE_KEY = 'eimir.chapterConnections';
/** The newest choices; older ones fall back to the rule. */
const MAX_REMEMBERED = 100;
type Choice = [key: string, shown: boolean];
let remembered: Choice[] | null = null;

function choices(): Choice[] {
  if (remembered) return remembered;
  remembered = [];
  try {
    const stored: unknown = JSON.parse(
      window.localStorage.getItem(STORAGE_KEY) ?? '[]',
    );
    if (Array.isArray(stored))
      remembered = stored.filter(
        (item): item is Choice =>
          Array.isArray(item) &&
          typeof item[0] === 'string' &&
          typeof item[1] === 'boolean',
      );
  } catch {
    // Unreadable or blocked: the rule decides.
  }
  return remembered;
}

/** The viewer's own choice on this device, or null while the rule decides. */
export function connectionChoice(
  accountId: string | undefined,
  chapterId: string,
): boolean | null {
  const key = `${accountId}:${chapterId}`;
  return choices().find(([id]) => id === key)?.[1] ?? null;
}

export function rememberConnectionChoice(
  accountId: string | undefined,
  chapterId: string,
  shown: boolean,
): void {
  const key = `${accountId}:${chapterId}`;
  const choice: Choice = [key, shown];
  remembered = [choice, ...choices().filter(([id]) => id !== key)].slice(
    0,
    MAX_REMEMBERED,
  );
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(remembered));
  } catch {
    // Storage blocked: the choice holds for this session.
  }
}

export function connectionsShown(
  route: ChapterRoute,
  choice: boolean | null,
): boolean {
  return route.connectable && (choice ?? route.journey);
}

const drawn = new Set<string>();

/** True once per Chapter and app session: its preview draws itself once. */
export function takeFirstDrawing(scope: string): boolean {
  if (drawn.has(scope)) return false;
  drawn.add(scope);
  return true;
}

/** For tests: a new device and a new app session. */
export function resetChapterMapMemory(): void {
  remembered = null;
  drawn.clear();
}
