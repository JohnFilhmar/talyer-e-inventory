import 'dotenv/config';
import path from 'path';
import { pathToFileURL } from 'url';
import mongoose from 'mongoose';

import Product from '../models/Product.js';

/**
 * Replace the all-products unique indexes on SKU and barcode with ones that
 * cover active products only.
 *
 * `sku_1` (from the old `unique: true`) and `barcode_unique` counted archived
 * products, so an archived product's SKU or barcode could never be reused. The
 * schema now declares `sku_active_unique` and `barcode_active_unique`. The new
 * indexes are built first and the old ones dropped after, so uniqueness is never
 * unenforced, and the run stops before touching anything if two active products
 * already share a SKU or barcode, since the new index could not be built.
 *
 * Reporting is the default; `--apply` writes. Running it twice is a no-op. The
 * plain `barcode_1` lookup index is not unique and is left alone.
 */
export const LEGACY_INDEXES = ['sku_1', 'barcode_unique'];
export const NEW_INDEXES = ['sku_active_unique', 'barcode_active_unique'];

const activeDuplicates = (field) =>
  Product.collection
    .aggregate([
      { $match: { isActive: true, [field]: { $type: 'string' } } },
      { $group: { _id: `$${field}`, count: { $sum: 1 } } },
      { $match: { count: { $gt: 1 } } },
    ])
    .toArray();

/**
 * @param options.apply - Write the change; without it only report.
 * @param options.log - Where report lines go.
 * @returns `ok` false with the duplicates when the change cannot be made; otherwise
 *   the legacy indexes `dropped` (or that would be) and the new ones `built`.
 */
export const migrateProductIndexes = async ({ apply = false, log = console.log } = {}) => {
  const names = async () => (await Product.collection.indexes()).map((index) => index.name);
  const before = await names();
  const legacy = LEGACY_INDEXES.filter((name) => before.includes(name));
  const missing = NEW_INDEXES.filter((name) => !before.includes(name));

  const duplicates = { sku: await activeDuplicates('sku'), barcode: await activeDuplicates('barcode') };
  for (const [field, rows] of Object.entries(duplicates)) {
    rows.forEach((row) => log(`  duplicate active ${field} "${row._id}" on ${row.count} products`));
  }
  if (duplicates.sku.length || duplicates.barcode.length) {
    log('Refusing: archive or fix the duplicates above, then run again.');
    return { ok: false, duplicates };
  }

  if (!legacy.length && !missing.length) {
    log('Already migrated: active-only indexes present, legacy indexes gone.');
    return { ok: true, dropped: [], built: [] };
  }

  log(`  ${apply ? 'build' : 'would build'}: ${missing.join(', ') || 'nothing (already present)'}`);
  log(`  ${apply ? 'drop' : 'would drop'}: ${legacy.join(', ') || 'nothing (already gone)'}`);
  if (!apply) {
    log('\nRe-run with --apply to make the change.');
    return { ok: true, dropped: legacy, built: missing };
  }

  // Build first: dropping first would leave a window with no uniqueness at all.
  await Product.createIndexes();
  for (const name of legacy) await Product.collection.dropIndex(name);

  const after = await names();
  const absent = NEW_INDEXES.filter((name) => !after.includes(name));
  if (absent.length) throw new Error(`Expected indexes missing after migration: ${absent.join(', ')}`);
  log('Done.');
  return { ok: true, dropped: legacy, built: missing };
};

const isEntryPoint = () => {
  const invoked = process.argv[1];
  return Boolean(invoked) && import.meta.url === pathToFileURL(path.resolve(invoked)).href;
};

// Importing this module must do nothing; everything below runs only as the entry point.
if (isEntryPoint()) {
  const run = async () => {
    const apply = process.argv.includes('--apply');
    const uri = process.env.MONGODB_URI;
    if (!uri) {
      console.error('MONGODB_URI is not set.');
      return 1;
    }
    console.log('Target database:', uri.replace(/\/\/[^@]+@/, '//<redacted>@'));
    console.log(apply ? 'Mode: apply' : 'Mode: report only');
    try {
      // autoIndex off: the script decides when indexes are built.
      await mongoose.connect(uri, { autoIndex: false });
      const result = await migrateProductIndexes({ apply });
      return result.ok ? 0 : 1;
    } catch (error) {
      console.error('Product index migration failed:', error.message);
      return 1;
    } finally {
      await mongoose.disconnect();
    }
  };
  run().then((code) => process.exit(code));
}
