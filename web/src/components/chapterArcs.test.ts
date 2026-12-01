// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { type ArcMap, ChapterArcs, chapterArcPath } from './chapterArcs';

const box = { left: 0, top: 0, right: 400, bottom: 800 };

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

it('connects the stations in order as one drawable line', () => {
  const { path, whole } = chapterArcPath(
    [
      { x: 10, y: 10 },
      { x: 110, y: 10 },
      { x: 110, y: 210 },
    ],
    box,
  );
  expect(whole).toBe(true);
  expect(path).toBe('M10 10Q60 -8 110 10Q146 110 110 210');
});

it('bows a way back to the other side of the way out', () => {
  const a = { x: 10, y: 100 };
  const b = { x: 110, y: 100 };
  expect(chapterArcPath([a, b], box).path).toBe('M10 100Q60 82 110 100');
  expect(chapterArcPath([b, a], box).path).toBe('M110 100Q60 118 10 100');
});

it('draws nothing outside the viewport', () => {
  expect(
    chapterArcPath(
      [
        { x: 9000, y: 10 },
        { x: 9100, y: 10 },
      ],
      box,
    ).path,
  ).toBe('');
});

it('cuts a huge connection to the visible part', () => {
  const { path } = chapterArcPath(
    [
      { x: -500_000, y: -300_000 },
      { x: 500_000, y: 300_000 },
      { x: 500_200, y: 300_100 },
    ],
    { ...box, left: -300_000, right: 300_000 },
  );
  const numbers = path.match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
  expect(Math.max(...numbers.map(Math.abs))).toBeLessThan(400_000);
  expect(numbers.length).toBeLessThan(400);
});

function map() {
  const container = document.createElement('div');
  const canvas = document.createElement('canvas');
  container.append(canvas);
  document.body.append(container);
  vi.spyOn(canvas, 'clientWidth', 'get').mockReturnValue(400);
  vi.spyOn(canvas, 'clientHeight', 'get').mockReturnValue(800);
  const state = { zoom: 10, x: 0, y: 0 };
  const fake: ArcMap = {
    getZoom: () => state.zoom,
    project: ([x, y]) => ({ x: x + state.x, y: y + state.y }),
    getCanvasContainer: () => container,
    getCanvas: () => canvas,
  };
  return { fake, state, container };
}

it('moves with one translate while panning and redraws only when it has to', () => {
  const { fake, state, container } = map();
  const arcs = new ChapterArcs(fake);
  arcs.setPoints(
    [
      [50, 50],
      [150, 50],
    ],
    'rose',
  );
  const dots = container.querySelector('.chapter-arcs-dots') as SVGPathElement;
  const write = vi.spyOn(dots, 'setAttribute');
  const drawn = dots.getAttribute('d');
  state.x = 40;
  state.y = -12;
  arcs.follow();
  expect(arcs.element.style.translate).toBe('40px -12px');
  expect(write).not.toHaveBeenCalled();
  state.x = 400;
  arcs.follow();
  expect(write).toHaveBeenCalledTimes(1);
  expect(arcs.element.style.translate).toBe('0px');
  expect(dots.getAttribute('d')).not.toBe(drawn);
  state.zoom = 11;
  arcs.follow();
  expect(write).toHaveBeenCalledTimes(2);
  arcs.remove();
  expect(container.querySelector('.chapter-arcs')).toBeNull();
});

it('lies below the pins, is decorative and drops its mask after drawing in', () => {
  const { fake, container } = map();
  const arcs = new ChapterArcs(fake);
  arcs.setPoints(
    [
      [50, 50],
      [150, 50],
    ],
    'blue',
  );
  expect(container.children[1]).toBe(arcs.element);
  expect(arcs.element.getAttribute('aria-hidden')).toBe('true');
  expect(arcs.element.dataset.chapterTone).toBe('blue');
  const group = container.querySelector('g') as SVGGElement;
  expect(group.hasAttribute('mask')).toBe(false);
  arcs.drawIn();
  expect(group.hasAttribute('mask')).toBe(true);
  container
    .querySelector('.chapter-arcs-reveal')
    ?.dispatchEvent(new Event('animationend'));
  expect(group.hasAttribute('mask')).toBe(false);
  expect(arcs.element.classList.contains('is-entering')).toBe(false);
});

it('does not draw in pieces that are cut by the viewport', () => {
  const { fake, container } = map();
  const arcs = new ChapterArcs(fake);
  arcs.setPoints(
    [
      [50, 50],
      [90_000, 50],
      [90_000, 90_000],
      [50, 120],
    ],
    'blue',
  );
  arcs.drawIn();
  expect(container.querySelector('g')?.hasAttribute('mask')).toBe(false);
});
