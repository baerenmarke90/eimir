// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type FakeMediaQuery,
  installFakeAnimate,
  installReducedMotion,
} from '../__fixtures__/fakeAnimation';
import { attachSwipeDismiss } from './swipeDismiss';

let fake: ReturnType<typeof installFakeAnimate>;
let reduced: FakeMediaQuery;

beforeEach(() => {
  fake = installFakeAnimate();
  reduced = installReducedMotion(false);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    callback(0);
    return 1;
  });
});

afterEach(() => {
  fake.restore();
  reduced.restore();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

function pointer(type: string, t: number, x: number, y: number): PointerEvent {
  const event = new Event(type, { bubbles: true }) as PointerEvent;
  Object.defineProperties(event, {
    pointerId: { value: 1 },
    clientX: { value: x },
    clientY: { value: y },
    timeStamp: { value: t },
    button: { value: 0 },
  });
  return event;
}

function surface() {
  const element = document.createElement('div');
  Object.defineProperties(element, {
    offsetHeight: { value: 56 },
    offsetWidth: { value: 300 },
  });
  element.style.bottom = '24px';
  document.body.append(element);
  const onDismiss = vi.fn();
  const onDragStart = vi.fn();
  const onDragEnd = vi.fn();
  const swipe = attachSwipeDismiss(element, {
    onDismiss,
    onDragStart,
    onDragEnd,
  });
  const drag = (points: Array<[number, number, number]>) => {
    const [t0, x0, y0] = points[0];
    element.dispatchEvent(pointer('pointerdown', t0, x0, y0));
    for (const [t, x, y] of points.slice(1, -1))
      element.dispatchEvent(pointer('pointermove', t, x, y));
    const [t, x, y] = points[points.length - 1];
    element.dispatchEvent(pointer('pointermove', t, x, y));
    element.dispatchEvent(pointer('pointerup', t + 4, x, y));
  };
  return { element, swipe, onDismiss, onDragStart, onDragEnd, drag };
}

describe('attachSwipeDismiss', () => {
  it('slides down off screen past the distance and dismisses once gone', async () => {
    const { element, onDismiss, onDragStart, onDragEnd, drag } = surface();
    drag([
      [0, 100, 500],
      [40, 100, 530],
      [80, 100, 560],
      [120, 100, 580],
    ]);
    expect(onDragStart).toHaveBeenCalledTimes(1);
    expect(onDragEnd).toHaveBeenCalledTimes(1);
    // Height, the gap below it and a margin for the shadow.
    expect(element.style.transform).toBe('translateY(104px)');
    expect(onDismiss).not.toHaveBeenCalled();
    fake.animations[0].finish();
    await fake.animations[0].finished;
    await Promise.resolve();
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('springs back below the distance and keeps the surface', () => {
    const { element, onDismiss, drag } = surface();
    drag([
      [0, 100, 500],
      [60, 100, 512],
      [120, 100, 520],
    ]);
    expect(element.style.transform).toBe('translateY(0px)');
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('leaves sideways to the side it was swiped to', () => {
    const { element, drag } = surface();
    drag([
      [0, 200, 500],
      [40, 150, 501],
      [80, 100, 502],
      [120, 60, 502],
    ]);
    expect(element.style.transform).toMatch(/^translateX\(-\d+(\.\d+)?px\)$/);
  });

  it('moves along one axis only: the first to claim owns the gesture', () => {
    const { element, drag } = surface();
    drag([
      [0, 100, 500],
      [40, 100, 540],
      [80, 160, 590],
    ]);
    expect(element.style.transform).toMatch(/^translateY\(/);
  });

  it('dismisses at once without the slide with reduced motion', () => {
    reduced.set(true);
    const { onDismiss, drag } = surface();
    drag([
      [0, 100, 500],
      [40, 100, 560],
      [80, 100, 600],
    ]);
    expect(fake.animations).toHaveLength(0);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('does not move up: an upward drag rubber-bands and stays', () => {
    const { onDismiss, drag } = surface();
    drag([
      [0, 100, 500],
      [40, 100, 440],
      [80, 100, 380],
    ]);
    expect(onDismiss).not.toHaveBeenCalled();
  });
});
