/**
 * The garden book, the quiet "new in the garden" card and the garden of the
 * year (#1907 H3, PR 3). Unlocks stay quiet: no counter, no progress bar and
 * no hint of how far away the rest is (Product Owner 2026-11-16, #866).
 */

import {
  featureIcon,
  secretIcon,
  speciesIcon,
  sproutSketch,
} from '../garden-world/icons';
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import type { GardenForm } from '../api/generated/models/GardenForm';
import type { GardenSpecies } from '../api/generated/models/GardenSpecies';
import type { GardenUnlock } from '../api/generated/models/GardenUnlock';
import { BOOK_SPECIES, FINDS, isFind } from '../client/gardenGrowth';
import { useTranslation } from '../i18n';
import { SeedIcon } from './GardenArt';

export const GARDEN_NAME_MAX = 40;

/** Announces what is new once, then it is simply part of the garden. */
export function GardenNewsCard({
  news,
  form,
  busy,
  onDone,
}: {
  news: ReadonlyArray<GardenUnlock>;
  form: GardenForm;
  busy: boolean;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  return (
    <section
      className="garden-card garden-news"
      aria-labelledby="garden-news-title"
      aria-live="polite"
      data-testid="garden-news"
    >
      <p className="garden-eyebrow">{t('games.garden.growth.newsEyebrow')}</p>
      <h2 id="garden-news-title">{t(`games.garden.growth.forms.${form}`)}</h2>
      <ul className="garden-finds">
        {news.map((unlock, index) => (
          <li
            key={unlock}
            className="garden-find garden-find-new"
            style={{ animationDelay: `${index * 120}ms` }}
          >
            {isFind(unlock)
              ? t(
                  `games.garden.growth.finds.${unlock}` as 'games.garden.growth.finds.PATH',
                )
              : t('games.garden.growth.newSeeds', {
                  species: t(
                    `games.garden.species.${unlock as GardenSpecies}.name`,
                  ),
                })}
          </li>
        ))}
      </ul>
      <p>{t('games.garden.growth.newsBody')}</p>
      <button
        type="button"
        className="secondary"
        disabled={busy}
        onClick={onDone}
      >
        {t('games.garden.growth.newsDone')}
      </button>
    </section>
  );
}

/** Discovered plants and finds, the garden's form and its editable name. */
export function GardenBook({
  name,
  form,
  discovered,
  unlocks,
  colour,
  busy,
  onRename,
  pressed,
  visitors,
  story,
}: {
  name: string | null;
  form: GardenForm;
  discovered: ReadonlyArray<GardenSpecies>;
  unlocks: ReadonlyArray<GardenUnlock>;
  colour: string;
  busy: boolean;
  onRename: (name: string) => Promise<boolean>;
  /** "Gepresste Blumen": plants the full meadow made room for. */
  pressed?: ReactNode;
  /** "Eure Besucher", the visitors the couple has met and named. */
  visitors?: ReactNode;
  /**
   * The couple's story in the garden (#1907 H3 follow-up): Milestone plants,
   * finds, the garden-year replay and this device's sound settings.
   */
  story?: ReactNode;
}) {
  const { t } = useTranslation();
  const inputId = useId();
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(name ?? '');
  const input = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (renaming) input.current?.focus();
  }, [renaming]);
  const title = name ?? t('games.garden.title');
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (await onRename(draft.trim().slice(0, GARDEN_NAME_MAX)))
      setRenaming(false);
  };
  return (
    <section
      className="garden-card garden-book garden-journal"
      aria-labelledby="garden-book-title"
      data-testid="garden-book"
    >
      <header className="garden-journal-cover">
        <p className="garden-eyebrow garden-journal-eyebrow">
          {t('games.garden.growth.book')}
        </p>
        {renaming ? (
          <form
            className="garden-rename"
            onSubmit={(event) => void submit(event)}
          >
            <label htmlFor={inputId}>
              {t('games.garden.growth.nameLabel')}
            </label>
            <input
              ref={input}
              id={inputId}
              value={draft}
              maxLength={GARDEN_NAME_MAX}
              autoComplete="off"
              enterKeyHint="done"
              onChange={(event) => setDraft(event.target.value)}
            />
            <p className="garden-hint">{t('games.garden.growth.nameHint')}</p>
            <div className="garden-card-actions">
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setDraft(name ?? '');
                  setRenaming(false);
                }}
              >
                {t('common.cancel')}
              </button>
              <button type="submit" disabled={busy}>
                {t('common.save')}
              </button>
            </div>
          </form>
        ) : (
          <div className="garden-book-head">
            <h2 id="garden-book-title">{title}</h2>
            <button
              type="button"
              className="secondary garden-journal-rename"
              onClick={() => {
                setDraft(name ?? '');
                setRenaming(true);
              }}
            >
              {t('games.garden.growth.rename')}
            </button>
          </div>
        )}
        <p className="garden-journal-form">
          {t(`games.garden.growth.forms.${form}`)}
        </p>
      </header>
      <section
        className="garden-journal-chapter"
        aria-labelledby="garden-journal-plants"
      >
        <h3 id="garden-journal-plants">
          {t('games.garden.growth.bookPlants')}
        </h3>
        <ul className="garden-herbarium garden-journal-cards">
          {BOOK_SPECIES.map((species) => {
            const known = discovered.includes(species);
            return (
              <li key={species} className={known ? undefined : 'is-unknown'}>
                {known ? (
                  <SeedIcon species={species} colour={colour} size={44} />
                ) : (
                  <span className="garden-herbarium-unknown" aria-hidden="true">
                    <img
                      className="garden-journal-sketch"
                      src={sproutSketch()}
                      alt=""
                      draggable={false}
                    />
                  </span>
                )}
                <span>
                  {known
                    ? t(`games.garden.species.${species}.name`)
                    : t('games.garden.growth.undiscovered')}
                </span>
              </li>
            );
          })}
        </ul>
      </section>
      {pressed}
      {visitors}
      <section
        className="garden-journal-chapter"
        aria-labelledby="garden-journal-finds"
      >
        <h3 id="garden-journal-finds">{t('games.garden.growth.bookFinds')}</h3>
        <ul className="garden-finds garden-journal-stamps">
          {FINDS.map((find) => {
            const found = unlocks.includes(find);
            return (
              <li
                key={find}
                className={`garden-find${found ? '' : ' is-unknown'}`}
              >
                <img
                  src={found ? featureIcon(find) : secretIcon()}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                />
                <span>
                  {found
                    ? t(`games.garden.growth.finds.${find}`)
                    : t('games.garden.growth.secret')}
                </span>
              </li>
            );
          })}
        </ul>
      </section>
      {story}
      <p className="garden-hint garden-journal-footnote">
        {t('games.garden.growth.bookFootnote')}
      </p>
    </section>
  );
}

