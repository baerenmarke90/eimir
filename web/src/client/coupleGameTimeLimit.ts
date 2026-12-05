import { resolvedLocale } from '../i18n';

/** The last day before a stalled two-phone game ends on its own (#2483). */
const LAST_DAY_MS = 24 * 60 * 60 * 1000;

export interface TimeLimitNote {
  /** Whether the game ends later today or tomorrow, on this device's calendar. */
  day: 'today' | 'tomorrow';
  /** The local clock time it ends, already formatted for the locale. */
  time: string;
}

/**
 * The quiet end-of-game note: shown only during the game's last day, so an
 * open game never feels like a countdown before then. Returns null while more
 * than a day is left, once the end has passed, or for a game without a limit.
 */
export function timeLimitNote(
  expiresAt: Date | null | undefined,
  now: Date = new Date(),
  locale = resolvedLocale(),
): TimeLimitNote | null {
  if (!expiresAt) return null;
  const left = expiresAt.getTime() - now.getTime();
  if (left <= 0 || left > LAST_DAY_MS) return null;
  const sameDay =
    expiresAt.getFullYear() === now.getFullYear() &&
    expiresAt.getMonth() === now.getMonth() &&
    expiresAt.getDate() === now.getDate();
  return {
    day: sameDay ? 'today' : 'tomorrow',
    time: new Intl.DateTimeFormat(locale, { timeStyle: 'short' }).format(
      expiresAt,
    ),
  };
}
