export type DiarySeason = 'spring' | 'summer' | 'autumn' | 'winter';

/**
 * The meteorological season of a diary month (`YYYY-MM`) on the northern
 * hemisphere, for the page of the Jahreszeiten background.
 */
export function diarySeason(month: string): DiarySeason {
  const number = Number(month.slice(5, 7));
  if (number >= 3 && number <= 5) return 'spring';
  if (number >= 6 && number <= 8) return 'summer';
  if (number >= 9 && number <= 11) return 'autumn';
  return 'winter';
}
