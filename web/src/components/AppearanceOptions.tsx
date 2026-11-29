import { type ReactNode, useId } from 'react';
import { useTranslation } from '../i18n';
import { haptic } from '../motion/haptics';
import { ProMark } from './ProMark';

export interface AppearanceOption<T extends string> {
  value: T;
  name: string;
  /** One short line; also what a preview shows, in words. */
  hint?: string;
  art: ReactNode;
  pro?: boolean;
  /** "Follows the design": spans the row and stands first. */
  wide?: boolean;
}

/** One choice as pictures: a native radio group. */
export function AppearanceOptions<T extends string>({
  title,
  intro,
  options,
  value,
  onChange,
  disabled = false,
  row = false,
}: {
  title: string;
  intro?: string;
  options: readonly AppearanceOption<T>[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  /** A swipeable row instead of a grid. */
  row?: boolean;
}) {
  const { t } = useTranslation();
  const name = useId();
  const introId = useId();
  return (
    <fieldset
      className={`appearance-choice${row ? ' appearance-choice-row' : ''}`}
      disabled={disabled}
      aria-describedby={intro ? introId : undefined}
    >
      <legend>{title}</legend>
      {intro ? (
        <p id={introId} className="appearance-choice-intro">
          {intro}
        </p>
      ) : null}
      <div className="appearance-options">
        {options.map((option) => (
          <label
            key={option.value}
            className={[
              'appearance-option',
              option.wide ? 'appearance-option-wide' : '',
              value === option.value ? 'is-selected' : '',
            ]
              .filter(Boolean)
              .join(' ')}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onFocus={(event) => {
                // The input is tiny: bring its whole card into view for the
                // keyboard. A tap never moves the page.
                if (event.currentTarget.matches(':focus-visible'))
                  event.currentTarget.parentElement?.scrollIntoView?.({
                    block: 'nearest',
                    inline: 'start',
                  });
              }}
              onChange={() => {
                haptic('threshold');
                onChange(option.value);
              }}
            />
            <span className="appearance-option-art" aria-hidden="true">
              {option.art}
            </span>
            <span className="appearance-option-copy">
              <span className="appearance-option-name">
                {option.name}
                {option.pro ? (
                  <ProMark label={t('appearancePages.pro')} />
                ) : null}
              </span>
              {option.hint ? (
                <span className="appearance-option-hint">{option.hint}</span>
              ) : null}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
