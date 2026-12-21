import { describe, expect, it } from 'vitest';
import { buildPickerItems, type PickerCatalogProduct, type PickerStockRow } from './pickerItems';

const row = (id: string, available: number, price = 100): PickerStockRow => ({
  _id: `s-${id}`,
  product: { _id: id, name: `P${id}`, sku: `SKU-${id}` },
  available,
  sellingPrice: price,
});
const product = (id: string, price = 90): PickerCatalogProduct => ({
  _id: id,
  name: `P${id}`,
  sku: `SKU-${id}`,
  sellingPrice: price,
});

describe('buildPickerItems', () => {
  it('offers only rows with stock while the branch setting is off', () => {
    const items = buildPickerItems([row('a', 2), row('b', 0)], [product('c')], false);
    expect(items.map((i) => i.key)).toEqual(['s-a']);
  });

  it('offers empty rows and never-stocked products while it is on', () => {
    const items = buildPickerItems([row('a', 2), row('b', 0)], [product('a'), product('c', 75)], true);

    expect(items.map((i) => i.key)).toEqual(['s-a', 's-b', 'product:c']);
    const unstocked = items[2];
    expect(unstocked).toMatchObject({ sellingPrice: 75, available: 0, stocked: false });
  });
});
