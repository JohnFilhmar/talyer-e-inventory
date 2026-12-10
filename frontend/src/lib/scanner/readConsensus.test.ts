import { describe, expect, it } from 'vitest';
import { chooseFormats, createReadConsensus, SCAN_FORMATS } from './readConsensus';

describe('createReadConsensus', () => {
  it('rejects a one-frame misread that is surrounded by the real code', () => {
    // The reported case: a Caltex bottle whose EAN-13 is 4806506820984 was
    // entered as 903940820984, a value that passes the UPC-A check digit.
    const consensus = createReadConsensus(3);
    const accepted = ['903940820984', '4806506820984', '4806506820984', '4806506820984'].map((v) =>
      consensus.push(v)
    );

    expect(accepted).toEqual([null, null, null, '4806506820984']);
  });

  it('needs the reads to be consecutive', () => {
    const consensus = createReadConsensus(3);
    consensus.push('A');
    consensus.push('A');
    consensus.push('B');

    expect(consensus.push('A')).toBeNull();
  });

  it('keeps answering while the same code stays in view, so the caller decides on repeats', () => {
    const consensus = createReadConsensus(2);
    consensus.push('X');

    expect([consensus.push('X'), consensus.push('X')]).toEqual(['X', 'X']);
  });

  it('starts over after reset', () => {
    const consensus = createReadConsensus(2);
    consensus.push('X');
    consensus.reset();

    expect(consensus.push('X')).toBeNull();
  });

  it('treats a requirement below one as one', () => {
    expect(createReadConsensus(0).push('X')).toBe('X');
  });
});

describe('chooseFormats', () => {
  it('requests every known format the device supports, ignoring unknown ones', () => {
    expect(chooseFormats(['ean_13', 'itf', 'codabar', 'qr_code', 'data_matrix', 'unknown'])).toEqual([
      'codabar',
      'data_matrix',
      'ean_13',
      'itf',
      'qr_code',
    ]);
  });

  it('requests all of ours when the device does not list its formats', () => {
    expect(chooseFormats(undefined)).toEqual([...SCAN_FORMATS]);
  });

  it('falls back to the detector defaults when none of ours is supported', () => {
    expect(chooseFormats(['unknown'])).toBeUndefined();
  });
});
