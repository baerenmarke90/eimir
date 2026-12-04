// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { i18n } from '../i18n';
import { invalidateMotionTokens } from '../motion/tokens';
import PlaceMapCanvas, { type MapArea } from './PlaceMapCanvas';

const state = vi.hoisted(() => ({
  width: 0,
  height: 0,
  native: false,
  resize: () => {},
  events: {} as Record<string, (event?: unknown) => void>,
  once: {} as Record<string, Array<(event?: unknown) => void>>,
  storedStyle: null as unknown,
  setStyle: vi.fn(),
  options: {} as Record<string, unknown>,
  fit: vi.fn(),
  mapResize: vi.fn(),
  remove: vi.fn(),
  jump: vi.fn(),
  fly: vi.fn(),
  camera: vi.fn(),
  stop: vi.fn(),
  marker: vi.fn(),
  dragPan: vi.fn(),
  zoomIn: vi.fn(),
  zoomOut: vi.fn(),
  controls: [] as Array<{ onAdd: (map: unknown) => HTMLElement }>,
  map: null as unknown,
}));
vi.mock('../pwa', () => ({ isCapacitorNative: () => state.native }));
vi.mock('maplibre-gl/dist/maplibre-gl-worker.mjs?url', () => ({
  default: '/worker.js',
}));
vi.mock('../client/basemapStyleCache', () => ({
  cachedBasemapStyle: () => state.storedStyle,
  forgetBasemapStyle: vi.fn(),
  refreshBasemapStyle: vi.fn(() => Promise.resolve()),
}));
vi.mock('maplibre-gl', () => {
  const map = {
    jumpTo: state.jump,
    flyTo: state.fly,
    cameraForBounds: state.camera,
    stop: state.stop,
    getCenter: () => ({ lat: 49, lng: 7 }),
    getZoom: () => 14,
    getMinZoom: () => 0,
    getMaxZoom: () => 18,
    on: (event: string, callback: () => void) => {
      state.events[event] = callback;
      return map;
    },
    once: (event: string, callback: () => void) => {
      state.once[event] = [...(state.once[event] ?? []), callback];
      return map;
    },
    off: vi.fn(),
    setStyle: state.setStyle,
    addControl: (control: { onAdd: (map: unknown) => HTMLElement }) => {
      state.controls.push(control);
      return map;
    },
    zoomIn: state.zoomIn,
    zoomOut: state.zoomOut,
    dragPan: { enable: state.dragPan },
    touchZoomRotate: { disableRotation: vi.fn() },
    fitBounds: state.fit,
    resize: state.mapResize,
    remove: state.remove,
  };
  class Bounds {
    points: number[][] = [];
    extend(point: number[]) {
      this.points.push(point);
      return this;
    }
  }
  state.map = map;
  return {
    setWorkerUrl: vi.fn(),
    MapLibreMap: function (options: Record<string, unknown>) {
      state.options = options;
      return map;
    },
    LngLatBounds: Bounds,
    Marker: function (options: { element: HTMLElement }) {
      state.marker(options);
      const marker = {
        setLngLat: () => marker,
        addTo: () => marker,
        remove: vi.fn(),
        getElement: () => options.element,
      };
      return marker;
    },
  };
});
beforeEach(() => {
  state.width = state.height = 0;
  state.native = false;
  state.events = {};
  state.once = {};
  state.storedStyle = null;
  state.controls = [];
  vi.clearAllMocks();
  invalidateMotionTokens();
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(
    () => state.width,
  );
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(
    () => state.height,
  );
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        state.resize = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('uses the native HTTP cache only for public map tiles', () => {
  state.native = true;
  render(<PlaceMapCanvas />);
  const transform = state.options.transformRequest as (
    url: string,
    type: string,
  ) => unknown;
  const tile = 'https://tiles.openfreemap.org/planet/version/0/0/0.pbf';
  expect(transform(tile, 'Tile')).toEqual({ url: tile, cache: 'force-cache' });
  expect(
    transform('https://tiles.openfreemap.org/planet', 'Source'),
  ).toBeUndefined();
  expect(
    transform('https://tiles.openfreemap.org/styles/liberty', 'Style'),
  ).toBeUndefined();
  expect(
    transform('https://tiles.openfreemap.org.example/tile', 'Tile'),
  ).toBeUndefined();
  // The versioned sprite sheet and the font glyphs stay on the device (#2063).
  for (const [url, type] of [
    [
      'https://tiles.openfreemap.org/sprites/ofm_f384/ofm@2x.json',
      'SpriteJSON',
    ],
    [
      'https://tiles.openfreemap.org/sprites/ofm_f384/ofm@2x.png',
      'SpriteImage',
    ],
    [
      'https://tiles.openfreemap.org/fonts/Noto%20Sans%20Bold/0-255.pbf',
      'Glyphs',
    ],
  ])
    expect(transform(url, type)).toEqual({ url, cache: 'force-cache' });
});

it('frames arriving areas until the viewer moves and drops withdrawn areas', () => {
  state.width = 390;
  state.height = 740;
  const own: MapArea = {
    id: 'own',
    tone: 'own',
    latitude: 50,
    longitude: 7,
    radiusMeters: 1000,
  };
  const partner: MapArea = {
    ...own,
    id: 'partner',
    tone: 'partner',
    latitude: 53,
  };
  const view = render(<PlaceMapCanvas areas={[own]} />);
  expect(state.fit).toHaveBeenCalledTimes(1);
  view.rerender(<PlaceMapCanvas areas={[own, partner]} />);
  expect(state.fit).toHaveBeenCalledTimes(2);
  view.rerender(<PlaceMapCanvas areas={[own]} />);
  expect(state.fit).toHaveBeenCalledTimes(3);
  expect(state.fit.mock.lastCall?.[0].points).toHaveLength(2);
  act(() =>
    state.events.movestart({ originalEvent: new Event('pointerdown') }),
  );
  view.rerender(<PlaceMapCanvas areas={[own, partner]} />);
  expect(state.fit).toHaveBeenCalledTimes(3);
});

it('waits for measurable dialog layout, then fits every location without a timer', () => {
  render(
    <PlaceMapCanvas
      locations={[
        { id: 'south', label: 'South', latitude: 49, longitude: 7, count: 1 },
        { id: 'north', label: 'North', latitude: 54, longitude: 8, count: 1 },
      ]}
    />,
  );
  expect(state.fit).not.toHaveBeenCalled();
  state.width = 390;
  state.height = 740;
  act(() => state.resize());
  expect(state.fit).toHaveBeenLastCalledWith(
    expect.objectContaining({
      points: [
        [7, 49],
        [8, 54],
      ],
    }),
    expect.objectContaining({ maxZoom: 11, animate: false }),
  );
  state.width = 740;
  act(() => state.resize());
  expect(state.fit).toHaveBeenCalledTimes(2);
});

it('preserves deliberate user pan/zoom across later resizes', () => {
  state.width = 390;
  state.height = 740;
  render(
    <PlaceMapCanvas
      locations={[
        { id: 'south', label: 'South', latitude: 49, longitude: 7, count: 1 },
      ]}
    />,
  );
  expect(state.fit).toHaveBeenCalledTimes(1);
  act(() => state.events.movestart());
  state.height = 640;
  act(() => state.resize());
  expect(state.mapResize).toHaveBeenCalledTimes(2);
  expect(state.fit).toHaveBeenCalledTimes(1);
});

it('keeps a retained marker host and camera stable when only its photo changes', () => {
  state.width = 390;
  state.height = 740;
  const point = {
    id: 'south',
    label: 'South',
    latitude: 49,
    longitude: 7,
    count: 4,
  };
  const view = render(
    <PlaceMapCanvas
      locations={[{ ...point, preview: <span>First preview</span> }]}
    />,
  );
  const pin = state.marker.mock.calls[0][0].element as HTMLElement;
  const firstContent = pin.firstElementChild as HTMLElement;
  const firstHost = firstContent.firstElementChild;
  expect(firstHost?.textContent).toBe('First preview');
  view.rerender(
    <PlaceMapCanvas
      locations={[{ ...point, preview: <span>Second preview</span> }]}
    />,
  );
  expect(firstContent.firstElementChild).toBe(firstHost);
  expect(firstHost?.textContent).toBe('Second preview');
  expect(state.marker).toHaveBeenCalledTimes(1);
  expect(state.fit).toHaveBeenCalledTimes(1);
  expect(state.fly).not.toHaveBeenCalled();
});

it.each(['1100ms', '1.1s'])(
  'uses %s for one interruptible place flight and the overview reset',
  (duration) => {
    state.width = 390;
    state.height = 740;
    const computed = window.getComputedStyle;
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => {
      const style = computed(element);
      return new Proxy(style, {
        get(target, key) {
          if (key === 'getPropertyValue')
            return (name: string) =>
              name === '--duration-map-camera'
                ? duration
                : target.getPropertyValue(name);
          const value = Reflect.get(target, key);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
    });
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }));
    const points = [
      { id: 'south', label: 'South', latitude: 49, longitude: 7, count: 1 },
      { id: 'north', label: 'North', latitude: 54, longitude: 8, count: 1 },
    ];
    const view = render(<PlaceMapCanvas locations={points} />);
    view.rerender(
      <PlaceMapCanvas
        locations={[points[0]]}
        focus={{ latitude: 49, longitude: 7 }}
      />,
    );
    expect(state.fly).toHaveBeenLastCalledWith(
      expect.objectContaining({ center: [7, 49], zoom: 14, duration: 1100 }),
    );
    expect(state.fit).toHaveBeenCalledTimes(1);
    expect(
      view.container.firstElementChild?.getAttribute('data-map-moving'),
    ).toBe('true');
    view.rerender(
      <PlaceMapCanvas
        locations={[points[1]]}
        focus={{ latitude: 54, longitude: 8 }}
      />,
    );
    expect(state.fly).toHaveBeenLastCalledWith(
      expect.objectContaining({ center: [8, 54], zoom: 14, duration: 1100 }),
    );
    const viewport = view.container.querySelector('.place-map-viewport');
    if (!viewport) throw new Error('Map viewport must exist');
    fireEvent.pointerDown(viewport);
    expect(
      view.container.firstElementChild?.getAttribute('data-map-moving'),
    ).toBe('false');
    expect(state.stop).toHaveBeenCalledTimes(3);
    act(() => state.resize());
    expect(state.fly).toHaveBeenCalledTimes(2);
    expect(state.fit).toHaveBeenCalledTimes(1);
    state.camera.mockReturnValue({ center: [7.5, 51], zoom: 6 });
    view.rerender(<PlaceMapCanvas locations={points} />);
    expect(state.camera).toHaveBeenCalledWith(
      expect.objectContaining({
        points: [
          [7, 49],
          [8, 54],
        ],
      }),
      expect.objectContaining({ maxZoom: 11 }),
    );
    expect(state.fly).toHaveBeenLastCalledWith(
      expect.objectContaining({ center: [7.5, 51], zoom: 6, duration: 1100 }),
    );
    act(() => state.events.moveend());
    expect(
      view.container.firstElementChild?.getAttribute('data-map-moving'),
    ).toBe('false');
  },
);

it('restores the captured camera and uses immediate focus with reduced motion', () => {
  state.width = 390;
  state.height = 740;
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  }));
  const point = {
    id: 'south',
    label: 'South',
    latitude: 49,
    longitude: 7,
    count: 1,
  };
  const view = render(
    <PlaceMapCanvas
      locations={[point]}
      initialViewport={{ latitude: 49.1, longitude: 7.2, zoom: 13 }}
    />,
  );
  expect(state.options).toEqual(
    expect.objectContaining({ center: [7.2, 49.1], zoom: 12 }),
  );
  act(() => state.resize());
  expect(state.jump).toHaveBeenLastCalledWith({
    center: [7.2, 49.1],
    zoom: 12,
  });
  expect(state.fit).not.toHaveBeenCalled();
  view.rerender(
    <PlaceMapCanvas
      locations={[point]}
      focus={{ latitude: 49, longitude: 7 }}
    />,
  );
  expect(state.jump).toHaveBeenLastCalledWith({ center: [7, 49], zoom: 14 });
  expect(state.fly).not.toHaveBeenCalled();
});

