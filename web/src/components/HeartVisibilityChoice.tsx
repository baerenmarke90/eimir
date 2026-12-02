import { useRef, useState } from 'react';
import { ContentVisibility } from '../api/generated/models/ContentVisibility';
import { usePartnerText } from '../client/partnerNickname';
import { useTranslation } from '../i18n';
import { EimirIcon } from './EimirIcon';
import { ShortTaskSheet } from './ShortTaskSheet';
import { VisibilityBadge, VisibilityGlyph } from './VisibilityBadge';

type ContentVisibilityValue =
  (typeof ContentVisibility)[keyof typeof ContentVisibility];

/** Who sees a feeling: both of you, or only the author. */
export function HeartVisibilityChoice({
  value,
  onChange,
  disabled = false,
  formId,
  readOnly = false,
}: {
  readOnly?: boolean;
  value: ContentVisibilityValue;
  onChange: (value: ContentVisibilityValue) => void;
  disabled?: boolean;
  formId?: string;
}) {
  const { t } = useTranslation();
  const partnerText = usePartnerText();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  if (readOnly)
    return <VisibilityBadge visibility={value} size="small" variant="subtle" />;
  return (
    <div className="composer-audience">
      {formId ? (
        <input type="hidden" name="visibility" form={formId} value={value} />
      ) : null}
      <button
        ref={trigger}
        type="button"
        className="heart-visibility-pill tertiary"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${t('heartMomentProduct.visibilityLabel')}: ${t(value === ContentVisibility.PRIVATE ? 'heartMomentProduct.visibilityPrivate' : 'heartMomentProduct.visibilityShared')}`}
        onClick={() => setOpen(true)}
      >
        <VisibilityGlyph visibility={value} />
        <span>
          {t(
            value === ContentVisibility.PRIVATE
              ? 'heartMomentProduct.visibilityPrivate'
              : 'heartMomentProduct.visibilityShared',
          )}
        </span>
        <EimirIcon name="chevron-right" />
      </button>
      <ShortTaskSheet
        open={open}
        title={t('heartMomentProduct.visibilityLabel')}
        className="composer-audience-sheet"
        onClose={() => setOpen(false)}
        restoreFocusRef={trigger}
        isCloseBlocked={disabled}
      >
        <fieldset
          className="heart-moment-create-visibility"
          disabled={disabled}
        >
          <legend className="sr-only">
            {t('heartMomentProduct.visibilityLabel')}
          </legend>
          <div className="heart-moment-create-visibility-options">
            {[ContentVisibility.PRIVATE, ContentVisibility.SHARED].map(
              (visibility) => (
                <label
                  key={visibility}
                  className="heart-moment-create-visibility-option"
                >
                  <input
                    type="radio"
                    name="heart-visibility-choice"
                    aria-label={t(
                      visibility === ContentVisibility.PRIVATE
                        ? 'heartMomentProduct.visibilityPrivate'
                        : 'heartMomentProduct.visibilityShared',
                    )}
                    value={visibility}
                    checked={value === visibility}
                    onChange={(event) => {
                      event.stopPropagation();
                      onChange(visibility);
                      setOpen(false);
                    }}
                  />
                  <VisibilityGlyph visibility={visibility} />
                  <span>
                    <strong>
                      {t(
                        visibility === ContentVisibility.PRIVATE
                          ? 'heartMomentProduct.visibilityPrivate'
                          : 'heartMomentProduct.visibilityShared',
                      )}
                    </strong>
                    <span>
                      {partnerText(
                        visibility === ContentVisibility.PRIVATE
                          ? 'heartMomentProduct.privateHelp'
                          : 'heartMomentProduct.sharedHelp',
                      )}
                    </span>
                  </span>
                </label>
              ),
            )}
          </div>
        </fieldset>
      </ShortTaskSheet>
    </div>
  );
}
