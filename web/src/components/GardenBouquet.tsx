/**
 * Bouquets in the shared garden (#1907 H3, PR 3): pick up to three blooming
 * flowers and give them to the partner; a seed stays in each place. The
 * partner gets a bouquet card and can put it into Momente on an explicit tap.
 */

import { useEffect, useRef } from 'react';
import {
  BOUQUET_ASPECT,
  type BouquetFlower,
  loadBouquetArt,
  paintBouquet,
  resolveColour,
} from '../garden-world/bouquet';
import { useTranslation } from '../i18n';

export type { BouquetFlower };

/**
 * The painted bouquet at `size` CSS pixels wide. The box keeps its size while
 * the paintings load, so nothing moves when the bouquet appears.
 */
export function BouquetPicture({
  flowers,
  size = 64,
  label,
}: {
  flowers: ReadonlyArray<BouquetFlower>;
  size?: number;
  label?: string;
}) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const height = Math.round(size * BOUQUET_ASPECT);
  const key = flowers
    .map((flower) => `${flower.species}:${flower.colour}`)
    .join('|');
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for the flowers
  useEffect(() => {
    let live = true;
    const element = canvas.current;
    void loadBouquetArt(flowers).then((art) => {
      if (!live || !element) return;
      const ctx = element.getContext('2d');
      if (!ctx) return;
      const scale = Math.min(window.devicePixelRatio || 1, 3);
      element.width = Math.round(size * scale);
      element.height = Math.round(height * scale);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.clearRect(0, 0, size, height);
      paintBouquet(
        ctx,
        size,
        height,
        art,
        flowers.map((flower) => resolveColour(element, flower.colour)),
      );
    });
    return () => {
      live = false;
    };
  }, [key, size, height]);
  return (
    <canvas
      ref={canvas}
      className="garden-bouquet-art"
      width={size}
      height={height}
      style={{ inlineSize: size, blockSize: height }}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-testid="garden-bouquet-picture"
      data-flowers={key}
    />
  );
}

/** While binding: which flowers are picked, cancel, give. */
export function BouquetBindCard({
  flowers,
  partnerName,
  busy,
  onCancel,
  onGive,
}: {
  flowers: ReadonlyArray<BouquetFlower>;
  partnerName: string;
  busy: boolean;
  onCancel: () => void;
  onGive: () => void;
}) {
  const { t } = useTranslation();
  return (
    <section
      className="garden-card"
      aria-labelledby="garden-bind-title"
      data-testid="garden-bind-card"
    >
      <h2 id="garden-bind-title">{t('games.garden.growth.bindTitle')}</h2>
      <p>{t('games.garden.growth.bindBody')}</p>
      {flowers.length > 0 ? (
        <div className="garden-bouquet-preview">
          <BouquetPicture flowers={flowers} size={56} />
          <p aria-live="polite">
            {t('games.garden.growth.bindCount', { count: flowers.length })}
          </p>
        </div>
      ) : null}
      <div className="garden-card-actions">
        <button type="button" className="secondary" onClick={onCancel}>
          {t('common.cancel')}
        </button>
        <button
          type="button"
          disabled={flowers.length === 0 || busy}
          onClick={onGive}
        >
          {t('games.garden.growth.bindSend', { name: partnerName })}
        </button>
      </div>
    </section>
  );
}

/** A bouquet that arrived from the partner. */
export function BouquetReceivedCard({
  flowers,
  partnerName,
  messengerName,
  busy,
  onThanks,
  onKeep,
}: {
  flowers: ReadonlyArray<BouquetFlower>;
  partnerName: string;
  messengerName: string;
  busy: boolean;
  onThanks: () => void;
  onKeep: () => void;
}) {
  const { t } = useTranslation();
  const names = flowers
    .map((flower) => t(`games.garden.species.${flower.species}.name`))
    .join(', ');
  return (
    <section
      className="garden-card garden-bouquet-card"
      aria-labelledby="garden-bouquet-title"
      aria-live="polite"
      data-testid="garden-bouquet-card"
    >
      <div className="garden-arrival">
        <BouquetPicture
          flowers={flowers}
          size={72}
          label={t('games.garden.growth.bouquetLabel', { flowers: names })}
        />
        <div>
          <h2 id="garden-bouquet-title">
            {t('games.garden.growth.bouquetTitle', { name: partnerName })}
          </h2>
          <p>
            {t('games.garden.growth.bouquetBody', {
              messenger: messengerName,
            })}
          </p>
        </div>
      </div>
      <div className="garden-card-actions">
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={onThanks}
        >
          {t('games.garden.growth.bouquetThanks')}
        </button>
        <button type="button" disabled={busy} onClick={onKeep}>
          {t('games.garden.growth.bouquetKeep')}
        </button>
      </div>
    </section>
  );
}
