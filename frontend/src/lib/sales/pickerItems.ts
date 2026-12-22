import { rankByQuery } from '@/lib/search/rankByQuery';
import { matchScannedCode } from '@/lib/scanner/matchScannedCode';
import { isPopulatedMotorcycleModel, motorcycleModelLabel } from '@/types/motorcycleModel';
import type { Product } from '@/types/product';
import type { Stock, StockProduct } from '@/types/stock';

/** One product the New Sale picker can add, with the price and stock it sells at. */
export interface PickerItem {
  /** Unique per row: the stock row id, or `product:<id>` for an unstocked product. */
  key: string;
  product: StockProduct;
  sellingPrice: number;
  /** Units on hand to sell. 0 for a product this branch has never stocked. */
  available: number;
  /** False for a catalog product with no stock row at this branch. */
  stocked: boolean;
}

/** The stock row fields the picker reads. */
export type PickerStockRow = Pick<Stock, '_id' | 'product' | 'available' | 'sellingPrice'>;

/** The product fields the picker reads. */
export type PickerCatalogProduct = Pick<
  Product,
  '_id' | 'name' | 'sku' | 'sellingPrice' | 'barcode' | 'brand' | 'productModel' | 'motorcycleModels'
>;

const isPopulated = (product: Stock['product']): product is StockProduct =>
  typeof product === 'object' && product !== null;

/**
 * The products the New Sale picker offers at a branch.
 *
 * Normally the branch's stock rows that have stock to sell. At a branch that
 * sells without stock, every stock row (none left included) plus every active
 * catalog product the branch has never stocked, at the product's own price,
 * which is the price the server uses when it opens a row for it.
 *
 * @param branchStock - The branch's stock rows.
 * @param catalog - Every active product; only read when selling without stock.
 * @param sellWithoutStock - The branch's allowNegativeStock setting.
 * @returns Stock rows first, then unstocked products.
 */
export function buildPickerItems(
  branchStock: PickerStockRow[] | undefined,
  catalog: PickerCatalogProduct[] | undefined,
  sellWithoutStock: boolean
): PickerItem[] {
  const rows: PickerItem[] = (branchStock ?? []).flatMap((stock) =>
    isPopulated(stock.product) && (sellWithoutStock || stock.available > 0)
      ? [{ key: stock._id, product: stock.product, sellingPrice: stock.sellingPrice, available: stock.available, stocked: true }]
      : []
  );
  if (!sellWithoutStock) return rows;

  const stockedIds = new Set(rows.map((row) => row.product._id));
  const unstocked: PickerItem[] = (catalog ?? [])
    .filter((product) => !stockedIds.has(product._id))
    .map((product) => ({
      key: `product:${product._id}`,
      product: {
        _id: product._id,
        name: product.name,
        sku: product.sku,
        barcode: product.barcode,
        brand: product.brand,
        productModel: product.productModel,
        motorcycleModels: product.motorcycleModels,
      },
      sellingPrice: product.sellingPrice,
      available: 0,
      stocked: false,
    }));
  return [...rows, ...unstocked];
}

/**
 * Picker items for what is typed and the chosen motorcycle, best match first.
 * One search covers the part (name, brand, SKU, model, barcode) and the bikes
 * it fits, so nobody has to decide which kind of thing they are typing.
 *
 * @param items - What may be sold.
 * @param search - The search text; blank keeps every item in its own order.
 * @param motorcycleId - Only items fitting this motorcycle; blank for any.
 */
export function searchPickerItems(items: PickerItem[], search: string, motorcycleId: string): PickerItem[] {
  const bikesOf = (item: PickerItem) =>
    (item.product.motorcycleModels ?? []).filter(isPopulatedMotorcycleModel);
  const fitting = motorcycleId
    ? items.filter((item) => bikesOf(item).some((bike) => bike._id === motorcycleId))
    : items;
  return rankByQuery(fitting, search, (item) => [
    item.product.name,
    item.product.brand,
    item.product.sku,
    item.product.productModel,
    item.product.barcode,
    ...bikesOf(item).map(motorcycleModelLabel),
  ]);
}

/**
 * The product Enter adds: the one whose barcode or SKU was typed or scanned,
 * otherwise the highlighted row. A long run of digits is a scanned barcode, so
 * with no exact match it adds nothing rather than the nearest product.
 *
 * @param items - What may be sold, before the motorcycle filter.
 * @param search - The text in the box.
 * @param highlighted - The highlighted row, when the list is open.
 * @returns The product and whether its exact code was given, or undefined.
 */
export function resolveEnter(
  items: PickerItem[],
  search: string,
  highlighted: PickerItem | undefined
): { item: PickerItem; scanned: boolean } | undefined {
  const exact = matchScannedCode(items, search, (item) => item.product);
  if (exact) return { item: exact, scanned: true };
  if (!highlighted || /^\d{8,}$/.test(search.trim())) return undefined;
  return { item: highlighted, scanned: false };
}
