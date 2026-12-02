/**
 * The garden's game HUD (cozy rework): the two partners as lanterns in the
 * top corners (lit when they were in the garden today), the distance on a
 * paper tag between them, and a sound pebble. It sits on the world and never
 * shakes with it.
 */
import { useTranslation } from '../i18n';
import { PersonIdentity } from './PersonIdentity';

export function GardenHud({
  names,
  avatars,
  lit,
  distanceLabel,
  flying,
  sound,
  onSound,
}: {
  names: { own: string; partner: string };
  avatars: { own: string | null; partner: string | null };
  lit: { own: boolean; partner: boolean };
  distanceLabel: string | null;
  flying: { direction: 'toPartner' | 'toMe'; key: number } | null;
  sound: boolean;
  onSound: (enabled: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="garden-hud">
      {(['own', 'partner'] as const).map((who) => (
        <span
          key={who}
          className={`garden-hud-lantern person-role-${who}${lit[who] ? ' is-lit' : ''}`}
        >
          <span className="garden-hud-lantern-glass">
            <PersonIdentity
              displayName={names[who]}
              imageUrl={avatars[who]}
              size="small"
              showName={false}
              imageAlt={names[who]}
              fallbackAlt={names[who]}
            />
          </span>
        </span>
      ))}
      {distanceLabel ? (
        <span className="garden-hud-distance">{distanceLabel}</span>
      ) : null}
      <span
        className="visually-hidden"
        data-testid="garden-messenger"
        data-flying={flying ? flying.direction : undefined}
      />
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
