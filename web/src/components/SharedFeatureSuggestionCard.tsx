import type { SpaceConfigurationSuggestionView } from '../api/generated/models/SpaceConfigurationSuggestionView';
import type { Suggested } from '../client/spaceSuggestion';
import { type TranslateText, useTranslation } from '../i18n';
import { personInitials } from './PersonIdentity';

const TITLES = {
  SUPPORT_GESTURES: 'profileIdentity.supportGesturesTitle',
  SHARED_ACHIEVEMENTS: 'profileIdentity.sharedAchievementsTitle',
  VIBE_CHECK: 'profileIdentity.vibeCheckTitle',
  ENERGY_CHECK_IN: 'profileIdentity.energyCheckInTitle',
  VISIBILITY: 'profileIdentity.visibilityTitle',
} as const;

const VALUES = {
  ON: 'profileIdentity.spaceModuleOn',
  OFF: 'profileIdentity.spaceModuleOff',
  IMMEDIATE: 'profileIdentity.visibilityImmediate',
  MUTUAL_REVEAL: 'profileIdentity.visibilityMutualReveal',
} as const;

export const suggestedTitle = (feature: Suggested['feature']) =>
  TITLES[feature];

export const suggestedValue = (t: TranslateText, value: Suggested['value']) =>
  t(VALUES[value]);

/** What is suggested, as one line. */
export function suggestedLine(
  t: TranslateText,
  { feature, value }: Suggested,
): string {
  const title = t(TITLES[feature]);
  if (feature === 'VISIBILITY')
    return t('sharedSuggestions.visibility', {
      title,
      mode: suggestedValue(t, value),
    });
  return t(
    value === 'ON' ? 'sharedSuggestions.turnOn' : 'sharedSuggestions.turnOff',
    { title },
  );
}

/** The partner's suggestion on top of the page, or the answer to the own one. */
export function SharedFeatureSuggestionCard({
  suggestion,
  name,
  disabled,
  onAccept,
  onDecline,
  onWithdraw,
}: {
  suggestion: SpaceConfigurationSuggestionView;
  /** The other person. */
  name: string;
  disabled: boolean;
  onAccept: () => void;
  onDecline: () => void;
  onWithdraw: () => void;
}) {
  const { t } = useTranslation();
  const line = suggestedLine(t, suggestion);
  const { status, suggestedByMe } = suggestion;
  const answered = status !== 'OPEN';
  const lead = !suggestedByMe
    ? t('sharedSuggestions.asks', { name })
    : answered
      ? t(`sharedSuggestions.${status}`, { name })
      : t('sharedSuggestions.waiting', { name });
  return (
    <section className="shared-suggestion" aria-label={lead}>
      <div className="shared-suggestion-head">
        {suggestedByMe && !answered ? null : (
          <span className="shared-suggestion-face" aria-hidden="true">
            {personInitials(name)}
          </span>
        )}
        <div>
          <p className="shared-suggestion-lead">{lead}</p>
          <p className="shared-suggestion-line">{line}</p>
        </div>
      </div>
      {suggestedByMe ? (
        <button
          type="button"
          className="tertiary shared-suggestion-quiet"
          disabled={disabled}
          onClick={onWithdraw}
        >
          {t(
            answered ? 'sharedSuggestions.seen' : 'sharedSuggestions.withdraw',
          )}
        </button>
      ) : (
        <div className="shared-suggestion-actions">
          <button type="button" disabled={disabled} onClick={onAccept}>
            {t('sharedSuggestions.accept')}
          </button>
          <button
            type="button"
            className="secondary"
            disabled={disabled}
            onClick={onDecline}
          >
            {t('sharedSuggestions.decline')}
          </button>
        </div>
      )}
    </section>
  );
}
