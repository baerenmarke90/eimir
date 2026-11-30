/**
 * Where a setting was opened from, so that its Back leads there again. Kept in
 * the history entry, so Back, a detour to Pro and a reload all know it.
 */
export function settingsOriginState(path: string): { settingsOrigin: string } {
  return { settingsOrigin: path };
}

/** Only a path inside Momente; anything else is nothing to return to. */
export function settingsOrigin(state: unknown): string | null {
  const path = (state as { settingsOrigin?: unknown } | null)?.settingsOrigin;
  return typeof path === 'string' && /^\/story(?:[/?#]|$)/.test(path)
    ? path
    : null;
}
