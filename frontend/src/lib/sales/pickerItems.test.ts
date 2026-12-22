import { describe, expect, it } from 'vitest';
import {
  buildPickerItems,
  resolveEnter,
  searchPickerItems,
  type PickerStockRow,
} from './pickerItems';
import type { SellableProduct } from '@/types/product';

const row = (id: string, available: number, price = 100): PickerStockRow => ({
  _id: `s-${id}`,
  product: { _id: id, name: `P${id}`, sku: `SKU-${id}` },
  available,
  sellingPrice: price,
});
const product = (id: string, price = 90): SellableProduct => ({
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

describe('searching and choosing', () => {
  const named = (id: string, name: string, barcode: string, bikes: string[] = []): PickerStockRow => ({
    _id: `s-${id}`,
    product: {
      _id: id,
      name,
      sku: `SKU-${id}`,
      barcode,
      motorcycleModels: bikes.map((bike) => ({ _id: bike, make: 'Honda', model: bike })),
    },
    available: 5,
    sellingPrice: 10,
  });
  const items = buildPickerItems(
    [named('a', 'Brake Pad', '4806506820984', ['Click']), named('b', 'Brake Shoe', '4806506820991', ['TMX'])],
    undefined,
    false
  );
  const keys = (list: { key: string }[]) => list.map((item) => item.key);

  it('lists everything for a blank search and narrows by text and motorcycle', () => {
    expect(keys(searchPickerItems(items, '', ''))).toEqual(['s-a', 's-b']);
    expect(keys(searchPickerItems(items, 'shoe', ''))).toEqual(['s-b']);
    expect(keys(searchPickerItems(items, 'honda click', ''))).toEqual(['s-a']);
    expect(keys(searchPickerItems(items, 'brake', 'TMX'))).toEqual(['s-b']);
  });

  it('adds the scanned product, else the highlighted row, and nothing for an unknown barcode', () => {
    expect(resolveEnter(items, '4806506820991', items[0])).toEqual({ item: items[1], scanned: true });
    expect(resolveEnter(items, 'brake', items[0])).toEqual({ item: items[0], scanned: false });
    expect(resolveEnter(items, '480650682', items[0])).toBeUndefined();
    expect(resolveEnter(items, 'brake', undefined)).toBeUndefined();
  });
});
