import Product from '../models/Product.js';
import { findSameNamedProduct } from './productName.js';

const LABELS = { sku: 'SKU', barcode: 'barcode', name: 'name' };

const describe = (field, value, product) => ({
  field,
  value,
  productId: String(product._id),
  sku: product.sku,
  name: product.name,
});

/**
 * List the active products a product would clash with if it were active.
 *
 * Identity (SKU, barcode, name) only has to be unique among active products:
 * archived ones are out of the catalog and never conflict. This answers the
 * question asked before anything becomes active, whether by restoring an
 * archived product or by setting its status back to active.
 *
 * @param fields - The `sku`, `barcode` and `name` the product will have. Blank values are skipped.
 * @param excludeId - The product itself, so it never conflicts with its own record.
 * @returns One entry per clashing field: `{ field, value, productId, sku, name }` of the
 *   active product holding it. Empty when nothing clashes.
 */
export const findActiveConflicts = async ({ sku, barcode, name }, excludeId) => {
  const conflicts = [];
  const others = { isActive: true, _id: { $ne: excludeId } };

  const skuValue = String(sku ?? '').trim().toUpperCase();
  if (skuValue) {
    const holder = await Product.findOne({ ...others, sku: skuValue }).select('sku name').lean();
    if (holder) conflicts.push(describe('sku', skuValue, holder));
  }

  const barcodeValue = String(barcode ?? '').trim();
  if (barcodeValue) {
    const holder = await Product.findOne({ ...others, barcode: barcodeValue }).select('sku name').lean();
    if (holder) conflicts.push(describe('barcode', barcodeValue, holder));
  }

  if (name) {
    const twin = await findSameNamedProduct(name, excludeId);
    if (twin) conflicts.push(describe('name', name, twin));
  }

  return conflicts;
};

/**
 * One sentence naming every clash, for the response message.
 *
 * @param conflicts - Entries from {@link findActiveConflicts}; must not be empty.
 * @param action - What was refused, e.g. "restore this product".
 * @returns e.g. `Cannot restore this product: SKU "PROD-000123" is already used by
 *   active product PROD-000123 "Bearing 6200". Change it, or archive that product first.`
 */
export const conflictMessage = (conflicts, action) => {
  const parts = conflicts.map(
    (c) => `${LABELS[c.field]} "${c.value}" is already used by active product ${c.sku} "${c.name}"`
  );
  return `Cannot ${action}: ${parts.join('; ')}. Change it, or archive that product first.`;
};
