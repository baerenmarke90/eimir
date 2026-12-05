/**
 * The arrival of the partner's shared day on Wir.
 *
 * When the partner's feeling, battery or note is new or changed since this
 * device last saw it, the values arrive in ONE movement: they set off small
 * from the partner's portrait and fly together into their places in the
 * partner's half of the day band, which settles in once. They never wait over
 * the portrait, so the face stays free. A single battery or note only settles
 * in place.
 *
 * The movement is decoration only: hidden from assistive technology, no
 * pointer events, never blocking, and absent with reduced motion. Every
 * duration and easing comes from the generated motion roles.
 */

import {
  animateFlight,
  centre,
  landingScale,
  openFlightLayer,
  type Point,
  pulseRing,
  scatterDots,
} from '../motion/flight';
import { run } from '../motion/run';
import type { FlightKind } from './sendFlight';

export interface ArrivalItem {
  kind: FlightKind;
  /** The badge slot the value lands in; its glyph is what travels. */
  slot: () => Element | null;
}

export interface ArrivalHooks {
  /** A value reached its place; reveal the slot now. */
  onLand: (kind: FlightKind) => void;
}

export interface PartnerArrival {
  /** Resolves when the movement is over and every element is gone. */
  done: Promise<void>;
  /** Drop everything at once, e.g. when the screen is left. */
  cancel: () => void;
}

/** Whether the values travel or only settle in place. */
export function arrivalMode(kinds: readonly FlightKind[]): 'travel' | 'settle' {
  return kinds.length === 1 && kinds[0] !== 'vibe' ? 'settle' : 'travel';
}

const SCALE_AT_START = 0.2;

/**
 * Elements that stay in the layout (the avatar, the badge, a badge slot) take
 * their landing beat on this channel of the motion runner; the ghosts in the
 * flight layer animate through `animateFlight`.
 */
const LANDING_CHANNEL = 'flight-landing';

/** The glyph of the slot itself, never the one of a farewelling old value. */
function cloneGlyph(slot: Element): Node | null {
  const own =
    slot instanceof SVGSVGElement
      ? slot
      : Array.from(slot.children).find(
          (child): child is SVGSVGElement => child instanceof SVGSVGElement,
        );
  const glyph = own ?? slot.querySelector('svg');
  return glyph ? glyph.cloneNode(true) : null;
}

