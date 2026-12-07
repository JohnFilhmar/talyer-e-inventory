const peso = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });

/**
 * Format an amount as Philippine pesos, e.g. 280 → "₱280.00".
 *
 * @param amount - The amount in pesos; non-finite input renders as "₱0.00".
 * @returns The formatted string.
 */
export function formatPrice(amount: number): string {
  return peso.format(Number.isFinite(amount) ? amount : 0);
}