it('restores a saved camera after a fullscreen dialog first becomes measurable', () => {
  render(
    <PlaceMapCanvas
      initialViewport={{ latitude: 49.1, longitude: 7.2, zoom: 16 }}
    />,
  );
  expect(state.options).toEqual(
    expect.objectContaining({ center: [7.2, 49.1], zoom: 15 }),
  );
  state.width = 390;
  state.height = 740;
  act(() => state.resize());
  expect(state.jump).toHaveBeenLastCalledWith({
    center: [7.2, 49.1],
    zoom: 15,
  });
  const calls = state.jump.mock.calls.length;
  state.height = 640;
  act(() => state.resize());
  expect(state.jump).toHaveBeenCalledTimes(calls);
});

it("reports only the viewer's own gestures and settles after they rest", () => {
  vi.useFakeTimers();
  try {
    state.width = 390;
    state.height = 740;
    const onUserMotionChange = vi.fn();
    render(
      <PlaceMapCanvas
        onUserMotionChange={onUserMotionChange}
        locations={[
          { id: 'south', label: 'South', latitude: 49, longitude: 7, count: 1 },
        ]}
      />,
    );
    // Framing and place flights carry no original input event.
    act(() => state.events.movestart({}));
    act(() => state.events.moveend());
    act(() => vi.advanceTimersByTime(5000));
    expect(onUserMotionChange).not.toHaveBeenCalled();

    act(() =>
      state.events.movestart({ originalEvent: new Event('touchmove') }),
    );
    expect(onUserMotionChange).toHaveBeenLastCalledWith(true);
    act(() => state.events.moveend());
    act(() => vi.advanceTimersByTime(1000));
    expect(onUserMotionChange).toHaveBeenCalledTimes(1);
    // A new gesture within the rest period keeps the tools hidden.
    act(() =>
      state.events.movestart({ originalEvent: new Event('touchmove') }),
    );
    act(() => state.events.moveend());
    act(() => vi.advanceTimersByTime(1500));
    expect(onUserMotionChange).toHaveBeenCalledTimes(2);
    expect(onUserMotionChange).toHaveBeenLastCalledWith(false);
  } finally {
    vi.useRealTimers();
  }
});

