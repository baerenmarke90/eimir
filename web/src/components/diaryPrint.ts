import type { CSSProperties } from 'react';

interface PrintPhoto {
  id: string;
  width?: number | null;
  height?: number | null;
}

/** Very tall or wide photos keep a frame that still fits the screen. */
const NARROWEST = 4 / 5;
const WIDEST = 16 / 9;

/**
 * The shape of the print on the diary page: the cover photo's own format, so
 * it is not cut. Photos of another format keep their whole picture inside it.
 */
export function printRatioStyle(
  photos: readonly PrintPhoto[],
  coverId?: string | null,
): CSSProperties | undefined {
  const photo = photos.find(({ id }) => id === coverId) ?? photos[0];
  if (!photo?.width || !photo.height) return undefined;
  const ratio = Math.min(
    WIDEST,
    Math.max(NARROWEST, photo.width / photo.height),
  );
  return { '--diary-print-ratio': ratio.toFixed(4) } as CSSProperties;
}