/** One plant the meadow made room for, ready to show in the book. */
export type PressedFlower = {
  id: string;
  species: GardenSpecies;
  colour: string;
  /** Who sent it and when, already localized ("Lea, 3. Nov. 2026"). */
  sent: string;
};

/** How many pressed cards show first, and how many each tap adds. */
const PRESSED_FIRST = 12;
const PRESSED_NEXT = 24;

/**
 * Once the meadow is full, a new plant takes the oldest one's spot and the
 * older plant is kept here, newest first (Product Owner 2026-12-04). Nothing
 * is lost: the book holds every plant the meadow no longer shows.
 */
export function GardenPressedFlowers({
  flowers,
}: {
  flowers: ReadonlyArray<PressedFlower>;
}) {
  const { t } = useTranslation();
  const [shown, setShown] = useState(PRESSED_FIRST);
  if (flowers.length === 0) return null;
  const rest = flowers.length - shown;
  return (
    <section
      className="garden-journal-chapter"
      aria-labelledby="garden-journal-pressed"
      data-testid="garden-pressed"
    >
      <h3 id="garden-journal-pressed">
        {t('games.garden.growth.bookPressed')}
      </h3>
      <p className="garden-hint">{t('games.garden.growth.bookPressedHint')}</p>
      <ul className="garden-herbarium garden-journal-cards garden-pressed">
        {flowers.slice(0, shown).map((flower) => (
          <li key={flower.id}>
            <SeedIcon
              species={flower.species}
              colour={flower.colour}
              size={44}
            />
            <span>{t(`games.garden.species.${flower.species}.name`)}</span>
            <span className="garden-pressed-sent">{flower.sent}</span>
          </li>
        ))}
      </ul>
      {rest > 0 ? (
        <button
          type="button"
          className="secondary garden-pressed-more"
          onClick={() => setShown((count) => count + PRESSED_NEXT)}
        >
          {t('games.garden.growth.pressedMore', {
            count: Math.min(rest, PRESSED_NEXT),
          })}
        </button>
      ) : null}
    </section>
  );
}

/** In December the couple may keep the garden of the year as a picture. */
export function GardenYearCard({
  year,
  busy,
  saved,
  onSave,
}: {
  year: number;
  busy: boolean;
  saved: boolean;
  onSave: () => void;
}) {
  const { t } = useTranslation();
  return (
    <section
      className="garden-card"
      aria-labelledby="garden-year-title"
      data-testid="garden-year"
    >
      <h2 id="garden-year-title">
        {t('games.garden.growth.yearTitle', { year })}
      </h2>
      <p>{t('games.garden.growth.yearBody')}</p>
      <button
        type="button"
        className="secondary"
        disabled={busy || saved}
        onClick={onSave}
      >
        {saved
          ? t('games.garden.growth.yearSaved')
          : t('games.garden.growth.yearSave')}
      </button>
    </section>
  );
}
