/**
 * The garden's game HUD (cozy rework): the two partners as lanterns in the
 * top corners (lit when they were in the garden today) and, between them in
 * the sky, the flight band: a dotted arc with the messenger that the distance
 * calls for (bird, ladybug, bee or balloon) and the distance on a paper tag.
 * Sending a seed flies the messenger along the arc (#2166: the band is
 * revealed first, so the flight is seen). The HUD never shakes with the world.
 */
import { type RefObject, useEffect, useRef } from 'react';
import type { GardenFlight } from '../client/garden';
import { messengerIcon } from '../garden-world/icons';
import { useTranslation } from '../i18n';
import { PersonIdentity } from './PersonIdentity';

/** The flight's base duration; the distance scales it (same as the page). */
const FLIGHT_BASE_MS = 1400;

export function GardenHud({
  bandRef,
  names,
  avatars,
  lit,
  flight,
  distanceLabel,
  flying,
  sound,
  onSound,
}: {
  bandRef: RefObject<HTMLDivElement | null>;
  names: { own: string; partner: string };
  avatars: { own: string | null; partner: string | null };
  lit: { own: boolean; partner: boolean };
  flight: GardenFlight;
  distanceLabel: string | null;
  flying: { direction: 'toPartner' | 'toMe'; key: number } | null;
  sound: boolean;
  onSound: (enabled: boolean) => void;
}) {
  const { t } = useTranslation();
  const traveller = useRef<HTMLSpanElement | null>(null);
  // A higher arc for a longer way, as on the earlier band.
  const lift = 18 + flight.arcHeight * 26;

  useEffect(() => {
    const element = traveller.current;
    if (!flying || !element) return;
    const duration = FLIGHT_BASE_MS * flight.durationScale;
    const start = performance.now();
    let frame = 0;
    const [x0, x1] = flying.direction === 'toPartner' ? [0, 100] : [100, 0];
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / duration);
      const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      const x = x0 + (x1 - x0) * e;
      const y = -Math.sin(e * Math.PI) * lift;
      element.style.left = `${x}%`;
      element.style.transform = `translate(-50%, ${y.toFixed(1)}px) scaleX(${flying.direction === 'toMe' ? -1 : 1})`;
      element.dataset.flying = k < 1 ? flying.direction : '';
      if (k < 1) frame = window.requestAnimationFrame(step);
      else {
        // Lands back on the middle of the arc, resting.
        element.style.left = '50%';
        element.style.transform = `translate(-50%, ${-lift}px)`;
      }
    };
    frame = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(frame);
  }, [flying, flight.durationScale, lift]);

  return (
    <div className="garden-hud">
      <div className="garden-hud-band" ref={bandRef}>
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
            style={{ left: '50%', transform: `translate(-50%, ${-lift}px)` }}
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
        {distanceLabel ? (
          <span className="garden-hud-distance">{distanceLabel}</span>
        ) : null}
      </div>
      <button
        type="button"
        className={`garden-pebble garden-hud-sound${sound ? ' is-on' : ''}`}
        aria-pressed={sound}
        aria-label={t('games.garden.story.feedback.sound')}
        onClick={() => onSound(!sound)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M4 9.5h3.2L12 5.6v12.8l-4.8-3.9H4z" />
          {sound ? (
            <path
              d="M15.2 9.2a4 4 0 0 1 0 5.6M17.6 6.8a7.4 7.4 0 0 1 0 10.4"
              fill="none"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          ) : (
            <path
              d="M15.5 9.5l5 5m0-5l-5 5"
              fill="none"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          )}
        </svg>
      </button>
    </div>
  );
}
