import type { ReactNode, Ref } from 'react';
import { useTranslation } from '../i18n';

/**
 * "Passend zum Design": the first option of a choice an app design can make.
 * It names what the design currently gives and never needs Pro. The markup is
 * that of the sheet's other options (`prefix`).
 */
export function FollowDesignOption({
  prefix,
  art,
  gives,
  checked,
  current,
  inputRef,
  onSelect,
}: {
  prefix: string;
  art: ReactNode;
  gives: string;
  checked: boolean;
  current: boolean;
  inputRef?: Ref<HTMLInputElement>;
  onSelect: () => void;
}) {
  const { t } = useTranslation();
  return (
    <label className={`${prefix}-option${checked ? ' is-selected' : ''}`}>
      <input
        type="radio"
        name={prefix}
        value="design"
        ref={inputRef}
        checked={checked}
        onChange={onSelect}
      />
      <span className={`${prefix}-option-art`} aria-hidden="true">
        {art}
        {current ? (
          <span className={`${prefix}-option-current`}>
            {t('followDesign.current')}
          </span>
        ) : null}
      </span>
      <span className={`${prefix}-option-head`}>
        <span className={`${prefix}-option-name`}>
          {t('followDesign.name')}
        </span>
      </span>
      <span className={`${prefix}-option-sentence`}>
        {t('followDesign.gives', { name: gives })}
      </span>
    </label>
  );
}
