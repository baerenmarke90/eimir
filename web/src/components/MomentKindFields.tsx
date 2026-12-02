import { useRef, useState } from 'react';
import { ContentVisibility } from '../api/generated/models/ContentVisibility';
import { usePartnerText } from '../client/partnerNickname';
import { useTranslation } from '../i18n';
import { EimirIcon } from './EimirIcon';
import {
  EmotionIcon,
  HEART_EMOTIONS,
  type HeartEmotionValue,
} from './HeartEmotionVisual';
import { HeartVisibilityChoice } from './HeartVisibilityChoice';
import { ShortTaskSheet, type ShortTaskSheetHandle } from './ShortTaskSheet';
import './MomentKindFields.css';

type ContentVisibilityValue =
  (typeof ContentVisibility)[keyof typeof ContentVisibility];

export interface MomentKindValue {
  emotion: HeartEmotionValue | null;
  milestone: boolean;
  visibility: ContentVisibilityValue;
}

/**
 * Feeling or milestone, never both: choosing one releases the other. Only a
 * feeling can stay private, so leaving a private feeling asks first and never
 * shares the moment silently.
 */
export function MomentKindFields({
  value,
  onChange,
  disabled = false,
}: {
  value: MomentKindValue;
  onChange: (next: MomentKindValue) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const partnerText = usePartnerText();
  const [pendingShare, setPendingShare] = useState<MomentKindValue | null>(
    null,
  );
  const sheet = useRef<ShortTaskSheetHandle>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const isPrivate = value.visibility === ContentVisibility.PRIVATE;
  function change(next: MomentKindValue) {
    // Without a feeling a moment is always shared with both.
    const shared = next.emotion
      ? next
      : { ...next, visibility: ContentVisibility.SHARED };
    if (isPrivate && !next.emotion) setPendingShare(shared);
    else onChange(shared);
  }
  return (
    <div className="moment-kind-fields">
      <fieldset className="moment-feeling-choice" disabled={disabled}>
        <legend>{t('momentEditor.feeling')}</legend>
        <div className="moment-kind-chips">
          {HEART_EMOTIONS.map((emotion) => (
            <button
              key={emotion}
              type="button"
              className="moment-kind-chip moment-feeling-chip"
              data-emotion={emotion}
              aria-pressed={value.emotion === emotion}
              onClick={() =>
                change({
                  ...value,
                  emotion: value.emotion === emotion ? null : emotion,
                  milestone: false,
                })
              }
            >
              <span className="heart-emotion-icon" aria-hidden="true">
                <EmotionIcon emotion={emotion} />
              </span>
              {t(`heartEmotion.${emotion}`)}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="moment-kind-chips">
        <button
          type="button"
          className="moment-kind-chip moment-milestone-chip"
          aria-pressed={value.milestone}
          disabled={disabled}
          onClick={() =>
            change({
              ...value,
              milestone: !value.milestone,
              emotion: null,
            })
          }
        >
          <EimirIcon name="meilensteine" />
          {t('momentEditor.milestone')}
        </button>
        {value.emotion ? (
          <HeartVisibilityChoice
            value={value.visibility}
            disabled={disabled}
            onChange={(visibility) => onChange({ ...value, visibility })}
          />
        ) : null}
      </div>
      <ShortTaskSheet
        ref={sheet}
        open={pendingShare !== null}
        role="alertdialog"
        title={partnerText('momentEditor.shareTitle')}
        initialFocusRef={keep}
        onClose={() => setPendingShare(null)}
      >
        <div className="form-actions">
          <button
            type="button"
            className="primary"
            onClick={() => {
              if (pendingShare) onChange(pendingShare);
              setPendingShare(null);
            }}
          >
            {partnerText('momentEditor.share')}
          </button>
          <button
            ref={keep}
            type="button"
            className="secondary"
            onClick={() => setPendingShare(null)}
          >
            {t('common.cancel')}
          </button>
        </div>
      </ShortTaskSheet>
    </div>
  );
}
