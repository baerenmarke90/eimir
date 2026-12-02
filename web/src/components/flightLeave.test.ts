// @vitest-environment jsdom
/**
 * A flight lives in the top layer, so the kept view it started in does not
 * hide it: every flight ends by itself when that view is left.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_ROLES,
  type FakeAnimation,
  type FakeMediaQuery,
  installFakeAnimate,
  installReducedMotion,
  setMotionRoles,
} from '../motion/__fixtures__/fakeAnimation';
import { startGestureFlight } from './gestureFlight';
import { startPartnerArrival } from './partnerArrival';
import { startPromptFlight } from './promptFlight';
import { startSendFlight } from './sendFlight';
import { playDistanceHop } from './wirDistanceHop';

const RECT = {
  x: 10,
  y: 10,
  left: 10,
  top: 10,
  right: 50,
  bottom: 50,
  width: 40,
  height: 40,
  toJSON: () => ({}),
};

let reduced: FakeMediaQuery;
let clearRoles: () => void;
let animations: FakeAnimation[];
let restoreAnimate: () => void;
let surface: HTMLElement;
let panel: HTMLElement;

beforeEach(() => {
  reduced = installReducedMotion(false);
  clearRoles = setMotionRoles(DEFAULT_ROLES);
  const fake = installFakeAnimate();
  animations = fake.animations;
  restoreAnimate = fake.restore;
  Object.assign(HTMLElement.prototype, {
    getAnimations(this: HTMLElement) {
      return animations.filter((animation) => animation.element === this);
    },
    showPopover: vi.fn(),
    hidePopover: vi.fn(),
  });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
    RECT as DOMRect,
  );
  surface = document.createElement('main');
  panel = document.createElement('div');
  panel.setAttribute('data-primary-tab', '/today');
  panel.innerHTML = `
    <div class="today-hero">
      <span class="partner-avatar" data-own></span>
      <span class="partner-avatar" data-partner>
        <span data-badge><span data-flight-slot="vibe"><svg></svg></span>
        <span data-flight-slot="energy"><svg></svg></span></span>
      </span>
    </div>
    <span class="wir-bridge-line"><svg></svg></span>
    <span data-prompt>Line</span>
    <span data-source><svg></svg></span>`;
  surface.append(panel);
  document.body.append(surface);
});

afterEach(() => {
  restoreAnimate();
  const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
  delete proto.getAnimations;
  delete proto.showPopover;
  delete proto.hidePopover;
  reduced.restore();
  clearRoles();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

const at = (selector: string) =>
  panel.querySelector<HTMLElement>(selector) as HTMLElement;

const landed = vi.fn();

const FLIGHTS: Record<string, () => unknown> = {
  'the partner arrival': () =>
    startPartnerArrival(
      {
        avatar: at('[data-partner]'),
        badge: at('[data-badge]'),
        items: [
          { kind: 'vibe', slot: () => at('[data-flight-slot="vibe"]') },
          { kind: 'energy', slot: () => at('[data-flight-slot="energy"]') },
        ],
      },
      { onLand: landed },
    ),
  'a single arrival that settles in place': () =>
    startPartnerArrival(
      {
        avatar: at('[data-partner]'),
        badge: at('[data-badge]'),
        items: [
          { kind: 'energy', slot: () => at('[data-flight-slot="energy"]') },
        ],
      },
      { onLand: landed },
    ),
  'the send flight': () =>
    startSendFlight(
      [
        {
          kind: 'vibe',
          source: at('[data-source]'),
          target: () => at('[data-flight-slot="vibe"]'),
        },
      ],
      at('[data-own]'),
    ),
  'the prompt flight': () =>
    startPromptFlight(at('[data-prompt]'), at('[data-own]')),
  'the gesture flight': () =>
    startGestureFlight({
      kind: 'KISS',
      source: at('[data-source]'),
      target: at('[data-partner]'),
      own: at('[data-own]'),
    }),
  'the light hop': () => playDistanceHop(panel, 0.5),
};

const LEAVINGS: Record<string, () => void> = {
  'another tab or a task is shown': () => panel.setAttribute('hidden', ''),
  'a swipe starts to move the page': () =>
    surface.setAttribute('data-primary-tab-dragging', 'true'),
};

const layer = () => document.querySelector('[popover]');

for (const [name, start] of Object.entries(FLIGHTS)) {
  describe(name, () => {
    for (const [how, leave] of Object.entries(LEAVINGS)) {
      it(`ends at once when ${how}`, async () => {
        landed.mockClear();
        expect(start()).not.toBeNull();
        expect(layer()).not.toBeNull();
        leave();
        await Promise.resolve();
        expect(layer()).toBeNull();
        expect(document.querySelector('[data-flight-source]')).toBeNull();
        // Nothing goes on for elements that stay in the hidden page either.
        expect(
          animations.filter(
            (animation) =>
              animation.element.isConnected &&
              animation.playState === 'running',
          ),
        ).toEqual([]);
        await new Promise((resolve) => setTimeout(resolve));
        expect(landed).not.toHaveBeenCalled();
      });

      it(`does not start while ${how}`, () => {
        leave();
        expect(start()).toBeNull();
        expect(layer()).toBeNull();
      });
    }

    it('does not return with the view', async () => {
      start();
      panel.setAttribute('hidden', '');
      await Promise.resolve();
      panel.removeAttribute('hidden');
      await new Promise((resolve) => setTimeout(resolve));
      expect(layer()).toBeNull();
    });
  });
}

it('ends the send flight while the server confirmed it already', async () => {
  const flight = FLIGHTS['the send flight']() as ReturnType<
    typeof startSendFlight
  >;
  for (const animation of animations) animation.finish();
  const done = flight?.settle(
    { vibe: true, energy: false, note: false },
    { onLand: landed },
  );
  await new Promise((resolve) => setTimeout(resolve));
  panel.setAttribute('hidden', '');
  await Promise.resolve();
  expect(layer()).toBeNull();
  await done;
});

it('ends the ring in which the prompt line landed', async () => {
  FLIGHTS['the prompt flight']();
  for (const animation of animations) animation.finish();
  await new Promise((resolve) => setTimeout(resolve));
  expect(layer()).not.toBeNull();
  panel.setAttribute('hidden', '');
  await Promise.resolve();
  expect(layer()).toBeNull();
  expect(document.querySelector('[data-flight-source]')).toBeNull();
});
