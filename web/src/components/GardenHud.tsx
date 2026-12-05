/**
 * The garden's game HUD (cozy rework): the two partners as lanterns in the
 * top corners (lit when they were in the garden today) and, between them in
 * the sky, the flight band: a dotted arc with the messenger that the distance
 * calls for (bird, ladybug, bee or balloon) and the distance on a paper tag.
 * Sending a seed flies the messenger along the arc (#2166: the band is
 * revealed first, so the flight is seen). The HUD never shakes with the world.
 * Sound and full screen live in the page header's menu, not on the scene.
 */
import { type RefObject, useEffect, useRef, useState } from 'react';
import type { GardenFlight } from '../client/garden';
import { messengerIcon } from '../garden-world/icons';
import { run } from '../motion/run';
import { durationMs, easing } from '../motion/tokens';
import { PersonIdentity } from './PersonIdentity';

export function GardenHud({
  bandRef,
  names,
  avatars,
  lit,
  flight,
  flying,
}: {
  bandRef: RefObject<HTMLDivElement | null>;
  names: { own: string; partner: string };
  avatars: { own: string | null; partner: string | null };
  lit: { own: boolean; partner: boolean };
  flight: GardenFlight;
  flying: { direction: 'toPartner' | 'toMe'; key: number } | null;
}) {
  const traveller = useRef<HTMLSpanElement | null>(null);
  // The band appears for a send only: it fades in, the messenger crosses,
  // and it fades out again. Between sends the sky belongs to the garden.
  const [shown, setShown] = useState(false);
  // A higher arc for a longer way, as on the earlier band.
  const lift = 18 + flight.arcHeight * 26;

  useEffect(() => {
    const element = traveller.current;
    if (!flying || !element) return;
    setShown(true);
    // The distance scales the flight's role (Motion Contract 4.8, M1); the
    // page's landing timer reads the same role.
    const duration = durationMs('garden-flight') * flight.durationScale;
    let hide = 0;
    let land = 0;
    let animation: Animation | null = null;
    const flip = flying.direction === 'toMe' ? -1 : 1;
    const finish = () => {
      element.dataset.flying = '';
      element.style.opacity = '0';
      hide = window.setTimeout(() => setShown(false), 400);
    };
    // A short beat after the band fades in, the messenger takes off.
    const takeOff = window.setTimeout(() => {
      // The messenger crosses the band with `translate`, never `left` (M6),
      // measured once at take-off; the arc rises with the same eased progress.
      const span = element.parentElement?.getBoundingClientRect().width ?? 0;
      const [x0, x1] = flying.direction === 'toPartner' ? [0, span] : [span, 0];
      const pose = (e: number) =>
        `translate(${(x0 + (x1 - x0) * e).toFixed(1)}px, ${(-Math.sin(e * Math.PI) * lift).toFixed(1)}px) translateX(-50%) scaleX(${flip})`;
      const frames: Keyframe[] = [];
      for (let i = 0; i <= 24; i += 1) frames.push({ transform: pose(i / 24) });
      element.style.left = '0%';
      element.style.opacity = '1';
      element.dataset.flying = flying.direction;
      // The messenger rests at its landing pose under the animation (M11).
      element.style.transform = pose(1);
      animation = run(element, frames, {
        duration,
        easing: easing('travel'),
        channel: 'flight',
        willChange: 'transform',
      });
      if (animation) animation.finished.then(finish, () => undefined);
      else land = window.setTimeout(finish, duration);
    }, 250);
    return () => {
      window.clearTimeout(takeOff);
      window.clearTimeout(hide);
      window.clearTimeout(land);
      animation?.cancel();
    };
  }, [flying, flight.durationScale, lift]);

  return (
    <div className="garden-hud">
      <div
        className={`garden-hud-band garden-band${shown ? ' is-shown' : ''}`}
        aria-hidden="true"
        ref={bandRef}
      >
        <span
          className={`garden-hud-lantern person-role-own${lit.own ? ' is-lit' : ''}`}
        >
          <span className="garden-hud-lantern-glass">
            <PersonIdentity
              displayName={names.own}
              imageUrl={avatars.own}
              size="small"
              showName={false}
              imageAlt={names.own}
              fallbackAlt={names.own}
            />
          </span>
        </span>
        <span className="garden-hud-arc" aria-hidden="true">
          <svg
            viewBox="0 0 100 30"
            preserveAspectRatio="none"
            focusable="false"
            aria-hidden="true"
          >
            <path
              d={`M0 28 Q50 ${(28 - lift * 1.1).toFixed(1)} 100 28`}
              fill="none"
              strokeWidth="1.6"
              strokeDasharray="2 4"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          <span
            ref={traveller}
            className="garden-hud-messenger"
            data-testid="garden-messenger"
            data-messenger={flight.messenger}
            style={{ left: '0%', opacity: 0, transform: 'translate(-50%, 0)' }}
          >
            <img
              src={messengerIcon(flight.messenger)}
              alt=""
              draggable={false}
            />
          </span>
        </span>
        <span
          className={`garden-hud-lantern person-role-partner${lit.partner ? ' is-lit' : ''}`}
        >
          <span className="garden-hud-lantern-glass">
            <PersonIdentity
              displayName={names.partner}
              imageUrl={avatars.partner}
              size="small"
              showName={false}
              imageAlt={names.partner}
              fallbackAlt={names.partner}
            />
          </span>
        </span>
      </div>
    </div>
  );
}
