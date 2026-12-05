import { useTranslation } from '../i18n';
import './BetaMark.css';

/**
 * A quiet "Beta" pill next to the name or symbol of a feature that is still
 * being shaped. It mirrors `ProMark`'s inline pill, without its brand tint or
 * crown, so it never reads as a plan or a price.
 */
export function BetaMark({ className }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <span
      className={className ? `beta-mark ${className}` : 'beta-mark'}
      data-testid="beta-mark"
    >
      {t('common.beta')}
    </span>
  );
}
