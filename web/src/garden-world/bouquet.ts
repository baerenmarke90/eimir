/**
 * A painted bouquet (cozy rework, PR 2): the picked flowers rise out of the
 * painted leaf bundle with its bow. Each flower is the world's painted bloom,
 * its cream petals in the person colour exactly as in the garden. One
 * drawing serves the bouquet cards and the picture kept in Momente, so the
 * kept picture is the one that was shown.
 */
import type { GardenSpecies } from '../api/generated/models/GardenSpecies';
import { UI } from './art/manifest';
import { speciesIcon } from './icons';
import { parseColour, tintPetals } from './tint';

export interface BouquetFlower {
  species: GardenSpecies;
  /** A CSS colour or `var(--…)` of the person who grew the flower. */
  colour: string;
}

/** The drawing's proportions; the kept picture is 640 × 704 pixels. */
export const BOUQUET_ASPECT = 704 / 640;

const images = new Map<string, Promise<HTMLImageElement | null>>();

function image(url: string): Promise<HTMLImageElement | null> {
  let pending = images.get(url);
  if (!pending) {
    pending = new Promise((resolve) => {
      if (!url) {
        resolve(null);
        return;
      }
      const element = new Image();
      element.decoding = 'async';
      element.onload = () => resolve(element);
      // A missing part leaves a gap; the rest of the bouquet is still drawn.
      element.onerror = () => resolve(null);
      element.src = url;
    });
    images.set(url, pending);
  }
  return pending;
}

/** `var(--person-own-accent)` and the like, resolved where it is drawn. */
export function resolveColour(element: Element | null, colour: string) {
  const name = colour.match(/^var\((--[\w-]+)\)$/)?.[1];
  if (!name) return colour;
  const value = element
    ? getComputedStyle(element).getPropertyValue(name).trim()
    : '';
  return value || '#9b4a74';
}

export interface BouquetArt {
  bundle: HTMLImageElement | null;
  flowers: ReadonlyArray<{ image: HTMLImageElement | null; tint: boolean }>;
}

/** Loads the bundle and the flowers' paintings (cached for the session). */
export async function loadBouquetArt(
  flowers: ReadonlyArray<BouquetFlower>,
): Promise<BouquetArt> {
  const [bundle, ...blooms] = await Promise.all([
    image(UI.bouquet ?? ''),
    ...flowers.map((flower) => image(speciesIcon(flower.species))),
  ]);
  return {
    bundle,
    flowers: blooms.map((bloom, index) => ({
      image: bloom,
      // The surprise parcel keeps its own paper, as in the world.
      tint: flowers[index].species !== 'SURPRISE',
    })),
  };
}

/** The fan of up to three stems, from the side stems to the middle one. */
function fan(count: number): ReadonlyArray<number> {
  if (count <= 1) return [0];
  if (count === 2) return [-0.2, 0.2];
  return [-0.34, 0.34, 0];
}

function drawFlower(
  ctx: CanvasRenderingContext2D,
  bloom: HTMLImageElement,
  colour: [number, number, number] | null,
  baseX: number,
  baseY: number,
  height: number,
  angle: number,
) {
  const width = (bloom.naturalWidth / bloom.naturalHeight) * height;
  let source: CanvasImageSource = bloom;
  if (colour) {
    const canvas = document.createElement('canvas');
    canvas.width = bloom.naturalWidth;
    canvas.height = bloom.naturalHeight;
    const local = canvas.getContext('2d');
    if (local) {
      local.drawImage(bloom, 0, 0);
      const pixels = local.getImageData(0, 0, canvas.width, canvas.height);
      local.putImageData(tintPetals(pixels, colour), 0, 0);
      source = canvas;
    }
  }
  ctx.save();
  ctx.translate(baseX, baseY);
  ctx.rotate(angle);
  ctx.drawImage(source, -width / 2, -height, width, height);
  ctx.restore();
}

/**
 * Paints the bouquet into `ctx` across `width` × `height` pixels: the
 * flowers first, then the leaf bundle in front, so the leaves hold the stems
 * and the bow ties them.
 */
export function paintBouquet(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  art: BouquetArt,
  colours: ReadonlyArray<string>,
) {
  const bundleHeight = height * 0.62;
  const bundleWidth = art.bundle
    ? (art.bundle.naturalWidth / art.bundle.naturalHeight) * bundleHeight
    : 0;
  const bundleTop = height - bundleHeight;
  // Stems meet just above the bow, where the bundle is tied.
  const tieX = width / 2;
  const tieY = bundleTop + bundleHeight * 0.66;
  const flowerHeight = height * 0.66;
  const angles = fan(art.flowers.length);
  // Draw the side stems before the middle one, so it stands in front.
  const order = art.flowers.map((_, index) => index);
  order.sort((a, b) => Math.abs(angles[b]) - Math.abs(angles[a]));
  for (const index of order) {
    const flower = art.flowers[index];
    if (!flower.image) continue;
    drawFlower(
      ctx,
      flower.image,
      flower.tint ? parseColour(colours[index] ?? '#9b4a74') : null,
      tieX,
      tieY,
      flowerHeight,
      angles[index],
    );
  }
  if (art.bundle) {
    ctx.drawImage(
      art.bundle,
      (width - bundleWidth) / 2,
      bundleTop,
      bundleWidth,
      bundleHeight,
    );
  }
}

/** The bouquet as the PNG kept in Momente, on the garden's paper. */
export async function bouquetPng(
  flowers: ReadonlyArray<BouquetFlower>,
  colourHost: Element | null,
): Promise<Blob> {
  const width = 640;
  const height = Math.round(width * BOUQUET_ASPECT);
  const art = await loadBouquetArt(flowers);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('The bouquet could not be painted.');
  ctx.fillStyle = '#fffdf8';
  ctx.fillRect(0, 0, width, height);
  // A little air around the bouquet in the kept picture.
  const inset = width * 0.08;
  ctx.save();
  ctx.translate(inset, inset);
  paintBouquet(
    ctx,
    width - inset * 2,
    height - inset * 2,
    art,
    flowers.map((flower) => resolveColour(colourHost, flower.colour)),
  );
  ctx.restore();
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob
          ? resolve(blob)
          : reject(new Error('The bouquet could not be saved.')),
      'image/png',
    ),
  );
}
