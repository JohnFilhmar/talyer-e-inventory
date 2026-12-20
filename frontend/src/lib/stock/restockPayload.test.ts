import { describe, expect, it } from 'vitest';
import { toRestockPayload } from './restockPayload';

const form = {
  product: 'p1',
  branch: 'b1',
  quantity: 3,
  costPrice: 80,
  sellingPrice: 120,
  reorderPoint: 10,
  reorderQuantity: 20,
  supplier: '',
  location: '',
};

describe('toRestockPayload', () => {
  it('sends cost only for a user who may set it', () => {
    expect(toRestockPayload(form, true).costPrice).toBe(80);
    expect('costPrice' in toRestockPayload(form, false)).toBe(false);
  });

  it('leaves out a blank supplier and location', () => {
    const payload = toRestockPayload(form, true);
    expect(payload.supplier).toBeUndefined();
    expect(payload.location).toBeUndefined();
    expect(toRestockPayload({ ...form, supplier: 's1' }, true).supplier).toBe('s1');
  });
});