it('tells its page once, when the map is complete', async () => {
  const onComplete = vi.fn();
  render(<PlaceMapCanvas revealWhenComplete onComplete={onComplete} />);
  expect(onComplete).not.toHaveBeenCalled();
  act(() => {
    for (const callback of state.once.idle ?? []) callback();
  });
  await act(async () => {
    await Promise.resolve();
  });
  expect(onComplete).toHaveBeenCalledOnce();
});

it('shows the map in one piece once its view has drawn and photos loaded', () => {
  const { container } = render(<PlaceMapCanvas revealWhenComplete />);
  const canvas = container.querySelector('.place-map-canvas');
  expect(canvas?.getAttribute('data-reveal')).toBe('waiting');
  act(() => {
    for (const callback of state.once.idle ?? []) callback();
  });
  return act(async () => {
    await Promise.resolve();
  }).then(() => {
    expect(canvas?.getAttribute('data-reveal')).toBe('complete');
  });
});

it.each(['load', 'timeout'] as const)(
  'waits for a slow marker photo without remeasuring each frame (%s)',
  async (finish) => {
    vi.useFakeTimers();
    try {
      const { container, getByRole } = render(
        <PlaceMapCanvas revealWhenComplete />,
      );
      const canvas = container.querySelector('.place-map-canvas');
      const viewport = getByRole('application');
      vi.spyOn(viewport, 'getBoundingClientRect').mockReturnValue(
        DOMRect.fromRect({ width: 390, height: 600 }),
      );
      const image = document.createElement('img');
      viewport.append(image);
      const measure = vi
        .spyOn(image, 'getBoundingClientRect')
        .mockReturnValue(
          DOMRect.fromRect({ x: 20, y: 30, width: 40, height: 40 }),
        );
      const loaded = vi.spyOn(image, 'complete', 'get').mockReturnValue(false);
      act(() => {
        for (const callback of state.once.idle ?? []) callback();
      });
      await act(() => vi.advanceTimersByTimeAsync(500));
      expect(canvas?.getAttribute('data-reveal')).toBe('waiting');
      expect(measure).toHaveBeenCalledTimes(1);
      await act(async () => {
        if (finish === 'load') {
          loaded.mockReturnValue(true);
          image.dispatchEvent(new Event('load'));
        }
        await vi.advanceTimersByTimeAsync(finish === 'load' ? 40 : 701);
      });
      expect(canvas?.getAttribute('data-reveal')).toBe('complete');
      expect(measure).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  },
);

it('opens other maps without inspecting marker photos', () => {
  const { container, getByRole } = render(<PlaceMapCanvas />);
  const viewport = getByRole('application');
  const measure = vi.spyOn(viewport, 'getBoundingClientRect');
  act(() => {
    for (const callback of state.once.idle ?? []) callback();
  });
  expect(measure).not.toHaveBeenCalled();
  expect(
    container.querySelector('.place-map-canvas')?.hasAttribute('data-reveal'),
  ).toBe(false);
});

it('starts from the basemap style kept on the device, localized', () => {
  state.storedStyle = {
    version: 8,
    sources: {
      openmaptiles: {
        type: 'vector',
        tiles: ['https://tiles.openfreemap.org/planet/v/{z}/{x}/{y}.pbf'],
        attribution: 'OpenFreeMap Data from OpenStreetMap',
      },
    },
    layers: [],
  };
  render(<PlaceMapCanvas />);
  const [style] = state.setStyle.mock.calls[0];
  expect(typeof style).toBe('object');
  expect(style.sources.openmaptiles.tiles).toHaveLength(1);
  expect(style.sources.openmaptiles.attribution).not.toContain('Data from');
});

it('loads the style from the provider when none is kept', () => {
  render(<PlaceMapCanvas />);
  expect(state.setStyle.mock.calls[0][0]).toBe(
    'https://tiles.openfreemap.org/styles/liberty',
  );
});

/** A preference that tests can switch at runtime. */
function stubMotionPreference(reduced: boolean) {
  const listeners = new Set<() => void>();
  const query = {
    matches: reduced,
    addEventListener: (_: string, listener: () => void) =>
      listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) =>
      listeners.delete(listener),
  };
  vi.stubGlobal('matchMedia', () => query);
  return (next: boolean) => {
    query.matches = next;
    for (const listener of listeners) listener();
  };
}

