import { ClientProblemError } from './problemDetails';

/** The server code for a Memory an open game keeps hidden (#2483). */
export const MEMORY_HIDDEN_DURING_GAME = 'MEMORY_HIDDEN_DURING_GAME';

/**
 * #2483: while a two-phone "Was war zuerst?" game is open, the server refuses
 * to open its Moments for both partners, so neither can look up a day.
 */
export function isMemoryHiddenDuringGame(error: unknown): boolean {
  return (
    error instanceof ClientProblemError &&
    error.code === MEMORY_HIDDEN_DURING_GAME
  );
}
