/**
 * "Was war zuerst?" (#2483): the couple orders 3-5 of their photo Moments,
 * earliest first. The server applies the same rules in
 * backend/pro/src/eimir_pro/couple_games/service.py.
 */

export const ORDER_MIN_CARDS = 3;
export const ORDER_MAX_CARDS = 5;

export interface OrderPlace {
  memoryId: string;
  /** The Moment lies where it belongs. */
  right: boolean;
  /** Zero-based place it belongs to. */
  trueIndex: number;
}

function dayKey(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [result[index], result[swap]] = [result[swap], result[index]];
  }
  return result;
}

/** Up to five Moments, each from a different day; none below three days. */
export function selectOrderRound<T extends { effectiveDate: Date }>(
  candidates: readonly T[],
  random: () => number = Math.random,
): T[] {
  const byDay = new Map<string, T[]>();
  for (const candidate of shuffled(candidates, random)) {
    const key = dayKey(candidate.effectiveDate);
    byDay.set(key, [...(byDay.get(key) ?? []), candidate]);
  }
  if (byDay.size < ORDER_MIN_CARDS) return [];
  return shuffled([...byDay.values()], random)
    .slice(0, ORDER_MAX_CARDS)
    .map((sameDay) => sameDay[0]);
}

export function distinctDays(dates: readonly Date[]): number {
  return new Set(dates.map(dayKey)).size;
}

/** Insert a tray Moment at a place on the timeline. */
export function placeAt(
  order: readonly string[],
  memoryId: string,
  index: number,
): string[] {
  if (order.includes(memoryId) || index < 0 || index > order.length) {
    return [...order];
  }
  return [...order.slice(0, index), memoryId, ...order.slice(index)];
}

/** Move a placed Moment to another place; the others close up. */
export function moveTo(
  order: readonly string[],
  memoryId: string,
  index: number,
): string[] {
  if (!order.includes(memoryId) || index < 0 || index >= order.length) {
    return [...order];
  }
  const rest = order.filter((id) => id !== memoryId);
  return [...rest.slice(0, index), memoryId, ...rest.slice(index)];
}

/**
 * Whether each place of the order matches the true chronology. A place is
 * right when its Moment's day is the day that belongs there, so Moments from
 * the same day count in either order.
 */
export function revealOrder(
  order: readonly string[],
  dateOf: (memoryId: string) => Date,
): OrderPlace[] {
  const byDay = [...order].sort(
    (left, right) => dateOf(left).getTime() - dateOf(right).getTime(),
  );
  return order.map((memoryId, index) => ({
    memoryId,
    right: dayKey(dateOf(memoryId)) === dayKey(dateOf(byDay[index])),
    trueIndex: byDay.indexOf(memoryId),
  }));
}