/** Motion roles as the generated product roles define them. */
function stubMotionRoles(roles: Record<string, string>) {
  const computed = window.getComputedStyle;
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => {
    const style = computed(element);
    return new Proxy(style, {
      get(target, key) {
        if (key === 'getPropertyValue')
          return (name: string) => roles[name] ?? target.getPropertyValue(name);
        const value = Reflect.get(target, key);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
  });
}

it('keeps pan inertia only without reduced motion and follows a change', () => {
  const setReduced = stubMotionPreference(false);
  render(<PlaceMapCanvas />);
  expect(state.dragPan).toHaveBeenLastCalledWith(undefined);
  act(() => setReduced(true));
  expect(state.dragPan).toHaveBeenLastCalledWith({ maxSpeed: 0 });
  act(() => setReduced(false));
  expect(state.dragPan).toHaveBeenLastCalledWith(undefined);
});

it('steps the zoom buttons with the transition role and jumps with reduced motion', () => {
  const setReduced = stubMotionPreference(false);
  stubMotionRoles({ '--duration-transition': '240ms' });
  render(<PlaceMapCanvas />);
  const group = state.controls[0].onAdd(state.map);
  const zoomIn = group.querySelector<HTMLButtonElement>('.place-map-zoom-in');
  const zoomOut = group.querySelector<HTMLButtonElement>('.place-map-zoom-out');
  zoomIn?.click();
  expect(state.zoomIn).toHaveBeenLastCalledWith({ duration: 240 });
  zoomOut?.click();
  expect(state.zoomOut).toHaveBeenLastCalledWith({ duration: 240 });
  act(() => setReduced(true));
  zoomIn?.click();
  expect(state.zoomIn).toHaveBeenLastCalledWith({ animate: false });
  zoomOut?.click();
  expect(state.zoomOut).toHaveBeenLastCalledWith({ animate: false });
});

it('returns to a kept map without moving its camera', () => {
  stubMotionPreference(false);
  stubMotionRoles({ '--duration-map-camera': '1100ms' });
  state.width = 390;
  state.height = 740;
  const points = [
    { id: 'south', label: 'South', latitude: 49, longitude: 7, count: 1 },
    { id: 'north', label: 'North', latitude: 54, longitude: 8, count: 1 },
  ];
  const view = render(<PlaceMapCanvas locations={points} />);
  // Opening frames the overview without a camera journey.
  expect(state.fit).toHaveBeenCalledTimes(1);
  expect(state.fit.mock.lastCall?.[1]).toEqual(
    expect.objectContaining({ animate: false }),
  );
  view.rerender(
    <PlaceMapCanvas
      locations={points}
      focus={{ latitude: 49, longitude: 7 }}
    />,
  );
  expect(state.fly).toHaveBeenCalledTimes(1);
  act(() => state.events.moveend());
  const jumps = state.jump.mock.calls.length;
  // The kept tab hides (no size), then shows again, also after a fold.
  state.width = state.height = 0;
  act(() => state.resize());
  state.width = 720;
  state.height = 740;
  act(() => state.resize());
  view.rerender(
    <PlaceMapCanvas
      locations={points}
      focus={{ latitude: 49, longitude: 7 }}
    />,
  );
  expect(state.fly).toHaveBeenCalledTimes(1);
  expect(state.fit).toHaveBeenCalledTimes(1);
  expect(state.jump).toHaveBeenCalledTimes(jumps);
  expect(state.mapResize).toHaveBeenCalled();
});

it('lets the finger stop a "show us" journey and snaps it with reduced motion', () => {
  const setReduced = stubMotionPreference(false);
  stubMotionRoles({ '--duration-map-camera': '1100ms' });
  state.width = 390;
  state.height = 740;
  const own: MapArea = {
    id: 'own',
    tone: 'own',
    latitude: 50,
    longitude: 7,
    radiusMeters: 1000,
  };
  const view = render(<PlaceMapCanvas areas={[own]} />);
  view.rerender(<PlaceMapCanvas areas={[own]} showAreasRequest={1} />);
  expect(state.fit).toHaveBeenLastCalledWith(
    expect.anything(),
    expect.objectContaining({ duration: 1100, essential: true }),
  );
  const stops = state.stop.mock.calls.length;
  const viewport = view.container.querySelector('.place-map-viewport');
  if (!viewport) throw new Error('Map viewport must exist');
  fireEvent.pointerDown(viewport);
  expect(state.stop).toHaveBeenCalledTimes(stops + 1);
  act(() => setReduced(true));
  view.rerender(<PlaceMapCanvas areas={[own]} showAreasRequest={2} />);
  expect(state.fit).toHaveBeenLastCalledWith(
    expect.anything(),
    expect.objectContaining({ animate: false }),
  );
});

it('recreates the map for a new locale where the viewer left the camera', async () => {
  const previous = i18n.language;
  onTestFinished(async () => {
    await i18n.changeLanguage(previous);
  });
  state.width = 390;
  state.height = 740;
  render(
    <PlaceMapCanvas
      locations={[
        { id: 'south', label: 'South', latitude: 49, longitude: 7, count: 1 },
      ]}
    />,
  );
  expect(state.fit).toHaveBeenCalledTimes(1);
  // The viewer pans; the camera then rests elsewhere.
  act(() =>
    state.events.movestart({ originalEvent: new Event('pointerdown') }),
  );
  act(() => state.events.moveend());
  await act(() => i18n.changeLanguage(previous === 'de' ? 'en' : 'de'));
  expect(state.remove).toHaveBeenCalledTimes(1);
  expect(state.options).toEqual(
    expect.objectContaining({ center: [7, 49], zoom: 14 }),
  );
  act(() => state.resize());
  expect(state.jump).toHaveBeenLastCalledWith({ center: [7, 49], zoom: 14 });
  expect(state.fit).toHaveBeenCalledTimes(1);
  expect(state.fly).not.toHaveBeenCalled();
});

const partnerArea: MapArea = {
  id: 'partner',
  tone: 'partner',
  latitude: 53.55,
  longitude: 9.99,
  radiusMeters: 5000,
  selectLabel: 'Zoom to Alex',
};
const ownArea: MapArea = {
  id: 'own',
  tone: 'own',
  latitude: 50.94,
  longitude: 6.96,
  radiusMeters: 0,
  selectLabel: 'Zoom to you',
};
const areaElement = (id: string) => {
  const calls = state.marker.mock.calls as [{ element: HTMLElement }][];
  const matching = calls.filter(([options]) =>
    options.element.classList.contains(`is-${id}`),
  );
  const element = matching.at(-1)?.[0].element;
  if (!element) throw new Error(`Area ${id} must exist`);
  return element;
};

it('makes only the avatar of a labelled area a button that selects the person', () => {
  state.width = 390;
  state.height = 740;
  const select = vi.fn();
  const pick = vi.fn();
  const view = render(
    <PlaceMapCanvas
      areas={[partnerArea, { ...ownArea, selectLabel: undefined }]}
      onAreaSelect={select}
      onSelect={pick}
    />,
  );
  const partner = areaElement('partner');
  const button = partner.querySelector('button.place-map-area-marker');
  if (!(button instanceof HTMLButtonElement))
    throw new Error('The avatar must be a button');
  expect(button.type).toBe('button');
  expect(button.getAttribute('aria-label')).toBe('Zoom to Alex');
  // The area drawing stays decorative and outside the button.
  expect(
    partner
      .querySelector('.place-map-area-circle')
      ?.getAttribute('aria-hidden'),
  ).toBe('true');
  expect(button.querySelector('.place-map-area-circle')).toBeNull();
  // An area without a name keeps a decorative marker.
  const own = areaElement('own');
  expect(own.querySelector('button')).toBeNull();
  expect(
    own.querySelector('.place-map-area-marker')?.getAttribute('aria-hidden'),
  ).toBe('true');
  fireEvent.click(button);
  expect(select).toHaveBeenCalledWith('partner');
  // A person is not a Place pick.
  expect(pick).not.toHaveBeenCalled();
  // Without a selection handler nothing on the map becomes a button.
  view.rerender(<PlaceMapCanvas areas={[partnerArea, ownArea]} />);
  expect(areaElement('partner').querySelector('button')).toBeNull();
  expect(areaElement('own').querySelector('button')).toBeNull();
});

it('flies to a focused area at a zoom that fits its radius, again on request', () => {
  stubMotionPreference(false);
  stubMotionRoles({ '--duration-map-camera': '1100ms' });
  state.width = 390;
  state.height = 740;
  state.camera.mockReturnValue({ center: [9.99, 53.56], zoom: 10.5 });
  const areas = [partnerArea, ownArea];
  const view = render(<PlaceMapCanvas areas={areas} />);
  const focus = {
    latitude: 53.55,
    longitude: 9.99,
    radiusMeters: 5000,
    request: 1,
  };
  view.rerender(<PlaceMapCanvas areas={areas} focus={focus} />);
  expect(state.camera).toHaveBeenLastCalledWith(
    expect.objectContaining({ points: expect.any(Array) }),
    expect.objectContaining({
      padding: { top: 88, right: 56, bottom: 56, left: 56 },
      maxZoom: 14,
    }),
  );
  expect(state.camera.mock.lastCall?.[0].points).toHaveLength(2);
  expect(state.fly).toHaveBeenLastCalledWith({
    center: [9.99, 53.56],
    zoom: 10.5,
    duration: 1100,
    essential: true,
  });
  // The same focus again (a new render, new areas) does not move the camera.
  view.rerender(<PlaceMapCanvas areas={[...areas]} focus={{ ...focus }} />);
  expect(state.fly).toHaveBeenCalledTimes(1);
  // A second tap after the viewer moved away flies there again.
  view.rerender(
    <PlaceMapCanvas areas={areas} focus={{ ...focus, request: 2 }} />,
  );
  expect(state.fly).toHaveBeenCalledTimes(2);
  // The own position has no radius: the Place zoom.
  view.rerender(
    <PlaceMapCanvas
      areas={areas}
      focus={{ latitude: 50.94, longitude: 6.96, radiusMeters: 0, request: 3 }}
    />,
  );
  expect(state.fly).toHaveBeenLastCalledWith({
    center: [6.96, 50.94],
    zoom: 14,
    duration: 1100,
    essential: true,
  });
});

it('jumps to a focused area with reduced motion', () => {
  stubMotionPreference(true);
  state.width = 390;
  state.height = 740;
  state.camera.mockReturnValue({ center: [9.99, 53.56], zoom: 10.5 });
  const view = render(<PlaceMapCanvas areas={[partnerArea]} />);
  view.rerender(
    <PlaceMapCanvas
      areas={[partnerArea]}
      focus={{ latitude: 53.55, longitude: 9.99, radiusMeters: 5000 }}
    />,
  );
  expect(state.jump).toHaveBeenLastCalledWith({
    center: [9.99, 53.56],
    zoom: 10.5,
  });
  expect(state.fly).not.toHaveBeenCalled();
});

it('returns from a person to everyone with one "show us" journey', () => {
  stubMotionPreference(false);
  stubMotionRoles({ '--duration-map-camera': '1100ms' });
  state.width = 390;
  state.height = 740;
  // Without the skip, clearing the focus would fly to this overview too.
  state.camera.mockReturnValue({ center: [8, 52], zoom: 6 });
  const focus = { latitude: 50.94, longitude: 6.96, radiusMeters: 0 };
  const view = render(<PlaceMapCanvas areas={[ownArea]} />);
  view.rerender(<PlaceMapCanvas areas={[ownArea]} focus={focus} />);
  expect(state.fly).toHaveBeenCalledTimes(1);
  // The partner arrives while the viewer looks at themselves: no reframe.
  const fits = state.fit.mock.calls.length;
  view.rerender(
    <PlaceMapCanvas areas={[ownArea, partnerArea]} focus={focus} />,
  );
  expect(state.fit).toHaveBeenCalledTimes(fits);
  view.rerender(
    <PlaceMapCanvas areas={[ownArea, partnerArea]} showAreasRequest={1} />,
  );
  // "Show us" frames both, including the partner who arrived meanwhile.
  expect(state.fit).toHaveBeenLastCalledWith(
    expect.objectContaining({ points: expect.any(Array) }),
    expect.objectContaining({ duration: 1100, essential: true }),
  );
  expect(state.fit.mock.lastCall?.[0].points).toHaveLength(4);
  expect(state.fly).toHaveBeenCalledTimes(1);
});

it('clears a focused person back to everyone who is on the map now', () => {
  stubMotionPreference(false);
  stubMotionRoles({ '--duration-map-camera': '1100ms' });
  state.width = 390;
  state.height = 740;
  state.camera.mockReturnValue({ center: [8, 52], zoom: 6 });
  const focus = { latitude: 50.94, longitude: 6.96, radiusMeters: 0 };
  const view = render(<PlaceMapCanvas areas={[ownArea]} />);
  view.rerender(<PlaceMapCanvas areas={[ownArea]} focus={focus} />);
  view.rerender(
    <PlaceMapCanvas areas={[ownArea, partnerArea]} focus={focus} />,
  );
  view.rerender(<PlaceMapCanvas areas={[ownArea, partnerArea]} />);
  expect(state.camera.mock.lastCall?.[0].points).toHaveLength(4);
  expect(state.fly).toHaveBeenLastCalledWith({
    center: [8, 52],
    zoom: 6,
    duration: 1100,
    essential: true,
  });
});

const chapterPadding = { top: 144, right: 76, bottom: 196, left: 52 };
const chapterFrame = (key: string, request = 0) => ({
  key,
  request,
  padding: chapterPadding,
  points: [
    { latitude: 54, longitude: 8 },
    { latitude: 55, longitude: 9 },
  ],
});
const pin = (id: string, extra = {}) => ({
  id,
  label: id,
  latitude: 49,
  longitude: 7,
  count: 1,
  ...extra,
});

it('opens on the whole chapter without a journey and flies only when asked', () => {
  state.width = 390;
  state.height = 740;
  state.camera.mockReturnValue({ center: [8.5, 54.5], zoom: 9 });
  const view = render(
    <PlaceMapCanvas
      locations={[pin('a')]}
      frame={chapterFrame('c1')}
      initialViewport={{ latitude: 1, longitude: 2, zoom: 10 }}
    />,
  );
  expect(state.fly).not.toHaveBeenCalled();
  expect(state.fit).toHaveBeenLastCalledWith(
    expect.objectContaining({
      points: [
        [8, 54],
        [9, 55],
      ],
    }),
    expect.objectContaining({ padding: chapterPadding, animate: false }),
  );
  // A refetch of the same Chapter never moves the camera.
  state.fit.mockClear();
  view.rerender(
    <PlaceMapCanvas locations={[pin('a')]} frame={chapterFrame('c1')} />,
  );
  expect(state.fit).not.toHaveBeenCalled();
  expect(state.fly).not.toHaveBeenCalled();
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  view.rerender(
    <PlaceMapCanvas
      locations={[pin('a')]}
      frame={chapterFrame('c1', 1)}
      frameJourney
    />,
  );
  expect(state.fly.mock.calls.length + state.fit.mock.calls.length).toBe(1);
});

it('steps other pins back and leaves them without an operation', () => {
  const select = vi.fn();
  const view = render(
    <PlaceMapCanvas
      onLocationSelect={select}
      locations={[
        pin('other', { dimmed: true }),
        pin('own', { tone: 'rose', selected: true }),
        pin('stack', { tone: 'rose', count: 3 }),
      ]}
    />,
  );
  const [other, own, stack] = state.marker.mock.calls.map(
    ([{ element }]) => element as HTMLElement,
  );
  expect(other.getAttribute('role')).toBeNull();
  expect(other.getAttribute('tabindex')).toBeNull();
  expect(other.getAttribute('aria-hidden')).toBe('true');
  fireEvent.click(other);
  expect(select).not.toHaveBeenCalled();
  expect(own.getAttribute('role')).toBe('button');
  expect(own.classList.contains('is-selected')).toBe(true);
  expect(own.dataset.chapterTone).toBe('rose');
  // One moment needs no number; several keep it.
  const count = (element: HTMLElement) =>
    element.querySelector<HTMLElement>('.memory-map-marker-count');
  expect(count(own)?.hidden).toBe(true);
  expect(count(stack)?.hidden).toBe(false);
  // Leaving the Chapter makes the same pin operable again.
  view.rerender(
    <PlaceMapCanvas onLocationSelect={select} locations={[pin('other')]} />,
  );
  expect(other.getAttribute('role')).toBe('button');
  expect(other.getAttribute('aria-hidden')).toBeNull();
  fireEvent.click(other);
  expect(select).toHaveBeenCalledWith('other');
});

it('is a still picture without gestures, controls or operable pins', () => {
  const failed = vi.fn();
  const view = render(
    <PlaceMapCanvas
      interactive={false}
      onTileError={failed}
      locations={[pin('a', { tone: 'rose' })]}
    />,
  );
  expect(state.options.interactive).toBe(false);
  expect(state.controls).toHaveLength(0);
  expect(state.dragPan).not.toHaveBeenCalled();
  expect(view.queryByRole('application')).toBeNull();
  const [{ element }] = state.marker.mock.calls[0];
  expect((element as HTMLElement).getAttribute('role')).toBeNull();
  act(() => state.events.error({ error: new Error('offline') }));
  expect(failed).toHaveBeenCalled();
  expect(view.queryByRole('status')).toBeNull();
});

it('caps the canvas pixel ratio on touch devices (#2548 P3)', () => {
  vi.stubGlobal('devicePixelRatio', 3);
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(pointer: coarse)',
    addEventListener() {},
    removeEventListener() {},
  }));
  render(<PlaceMapCanvas />);
  expect(state.options.pixelRatio).toBe(2);
});

