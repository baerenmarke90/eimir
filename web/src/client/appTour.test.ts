import { afterEach, describe, expect, it } from 'vitest';
import { germanResources as pack } from '../i18n/germanPack';
import {
  APP_TOUR_STATIONS,
  appTourStations,
  closeAppTour,
  isAppTourOpen,
  openAppTour,
  resetAppTourForTests,
} from './appTour';
import { APP_ROUTES } from './routes';

afterEach(() => resetAppTourForTests());

function lookup(key: string): unknown {
  return key
    .split('.')
    .reduce<unknown>(
      (node, part) =>
        node && typeof node === 'object'
          ? (node as Record<string, unknown>)[part]
          : undefined,
      pack,
    );
}

describe('appTourStations', () => {
  it('has one station per bottom tab, in the order of the navigation', () => {
    const tabs = APP_ROUTES.filter((route) => route.id !== 'games').map(
      (route) => route.id,
    );
    expect(APP_TOUR_STATIONS.map((station) => station.tab)).toEqual(tabs);
    for (const station of APP_TOUR_STATIONS) {
      expect(station.features.length).toBeGreaterThanOrEqual(3);
      expect(station.features.length).toBeLessThanOrEqual(4);
    }
  });

  it('names every station and feature with existing texts', () => {
    for (const station of APP_TOUR_STATIONS) {
      expect(typeof lookup(station.eyebrowKey)).toBe('string');
      expect(typeof lookup(station.headingKey)).toBe('string');
      for (const feature of station.features) {
        expect(typeof lookup(feature.titleKey), feature.titleKey).toBe(
          'string',
        );
        expect(typeof lookup(feature.lineKey), feature.lineKey).toBe('string');
        for (const key of Object.values(feature.lineKeyOptions ?? {}))
          expect(typeof lookup(key)).toBe('string');
      }
    }
  });

  it('keeps every module feature while the configuration is unknown', () => {
    expect(appTourStations(undefined)).toEqual(APP_TOUR_STATIONS);
    expect(appTourStations(null)).toEqual(APP_TOUR_STATIONS);
  });

  it('leaves out features of switched-off shared modules', () => {
    const stations = appTourStations({
      vibeCheckEnabled: false,
      supportGesturesEnabled: true,
    });
    const today = stations.find((station) => station.tab === 'today');
    expect(today?.features.map((feature) => feature.id)).toEqual([
      'news',
      'thinking',
    ]);
  });

  it('leaves out a station that ends up empty', () => {
    const only = [
      {
        ...APP_TOUR_STATIONS[0],
        features: APP_TOUR_STATIONS[0].features.filter(
          (feature) => feature.module,
        ),
      },
      APP_TOUR_STATIONS[1],
    ];
    const stations = appTourStations(
      { vibeCheckEnabled: false, supportGesturesEnabled: false },
      only,
    );
    expect(stations.map((station) => station.tab)).toEqual(['story']);
  });
});

describe('the open tour', () => {
  it('opens and closes through the store', () => {
    expect(isAppTourOpen()).toBe(false);
    openAppTour();
    expect(isAppTourOpen()).toBe(true);
    closeAppTour();
    expect(isAppTourOpen()).toBe(false);
  });
});
