import './MemoryGameConcealment.css';
import { Link } from 'react-router-dom';
import { GAMES_MOMENTS_ROUTE } from '../client/routes';
import { useTranslation } from '../i18n';
import { EimirIcon } from './EimirIcon';

/*
 * #2483: while a two-phone "Was war zuerst?" game is open, its Moments leave
 * Momente for both partners. Lists simply do not show them; a direct link or
 * a notice that still points at one opens this warm state instead of the
 * Moment, names only the game and leads back to it.
 */
export function HiddenMemoryNotice() {
  const { t } = useTranslation();
  return (
    <section
      className="memory-game-hidden-notice"
      aria-labelledby="memory-game-hidden-notice-title"
    >
      <p className="eyebrow memory-game-hidden-heading">
        <EimirIcon name="momente" />
        {t('memoryConcealment.detailEyebrow')}
      </p>
      <h1 id="memory-game-hidden-notice-title" className="detail-content-title">
        {t('memoryConcealment.detailTitle')}
      </h1>
      <p>{t('memoryConcealment.detailBody')}</p>
      <Link className="button-link" to={GAMES_MOMENTS_ROUTE}>
        {t('memoryConcealment.toGame')}
      </Link>
    </section>
  );
}

/** One quiet line above the Timeline: how many Moments are in the game. */
export function HiddenMomentsNote({ count }: { count: number }) {
  const { t } = useTranslation();
  if (count <= 0) return null;
  return (
    <p className="memory-game-hidden-note" role="note">
      <EimirIcon name="momente" />
      <Link to={GAMES_MOMENTS_ROUTE}>
        {t('memoryConcealment.timelineNote', { count })}
      </Link>
    </p>
  );
}
