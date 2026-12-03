/**
 * The couple's story grows in the garden (#1907 H3 follow-up): the couple's
 * Milestones stand as special plants in a calm memory corner on the back
 * hill. A tap shows a small card with the Milestone and a link to it; the
 * garden book lists them. Without Milestones (or when they cannot be read)
 * the garden is simply unchanged: no placeholder and no empty corner.
 */

import { memoryIcon } from '../garden-world/icons';
import { Link } from 'react-router-dom';
import type { MemoryPiece, MemoryPlant } from '../client/gardenStory';
import { milestoneDetailPath } from '../client/routes';
import { resolvedLocale, useTranslation } from '../i18n';
import './GardenStory.css';
import '../motion/garden.css';

/** A small portrait of a piece for the garden book and the card. */
export function MemoryPortrait({ piece }: { piece: MemoryPiece }) {
  return (
    <span className="garden-visitor-portrait" aria-hidden="true">
      <img src={memoryIcon(piece)} alt="" draggable={false} />
    </span>
  );
}

export function useMilestoneDate() {
  const format = new Intl.DateTimeFormat(resolvedLocale(), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  return (date: Date) => format.format(date);
}

/** The small card for a tapped Milestone plant. */
export function MemoryPlantCard({
  plant,
  onClose,
}: {
  plant: MemoryPlant;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const date = useMilestoneDate();
  return (
    <section
      className="garden-card garden-memory-card"
      aria-labelledby="garden-memory-card-title"
      aria-live="polite"
      data-testid="garden-memory-card"
    >
      <div className="garden-memory-card-head">
        <MemoryPortrait piece={plant.piece} />
        <div className="garden-memory-card-text">
          <p className="garden-eyebrow">{t('games.garden.story.eyebrow')}</p>
          <h2 id="garden-memory-card-title">{plant.title}</h2>
          <p className="garden-memory-date">{date(plant.happenedOn)}</p>
        </div>
      </div>
      <p>{t(`games.garden.story.pieces.${plant.piece}`)}</p>
      <div className="garden-card-actions">
        <button type="button" className="secondary" onClick={onClose}>
          {t('common.close')}
        </button>
        <Link className="button-link" to={milestoneDetailPath(plant.id)}>
          {t('games.garden.story.open')}
        </Link>
      </div>
    </section>
  );
}

/** The garden book's story section; absent without Milestones. */
export function GardenStoryBookSection({
  plants,
}: {
  plants: ReadonlyArray<MemoryPlant>;
}) {
  const { t } = useTranslation();
  const date = useMilestoneDate();
  if (plants.length === 0) return null;
  return (
    <section
      className="garden-visitors garden-memory-book"
      aria-labelledby="garden-memory-book-title"
      data-testid="garden-memory-book"
    >
      <h3 id="garden-memory-book-title">{t('games.garden.story.bookTitle')}</h3>
      <p className="garden-hint">{t('games.garden.story.bookIntro')}</p>
      <ul className="garden-visitor-list">
        {plants.map((plant) => (
          <li key={plant.id} className="garden-visitor">
            <span className="garden-visitor-row">
              <MemoryPortrait piece={plant.piece} />
              <span className="garden-visitor-text">
                <span className="garden-visitor-name">{plant.title}</span>
                <span className="garden-visitor-sub">
                  {t('games.garden.story.bookSub', {
                    piece: t(`games.garden.story.pieceNames.${plant.piece}`),
                    date: date(plant.happenedOn),
                  })}
                </span>
              </span>
              <Link
                className="garden-memory-link"
                to={milestoneDetailPath(plant.id)}
                aria-label={t('games.garden.story.openLabel', {
                  title: plant.title,
                })}
              >
                {t('games.garden.story.open')}
              </Link>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
