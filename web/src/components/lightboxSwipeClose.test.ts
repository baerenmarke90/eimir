// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  type FakeMediaQuery,
  installReducedMotion,
} from '../motion/__fixtures__/fakeAnimation';
import { attachLightboxSwipeClose } from './lightboxSwipeClose';

let reduced: FakeMediaQuery;
let queue: Array<FrameRequestCallback> = [];
let now = 0;

beforeEach(() => {
  reduced = installReducedMotion(false);
  queue = [];
  now = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    queue.push(callback);
    return queue.length;
  });
  vi.stubGlobal('cancelAnimationFrame', () => {
    queue = [];
  });
});

afterEach(() => {
  reduced.restore();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

/** Runs animation frames for `ms` of time. */
function frames(ms: number) {
  const end = now + ms;
  while (now < end) {
    now += 1000 / 60;
    const pending = queue;
    queue = [];
    for (const callback of pending) callback(now);
  }
}

function pointer(
  type: string,
  t: number,
  y: number,
  options: { x?: number; id?: number } = {},
): PointerEvent {
  const event = new Event(type, { bubbles: true }) as PointerEvent;
  Object.defineProperties(event, {
    pointerId: { value: options.id ?? 1 },
    clientX: { value: options.x ?? 0 },
    clientY: { value: y },
    timeStamp: { value: t },
    button: { value: 0 },
  });
  return event;
}

function setup() {
  const stage = document.createElement('div');
  const photo = document.createElement('img');
  stage.append(photo);
  const scrim = document.createElement('div');
  document.body.append(scrim, stage);
  const onClose = vi.fn();
  const swipe = attachLightboxSwipeClose({
    stage,
    linked: () => [scrim],
    onClose,
  });
  return { stage, photo, scrim, onClose, swipe };
}

function offset(stage: HTMLElement): number {
  const match = /translateY\((-?[\d.]+)px\)/.exec(stage.style.transform);
  return match ? Number(match[1]) : 0;
}

/** Drags `photo` from y=0 through `path` ([t, y] pairs), then releases. */
function drag(
  photo: Element,
  path: Array<[number, number]>,
  release: [number, number] | null,
) {
  photo.dispatchEvent(pointer('pointerdown', 0, 0));
  for (const [t, y] of path) photo.dispatchEvent(pointer('pointermove', t, y));
  if (release)
    photo.dispatchEvent(pointer('pointerup', release[0], release[1]));
}

it('follows the finger 1:1 and fades the scrim with the same offset', () => {
  const { stage, photo, scrim } = setup();
  drag(
    photo,
    [
      [16, 10],
      [32, 60],
    ],
    null,
  );
  frames(16);
  expect(offset(stage)).toBe(60);
  expect(Number(scrim.style.opacity)).toBeCloseTo(1 - 60 / window.innerHeight);
});

it('rubber-bands upward instead of following past rest', () => {
  const { stage, photo } = setup();
  drag(
    photo,
    [
      [16, -10],
      [32, -100],
    ],
    null,
  );
  frames(16);
  expect(offset(stage)).toBeLessThan(0);
  expect(offset(stage)).toBeGreaterThan(-49);
});

it('closes on a short downward fling', () => {
  const { stage, photo, onClose } = setup();
  // 60 px in 40 ms: 1.5 px/ms, far below the distance threshold.
  drag(
    photo,
    [
      [16, 10],
      [32, 40],
    ],
    [40, 60],
  );
  expect(onClose).not.toHaveBeenCalled();
  frames(1000);
  expect(onClose).toHaveBeenCalledOnce();
  expect(offset(stage)).toBe(window.innerHeight);
});

it('closes on distance after a slow pull', () => {
  const { photo, onClose } = setup();
  drag(
    photo,
    [
      [100, 50],
      [400, 150],
      [800, 200],
    ],
    [900, 200],
  );
  frames(1000);
  expect(onClose).toHaveBeenCalledOnce();
});

it('returns to rest on a slow short pull', () => {
  const { stage, photo, scrim, onClose } = setup();
  drag(
    photo,
    [
      [100, 20],
      [400, 50],
    ],
    [600, 50],
  );
  frames(1000);
  expect(onClose).not.toHaveBeenCalled();
  expect(offset(stage)).toBe(0);
  expect(scrim.style.opacity).toBe('');
});

it('leaves horizontal swipes to the native carousel', () => {
  const { stage, photo } = setup();
  photo.dispatchEvent(pointer('pointerdown', 0, 0));
  photo.dispatchEvent(pointer('pointermove', 16, 2, { x: 40 }));
  photo.dispatchEvent(pointer('pointermove', 32, 60, { x: 60 }));
  frames(16);
  expect(offset(stage)).toBe(0);
});

it('ignores a zoomed photo', () => {
  const { stage, photo } = setup();
  stage.dataset.zoomed = 'true';
  drag(
    photo,
    [
      [16, 10],
      [32, 80],
    ],
    null,
  );
  frames(16);
  expect(offset(stage)).toBe(0);
});

it('can be caught while it returns and keeps tracking from there', () => {
  const { stage, photo } = setup();
  drag(
    photo,
    [
      [100, 20],
      [400, 90],
    ],
    [600, 90],
  );
  frames(50);
  const caught = offset(stage);
  expect(caught).toBeGreaterThan(0);
  expect(caught).toBeLessThan(90);
  // A new grab stops the return where it is: no jump.
  photo.dispatchEvent(pointer('pointerdown', 700, 300));
  frames(100);
  expect(offset(stage)).toBe(caught);
  photo.dispatchEvent(pointer('pointermove', 716, 310));
  frames(16);
  expect(offset(stage)).toBeCloseTo(caught + 10);
});

it('keeps tracking with reduced motion and settles at once', () => {
  reduced.restore();
  reduced = installReducedMotion(true);
  const { stage, photo, onClose } = setup();
  drag(
    photo,
    [
      [100, 20],
      [200, 70],
    ],
    null,
  );
  frames(16);
  expect(offset(stage)).toBe(70);
  photo.dispatchEvent(pointer('pointerup', 400, 70));
  expect(offset(stage)).toBe(0);
  expect(onClose).not.toHaveBeenCalled();
});

it('gives the photo back when a second finger starts a pinch', () => {
  const { stage, photo, onClose } = setup();
  drag(
    photo,
    [
      [16, 10],
      [32, 60],
    ],
    null,
  );
  photo.dispatchEvent(pointer('pointerdown', 40, 60, { id: 2 }));
  frames(1000);
  expect(offset(stage)).toBe(0);
  expect(onClose).not.toHaveBeenCalled();
});
