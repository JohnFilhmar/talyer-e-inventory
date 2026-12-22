/** Longest believable count; anything above is a scanned barcode or a slip. */
const MAX_TYPED_QUANTITY = 9999;

/**
 * Read a typed quantity.
 *
 * @param text - What was typed.
 * @param max - Most that can be sold.
 * @returns The quantity to apply, with a message when it was lowered to `max`;
 *   or no quantity (keep the current one) and why. Blank keeps it silently.
 */
export function parseQuantity(text: string, max: number): { quantity?: number; message?: string } {
  const typed = text.trim();
  if (typed === '') return {};
  if (!/^\d+$/.test(typed) || Number(typed) < 1) return { message: 'Enter a whole number' };
  const quantity = Number(typed);
  if (quantity > MAX_TYPED_QUANTITY) return { message: 'Not a quantity' };
  return quantity > max ? { quantity: max, message: `Only ${max} available` } : { quantity };
}