it('keeps the device pixel ratio for fine pointers', () => {
  vi.stubGlobal('devicePixelRatio', 3);
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  render(<PlaceMapCanvas />);
  expect('pixelRatio' in state.options).toBe(false);
});

it('neither resizes nor reframes a map whose kept tab is parked, and catches up when shown (#2548 P3)', async () => {
  state.width = 390;
  state.height = 740;
  const panel = document.createElement('div');
  panel.setAttribute('data-primary-tab', '/story/map');
  document.body.append(panel);
  onTestFinished(() => panel.remove());
  render(
    <PlaceMapCanvas
      locations={[
        { id: 'south', label: 'South', latitude: 49, longitude: 7, count: 1 },
      ]}
    />,
    { container: panel },
  );
  const map = state.map as { _trackResize?: boolean };
  expect(map._trackResize).toBe(true);
  const resizes = state.mapResize.mock.calls.length;
  panel.setAttribute('hidden', '');
  await act(async () => {
    await Promise.resolve();
  });
  expect(map._trackResize).toBe(false);
  state.width = 740;
  act(() => state.resize());
  expect(state.mapResize).toHaveBeenCalledTimes(resizes);
  panel.removeAttribute('hidden');
  await act(async () => {
    await Promise.resolve();
  });
  expect(map._trackResize).toBe(true);
  expect(state.mapResize).toHaveBeenCalledTimes(resizes + 1);
});

it('keeps a prepared map resting until its first visit (#2548 P3)', async () => {
  state.width = 390;
  state.height = 740;
  const panel = document.createElement('div');
  panel.setAttribute('data-primary-tab', '/story/map');
  panel.setAttribute('data-primary-tab-prewarm', 'true');
  document.body.append(panel);
  onTestFinished(() => panel.remove());
  render(<PlaceMapCanvas />, { container: panel });
  const map = state.map as { _trackResize?: boolean };
  // Preparing draws the map at its real size.
  expect(map._trackResize).toBe(true);
  panel.setAttribute('data-primary-tab-prewarm', 'rested');
  await act(async () => {
    await Promise.resolve();
  });
  expect(map._trackResize).toBe(false);
  const resizes = state.mapResize.mock.calls.length;
  act(() => state.resize());
  expect(state.mapResize).toHaveBeenCalledTimes(resizes);
  panel.removeAttribute('data-primary-tab-prewarm');
  await act(async () => {
    await Promise.resolve();
  });
  expect(state.mapResize).toHaveBeenCalledTimes(resizes + 1);
});
