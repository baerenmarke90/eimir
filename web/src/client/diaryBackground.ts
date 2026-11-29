import type { DiaryBackgroundId } from '../api/generated/models/DiaryBackgroundId';
import { APP_ICON_CAPABILITY } from './appIcon';

/**
 * Diary backgrounds: the personal page behind the Album diary in Momente.
 * Paper (the default) and plain are Free; the others are Pro presentation
 * choices (`theme.bespoke_packs`). A saved background stays in effect after
 * Pro ends; only choosing another Pro background needs Pro.
 */
export type DiaryBackground = `${DiaryBackgroundId}`;

/** Order of the backgrounds in the settings sheet. */
export const DIARY_BACKGROUNDS: readonly DiaryBackground[] = [
  'paper',
  'plain',
  'flowers',
  'linen',
  'kraft',
  'pair',
  'evening',
  'seasons',
];

export const DEFAULT_DIARY_BACKGROUND: DiaryBackground = 'paper';

/** Choosing another background is part of the bespoke personalization pack. */
export const DIARY_BACKGROUND_CAPABILITY = APP_ICON_CAPABILITY;

export function isDiaryBackground(value: unknown): value is DiaryBackground {
  return (
    typeof value === 'string' &&
    (DIARY_BACKGROUNDS as readonly string[]).includes(value)
  );
}

export function isProDiaryBackground(background: DiaryBackground): boolean {
  return background !== DEFAULT_DIARY_BACKGROUND && background !== 'plain';
}

const PREFIX = 'eimir-diary-background-v1:';
const MAX_AGE = 30 * 24 * 60 * 60_000;

/**
 * Presentation metadata only: the last background this device saw, so the diary paints
 * the chosen page first instead of switching after the read.
 * It never authorizes anything and is cleared on sign-out.
 */
export function diaryBackgroundStorageKey(
  instance: string,
  accountId: string,
  spaceId: string,
): string {
  return (
    PREFIX + JSON.stringify([instance.replace(/\/+$/, ''), accountId, spaceId])
  );
}

export function readDiaryBackground(key: string): DiaryBackground | undefined {
  try {
    const raw = localStorage.getItem(key);
    if (!raw || raw.length > 256) return undefined;
    const value = JSON.parse(raw);
    if (
      value.schema !== 1 ||
      !Number.isFinite(value.savedAt) ||
      value.savedAt > Date.now() ||
      Date.now() - value.savedAt >= MAX_AGE
    )
      return undefined;
    return isDiaryBackground(value.background) ? value.background : undefined;
  } catch {
    return undefined;
  }
}

export function rememberDiaryBackground(
  key: string,
  background: DiaryBackground,
): void {
  try {
    localStorage.setItem(
      key,
      JSON.stringify({ schema: 1, background, savedAt: Date.now() }),
    );
  } catch {
    /* The background still works when device storage is unavailable. */
  }
}

export function forgetDiaryBackground(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* Nothing sensitive is stored. */
  }
}

export function clearDiaryBackgroundPreferences(): void {
  try {
    for (let index = localStorage.length - 1; index >= 0; index--) {
      const key = localStorage.key(index);
      if (key?.startsWith(PREFIX)) localStorage.removeItem(key);
    }
  } catch {
    /* Presentation metadata cannot grant access. */
  }
}
