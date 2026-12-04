// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_ROLES,
  type FakeMediaQuery,
  installFakeAnimate,
  installReducedMotion,
  setMotionRoles,
} from './__fixtures__/fakeAnimation';
import { usePresentationPresence } from './presence';
import { captureSurface, handOffSurface } from './surfaceHandoff';

const EXIT_EASING = 'cubic-bezier(0.4, 0, 1, 1)';

type FakeCssAnimation = {
  animationName: string;
  playState: AnimationPlayState;
  timeline: AnimationTimeline | null;
  currentTime: number;
  effect: {
    target: Element;
    pseudoElement: string | null;
    getComputedTiming: () => { progress: number; duration: number };
  };
};

function cssAnimation(
  target: Element,
  animationName: string,
  { progress = 0, duration = 280, pseudoElement = null as string | null } = {},
): FakeCssAnimation {
  return {
    animationName,
    playState: 'running',
    timeline: document.timeline,
    currentTime: 0,
    effect: {
      target,
      pseudoElement,
      getComputedTiming: () => ({ progress, duration }),
    },
  };
}

/** `getAnimations` answers the old list first, then the new one. */
function stubAnimations(
  element: Element,
  ...lists: FakeCssAnimation[][]
): ReturnType<typeof vi.fn> {
  const getAnimations = vi.fn(() => lists.shift() ?? []);
  Object.defineProperty(element, 'getAnimations', {
    configurable: true,
    value: getAnimations,
  });
  return getAnimations;
}

let reducedMotion: FakeMediaQuery;
let fakeAnimate: ReturnType<typeof installFakeAnimate>;
let restoreRoles: () => void;

beforeEach(() => {
  reducedMotion = installReducedMotion(false);
  fakeAnimate = installFakeAnimate();
  restoreRoles = setMotionRoles({
    ...DEFAULT_ROLES,
    '--easing-exit': EXIT_EASING,
  });
  vi.spyOn(window, 'getComputedStyle').mockImplementation(
    () =>
      ({
        translate: '0px 120px',
        opacity: '1',
        getPropertyValue: (name: string) =>
          document.documentElement.style.getPropertyValue(name),
      }) as unknown as CSSStyleDeclaration,
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  restoreRoles();
  fakeAnimate.restore();
  reducedMotion.restore();
});

describe('surface handoff', () => {
  it('continues an interrupted exit from where it stood', () => {
    const element = document.createElement('div');
    const next = cssAnimation(element, 'eimir-motion-surface-in');
    stubAnimations(
      element,
      [cssAnimation(element, 'eimir-motion-surface-out', { progress: 0.4 })],
      [next],
    );

    const snapshot = captureSurface(element);
    handOffSurface(element, snapshot, 'enter');

    expect(next.currentTime).toBeCloseTo(168);
    expect(fakeAnimate.animations).toHaveLength(1);
    const [overlay] = fakeAnimate.animations;
    expect(overlay.keyframes).toEqual([
      { translate: '0px 120px', opacity: '1', offset: 0 },
    ]);
    expect(overlay.options.duration).toBeCloseTo(112);
    expect(overlay.options.easing).toBe(DEFAULT_ROLES['--easing-enter']);
  });

  it('closes an interrupted entrance from where it stood', () => {
    const element = document.createElement('div');
    const next = cssAnimation(element, 'eimir-motion-surface-out', {
      duration: 180,
    });
    stubAnimations(
      element,
      [cssAnimation(element, 'eimir-motion-surface-in', { progress: 0.5 })],
      [next],
    );

    handOffSurface(element, captureSurface(element), 'exit');

    expect(next.currentTime).toBeCloseTo(90);
    expect(fakeAnimate.animations).toHaveLength(1);
    expect(fakeAnimate.animations[0].options.duration).toBeCloseTo(90);
    expect(fakeAnimate.animations[0].options.easing).toBe(EXIT_EASING);
  });

  it('only seeks a pseudo-element backdrop', () => {
    const element = document.createElement('dialog');
    const next = cssAnimation(element, 'eimir-motion-backdrop-in', {
      pseudoElement: '::backdrop',
    });
    stubAnimations(
      element,
      [
        cssAnimation(element, 'eimir-motion-backdrop-out', {
          progress: 0.5,
          pseudoElement: '::backdrop',
        }),
      ],
      [next],
    );

    handOffSurface(element, captureSurface(element), 'enter');

    expect(next.currentTime).toBeCloseTo(140);
    expect(fakeAnimate.animations).toHaveLength(0);
  });

  it('ignores other animations, other timelines and reduced motion', () => {
    const element = document.createElement('div');
    const otherName = cssAnimation(element, 'eimir-motion-enter-fade');
    const otherTimeline = {
      ...cssAnimation(element, 'eimir-motion-surface-in'),
      timeline: {} as AnimationTimeline,
    };
    stubAnimations(
      element,
      [
        cssAnimation(element, 'eimir-motion-enter-fade', { progress: 0.5 }),
        {
          ...cssAnimation(element, 'eimir-motion-surface-out', {
            progress: 0.5,
          }),
          timeline: {} as AnimationTimeline,
        },
      ],
      [otherName, otherTimeline],
    );
    expect(captureSurface(element)).toEqual([]);

    const reduced = document.createElement('div');
    const reducedNext = cssAnimation(reduced, 'eimir-motion-surface-in');
    const getAnimations = stubAnimations(
      reduced,
      [cssAnimation(reduced, 'eimir-motion-surface-out', { progress: 0.5 })],
      [reducedNext],
    );
    reducedMotion.set(true);
    const snapshot = captureSurface(reduced);
    handOffSurface(
      reduced,
      [
        {
          target: reduced,
          pseudoElement: null,
          progress: 0.5,
          translate: '0px',
          opacity: '1',
        },
      ],
      'enter',
    );

    expect(snapshot).toEqual([]);
    expect(getAnimations).not.toHaveBeenCalled();
    expect(otherName.currentTime).toBe(0);
    expect(otherTimeline.currentTime).toBe(0);
    expect(reducedNext.currentTime).toBe(0);
    expect(fakeAnimate.animations).toHaveLength(0);
  });
});

function Surface({ open }: { open: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  usePresentationPresence(open, ref);
  return <div ref={ref} data-testid="surface" />;
}

describe('presence with a surface ref', () => {
  it('measures the running surface before it writes data-presence', () => {
    const order: string[] = [];
    const getAnimations = vi.fn(() => {
      order.push(
        `measure:${document.querySelector('[data-testid="surface"]')?.getAttribute('data-presence')}`,
      );
      return [];
    });
    Object.defineProperty(Element.prototype, 'getAnimations', {
      configurable: true,
      value: getAnimations,
    });
    try {
      const view = render(<Surface open />);
      const surface = view.getByTestId('surface');
      expect(surface.getAttribute('data-presence')).toBe('open');
      // The first write has nothing running to measure.
      expect(order).toEqual([]);

      act(() => view.rerender(<Surface open={false} />));
      expect(surface.getAttribute('data-presence')).toBe('exiting');
      expect(order[0]).toBe('measure:open');

      act(() => view.rerender(<Surface open />));
      expect(surface.getAttribute('data-presence')).toBe('open');
      expect(order).toContain('measure:exiting');
    } finally {
      delete (Element.prototype as { getAnimations?: unknown }).getAnimations;
    }
  });
});
