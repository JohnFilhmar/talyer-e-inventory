import { describe, expect, it } from 'vitest';
import { parseQuantity } from './quantity';

describe('parseQuantity', () => {
  it('applies a whole number and lowers it to what is available', () => {
    expect(parseQuantity(' 12 ', 20)).toEqual({ quantity: 12 });
    expect(parseQuantity('25', 20)).toEqual({ quantity: 20, message: 'Only 20 available' });
  });

  it('keeps the current quantity for blank, zero, junk or a scanned barcode', () => {
    expect(parseQuantity('', 20)).toEqual({});
    for (const text of ['0', '-2', '1.5', 'abc', '4806506820984']) {
      expect(parseQuantity(text, Number.MAX_SAFE_INTEGER).quantity).toBeUndefined();
    }
  });
});
