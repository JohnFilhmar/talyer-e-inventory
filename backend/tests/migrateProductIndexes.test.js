import * as dbHandler from './setup/dbHandler.js';
import Product from '../src/models/Product.js';
import Category from '../src/models/Category.js';
import { migrateProductIndexes } from '../src/utils/migrateProductIndexes.js';

const quiet = () => {};
const names = async () => (await Product.collection.indexes()).map((index) => index.name);

// Production's index set before the change: unique SKU and barcode across all
// products, plus the plain barcode lookup index, which must survive.
const useLegacyIndexes = async () => {
  await Product.init();
  await Product.collection.dropIndexes();
  await Product.collection.createIndex({ sku: 1 }, { unique: true, name: 'sku_1' });
  await Product.collection.createIndex(
    { barcode: 1 },
    { unique: true, partialFilterExpression: { barcode: { $type: 'string' } }, name: 'barcode_unique' }
  );
  await Product.collection.createIndex({ barcode: 1 }, { name: 'barcode_1' });
};

let category;

beforeAll(async () => {
  await dbHandler.connect();
});

beforeEach(async () => {
  category = await Category.create({ name: 'Bearing', code: 'BEARING' });
});

afterEach(async () => {
  await dbHandler.clearDatabase();
});

afterAll(async () => {
  await dbHandler.closeDatabase();
});

describe('migrateProductIndexes', () => {
  it('only reports without --apply', async () => {
    await useLegacyIndexes();
    const result = await migrateProductIndexes({ log: quiet });

    expect(result).toMatchObject({ ok: true, dropped: ['sku_1', 'barcode_unique'] });
    expect(await names()).toEqual(expect.arrayContaining(['sku_1', 'barcode_unique']));
  });

  it('replaces the all-products indexes with active-only ones and keeps barcode_1', async () => {
    await useLegacyIndexes();
    await migrateProductIndexes({ apply: true, log: quiet });

    const after = await names();
    expect(after).toEqual(expect.arrayContaining(['sku_active_unique', 'barcode_active_unique', 'barcode_1']));
    expect(after).not.toContain('sku_1');
    expect(after).not.toContain('barcode_unique');

    // What the change is for: an archived product's SKU and barcode are reusable.
    await Product.create({ name: 'Old', sku: 'SKU-1', barcode: 'BC-1', category: category._id, costPrice: 1, sellingPrice: 1, isActive: false });
    await expect(
      Product.create({ name: 'New', sku: 'SKU-1', barcode: 'BC-1', category: category._id, costPrice: 1, sellingPrice: 1 })
    ).resolves.toBeDefined();
  });

  it('does nothing the second time', async () => {
    await useLegacyIndexes();
    await migrateProductIndexes({ apply: true, log: quiet });
    const again = await migrateProductIndexes({ apply: true, log: quiet });

    expect(again).toEqual({ ok: true, dropped: [], built: [] });
  });

  it('refuses while two active products share a SKU', async () => {
    await useLegacyIndexes();
    await Product.collection.dropIndex('sku_1');
    await Product.collection.insertMany([
      { name: 'A', sku: 'DUP-1', isActive: true },
      { name: 'B', sku: 'DUP-1', isActive: true },
    ]);
    const result = await migrateProductIndexes({ apply: true, log: quiet });

    expect(result.ok).toBe(false);
    expect(result.duplicates.sku[0]).toMatchObject({ _id: 'DUP-1', count: 2 });
    expect(await names()).toContain('barcode_unique');
  });
});
