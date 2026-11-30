/** A bare number reads as a count; a quantity with a unit stays as typed. */
export function displayQuantity(quantity: string): string {
  return /^\d+$/u.test(quantity) ? `${quantity}×` : quantity;
}
