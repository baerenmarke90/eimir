/**
 * How the shared garden is presented (#1907 H3, concept A, PR 2).
 *
 * Everything here is derived: the season from the couple's calendar month,
 * the lanterns from today's seeds, the reunion from the next anticipated Plan
 * and the sleeping garden from the server's `sleeping` flag. Nothing is stored
 * and no presentation state ever changes growth.
 */

export type GardenSeason = 'spring' | 'summer' | 'autumn' | 'winter';

/** The season of the couple's calendar day (`localDate` is a UTC date). */
export function gardenSeason(localDate: Date): GardenSeason {
  const month = localDate.getUTCMonth();
  if (month >= 2 && month <= 4) return 'spring';
  if (month >= 5 && month <= 7) return 'summer';
  if (month >= 8 && month <= 10) return 'autumn';
  return 'winter';
}

export type ReunionPhase = 'none' | 'soon' | 'today';

export function reunionPhase(view: {
  reunionOn?: Date | null;
  reunionToday: boolean;
}): ReunionPhase {
  if (view.reunionToday) return 'today';
  return view.reunionOn ? 'soon' : 'none';
}

/**
 * The stage a plant is drawn at. On the reunion day everything is in bloom;
 * while the garden sleeps, blossoms are closed into buds. The real stage is
 * never changed.
 */
export function shownStage(
  stage: number,
  { reunionToday, asleep }: { reunionToday: boolean; asleep: boolean },
): number {
  if (reunionToday) return 3;
  if (asleep && stage === 3) return 2;
  return stage;
}

export type SleepPhase = 'awake' | 'asleep' | 'waking';

/** Lanterns glow for "today in the garden"; they are dark while it sleeps. */
export function lanternsLit(
  view: { sentToday?: unknown; partnerSentToday: boolean },
  sleep: SleepPhase,
): { own: boolean; partner: boolean } {
  if (sleep === 'asleep') return { own: false, partner: false };
  return { own: view.sentToday != null, partner: view.partnerSentToday };
}
