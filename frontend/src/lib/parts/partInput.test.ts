import { describe, expect, it } from 'vitest';
import { amountOf, listOf, measurementsOf } from './partInput';

describe('what was typed about a part', () => {
  it('tells an empty box from zero', () => {
    expect([amountOf(''), amountOf(' '), amountOf('abc'), amountOf('-1'), amountOf('0'), amountOf('12.5')]).toEqual([undefined, undefined, undefined, undefined, 0, 12.5]);
  });
  it('splits tags without blanks or repeats', () => {
    expect(listOf('clutch, spring , ,clutch')).toEqual(['clutch', 'spring']);
  });
  it('sends only the measurements filled in', () => {
    expect(measurementsOf({ length: '40', width: '', thickness: '0', other: '5' })).toEqual({ length: 40 });
    expect(measurementsOf({})).toBeUndefined();
  });
});
