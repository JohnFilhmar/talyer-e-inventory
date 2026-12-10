import { describe, expect, it } from 'vitest';
import { BARCODE_FORBIDDEN, cleanScannedCode } from './barcodeRules';
import { createProductSchema } from '@/utils/validators/product';

describe('cleanScannedCode', () => {
  it('drops the GS1 group separator and other invisible characters, then trims', () => {
    expect(cleanScannedCode(' 0104806506820984\u001D10ABC​ ')).toBe('010480650682098410ABC');
  });

  it('keeps every printable character, the backtick and spaces included', () => {
    expect(cleanScannedCode('AB`1 #$%&*~')).toBe('AB`1 #$%&*~');
  });
});

describe('barcode rule in the product schema', () => {
  const barcodeOk = (barcode: string) =>
    !createProductSchema.safeParse({ barcode }).error?.issues.some((issue) => issue.path[0] === 'barcode');

  it('accepts any printable text up to 128 characters', () => {
    for (const barcode of ['SLK`40', 'SLK 40', 'https://slick.ph/p/1', 'Ñandú-№5', '9'.repeat(128), '']) {
      expect(barcodeOk(barcode)).toBe(true);
    }
  });

  it('refuses control or invisible characters and anything over 128', () => {
    for (const barcode of ['SLK\t40', 'SLK​40', '8'.repeat(129)]) {
      expect(barcodeOk(barcode)).toBe(false);
    }
    expect(BARCODE_FORBIDDEN.test('plain')).toBe(false);
  });
});
