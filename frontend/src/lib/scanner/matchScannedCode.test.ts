import { describe, expect, it } from 'vitest';
import { matchScannedCode } from './matchScannedCode';

const rows = [
  { id: 'a', product: { sku: 'PROD-000001', barcode: '4806506820984' } },
  { id: 'b', product: { sku: 'PROD-000002', barcode: '' } },
  { id: 'c', product: { sku: '4806506820984-X', barcode: null } },
  { id: 'd', product: null },
];
const productOf = (row: (typeof rows)[number]) => row.product;

describe('matchScannedCode', () => {
  it('matches the exact barcode, ignoring surrounding spaces', () => {
    expect(matchScannedCode(rows, ' 4806506820984 ', productOf)?.id).toBe('a');
  });

  it('falls back to the SKU, case-insensitively, like GET /products/lookup', () => {
    expect(matchScannedCode(rows, 'prod-000002', productOf)?.id).toBe('b');
  });

  it('never matches part of a barcode or SKU', () => {
    expect(matchScannedCode(rows, '480650682098', productOf)).toBeUndefined();
    expect(matchScannedCode(rows, 'PROD-00000', productOf)).toBeUndefined();
  });

  it('matches nothing for an empty code, even against empty barcodes', () => {
    expect(matchScannedCode(rows, '  ', productOf)).toBeUndefined();
  });
});