export function startPartnerArrival(
  input: {
    /** The partner's portrait; without one the values rise from the band. */
    origin: Element | null;
    badge: Element | null;
    items: ArrivalItem[];
  },
  hooks: ArrivalHooks,
): PartnerArrival | null {
  const { badge, items } = input;
  if (items.length === 0 || !badge) return null;
  // A portrait that is not laid out (a design without photos) is no origin.
  const originRect = input.origin?.getBoundingClientRect();
  const portrait =
    input.origin && originRect && originRect.width > 0 ? input.origin : null;
  const opened = openFlightLayer(badge, () => cancel());
  if (!opened) return null;
  const { layer, roles, track, dispose: disposeLayer } = opened;
  const kinds = items.map((item) => item.kind);
  const mode = arrivalMode(kinds);
  let cancelled = false;
  /** The movement itself, beside the layer's own pieces. */
  const moving: Array<Animation | null> = [];
  const cancel = () => {
    if (cancelled) return;
    cancelled = true;
    for (const animation of moving) animation?.cancel();
    disposeLayer();
  };

  const startRect = (portrait ?? badge).getBoundingClientRect();
  const start = centre(startRect);
  const pulseBadge = (strength: number) => {
    track(
      run(
        badge,
        [
          { transform: 'scale(0.85)' },
          { transform: `scale(${strength})`, offset: 0.45 },
          { transform: 'scale(0.96)', offset: 0.75 },
          { transform: 'scale(1)' },
        ],
        {
          duration: roles.landing,
          easing: roles.standard,
          channel: LANDING_CHANNEL,
        },
      ),
    );
  };
  const celebrate = () => {
    // Around the values, not the whole half of the band.
    const rect = (badge.firstElementChild ?? badge).getBoundingClientRect();
    pulseRing(layer, rect, roles, 1.9);
    scatterDots(layer, centre(rect), roles, 10);
  };

  if (mode === 'settle') {
    // One battery or one note: it settles in its place without travelling.
    const [item] = items;
    const slot = item.slot();
    const finish = () => {
      if (cancelled) return;
      disposeLayer();
    };
    if (!slot) {
      disposeLayer();
      return null;
    }
    pulseBadge(1.05);
    const motions =
      item.kind === 'energy'
        ? [
            run(slot, [{ opacity: 0 }, { opacity: 1 }], {
              duration: roles.valueSettle,
              easing: roles.standard,
              channel: LANDING_CHANNEL,
            }),
            // The level charges from the left on its filled layer (M6). One
            // keyframe: it ends at the level the stylesheet gives the fill.
            run(
              slot.querySelector('.daily-energy-battery-fill'),
              [{ transform: 'scaleX(0)' }],
              {
                duration: roles.valueSettle,
                easing: roles.standard,
                channel: LANDING_CHANNEL,
              },
            ),
          ]
        : [
            run(
              slot,
              [
                { transform: 'scale(0.9) rotate(-12deg)', opacity: 0 },
                {
                  transform: 'scale(1.12) rotate(6deg)',
                  opacity: 1,
                  offset: 0.5,
                },
                { transform: 'scale(1) rotate(0)', opacity: 1 },
              ],
              {
                duration: roles.landing,
                easing: roles.standard,
                channel: LANDING_CHANNEL,
              },
            ),
          ];
    moving.push(...motions);
    pulseRing(layer, slot.getBoundingClientRect(), roles, 2.2);
    return {
      done: Promise.all(
        motions.map((motion) => motion?.finished ?? Promise.resolve()),
      ).then(finish, finish),
      cancel,
    };
  }

  if (portrait)
    track(
      run(
        portrait,
        [
          { transform: 'scale(1)' },
          { transform: 'scale(1.07)', offset: 0.35 },
          { transform: 'scale(1)' },
        ],
        {
          duration: roles.landing,
          easing: roles.standard,
          channel: LANDING_CHANNEL,
        },
      ),
    );

  // One movement without a stop: appear small at the origin, then travel.
  const total = roles.context + roles.flight;
  const shown = roles.context / 2 / total;
  let landedCount = 0;

  const flights = items.flatMap((item, index) => {
    const slot = item.slot();
    const glyph = slot ? cloneGlyph(slot) : null;
    if (!slot || !glyph) return [];
    const element = document.createElement('div');
    element.className = `wir-checkin-flight-ghost is-arrival is-${item.kind}`;
    element.setAttribute('aria-hidden', 'true');
    element.append(glyph);
    layer.append(element);
    element.style.left = `${start.x - element.offsetWidth / 2}px`;
    element.style.top = `${start.y - element.offsetHeight / 2}px`;
    const slotRect = slot.getBoundingClientRect();
    const end: Point = centre(slotRect);
    const landing = landingScale(element.offsetWidth, slotRect.width);
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const animation = animateFlight(
      element,
      [
        {
          transform: `translate(0px, 0px) scale(${SCALE_AT_START})`,
          opacity: 0,
          easing: roles.enter,
        },
        {
          transform: `translate(${dx * shown}px, ${dy * shown}px) scale(${
            SCALE_AT_START + (landing - SCALE_AT_START) * shown
          })`,
          opacity: 1,
          offset: shown,
          easing: roles.standard,
        },
        {
          transform: `translate(${dx}px, ${dy}px) scale(${landing})`,
          opacity: 1,
        },
      ],
      { duration: total, delay: index * roles.stagger, fill: 'forwards' },
    );
    moving.push(animation);
    return [
      (animation?.finished ?? Promise.resolve()).then(
        () => {
          if (cancelled) return;
          element.remove();
          hooks.onLand(item.kind);
          landedCount += 1;
          if (landedCount === 1) pulseBadge(1.06);
          if (landedCount === items.length) celebrate();
        },
        () => element.remove(),
      ),
    ];
  });

  if (flights.length === 0) {
    disposeLayer();
    return null;
  }
  // A changed feeling: the old face, kept in its place by the caller, shrinks
  // away while the new one rises. Looked up after the caller rendered it.
  queueMicrotask(() => {
    if (cancelled) return;
    const slot = items.find((item) => item.kind === 'vibe')?.slot();
    const farewell = slot?.querySelector('[data-flight-farewell]');
    // The old face is decoration the caller removes once the new one landed,
    // so it may hold its last frame until then.
    if (!farewell) return;
    track(
      animateFlight(
        farewell,
        [
          { transform: 'scale(1)', opacity: 1 },
          { transform: 'scale(0.9)', opacity: 0 },
        ],
        {
          duration: roles.tail,
          easing: roles.standard,
          fill: 'forwards',
        },
      ),
    );
  });
  const done = Promise.all(flights).then(() => {
    if (!cancelled) disposeLayer();
  });
  return {
    done,
    cancel,
  };
}
