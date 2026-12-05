// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChapterMapEntry } from '../api/generated/models/ChapterMapEntry';
import {
  chapterRoute,
  chapterTone,
  connectionChoice,
  connectionsShown,
  JOURNEY_MAX_VISITS,
  MAX_CONNECTIONS,
  rememberConnectionChoice,
  resetChapterMapMemory,
  takeFirstDrawing,
} from './chapterMap';

const PLACES: Record<string, [number, number]> = {
  A: [54, 8],
  B: [54.2, 8.2],
  C: [54.4, 8.1],
  D: [54.5, 8.5],
  E: [54.3, 8.7],
  F: [54.1, 8.6],
};
const july = (day: number) => new Date(Date.UTC(2025, 6, day));

function entry(
  place: string,
  day: number,
  extra: Partial<ChapterMapEntry> = {},
): ChapterMapEntry {
  const [latitude, longitude] = PLACES[place] ?? [0, 0];
  return {
    kind: 'MEMORY',
    momentId: `${place}-${day}`,
    title: place,
    happenedOn: july(day),
    happenedUntil: null,
    placeId: place,
    placeName: `Place ${place}`,
    latitude,
    longitude,
    photo: null,
    ...extra,
  };
}

const route = (places: string) =>
  chapterRoute([...places].map((place, index) => entry(place, index + 1)));
const at = (points: [number, number][]) =>
  chapterRoute(
    points.map(([longitude, latitude], index) =>
      entry('X', 1, { momentId: String(index), longitude, latitude }),
    ),
  );

beforeEach(() => {
  window.localStorage.clear();
  resetChapterMapMemory();
});

describe('stations', () => {
  it('follow the first visit and keep every moment of a place', () => {
    const { stations, visits } = route('ABBA');
    expect(stations.map(({ placeName }) => placeName)).toEqual([
      'Place A',
      'Place B',
    ]);
    expect(stations.map(({ entries }) => entries.length)).toEqual([2, 2]);
    expect(visits).toEqual([0, 1, 0]);
  });

  it('show a multi-day memory as one longer station', () => {
    const { stations } = chapterRoute([
      entry('A', 11, { happenedUntil: july(15) }),
      entry('A', 13),
    ]);
    expect(stations).toHaveLength(1);
    expect(stations[0].from).toEqual(july(11));
    expect(stations[0].until).toEqual(july(15));
  });

  it('count a moment linked to two records of one point once', () => {
    const { stations } = chapterRoute([
      entry('A', 1, { momentId: 'm' }),
      entry('A', 1, { momentId: 'm', placeId: 'twin' }),
    ]);
    expect(stations[0].entries).toHaveLength(1);
  });

  it('are absent without entries', () => {
    expect(chapterRoute([])).toEqual({
      stations: [],
      visits: [],
      journey: false,
      connectable: false,
    });
  });
});

describe('the journey rule', () => {
  it.each([
    ['A', false, 'one place'],
    ['AB', true, 'two places, one way'],
    ['ABA', false, 'there and back between two places'],
    ['ABCA', true, 'three places and home again'],
    ['ABCAB', false, 'three places, two returns'],
    ['ABCDEF', true, 'six places in a row'],
    ['ABBBCDDEF', true, 'several moments at one place are one visit'],
    ['ABACDEF', true, 'one return within six places'],
    ['ABABCDEF', false, 'the same way back and forth three times'],
    ['ABCABCABC', false, 'everyday places again and again'],
  ])('%s is a journey: %s (%s)', (places, journey) => {
    expect(route(places).journey).toBe(journey);
  });

  it('accepts one crossing between four stations and rejects a tangle', () => {
    expect(
      at([
        [0, 0],
        [1, 1],
        [0, 1],
        [1, 0],
      ]).journey,
    ).toBe(true);
    // Every second connection runs the whole width across all the others.
    expect(
      at([
        [0, 0],
        [10, 6],
        [1, 5],
        [9, 1],
        [2, 4],
        [8, 2],
        [0, 6],
        [10, 0],
      ]).journey,
    ).toBe(false);
  });

  it('bounds the visits of a journey and the connections on request', () => {
    const line = (count: number) =>
      at(Array.from({ length: count }, (_, index) => [index / 100, 0]));
    expect(line(JOURNEY_MAX_VISITS).journey).toBe(true);
    expect(line(JOURNEY_MAX_VISITS + 1).journey).toBe(false);
    expect(line(MAX_CONNECTIONS + 1).connectable).toBe(true);
    expect(line(MAX_CONNECTIONS + 2).connectable).toBe(false);
  });

  it('is deterministic', () => {
    expect(route('ABCDBE')).toEqual(route('ABCDBE'));
  });
});

describe('the own choice of connections', () => {
  it('wins over the rule, per account and chapter, on this device', () => {
    const journey = route('ABC');
    expect(connectionsShown(journey, connectionChoice('lea', 'c1'))).toBe(true);
    rememberConnectionChoice('lea', 'c1', false);
    resetChapterMapMemory();
    expect(connectionsShown(journey, connectionChoice('lea', 'c1'))).toBe(
      false,
    );
    expect(connectionChoice('alex', 'c1')).toBeNull();
    expect(connectionChoice('lea', 'c2')).toBeNull();
  });

  it('can turn connections on where the rule shows only places', () => {
    expect(connectionsShown(route('ABA'), true)).toBe(true);
    expect(connectionsShown(route('A'), true)).toBe(false);
  });

  it('survives unreadable and blocked storage', () => {
    window.localStorage.setItem('eimir.chapterConnections', '{broken');
    expect(connectionChoice('lea', 'c1')).toBeNull();
    const set = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('blocked');
      });
    rememberConnectionChoice('lea', 'c1', true);
    expect(connectionChoice('lea', 'c1')).toBe(true);
    set.mockRestore();
  });
});

it('gives a chapter one stable colour', () => {
  expect(chapterTone('chapter-1')).toBe(chapterTone('chapter-1'));
  expect(
    new Set(Array.from({ length: 40 }, (_, i) => chapterTone(`c${i}`))).size,
  ).toBe(4);
});

it('draws a preview once per chapter and session', () => {
  expect(takeFirstDrawing('a')).toBe(true);
  expect(takeFirstDrawing('a')).toBe(false);
  expect(takeFirstDrawing('b')).toBe(true);
});
