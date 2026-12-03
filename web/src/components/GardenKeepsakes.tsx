/**
 * Small finds in the shared garden (#1907 H3 follow-up). Now and then a
 * visitor leaves something after a tap: a feather, a nut, a snail shell …
 * Which find comes when follows the couple's shared days (see gardenStory),
 * so both partners find the same things without anything new being stored.
 * A new find glints once in the scene; the garden book keeps every find in
 * "Fundstücke". There are no empty slots and no counts.
 */

import { keepsakeIcon } from '../garden-world/icons';
import type { Keepsake } from '../client/gardenStory';
import { useTranslation } from '../i18n';
import './GardenKeepsakes.css';
import '../motion/garden.css';

export function KeepsakeIcon({ keepsake }: { keepsake: Keepsake }) {
  return (
    <img
      className="garden-keepsake-icon"
      src={keepsakeIcon(keepsake)}
      alt=""
      aria-hidden="true"
      draggable={false}
    />
  );
}

/** "Fundstücke" in the garden book: only what was found, in finding order. */
export function GardenKeepsakesBookSection({
  found,
}: {
  found: ReadonlyArray<Keepsake>;
}) {
  const { t } = useTranslation();
  if (found.length === 0) return null;
  return (
    <section
      className="garden-keepsakes"
      aria-labelledby="garden-keepsakes-title"
      data-testid="garden-keepsakes"
    >
      <h3 id="garden-keepsakes-title">
        {t('games.garden.story.keepsakesTitle')}
      </h3>
      <p className="garden-hint">{t('games.garden.story.keepsakesIntro')}</p>
      <ul className="garden-herbarium">
        {found.map((keepsake) => (
          <li key={keepsake}>
            <KeepsakeIcon keepsake={keepsake} />
            <span>{t(`games.garden.story.keepsakes.${keepsake}`)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
