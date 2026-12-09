/** The product fields a scanned code is compared with. */
export interface ScannableProduct {
  sku: string;
  barcode?: string | null;
}

/**
 * Find the item a scanned code identifies, by the rule GET /products/lookup
 * uses on the server: an exact barcode match first, then the SKU, compared
 * case-insensitively. Never a partial match, so a short or clipped read selects
 * nothing rather than the wrong product.
 *
 * @param items - The rows to search, e.g. a branch's stock.
 * @param code - The scanned or typed code; surrounding spaces are ignored.
 * @param productOf - Reads the product from a row; null when it is not loaded.
 * @returns The first matching row, or undefined.
 */
export function matchScannedCode<T>(
  items: readonly T[],
  code: string,
  productOf: (item: T) => ScannableProduct | null | undefined
): T | undefined {
  const value = code.trim();
  if (!value) return undefined;
  const sku = value.toUpperCase();
  return (
    items.find((item) => productOf(item)?.barcode?.trim() === value) ??
    items.find((item) => productOf(item)?.sku.toUpperCase() === sku)
  );
}
